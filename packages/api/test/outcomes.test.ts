import { describe, expect, it } from 'vitest';
import type { ModelFamily, ModelIdentity, RunId, RunState, StationId, TaskId } from '@olympus-ai/core';
import { StubVault, type AdmissionRecord, type EnforcementDecision, type IntegrationMerged, type ObservationRecord, type UsageRecord } from '@olympus-ai/vault';
import { deriveOutcomes, distribution, flattenFigures, rateDrifts, estimateCost, MIN_ESTIMATE_SAMPLE, failureRate, readRunRecords, successRate, type RunRecords, type TaskRecord } from '../src/index.js';

const MODEL: ModelIdentity = { provider: 'anthropic', family: 'claude' as ModelFamily, model: 'm-standard', version: '1' };

function usage(runId: string, taskId: string, station: StationId, attempt: number, model = MODEL, costUsd = 1): UsageRecord {
  return {
    runId: runId as RunId,
    taskId: taskId as TaskId,
    station,
    attempt,
    model,
    driver: 'stub@1',
    reading: { kind: 'metered', inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd, refused: 0, exhausted: null },
    timing: { startedAt: '2026-10-01T00:00:00.000Z', endedAt: '2026-10-01T00:01:00.000Z' },
    harnessImage: 'no-sandbox',
    collectedBy: 'runtime',
  } as unknown as UsageRecord;
}

function task(id: string, outcomes: ReadonlyArray<'passed' | 'failed'>, opts: { mismatch?: number; models?: string[]; station?: StationId } = {}): TaskRecord {
  const passed = outcomes.at(-1) === 'passed';
  return {
    taskId: id as TaskId,
    station: opts.station ?? 'build',
    status: passed ? 'passed' : 'failed',
    iterations: outcomes.length,
    attempts: outcomes.map((outcome, i) => ({ outcome, claimMismatch: i === opts.mismatch })),
    firstModel: opts.models?.[0] ?? 'anthropic/claude/m-standard',
    models: opts.models ?? ['anthropic/claude/m-standard'],
  };
}

function decision(runId: string, at: string, station: StationId | null, d: EnforcementDecision['decision']): EnforcementDecision {
  return { runId: runId as RunId, taskId: null, station, decidedAt: at, occurrence: at, decision: d, collectedBy: 'runtime' };
}

function run(id: string, over: Partial<RunRecords>): RunRecords {
  return {
    runId: id as RunId,
    ending: 'merged',
    requestedLevel: 2,
    stack: 'vitest@4',
    startedAt: '2026-10-01T00:00:00.000Z',
    mergedAt: '2026-10-01T01:00:00.000Z',
    approvalsSpent: 0,
    reviewGrade: 'different-family',
    critiques: [],
    lineCoverage: false,
    observations: [],
    mergeCommit: null,
    tasks: [],
    decisions: [],
    usage: [],
    cost: null,
    stations: [],
    endedAt: null,
    ...over,
  };
}

describe('bounds', () => {
  it('bounds zero failures in n at 1 - 0.05^(1/n), about 1% at 300', () => {
    const r = failureRate(0, 300);
    expect(r.kind).toBe('rate');
    if (r.kind !== 'rate') return;
    expect(r.bound.side).toBe('upper');
    expect(r.bound.value).toBeCloseTo(1 - 0.05 ** (1 / 300), 9);
    expect(r.bound.value).toBeCloseTo(0.00994, 5);
  });

  it('matches the published one-sided 95% Clopper–Pearson bound for 1 in 10', () => {
    const r = failureRate(1, 10);
    expect(r.kind === 'rate' && r.bound.value).toBeCloseTo(0.3942, 4);
  });

  it('bounds a success rate below, as the mirror of the failure bound', () => {
    const s = successRate(10, 10);
    expect(s.kind === 'rate' && s.bound.value).toBeCloseTo(0.05 ** (1 / 10), 9);
    const f = failureRate(3, 20);
    const m = successRate(17, 20);
    expect(f.kind === 'rate' && m.kind === 'rate' && f.bound.value + m.bound.value).toBeCloseTo(1, 9);
  });

  it('reports no sample as no-sample, never 0% or 100%', () => {
    expect(failureRate(0, 0)).toEqual({ kind: 'no-sample' });
    expect(successRate(0, 0)).toEqual({ kind: 'no-sample' });
    expect(distribution([])).toEqual({ kind: 'no-sample' });
  });

  it('refuses a count larger than its sample', () => {
    expect(() => failureRate(2, 1)).toThrow();
  });

  it('takes median and 90th percentile by nearest rank', () => {
    expect(distribution([5, 1, 3, 2, 4, 6, 7, 8, 9, 10])).toEqual({ kind: 'distribution', sample: 10, median: 5, p90: 9 });
  });
});

