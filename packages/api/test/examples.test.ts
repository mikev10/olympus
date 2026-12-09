/**
 * The shipped examples admit a run (R35, #124, #126), so they cannot rot: the
 * policy, roles, and rubrics under `examples/`, and the run files a user
 * copies into their repository, exactly as shipped. Two runs, the two the
 * README's "First run" names: one with every file supplied, and the smallest,
 * which drafts its spec from an intent. Both at L1, each approving the
 * worst-case cost the first create was refused with.
 */
import { cp, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createApiServer, SCANNERS, type ApiServer } from '../src/index.js';
import { hashedLockfile } from '@olympus-ai/adapters';
import { StrictPolicyEngine, StubDriver, type RoleId } from '@olympus-ai/core';
import { loadPolicyFile } from '../src/policy-file.js';
import { commitFixture } from '@olympus-ai/conformance/git';
import { removeWorkspace, RIG_SCANNER, stubComponents } from './harness.js';

const EXAMPLES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'examples');
const TOKEN = 't'.repeat(40);

let workspace: string;
let server: ApiServer | undefined;
let url: string;

beforeEach(async () => {
  // The user's repository: the run files copied in, as the README says to.
  workspace = await mkdtemp(join(tmpdir(), 'r35-examples-'));
  await cp(join(EXAMPLES, 'run'), workspace, { recursive: true });
  // A JavaScript repository, as most the README addresses are: its stack is scanned for static analysis (#145).
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'user-repo', private: true }));
  await writeFile(join(workspace, 'package-lock.json'), hashedLockfile('user-repo', []));
  server = createApiServer({
    // The host's own scanners, so the manifest's pinned secret-scan image is the one checked; stub drivers in the
    // drafting seats, since the host seats real ones and this proves the files, not the models.
    components: stubComponents(workspace, { scanners: SCANNERS, drafting: { specDrafter: new StubDriver(), specCritic: new StubDriver(), testDrafter: new StubDriver(), testCritic: new StubDriver(), planner: new StubDriver(), planCritic: new StubDriver() } }), token: TOKEN, principal: 'local',
    policyFile: join(EXAMPLES, 'policy.yaml'), rolesDirectory: join(EXAMPLES, 'roles'), rubricsDirectory: join(EXAMPLES, 'rubrics'), readiness: RIG_SCANNER,
  });
  url = await server.listen(0, '127.0.0.1');
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await removeWorkspace(workspace);
});

async function create(body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${url}/runs`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** Creates once without approval, reads the worst case it was refused with, and creates again approving exactly that. */
async function admit(body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  const refused = await create({ ...body, approvedCostUsd: null });
  expect(refused.status, JSON.stringify(refused.body)).toBe(422);
  const refusal = refused.body.refusal as { reason?: string; worstCase?: { usd?: number } };
  expect(refusal.reason).toBe('cost-unapproved');
  return create({ ...body, approvedCostUsd: refusal.worstCase?.usd });
}

describe('the shipped examples', () => {
  test('admit an L1 run with every file supplied', async () => {
    const created = await admit({
      workspace, baseCommit: commitFixture(workspace), requestedLevel: 1,
      artifacts: { spec: ['spec.md'], acceptanceTests: ['acceptance.md'], verificationManifest: 'verify.json', taskGraph: 'graph.json', specParts: { security: 'security.json' } },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
  });

  test('admit the smallest L1 run: the spec drafted from an intent', async () => {
    const created = await admit({
      workspace, baseCommit: commitFixture(workspace), requestedLevel: 1, intent: 'Add hello.txt at the repository root, containing exactly the line hello.',
      artifacts: { spec: 'draft', acceptanceTests: ['acceptance.md'], verificationManifest: 'verify.json', taskGraph: 'graph.json' },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
  });

  test('the refused create names, for every task of the worst case, the model its first call runs on (R42, #144)', async () => {
    const refused = await create({
      workspace, baseCommit: commitFixture(workspace), requestedLevel: 1, intent: 'Add hello.txt at the repository root, containing exactly the line hello.', approvedCostUsd: null,
      artifacts: { spec: 'draft', acceptanceTests: ['acceptance.md'], verificationManifest: 'verify.json', taskGraph: 'graph.json' },
    });
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    const { worstCase } = refused.body.refusal as { worstCase: { usd: number; tasks: Array<{ station: string; usd: number; startingModel: string | null }> } };
    const model = new StubDriver().resolveModel('standard');
    expect(worstCase.tasks.map((t) => t.station)).toEqual(expect.arrayContaining(['spec', 'build', 'review']));
    for (const task of worstCase.tasks) expect(task.startingModel, task.station).toBe(`${model.provider}/${model.family}/${model.model}`);
    // The figure is the bound's own: naming a model changes no amount.
    expect(worstCase.tasks.reduce((sum, t) => sum + t.usd, 0)).toBeCloseTo(worstCase.usd, 6);
  });

  // R90 (#256): the example grants planning, so the flag the README names is admitted with no hand edit.
  test('admit an L1 run that drafts its task graph, at a worst case the planner and its critic raise over a supplied graph', async () => {
    const body = { workspace, baseCommit: commitFixture(workspace), requestedLevel: 1, approvedCostUsd: null };
    const files = { spec: ['spec.md'], acceptanceTests: ['acceptance.md'], verificationManifest: 'verify.json', specParts: { security: 'security.json' } };
    const supplied = await create({ ...body, artifacts: { ...files, taskGraph: 'graph.json' } });
    const drafted = await create({ ...body, artifacts: { ...files, taskGraph: 'draft' } });
    const usd = (answer: { body: Record<string, unknown> }): number => (answer.body.refusal as { worstCase: { usd: number } }).worstCase.usd;
    // One build task either way: the planner's 1 and its critic's 0.5, each over the attempts `plan` allows, and nothing else.
    expect(usd(drafted)).toBeGreaterThan(usd(supplied));
    const created = await admit({ ...body, artifacts: { ...files, taskGraph: 'draft' } });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
  });

  test('bound a drafted graph at one build task under the builder, and seat the planner and its critic at plan alone with no egress', async () => {
    const loaded = await loadPolicyFile(join(EXAMPLES, 'policy.yaml'));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    expect(loaded.policy.planning).toEqual({ maxBuildTasks: 1, roles: ['builder'] });
    for (const role of ['planner', 'plan-critic']) {
      const scope = new Map(Object.entries(loaded.policy.roles)).get(role);
      expect(scope?.stations, role).toEqual(['plan']);
      expect(scope?.network.egress, role).toBe('none');
    }
  });

  // The stub graph refuses every run above L1 for its own components, so an L2 create here would be refused
  // whatever the policy said (review: codex-7, gemini-3). The policy's cap is checked where it is enforced.
  test('cap every seated role at L1, refusing L2 for the policy\'s own cap', async () => {
    const loaded = await loadPolicyFile(join(EXAMPLES, 'policy.yaml'));
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const engine = new StrictPolicyEngine();
    const seats = [['build', 'builder'], ['review', 'reviewer'], ['spec', 'spec-drafter'], ['spec', 'spec-critic'], ['test-design', 'test-drafter'], ['test-design', 'test-critic'], ['plan', 'planner'], ['plan', 'plan-critic']] as const;
    for (const [station, role] of seats) {
      expect(engine.resolveAutonomy(1, station, role as RoleId, loaded.policy), `${role} at ${station}, L1`).toEqual({ ok: true, level: 1 });
      expect(engine.resolveAutonomy(2, station, role as RoleId, loaded.policy), `${role} at ${station}, L2`).toMatchObject({ ok: false, reason: 'exceeds-cap' });
    }
  });
});
