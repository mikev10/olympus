/**
 * R44b above L2: where the line places the check names reported on the base
 * commit in a run admitted above L2, and that it narrows the run first
 * (A-R44-02, D-A-RI-04).
 *
 * No run above L2 can be admitted in M2, and none above L1 resumed on
 * components the graph builder cannot attest (D-I1a-06). So, as R24's test
 * beside this one does, this drives the real line, `runLine`, over exactly
 * the context `resumeRun` builds for a real admitted run that drafts its
 * tests and its observation plan, with the admitted level read as L3.
 *
 * It is in the paid suite because that is the package's one reported suite;
 * it calls no model.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { invariantTest } from '@olympus-ai/conformance/vitest';
import { StubDriver, type CapabilityScope, type ModelFamily, type ModelIdentity, type NarrowedScope, type Policy, type RoleId, type RunId, type TaskRequest, type TaskResult } from '@olympus-ai/core';
import type { AdmissionRecord, EnforcementDecision, Vault } from '@olympus-ai/vault';
import { afterEach, expect } from 'vitest';
import { admitRun, DEFAULT_RUBRICS_DIRECTORY, loadLine, worstCaseCost, type CheckReader, type CheckRun } from '../../src/index.js';
import { parseGraph } from '../../src/index.js';
import { runLine, type LineContext } from '../../src/line.js';
import { approvals, ARTIFACTS, BUILDER, makeWorkspace, policy, removeWorkspace, REVIEWER, roleScope, runRequest, stubComponents } from '../harness.js';
import { DelegatingDriver } from '../wrappers.js';

const NARROW: NarrowedScope = { tools: ['Read'], network: { egress: 'none' }, autonomyCeiling: 1 };
const TEST_DRAFTER = 'test-drafter' as RoleId;
const TEST_CRITIC = 'test-critic' as RoleId;
/** A name no file of the fixture, no role and no runtime text holds, so finding it in a request is finding the reported check. */
const REPORTED = 'r44b-reported-check-name';
const LINE = JSON.stringify({ app: 'github-actions', name: REPORTED });

const OTHER: ModelIdentity = { provider: 'stub', family: 'drafter-family' as ModelFamily, model: 'drafter-family-model', version: '0' };

const made: string[] = [];
afterEach(async () => {
  for (const w of made.splice(0)) await removeWorkspace(w);
});

/** A driver recording each request, and whether the run was already narrowed when it was called. */
class Observed extends DelegatingDriver {
  readonly requests: TaskRequest[] = [];
  readonly narrowedAtCall: boolean[] = [];
  vault: Vault | null = null;
  runId: RunId | null = null;
  override async runTask(req: TaskRequest): Promise<TaskResult> {
    this.requests.push(req);
    if (this.vault !== null && this.runId !== null) this.narrowedAtCall.push((await this.vault.readRunState(this.runId)).narrowed !== null);
    // Of another family than the builder's, which L3 requires of a test drafter (R9, R19).
    return { ...(await super.runTask(req)), model: OTHER };
  }
  override resolveModel(): ModelIdentity {
    return OTHER;
  }
}

/** Every seated role at ceiling 3 and narrowed to `NARROW`, the test critic too unless `criticNarrowed` is false; the policy observes, so the plan is drafted with the tests. */
function draftingPolicy(criticNarrowed: boolean): Policy {
  const scope = (s: CapabilityScope, stations: CapabilityScope['stations'], narrowed: NarrowedScope | null): CapabilityScope => ({ ...s, stations, autonomyCeiling: 3, narrowed });
  const cells = Object.fromEntries(['intake', 'spec', 'test-design', 'plan', 'build', 'verify', 'review'].flatMap((s) => [2, 3].map((l) => [`${s}:${String(l)}`, 'auto' as const])));
  const base = policy();
  const builder = roleScope('builder');
  return policy({
    ...approvals(cells),
    globalCap: 3,
    roles: {
      [BUILDER]: scope(builder, builder.stations, NARROW),
      [REVIEWER]: scope(roleScope('reviewer'), ['review'], NARROW),
      [TEST_DRAFTER]: scope(builder, ['test-design'], NARROW),
      [TEST_CRITIC]: scope(builder, ['test-design'], criticNarrowed ? NARROW : null),
    },
    draftedChecks: { timeoutMs: 10_000, propertyRuns: 25 },
    triggers: { ...base.triggers, maxAutonomy: { human: 3 }, observe: { windowMs: 1_000_000 } },
  });
}

async function readJson<T>(vault: Vault, ref: Parameters<Vault['read']>[0]): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await vault.read(ref))) as T;
}

async function narrowings(vault: Vault, runId: RunId): Promise<EnforcementDecision[]> {
  const all = await Promise.all((await vault.readDecisions(runId)).map((ref) => readJson<EnforcementDecision>(vault, ref)));
  return all.filter((d) => d.decision.cause === 'capability-narrowed');
}