describe('deriveOutcomes', () => {
  it('counts a failed attempt and a passing attempt whose claim differed as caught false-dones, and not a passing, matching one', () => {
    const o = deriveOutcomes([run('r1', { tasks: [task('a', ['failed', 'passed']), task('b', ['passed'], { mismatch: 0 }), task('c', ['passed'])] })]);
    expect(o.safety.caughtFalseDone).toMatchObject({ kind: 'rate', count: 2, sample: 4 });
    // A merged run with no closed window is observing: in no denominator, never clean (R8a, D-A-OB-03).
    expect(o.safety.escapedFalseDone).toEqual({ kind: 'no-sample' });
    expect(o.safety.observed.observing).toBe(1);
  });

  it("keys a task's attempts under one model, or escalated when its calls ran on more than one", () => {
    const o = deriveOutcomes([run('r1', { tasks: [task('a', ['failed', 'passed'], { models: ['x/claude/deep', 'x/claude/std'] }), task('b', ['passed'])] })]);
    expect(Object.keys(o.safety.caughtFalseDoneByModel)).toEqual(['anthropic/claude/m-standard', 'escalated']);
    expect(o.safety.caughtFalseDoneByModel.escalated).toMatchObject({ count: 1, sample: 2 });
  });

  it('counts every ending, and leaves an unfinished run out of every run-level rate', () => {
    const o = deriveOutcomes([
      run('m', {}),
      run('p', { ending: 'parked', mergedAt: null }),
      run('h', { ending: 'halted', mergedAt: null }),
      run('u', { ending: 'unfinished', mergedAt: null }),
      run('x', { ending: 'refused', requestedLevel: null, mergedAt: null }),
    ]);
    expect(o.population).toMatchObject({ merged: 1, parked: 1, halted: 1, unfinished: 1, refused: 1, total: 5 });
    expect(o.throughput.autonomyRatio).toMatchObject({ kind: 'rate', count: 1, sample: 3 });
  });

  it('does not count a merge that spent an approval as autonomous', () => {
    const o = deriveOutcomes([run('m', { approvalsSpent: 1 }), run('n', {})]);
    expect(o.throughput.autonomyRatio).toMatchObject({ count: 1, sample: 2 });
    expect(o.throughput.autonomyRatioByLevel.L2).toMatchObject({ count: 1, sample: 2 });
  });

  it('pairs each grant with the first request it cleared, and counts a request with no grant as open', () => {
    const key = 'integrate:2' as const;
    const required = { cause: 'station-refused', decidedBy: 'station-machine', refusal: { ok: false, reason: 'approval-required', key, escalations: [], message: '' } } as const;
    const granted = { cause: 'approval-granted', decidedBy: 'approval', key, principal: 'p', draft: null } as const;
    const o = deriveOutcomes([
      run('a', {
        decisions: [
          decision('a', '2026-10-01T00:00:00.000Z', 'integrate', required as unknown as EnforcementDecision['decision']),
          // repeated by a resume before the grant: the same wait
          decision('a', '2026-10-01T00:05:00.000Z', 'integrate', required as unknown as EnforcementDecision['decision']),
          decision('a', '2026-10-01T00:10:00.000Z', 'integrate', granted),
        ],
      }),
      run('b', { ending: 'unfinished', mergedAt: null, decisions: [decision('b', '2026-10-01T00:00:00.000Z', 'integrate', required as unknown as EnforcementDecision['decision'])] }),
    ]);
    expect(o.throughput.approvalWait[key]).toEqual({ kind: 'distribution', sample: 1, median: 600_000, p90: 600_000 });
    expect(o.throughput.approvalsOpen[key]).toBe(1);
    expect(o.throughput.refusalsByReason['approval-required']).toBe(3);
  });

  it('takes cycle time from admission to the merge time GitHub reported', () => {
    const o = deriveOutcomes([run('a', {}), run('b', { mergedAt: '2026-10-01T03:00:00.000Z' })]);
    expect(o.throughput.cycleTime).toEqual({ kind: 'distribution', sample: 2, median: 3_600_000, p90: 10_800_000 });
  });

  it("charges an unmerged run's spend to the merges, and marks the figure a lower bound when a cost is unknown", () => {
    const total = (usd: number, bound: 'exact' | 'lower') => ({ calls: 1, unmetered: 0, lost: bound === 'lower' ? 1 : 0, metered: { calls: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: usd, exhausted: 0, unreadable: 0 }, bound });
    const exact = deriveOutcomes([run('a', { cost: total(3, 'exact') }), run('b', { ending: 'parked', mergedAt: null, cost: total(1, 'exact') })]);
    expect(exact.throughput.costPerMergedChange).toEqual({ kind: 'cost', usd: 4, spentUsd: 4, merges: 1, bound: 'exact' });
    const lower = deriveOutcomes([run('a', { cost: total(3, 'lower') })]);
    expect(lower.throughput.costPerMergedChange).toMatchObject({ bound: 'lower' });
    expect(deriveOutcomes([run('p', { ending: 'parked', mergedAt: null, cost: total(2, 'exact') })]).throughput.costPerMergedChange).toEqual({ kind: 'no-sample', spentUsd: 2 });
  });

  it('counts a refused review exit as a return, but not a pending approval there', () => {
    const gate = { cause: 'station-refused', decidedBy: 'station-machine', refusal: { ok: false, reason: 'gate-failed', failed: [], message: '' } } as unknown as EnforcementDecision['decision'];
    const wait = { cause: 'station-refused', decidedBy: 'station-machine', refusal: { ok: false, reason: 'approval-required', key: 'review:2', escalations: [], message: '' } } as unknown as EnforcementDecision['decision'];
    const o = deriveOutcomes([
      run('a', { usage: [usage('a', 'r', 'review', 1)], decisions: [decision('a', '2026-10-01T00:00:00.000Z', 'review', gate)] }),
      run('b', { usage: [usage('b', 'r', 'review', 1)], decisions: [decision('b', '2026-10-01T00:00:00.000Z', 'review', wait)] }),
      run('c', {}),
    ]);
    expect(o.throughput.reviewExitRefused).toMatchObject({ kind: 'rate', count: 1, sample: 2 });
  });

  it('leaves a review on an unfinished run out of the review refusal rate', () => {
    const gate = { cause: 'station-refused', decidedBy: 'station-machine', refusal: { ok: false, reason: 'gate-failed', failed: [], message: '' } } as unknown as EnforcementDecision['decision'];
    const seatedOnly = (id: string): RunRecords => run(id, { ending: 'unfinished', mergedAt: null, usage: [usage(id, 'r', 'review', 1)] });
    const o = deriveOutcomes([
      run('a', { ending: 'halted', mergedAt: null, usage: [usage('a', 'r', 'review', 1)], decisions: [decision('a', '2026-10-01T00:00:00.000Z', 'review', gate)] }),
      seatedOnly('u1'), seatedOnly('u2'), seatedOnly('u3'),
    ]);
    expect(o.throughput.reviewExitRefused).toMatchObject({ kind: 'rate', count: 1, sample: 1 });
  });

  it('measures first-pass yield per station and per first model, and rolls it across stations', () => {
    const o = deriveOutcomes([run('a', { tasks: [task('a', ['passed']), task('b', ['failed', 'passed']), task('r', ['passed'], { station: 'review' })] })]);
    expect(o.throughput.firstPassYieldByStation.build).toMatchObject({ count: 1, sample: 2 });
    expect(o.throughput.rolledYield).toBeCloseTo(0.5, 9);
    expect(o.throughput.rolledYieldStations).toEqual(['build']);
    expect(o.throughput.iterationsToGreen).toEqual({ kind: 'distribution', sample: 3, median: 1, p90: 2 });
  });

  it('yields no-sample everywhere over no runs, and lists what is not measured', () => {
    const o = deriveOutcomes([]);
    expect(o.safety.caughtFalseDone).toEqual({ kind: 'no-sample' });
    expect(o.throughput.autonomyRatio).toEqual({ kind: 'no-sample' });
    expect(o.throughput.cycleTime).toEqual({ kind: 'no-sample' });
    expect(o.throughput.rolledYield).toBeNull();
    expect(o.safety.caughtFalseDoneByStack).toEqual({});
    expect(o.notMeasured.some((n) => n.startsWith('stack'))).toBe(false);
  });

  it('keys every per-run and per-attempt rate by the stack admission recorded, and a run that names none as unrecorded (R18)', () => {
    const o = deriveOutcomes([
      run('a', { stack: 'vitest@4', tasks: [task('t', ['failed', 'passed'])] }),
      run('b', { stack: 'jest@29', approvalsSpent: 1, tasks: [task('t', ['passed'])] }),
      run('c', { stack: null, tasks: [task('t', ['passed'])] }),
    ]);
    expect(o.safety.caughtFalseDoneByStack).toEqual({
      'jest@29': failureRate(0, 1),
      unrecorded: failureRate(0, 1),
      'vitest@4': failureRate(1, 2),
    });
    expect(o.throughput.autonomyRatioByStack).toEqual({
      'jest@29': successRate(0, 1),
      unrecorded: successRate(1, 1),
      'vitest@4': successRate(1, 1),
    });
    expect(o.throughput.firstPassYieldByStack).toEqual({
      'jest@29': successRate(1, 1),
      unrecorded: successRate(1, 1),
      'vitest@4': successRate(0, 1),
    });
  });

});

