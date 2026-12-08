import { describe, expect, it } from 'vitest';
import { CEILING_BEARING, NOT_SCANNED, PROBES, deriveCeiling, renderReport, summarize, resolveWithReadiness, type ProbeId, type ProbeOutcome, type ProbeResult } from '../src/index.js';
import { StrictPolicyEngine, type PolicyDocument, type RoleId } from '@olympus-ai/core';

const result = (probe: ProbeId, outcome: ProbeOutcome): ProbeResult => ({
  probe, pillar: 'testing', ceilingBearing: true, outcome, detail: `${probe} ${outcome}`, evidence: { via: 'static', read: 'test' }, collectedBy: 'runtime',
});
const allSupported = () => CEILING_BEARING.map((id) => result(id, 'supported'));

describe('deriveCeiling', () => {
  it('names the first gap in derivation order', () => {
    const results = allSupported().map((r) => (r.probe === 'testing.green-at-base' || r.probe === 'build.clean' ? result(r.probe, 'absent') : r));
    expect(deriveCeiling(results)).toEqual({ level: 0, heldBy: { kind: 'probe', probe: 'build.clean' } });
  });

  it('a duplicate supported result cannot outvote a gap', () => {
    expect(deriveCeiling([...allSupported(), result('testing.coverage', 'absent')])).toEqual({ level: 1, heldBy: { kind: 'probe', probe: 'testing.coverage' } });
  });

  it('declares every probe once, advisory probes included', () => {
    expect(new Set(PROBES.map((p) => p.id)).size).toBe(PROBES.length);
    expect(PROBES.filter((p) => !p.ceilingBearing).map((p) => p.pillar)).toEqual(
      expect.arrayContaining(['style-and-validation', 'dev-environment', 'documentation', 'code-quality']),
    );
  });
});

describe('resolveWithReadiness', () => {
  const engine = new StrictPolicyEngine();
  const role = 'builder' as RoleId;
  const document: PolicyDocument = {
    globalCap: 3,
    stationCaps: {},
    approvals: {},
    roles: {
      [role]: {
        stations: ['build'], writableGlobs: ['**'], tools: [], network: { egress: 'none' }, tier: 'standard', tierByStation: {},
        escalation: 'none', autonomyCeiling: 3, triggerKinds: ['human'], budget: { maxTokens: 1000, maxCostUsd: 1, maxWallClockMs: 60_000 }, sensitiveGrants: [], narrowed: null, repoInstructions: false,
      },
    },
    protectedPaths: [],
    sensitivePaths: {},
    triggers: {
      enabled: ['human'], entryStation: { human: 'intake' }, taskTemplate: {}, maxAutonomy: { human: 3 },
      minAuthorTrust: { human: 'owner' }, narrowBelow: {}, maxTriggerDepth: 1, budgetPerWindow: { runs: 1, windowMs: 1000 },
    },
    concurrency: { maxParallelTasks: 1, maxConflictRetries: 0 },
  };

  it('grants exactly what the engine grants when the repository is unscanned, and refuses above a scanned ceiling', () => {
    const policy = engine.resolvePolicy(document);
    expect(resolveWithReadiness(engine, 3, 'build', role, policy, NOT_SCANNED)).toMatchObject({ ok: true, level: 3 });
    const refused = resolveWithReadiness(engine, 2, 'build', role, policy, { kind: 'scanned', level: 1, heldBy: { kind: 'probe', probe: 'testing.coverage' }, commit: 'c0ffee' });
    expect(refused).toMatchObject({ ok: false, reason: 'exceeds-bound', bounds: [{ term: 'readiness', ceiling: 1 }] });
  });
});

describe('renderReport', () => {
  it('names the holding probe, never a score', () => {
    const probes = allSupported().map((r) => (r.probe === 'integrate.branch-protection' ? result(r.probe, 'indeterminate') : r));
    const text = renderReport({ commit: 'abc', ceiling: { kind: 'scanned', level: 1, heldBy: { kind: 'probe', probe: 'integrate.branch-protection' }, commit: 'abc' }, probes, skipped: [], collectedBy: 'runtime' });
    expect(text).toContain('Readiness ceiling L1 at abc, held by integrate.branch-protection: integrate.branch-protection indeterminate');
    expect(text).not.toMatch(/score|index/iu);
  });
});

describe('summarize (R42)', () => {
  const everyProbe = () => PROBES.map((p) => result(p.id, 'supported'));
  const report = (probes: ProbeResult[], level: 0 | 1 | 2, heldBy: ProbeId | null) => ({
    commit: 'abc', probes, skipped: [], collectedBy: 'runtime' as const,
    ceiling: { kind: 'scanned' as const, level, commit: 'abc', heldBy: heldBy === null ? { kind: 'scan-limit' as const } : { kind: 'probe' as const, probe: heldBy } },
  });

  it('names every ceiling-bearing gap with the level it holds the repository below, in derivation order', () => {
    const probes = everyProbe().map((r) => (r.probe === 'build.install' || r.probe === 'testing.coverage' || r.probe === 'integrate.branch-protection' ? result(r.probe, r.probe === 'testing.coverage' ? 'indeterminate' : 'absent') : r));
    const summary = summarize(report(probes, 0, 'build.install'));
    expect(summary).toMatchObject({ commit: 'abc', level: 0, heldBy: { kind: 'probe', probe: 'build.install' }, advisory: [], collectedBy: 'runtime' });
    expect(summary.gaps.map((g) => [g.probe, g.outcome, g.holdsBelow])).toEqual([
      ['build.install', 'absent', 1], ['testing.coverage', 'indeterminate', 2], ['integrate.branch-protection', 'absent', 2],
    ]);
    expect(summary.gaps[0]?.detail).toBe(probes.find((p) => p.probe === 'build.install')?.detail);
  });

  it('agrees with the derivation: the first gap is the probe that holds the ceiling, at the level it holds', () => {
    for (const id of CEILING_BEARING) {
      const probes = everyProbe().map((r) => (r.probe === id ? result(r.probe, 'absent') : r));
      const derived = deriveCeiling(probes);
      const summary = summarize(report(probes, derived.level, id));
      expect(summary.gaps.map((g) => g.probe)).toEqual([id]);
      expect(summary.gaps[0]?.holdsBelow).toBe(derived.level + 1);
    }
  });

  it('keeps a probe that holds no ceiling apart, and names a probe with no result', () => {
    const probes = everyProbe().filter((r) => r.probe !== 'testing.enumerate').map((r) => (r.probe === 'style.lint' ? result(r.probe, 'absent') : r));
    const summary = summarize(report(probes, 0, 'testing.enumerate'));
    expect(summary.gaps).toEqual([{ probe: 'testing.enumerate', outcome: 'missing', detail: 'the report holds no result for this probe', holdsBelow: 1 }]);
    expect(summary.advisory.map((g) => g.probe)).toEqual(['style.lint']);
  });

  it('has no gap when every ceiling-bearing probe is supported', () => {
    expect(summarize(report(everyProbe(), 2, null))).toMatchObject({ level: 2, heldBy: { kind: 'scan-limit' }, gaps: [], advisory: [] });
  });
});