/** A real admission at L1 of the hello fixture with its tests and plan drafted, driven by the real line from the context a resume builds, its level read as `level`. */
async function drivenAt(prefix: string, level: 2 | 3, criticNarrowed = true) {
  const workspace = await makeWorkspace(prefix);
  made.push(workspace);
  await writeFile(join(workspace, 'run-requirements.json'), JSON.stringify({ testCommand: ['node', 'checks/hello.check.cjs'], framework: 'node', testDirectory: 'checks', publicInterface: 'the file hello.txt at the repository root' }));
  const drafter = new Observed(new StubDriver());
  const idle = new StubDriver();
  const asked: string[] = [];
  const checks: CheckReader = {
    checkRuns: (commit) => {
      asked.push(commit);
      const run: CheckRun = { id: '1', app: 'github-actions', name: REPORTED, headSha: commit, status: 'completed', conclusion: 'success', completedAt: '2026-01-01T00:00:00Z' };
      return Promise.resolve([run]);
    },
  };
  const components = stubComponents(workspace, { checks, drafting: { specDrafter: idle, specCritic: idle, testDrafter: drafter, testCritic: idle, planner: idle, planCritic: idle } });
  const runId = `${prefix}run` as RunId;
  const pol = draftingPolicy(criticNarrowed);
  const artifacts = { ...ARTIFACTS, acceptanceTests: 'draft' as const, observationPlan: 'draft' as const, specParts: { security: 'security.json', runRequirements: 'run-requirements.json' } };
  const request = runRequest(runId, workspace, components, { policy: pol, artifacts, rubrics: DEFAULT_RUBRICS_DIRECTORY, intent: null });
  const parsed = parseGraph(JSON.parse(await readFile(join(workspace, 'graph.json'), 'utf8')), { runId, baseCommit: request.baseCommit, workspace, reviewSeats: 1 });
  if (!parsed.ok) throw new Error('R44b: the fixture graph did not parse');
  const admitted = await admitRun({ ...request, approvedCostUsd: worstCaseCost(parsed.graph, pol, ['test-design']).usd });
  if (!admitted.ok) throw new Error(`R44b: the L1 admission was refused as ${admitted.reason}: ${JSON.stringify(admitted)}`);
  const { vault } = components;
  drafter.vault = vault;
  drafter.runId = runId;
  const state = await vault.readRunState(runId);
  const record = await readJson<AdmissionRecord>(vault, state.admission);
  const loaded = await loadLine(vault, components.workspaces, record, record.policy, state);
  // As `resumeRun` assembles it, with the admitted level read as `level`.
  const ctx: LineContext = {
    run: { ...record.run, requestedLevel: level },
    policy: record.policy,
    roles: record.roles,
    repoInstructions: record.repoInstructions ?? [],
    artifacts: loaded.artifacts,
    graph: loaded.graph,
    checks: loaded.checks,
    securityPart: loaded.securityPart,
    requirements: loaded.requirements,
    drafting: loaded.drafting,
    components,
    baseTreeSha256: record.baseTreeSha256,
    state,
  };
  const outcome = await runLine(ctx).catch((error: unknown) => error);
  return { drafter, vault, runId, outcome, asked, baseCommit: record.run.baseCommit };
}

invariantTest(
  'I7.above-l2-reported-checks-narrow-the-run-and-ride-the-suffix',
  "a run above L2 that drafts its observation plan is narrowed through narrowRun with source reported-checks, the narrowing recorded and committed before the test drafter is called with the names, which ride its variable suffix and never its stable prefix; at L2 the same step places them in the suffix with no narrowing; above L2 with a seated role that declares no narrowed scope the run stops and no request carries a name",
  async () => {
    const above = await drivenAt('r44b-above-', 3);
    const found = await narrowings(above.vault, above.runId);
    expect(found).toHaveLength(1);
    expect(found[0]?.decision).toMatchObject({ cause: 'capability-narrowed', decidedBy: 'line', narrowing: { kind: 'input', source: 'reported-checks' } });
    expect(above.drafter.requests.length).toBeGreaterThan(0);
    expect(above.drafter.narrowedAtCall.every(Boolean)).toBe(true);
    for (const req of above.drafter.requests) {
      expect(req.variableSuffix).toContain('[reported-checks]');
      expect(req.variableSuffix).toContain(LINE);
      expect(req.stablePrefix).not.toContain(REPORTED);
      expect(req.role.instructions).not.toContain(REPORTED);
      // The grant the drafter is called with is the narrowed one, not only a record that says so (codex-4).
      expect(req.tools).toStrictEqual(['Read']);
    }
    expect(above.asked.every((commit) => commit === above.baseCommit)).toBe(true);

    const atL2 = await drivenAt('r44b-at-l2-', 2);
    expect(await narrowings(atL2.vault, atL2.runId)).toHaveLength(0);
    expect(atL2.drafter.requests.length).toBeGreaterThan(0);
    for (const req of atL2.drafter.requests) {
      expect(req.variableSuffix).toContain(LINE);
      expect(req.stablePrefix).not.toContain(REPORTED);
      // At L2 nothing was narrowed: the role's own grant.
      expect(req.tools).toStrictEqual(['Read', 'Write']);
    }

    const stuck = await drivenAt('r44b-above-unnarrowed-', 3, false);
    expect(stuck.outcome).toBeInstanceOf(Error);
    // This refusal and no other error (codex-4, gemini-4).
    expect(String(stuck.outcome)).toMatch(/input from 'reported-checks' would narrow the run.*role 'test-critic' declares no narrowed scope/u);
    expect(await narrowings(stuck.vault, stuck.runId)).toHaveLength(0);
    expect((await stuck.vault.readRunState(stuck.runId)).narrowed).toBeNull();
    expect(stuck.drafter.requests.some((r) => `${r.stablePrefix}${r.variableSuffix}`.includes(REPORTED))).toBe(false);
  },
);