describe('estimateCost', () => {
  /** One past run per cost, each with one build task whose single call read that cost. */
  async function history(costs: readonly number[], lost = false, status = 'passed'): Promise<StubVault> {
    const vault = new StubVault(process.cwd());
    for (const [i, usd] of costs.entries()) {
      const runId = `past-${String(i)}` as RunId;
      const admission = await vault.recordAdmission({ run: { id: runId, requestedLevel: 2, createdAt: '2026-10-01T00:00:00.000Z' }, roles: [], stack: 'vitest@4' } as unknown as AdmissionRecord);
      const record = usage(runId, 't', 'build', 1, MODEL, usd);
      const ref = await vault.recordUsage(lost && i === 0 ? { ...record, reading: { kind: 'lost', detail: 'gone' } } : record);
      const state = {
        runId, admission, station: 'build', phase: 'working', tasks: { t: status }, attempts: {}, results: {}, evidenceRefs: [],
        violations: [], approvals: [], reviews: [], usage: [ref], cancelled: null, halted: null, version: '0',
      } as unknown as RunState;
      await vault.commitRunState(state, '0');
    }
    return vault;
  }

  it('prices each task at the median past cost of its station and model', async () => {
    const estimate = await estimateCost(await history([1, 2, 3, 4, 100]), [{ station: 'build', model: MODEL }, { station: 'build', model: MODEL }]);
    expect(estimate).toMatchObject({ kind: 'likely', usd: 6, cells: [{ station: 'build', medianUsd: 3, sample: 5 }] });
  });

  it('declines below five past tasks, and does not count a task whose cost was lost', async () => {
    expect(await estimateCost(await history([1, 2, 3, 4]), [{ station: 'build', model: MODEL }])).toMatchObject({ kind: 'insufficient-sample', needed: MIN_ESTIMATE_SAMPLE, short: [{ station: 'build', sample: 4 }] });
    expect(await estimateCost(await history([1, 2, 3, 4, 5], true), [{ station: 'build', model: MODEL }])).toMatchObject({ kind: 'insufficient-sample', short: [{ sample: 4 }] });
  });

  it('does not count a task that has not finished as a past task, a failed one awaiting its next build included', async () => {
    for (const status of ['running', 'failed']) {
      expect(await estimateCost(await history([1, 1, 1, 1, 1], false, status), [{ station: 'build', model: MODEL }])).toMatchObject({ kind: 'insufficient-sample', short: [{ sample: 0 }] });
    }
    expect(await estimateCost(await history([1, 1, 1, 1, 1], false, 'parked'), [{ station: 'build', model: MODEL }])).toMatchObject({ kind: 'likely' });
  });
});

describe('readRunRecords', () => {
  const runId = 'r' as RunId;
  async function admitted(vault: StubVault, approvals: RunState['approvals']): Promise<void> {
    const admission = await vault.recordAdmission({ run: { id: runId, requestedLevel: 2, createdAt: '2026-10-01T00:00:00.000Z' }, roles: [], stack: 'vitest@4' } as unknown as AdmissionRecord);
    await vault.commitRunState({
      runId, admission, station: 'integrate', phase: 'awaiting-approval', tasks: {}, attempts: {}, results: {}, evidenceRefs: [],
      violations: [], approvals, reviews: [], usage: [], cancelled: null, halted: null, version: '0',
    } as unknown as RunState, '0');
  }

  it('does not read a merge whose integrate grant is not yet spent as autonomous', async () => {
    const vault = new StubVault(process.cwd());
    await admitted(vault, [{ key: 'integrate:2', approvedBy: 'maintainer', approvedAt: '2026-10-01T00:30:00.000Z', usedAt: null }] as unknown as RunState['approvals']);
    await vault.recordIntegration({ runId, kind: 'merged', mergedAt: '2026-10-01T01:00:00.000Z', collectedBy: 'runtime' } as unknown as IntegrationMerged);
    const records = await readRunRecords(vault, runId);
    expect(records).toMatchObject({ ending: 'merged', approvalsSpent: 1 });
    expect(deriveOutcomes([records]).throughput.autonomyRatio).toMatchObject({ count: 0, sample: 1 });
  });

  it('refuses a run whose state cannot be read, never reading it as a run with no state', async () => {
    class Torn extends StubVault {
      override readRunState(): Promise<RunState> {
        return Promise.reject(new SyntaxError('Unexpected end of JSON input'));
      }
    }
    const vault = new Torn(process.cwd());
    await admitted(vault, []);
    await expect(readRunRecords(vault, runId)).rejects.toThrow(/JSON/);
  });

  it('reads the stack the admission record names, and none from a record written before R18 or a run with no admission', async () => {
    const vault = new StubVault(process.cwd());
    await admitted(vault, []);
    expect((await readRunRecords(vault, runId)).stack).toBe('vitest@4');

    // A record written before R18 carries no stack; the store now refuses one, so the read is what changes.
    class Unstacked extends StubVault {
      override async read(ref: Parameters<StubVault['read']>[0]): Promise<Uint8Array> {
        const bytes = await super.read(ref);
        if (ref.kind !== 'admission') return bytes;
        const { stack: _dropped, ...before } = JSON.parse(new TextDecoder().decode(bytes)) as AdmissionRecord;
        return new TextEncoder().encode(JSON.stringify(before));
      }
    }
    const old = new Unstacked(process.cwd());
    await admitted(old, []);
    expect((await readRunRecords(old, runId)).stack).toBeNull();
    expect((await readRunRecords(new StubVault(process.cwd()), runId)).stack).toBeNull();
  });

  it('reads a run with no state yet as unfinished', async () => {
    await expect(readRunRecords(new StubVault(process.cwd()), runId)).resolves.toMatchObject({ ending: 'unfinished', tasks: [], usage: [] });
  });
});

describe('station flow (R116)', () => {
  const at = (minutes: number): string => new Date(Date.parse('2026-10-01T00:00:00.000Z') + minutes * 60_000).toISOString();
  const entries = (...visits: Array<[StationId, number]>): RunRecords['stations'] => visits.map(([station, m]) => ({ station, enteredAt: at(m) }));
  const asked = (runId: string, m: number, station: StationId, key: string): EnforcementDecision =>
    decision(runId, at(m), station, { cause: 'station-refused', decidedBy: 'line', refusal: { reason: 'approval-required', key, message: '' } } as unknown as EnforcementDecision['decision']);
  const granted = (runId: string, m: number, station: StationId, key: string): EnforcementDecision =>
    decision(runId, at(m), station, { cause: 'approval-granted', decidedBy: 'approval', key, principal: 'p', draft: null } as unknown as EnforcementDecision['decision']);
  const ms = (m: number): number => m * 60_000;

  it('runs each station to the next entry and the last to the end, with the wait at its station beside it', () => {
    const merged = run('a', {
      stations: entries(['intake', 0], ['build', 2], ['integrate', 10], ['observe', 40]),
      endedAt: at(100),
      decisions: [asked('a', 12, 'integrate', 'integrate:2'), granted('a', 37, 'integrate', 'integrate:2')],
    });
    const { flow } = deriveOutcomes([merged]);
    expect(flow.timeInStation).toEqual({ build: distribution([ms(8)]), intake: distribution([ms(2)]), integrate: distribution([ms(30)]), observe: distribution([ms(60)]) });
    expect(flow.waitingInStation).toEqual({ build: distribution([0]), intake: distribution([0]), integrate: distribution([ms(25)]), observe: distribution([0]) });
    expect(flow).toMatchObject({ inFlight: {}, unrecorded: 0, unended: 0 });
  });

  it('counts a run parked or halted in a station in that station and not the next, its open request waiting to the end', () => {
    for (const ending of ['parked', 'halted', 'cancelled'] as const) {
      const stopped = run('b', { ending, mergedAt: null, stations: entries(['intake', 0], ['plan', 5]), endedAt: at(65), decisions: [asked('b', 15, 'plan', 'plan:2')] });
      const { flow } = deriveOutcomes([stopped]);
      expect(flow.timeInStation).toEqual({ intake: distribution([ms(5)]), plan: distribution([ms(60)]) });
      expect(flow.waitingInStation).toEqual({ intake: distribution([0]), plan: distribution([ms(50)]) });
    }
  });

  it('counts an unfinished run in flight where it stands and in no distribution', () => {
    const waiting = run('c', { ending: 'unfinished', mergedAt: null, stations: entries(['intake', 0], ['integrate', 5]), decisions: [asked('c', 6, 'integrate', 'integrate:2')] });
    const unstated = run('d', { ending: 'unfinished', mergedAt: null });
    const { flow } = deriveOutcomes([waiting, unstated]);
    expect(flow).toEqual({ timeInStation: {}, waitingInStation: {}, inFlight: { integrate: 1, unrecorded: 1 }, unrecorded: 0, unended: 0, unmeasured: 0 });
  });

  it('sums a station entered twice into one sample, and keeps one sample per run', () => {
    const back = run('e', { stations: entries(['build', 0], ['verify', 10], ['build', 15], ['verify', 25]), endedAt: at(30) });
    const other = run('f', { stations: entries(['build', 0], ['verify', 4]), endedAt: at(5) });
    const { flow } = deriveOutcomes([back, other]);
    expect(flow.timeInStation.build).toEqual(distribution([ms(20), ms(4)]));
    expect(flow.timeInStation.verify).toEqual(distribution([ms(10), ms(1)]));
  });

  it('counts the last station of a run with no end as unended, its earlier stations counted, and a run with no entries as unrecorded', () => {
    const observing = run('g', { stations: entries(['integrate', 0], ['observe', 10]), endedAt: null });
    const old = run('h', { ending: 'cancelled', mergedAt: null, stations: [], endedAt: at(5) });
    const refused = run('i', { ending: 'refused', mergedAt: null });
    const { flow } = deriveOutcomes([observing, old, refused]);
    expect(flow.timeInStation).toEqual({ integrate: distribution([ms(10)]) });
    expect(flow).toMatchObject({ inFlight: {}, unrecorded: 1, unended: 1 });
  });

  it('drops a run and station whose time is negative, a clock that stepped back, from both distributions', () => {
    const stepped = run('j', { stations: entries(['build', 10], ['verify', 5]), endedAt: at(20), decisions: [asked('j', 16, 'verify', 'verify:2'), granted('j', 14, 'verify', 'verify:2')] });
    const { flow } = deriveOutcomes([stepped]);
    expect(flow.timeInStation).toEqual({});
    expect(flow.waitingInStation).toEqual({});
    expect(flow.unmeasured).toBe(2);
  });

  it('leaves out a station whose last visit has no end, earlier visits and all, and counts the run unended (R116 review, codex-4, gemini-2)', () => {
    const back = run('m', { ending: 'parked', mergedAt: null, stations: entries(['build', 0], ['verify', 10], ['build', 20]), endedAt: null });
    const { flow } = deriveOutcomes([back]);
    expect(flow.timeInStation).toEqual({ verify: distribution([ms(10)]) });
    expect(flow).toMatchObject({ unended: 1, unmeasured: 0 });
  });

  it('counts a run and station whose waiting would exceed its time as unmeasured, never clamped (R116 review, codex-3)', () => {
    // Two requests at one exit under two keys, their waits overlapping: 8 and 6 minutes in a 10-minute visit.
    const overlapped = run('n', { ending: 'halted', mergedAt: null, stations: entries(['intake', -5], ['integrate', 0]), endedAt: at(10), decisions: [
      asked('n', 1, 'integrate', 'integrate:2'), asked('n', 2, 'integrate', 'integrate:1'), granted('n', 8, 'integrate', 'integrate:1'), granted('n', 9, 'integrate', 'integrate:2'),
    ] });
    const { flow } = deriveOutcomes([overlapped]);
    expect(flow.timeInStation).toEqual({ intake: distribution([ms(5)]) });
    expect(flow.unmeasured).toBe(1);
  });

  it('holds a wait to the visit its request was made in: an open request ends where the run left the station (R116 review, gemini-1)', () => {
    // Asked at plan under one key, never granted under it, and the run went on: plan waited until it left, not to the run's end.
    const left = run('o', { ending: 'cancelled', mergedAt: null, stations: entries(['plan', 0], ['build', 10]), endedAt: at(100), decisions: [asked('o', 4, 'plan', 'plan:2')] });
    // A merged run still observing, its integrate request read without its grant: it waited until it moved on, never zero.
    const raced = run('p', { stations: entries(['integrate', 0], ['observe', 10]), endedAt: null, decisions: [asked('p', 3, 'integrate', 'integrate:2')] });
    // A grant recorded after the run had stopped: the run stood there only until it stopped.
    const late = run('q', { ending: 'cancelled', mergedAt: null, stations: entries(['integrate', 0]), endedAt: at(20), decisions: [asked('q', 5, 'integrate', 'integrate:2'), granted('q', 30, 'integrate', 'integrate:2')] });
    const { flow } = deriveOutcomes([left, raced, late]);
    expect(flow.waitingInStation.plan).toEqual(distribution([ms(6)]));
    expect(flow.waitingInStation.build).toEqual(distribution([0]));
    expect(flow.waitingInStation.integrate).toEqual(distribution([ms(7), ms(15)]));
  });

  it('counts a wait whose request no visit holds as unmeasured', () => {
    const before = run('r', { ending: 'cancelled', mergedAt: null, stations: entries(['intake', 0], ['plan', 10]), endedAt: at(20), decisions: [asked('r', 5, 'plan', 'plan:2')] });
    const { flow } = deriveOutcomes([before]);
    expect(flow.timeInStation).toEqual({ intake: distribution([ms(10)]) });
    expect(flow.unmeasured).toBe(1);
  });

  it('publishes the median and 90th percentile over many runs, by rank', () => {
    const runs = Array.from({ length: 10 }, (_, i) => run(`s${String(i)}`, { stations: entries(['build', 0]), endedAt: at(i + 1), ending: 'cancelled', mergedAt: null }));
    const { flow } = deriveOutcomes(runs);
    expect(flow.timeInStation.build).toEqual({ kind: 'distribution', sample: 10, median: ms(5), p90: ms(9) });
    expect(flow.waitingInStation.build).toEqual({ kind: 'distribution', sample: 10, median: 0, p90: 0 });
  });

  it("ends a merged run's observe where its window closed beside the runs, as R2 counts it closed", () => {
    const merged = run('t', { mergeCommit: 'c0ffee', stations: entries(['integrate', 0], ['observe', 10]), endedAt: null });
    const closed = { runId: null, change: 'c0ffee', recordedAt: at(70), collectedBy: 'runtime', signal: { kind: 'window-closed' } } as unknown as ObservationRecord;
    const { flow } = deriveOutcomes([merged], {}, { observations: [closed] });
    expect(flow.timeInStation.observe).toEqual(distribution([ms(60)]));
    expect(flow.unended).toBe(0);
  });

  it("leaves R2's figures as they were", () => {
    const runs = [
      run('k', { stations: entries(['intake', 0], ['integrate', 10], ['observe', 40]), endedAt: at(100), approvalsSpent: 1, decisions: [asked('k', 12, 'integrate', 'integrate:2'), granted('k', 37, 'integrate', 'integrate:2')] }),
      run('l', { ending: 'unfinished', mergedAt: null, stations: entries(['intake', 0]) }),
    ];
    const { flow: _with, ...withFlow } = deriveOutcomes(runs);
    const { flow: _without, ...withoutFlow } = deriveOutcomes(runs.map((r) => ({ ...r, stations: [], endedAt: null })));
    expect(withFlow).toEqual(withoutFlow);
  });
});

describe('readRunRecords: where the last station ends (D-R116-02, D-R116-03)', () => {
  const runId = 'flow' as RunId;
  async function standing(vault: StubVault, over: Partial<RunState>): Promise<void> {
    const admission = await vault.recordAdmission({ run: { id: runId, requestedLevel: 2, createdAt: '2026-10-01T00:00:00.000Z' }, roles: [], stack: 'vitest@4' } as unknown as AdmissionRecord);
    await vault.commitRunState({
      runId, admission, station: 'build', phase: 'working', tasks: {}, attempts: {}, results: {}, evidenceRefs: [],
      violations: [], approvals: [], reviews: [], usage: [], cancelled: null, halted: null, version: '0',
      stations: [{ station: 'intake', enteredAt: '2026-10-01T00:00:00.000Z' }, { station: 'build', enteredAt: '2026-10-01T00:05:00.000Z' }],
      ...over,
    } as unknown as RunState, '0');
  }
  const parkAt = (taskId: string, decidedAt: string): EnforcementDecision => ({
    runId, taskId: taskId as TaskId, station: 'build', decidedAt, occurrence: decidedAt, collectedBy: 'runtime',
    decision: { cause: 'station-refused', decidedBy: 'line', refusal: { reason: 'parked', task: taskId, cause: 'iterations-exhausted', limit: 3, message: '' } },
  } as unknown as EnforcementDecision);

  it('ends a cancelled or halted run at its record, and a passed run at the spent integrate grant', async () => {
    const cancelled = new StubVault(process.cwd());
    await standing(cancelled, { cancelled: { by: 'p', at: '2026-10-01T01:00:00.000Z' } });
    expect(await readRunRecords(cancelled, runId)).toMatchObject({ ending: 'cancelled', endedAt: '2026-10-01T01:00:00.000Z' });

    const halted = new StubVault(process.cwd());
    await standing(halted, { halted: { at: '2026-10-01T02:00:00.000Z', message: 'x' } });
    expect(await readRunRecords(halted, runId)).toMatchObject({ ending: 'halted', endedAt: '2026-10-01T02:00:00.000Z' });

    const passed = new StubVault(process.cwd());
    await standing(passed, { station: 'integrate', approvals: [{ key: 'integrate:2', approvedBy: 'p', approvedAt: '2026-10-01T00:20:00.000Z', usedAt: '2026-10-01T00:21:00.000Z', draft: null }] as unknown as RunState['approvals'] });
    expect(await readRunRecords(passed, runId)).toMatchObject({ ending: 'passed', endedAt: '2026-10-01T00:21:00.000Z' });
  });

  it('ends a parked run at its last first park, not at a park a resume recorded again', async () => {
    const vault = new StubVault(process.cwd());
    await standing(vault, { tasks: { t1: 'parked', t2: 'parked' } as unknown as RunState['tasks'] });
    await vault.recordDecision(parkAt('t1', '2026-10-01T00:10:00.000Z'));
    await vault.recordDecision(parkAt('t2', '2026-10-01T00:12:00.000Z'));
    await vault.recordDecision(parkAt('t1', '2026-10-02T00:00:00.000Z'));
    expect(await readRunRecords(vault, runId)).toMatchObject({ ending: 'parked', endedAt: '2026-10-01T00:12:00.000Z' });
  });

  it("ends a merged run's observe at the decision recorded with its window's close, first in the order recorded, else at the close itself", async () => {
    const observing = (): Partial<RunState> => ({ station: 'observe', stations: [{ station: 'integrate', enteredAt: '2026-10-01T00:00:00.000Z' }, { station: 'observe', enteredAt: '2026-10-01T00:10:00.000Z' }] as RunState['stations'] });
    const merge = { runId, kind: 'merged', mergedAt: '2026-10-01T00:09:00.000Z', mergeCommit: 'c0ffee', collectedBy: 'runtime' } as unknown as IntegrationMerged;
    const closed = (at: string): EnforcementDecision => ({ runId, taskId: null, station: 'observe', decidedAt: at, occurrence: at, collectedBy: 'runtime', decision: { cause: 'observation-closed', decidedBy: 'observe', observation: 'x', windowMs: 1 } } as unknown as EnforcementDecision);
    const decided = new StubVault(process.cwd());
    await standing(decided, observing());
    await decided.recordIntegration(merge);
    await decided.recordDecision(closed('2026-10-02T00:00:00.000Z'));
    // Recorded again after the clock stepped back: the first recorded is the close.
    await decided.recordDecision(closed('2026-10-01T12:00:00.000Z'));
    expect(await readRunRecords(decided, runId)).toMatchObject({ ending: 'merged', endedAt: '2026-10-02T00:00:00.000Z' });

    const observed = new StubVault(process.cwd());
    await standing(observed, observing());
    await observed.recordIntegration(merge);
    await observed.recordObservation({ runId, change: 'c0ffee', recordedAt: '2026-10-03T00:00:00.000Z', collectedBy: 'runtime', signal: { kind: 'window-closed', at: { at: '2026-10-03T00:00:00.000Z', source: 'runtime' }, windowMs: 1, graceMs: 0, opened: { at: '2026-10-01T00:10:00.000Z', source: 'runtime' }, committedAt: '2026-10-01T00:09:00.000Z', leadTime: null } } as unknown as ObservationRecord);
    expect(await readRunRecords(observed, runId)).toMatchObject({ ending: 'merged', endedAt: '2026-10-03T00:00:00.000Z' });
  });

  it("ends a parked run's visit at its parks in that visit, the last first one in the order recorded, or a later call made there", async () => {
    // A park recorded at another station, or before the last entry, is not this visit's.
    const vault = new StubVault(process.cwd());
    await standing(vault, { tasks: { t1: 'parked' } as unknown as RunState['tasks'] });
    await vault.recordDecision({ ...parkAt('t0', '2026-10-01T00:01:00.000Z'), station: 'intake' });
    await vault.recordDecision(parkAt('t1', '2026-10-01T00:04:00.000Z'));
    await vault.recordDecision(parkAt('t1', '2026-10-01T00:20:00.000Z'));
    await vault.recordDecision(parkAt('t2', '2026-10-01T00:15:00.000Z'));
    expect(await readRunRecords(vault, runId)).toMatchObject({ ending: 'parked', endedAt: '2026-10-01T00:15:00.000Z' });

    // A task beside it whose call ended after the last park: the run stood there until then.
    await vault.recordUsage({ ...usage('flow', 't3', 'build', 1), timing: { startedAt: '2026-10-01T00:10:00.000Z', endedAt: '2026-10-01T00:18:00.000Z' } });
    // One at another station is not this visit's.
    await vault.recordUsage({ ...usage('flow', 't4', 'review', 1), timing: { startedAt: '2026-10-01T00:10:00.000Z', endedAt: '2026-10-01T00:50:00.000Z' } });
    expect(await readRunRecords(vault, runId)).toMatchObject({ ending: 'parked', endedAt: '2026-10-01T00:18:00.000Z' });

    // A park from a visit before the last entry is not this visit's, though the same task parks again in it (gemini-3).
    const again = new StubVault(process.cwd());
    await standing(again, { tasks: { t1: 'parked' } as unknown as RunState['tasks'] });
    await again.recordDecision(parkAt('t1', '2026-10-01T00:02:00.000Z'));
    await again.recordDecision(parkAt('t1', '2026-10-01T00:12:00.000Z'));
    expect(await readRunRecords(again, runId)).toMatchObject({ ending: 'parked', endedAt: '2026-10-01T00:12:00.000Z' });

    // A rejected draft parks with no task, and is a park all the same.
    const drafted = new StubVault(process.cwd());
    await standing(drafted, { drafts: { build: { parked: true, attempts: [], locked: null } } as unknown as RunState['drafts'] });
    await drafted.recordDecision({ ...parkAt('t1', '2026-10-01T00:30:00.000Z'), taskId: null });
    expect(await readRunRecords(drafted, runId)).toMatchObject({ ending: 'parked', endedAt: '2026-10-01T00:30:00.000Z' });
  });

  it('gives a merged run not yet watched at observe, and an unfinished run, no end', async () => {
    const merged = new StubVault(process.cwd());
    await standing(merged, { station: 'integrate' });
    await merged.recordIntegration({ runId, kind: 'merged', mergedAt: '2026-10-01T01:00:00.000Z', collectedBy: 'runtime' } as unknown as IntegrationMerged);
    expect(await readRunRecords(merged, runId)).toMatchObject({ ending: 'merged', endedAt: null });

    const working = new StubVault(process.cwd());
    await standing(working, {});
    expect(await readRunRecords(working, runId)).toMatchObject({ ending: 'unfinished', endedAt: null, stations: [{ station: 'intake' }, { station: 'build' }] });
  });
});

describe('the nightly comparison of the station flow (D-R116-05)', () => {
  const at = (minutes: number): string => new Date(Date.parse('2026-10-01T00:00:00.000Z') + minutes * 60_000).toISOString();
  const settled = run('u', { ending: 'cancelled', mergedAt: null, stations: [{ station: 'build', enteredAt: at(0) }], endedAt: at(10) });
  const figures = flattenFigures(deriveOutcomes([settled]));
  const without = Object.fromEntries(Object.entries(figures).filter(([k]) => !k.startsWith('flow.')));

  it('does not read the flow as drift the night it first appears, and compares every other figure as always', () => {
    expect(Object.keys(figures).some((k) => k.startsWith('flow.'))).toBe(true);
    expect(rateDrifts(without, figures)).toEqual([]);
    const moved = { ...without, 'population.cancelled': '2' };
    expect(rateDrifts(moved, figures)).toEqual([{ rate: 'population.cancelled', snapshot: '2', observed: '1' }]);
  });

  it('compares the flow from the first snapshot that holds it', () => {
    const later = flattenFigures(deriveOutcomes([{ ...settled, endedAt: at(20) }]));
    const drifts = rateDrifts(figures, later).map((d) => d.rate);
    expect(drifts).toContain('flow.timeInStation.build.median');
    // A flow key the prior snapshot lacks, beside others it holds, is drift: only a group wholly absent is new.
    const { 'flow.unmeasured': _dropped, ...partial } = figures;
    expect(rateDrifts(partial, figures)).toEqual([{ rate: 'flow.unmeasured', snapshot: 'absent', observed: '0' }]);
  });
});
