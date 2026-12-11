/**
 * Admission: every refusal that happens before a run's first state, and the
 * regression tests from the external review of S1
 * (docs/reviews/2026-09-09-S1-walking-skeleton-adversarial-triage.md), carried
 * over to a manifest and a graph read from the workspace. Every refusal is read
 * by field: a path and a code for a request problem, a payload for a transition.
 * And every one leaves nothing behind: no admission, no state, no lock.
 */
import { cp, link, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashedLockfile } from '@olympus-ai/adapters';
import type { RunId, TaskId } from '@olympus-ai/core';
import type { EvidenceBundle, Vault } from '@olympus-ai/vault';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { admitRun, ARTIFACTS_MAX_BYTES, ARTIFACTS_MAX_COUNT, startRun, type ComponentGraph, type RequestProblemCode, type RunOutcome } from '../src/index.js';
import { WORKSPACE_FILE_MAX_BYTES } from '../src/workspace-file.js';
import {
  ARTIFACTS,
  BUILDER,
  ChosenDriver,
  HELLO_CHECK,
  makeWorkspace,
  policy,
  policyDocument,
  removeWorkspace,
  roleScope,
  runRequest,
  stubComponents,
  writeChecks,
  writeGraph,
} from './harness.js';

const runId = 'run-admission' as RunId;
const ok = { ...HELLO_CHECK, id: 'x' };
const bad = { ...ok, command: ['node', '-e', 'process.exit(3)'] };

let workspace: string;
let components: ComponentGraph;

beforeEach(async () => {
  workspace = await makeWorkspace('p4-admission-');
  components = stubComponents(workspace);
});

afterEach(async () => {
  await removeWorkspace(workspace);
});

async function expectNothingWritten(vault: Vault): Promise<void> {
  await expect(vault.readRunState(runId)).rejects.toThrow();
  await expect(vault.verifyLocks(runId)).rejects.toThrow();
}

/** The refusal that happens before anything is admitted, naming the field and the code. */
async function expectInvalid(outcome: RunOutcome, path: string, code: RequestProblemCode): Promise<void> {
  expect(outcome).toMatchObject({ ok: false, reason: 'invalid-request' });
  if (outcome.ok || outcome.reason !== 'invalid-request') return;
  expect(outcome.problems).toContainEqual(expect.objectContaining({ path, code }));
  for (const problem of outcome.problems) expect(problem.message).not.toBe('');
  await expectNothingWritten(components.vault);
}

const start = (overrides: Parameters<typeof runRequest>[3] = {}): Promise<RunOutcome> => startRun(runRequest(runId, workspace, components, overrides));

describe('S1 finding 1: duplicate check ids', () => {
  test('a manifest with a duplicated id is refused before anything runs', async () => {
    await writeChecks(workspace, [ok, bad]);
    await expectInvalid(await start(), 'manifest.checks[1].id', 'duplicate');
  });

  test('results keep their position: a second required check that fails is not masked by a first that passes', async () => {
    await writeChecks(workspace, [ok, { ...bad, id: 'y' }]);
    const outcome = await start();
    if (outcome.ok || outcome.reason !== 'refused' || outcome.state === null) throw new Error('expected the task to park');
    const [ref] = outcome.state.evidenceRefs;
    if (ref === undefined) throw new Error('no evidence');
    const bundle = JSON.parse(new TextDecoder().decode(await components.vault.read(ref))) as EvidenceBundle;
    expect(bundle.checks.map((c) => [c.checkId, c.exitCode])).toEqual([
      ['x', 0],
      ['y', 3],
      ['hello-written', 0],
      ['secret-scan', 0],
    ]);
    expect(outcome.state.tasks['hello' as TaskId]).toBe('parked');
  });
});

describe('S1 finding 3: the verification manifest', () => {
  test('3a: a manifest with no checks, or only optional ones, is refused', async () => {
    await writeChecks(workspace, [], { asWritten: true });
    await expectInvalid(await start(), 'manifest.checks', 'missing');
    await writeChecks(workspace, [{ ...ok, required: false }], { asWritten: true });
    await expectInvalid(await start(), 'manifest.checks', 'none-required');
  });

  test('3c: a check whose required flag is not a boolean, or with an empty command, id, or bad suite count, is refused', async () => {
    await writeChecks(workspace, [{ ...bad, required: 'yes' }]);
    await expectInvalid(await start(), 'manifest.checks[0].required', 'not-boolean');
    await writeChecks(workspace, [{ ...ok, command: [] }]);
    await expectInvalid(await start(), 'manifest.checks[0].command', 'empty');
    await writeChecks(workspace, [{ ...ok, command: ['  '] }]);
    await expectInvalid(await start(), 'manifest.checks[0].command[0]', 'empty');
    await writeChecks(workspace, [{ ...ok, command: 'node -e process.exit(0)' }]);
    await expectInvalid(await start(), 'manifest.checks[0].command', 'not-argv');
    await writeChecks(workspace, [{ ...ok, command: ['node', 7] }]);
    await expectInvalid(await start(), 'manifest.checks[0].command[1]', 'not-argv');
    await writeChecks(workspace, [{ ...ok, id: '' }]);
    await expectInvalid(await start(), 'manifest.checks[0].id', 'empty');
    await writeChecks(workspace, [{ ...ok, expectedSuiteCount: -1 }]);
    await expectInvalid(await start(), 'manifest.checks[0].expectedSuiteCount', 'not-integer');
    // codex-7: the timeout becomes the check's sandbox wall clock, so it must be one.
    for (const timeoutMs of [0, 1.5, -1, '10000', undefined]) {
      await writeChecks(workspace, [{ ...ok, timeoutMs }]);
      await expectInvalid(await start(), 'manifest.checks[0].timeoutMs', 'not-integer');
    }
  });

  test('a check of no known kind is refused', async () => {
    await writeChecks(workspace, [{ ...ok, kind: 'smoke' }]);
    await expectInvalid(await start(), 'manifest.checks[0].kind', 'not-a-kind');
  });

  test('R17 codex-2, gemini-1: a check naming a rule it denies is required and declares what the base does', async () => {
    const denies = { id: 'd', kind: 'behavioral', onBase: 'passes', deniesRule: 'owner-only', command: ['node', '-e', 'process.exit(0)'], required: true, timeoutMs: 10_000 };
    await writeChecks(workspace, [ok, { ...denies, required: false }]);
    await expectInvalid(await start(), 'manifest.checks[1].required', 'not-required');
    await writeChecks(workspace, [ok, { ...denies, onBase: undefined }]);
    await expectInvalid(await start(), 'manifest.checks[1].onBase', 'undeclared');
  });

  test('D-R15-04: a suite check pins no command, an acceptance check names its tests, and no other check names any', async () => {
    const acceptance = { id: 'a', kind: 'acceptance', onBase: 'fails', tests: ['a.test.ts'], required: true, timeoutMs: 10_000 };
    await writeChecks(workspace, [{ id: 'u', kind: 'unit', command: ['vitest', 'run'], required: true, timeoutMs: 10_000 }]);
    await expectInvalid(await start(), 'manifest.checks[0].command', 'not-applicable');
    await writeChecks(workspace, [{ ...acceptance, command: ['node', '-e', 'process.exit(1)'] }]);
    await expectInvalid(await start(), 'manifest.checks[0].command', 'not-applicable');
    await writeChecks(workspace, [{ ...acceptance, tests: undefined }]);
    await expectInvalid(await start(), 'manifest.checks[0].tests', 'missing');
    await writeChecks(workspace, [{ ...acceptance, expectedSuiteCount: 1 }]);
    await expectInvalid(await start(), 'manifest.checks[0].expectedSuiteCount', 'not-applicable');
    await writeChecks(workspace, [{ ...ok, tests: ['a.test.ts'] }]);
    await expectInvalid(await start(), 'manifest.checks[0].tests', 'not-applicable');
    const named: Array<[unknown, string, RequestProblemCode]> = [
      ['a.test.ts:12', 'manifest.checks[0].tests[0]', 'not-runnable'],
      ['src\\a.test.ts', 'manifest.checks[0].tests[0]', 'not-runnable'],
      ['../a.test.ts', 'manifest.checks[0].tests[0]', 'escapes'],
      ['/a.test.ts', 'manifest.checks[0].tests[0]', 'absolute'],
      ['', 'manifest.checks[0].tests[0]', 'empty'],
    ];
    for (const [test, path, code] of named) {
      await writeChecks(workspace, [{ ...acceptance, tests: [test] }]);
      await expectInvalid(await start(), path, code);
    }
    await writeChecks(workspace, [{ ...acceptance, tests: ['a.test.ts', 'a.test.ts'] }]);
    await expectInvalid(await start(), 'manifest.checks[0].tests[1]', 'duplicate');
  });

  test('D-R15-04: an acceptance check whose tests the base framework would not run exactly is refused, and nothing is kept', async () => {
    await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'r15', devDependencies: { vitest: '4.1.11' } }));
    await mkdir(join(workspace, 'node_modules', 'vitest'), { recursive: true });
    await writeFile(join(workspace, 'node_modules', 'vitest', 'vitest.mjs'), 'process.exit(1)\n');
    await writeFile(join(workspace, 'package-lock.json'), hashedLockfile('r15', ['node_modules/vitest']));
    const granted = { policy: policy({ installRegistries: ['registry.npmjs.org'] }) };
    await mkdir(join(workspace, 'sub'), { recursive: true });
    await writeFile(join(workspace, 'a.test.ts'), '');
    await writeFile(join(workspace, 'sub', 'a.test.ts'), '');
    const acceptance = { id: 'a', kind: 'acceptance', onBase: 'fails', required: true, timeoutMs: 10_000 };
    // Not admitted as an acceptance test: nothing locks it.
    await writeChecks(workspace, [{ ...acceptance, tests: ['sub/a.test.ts'] }]);
    await expectInvalid(await start(granted), 'manifest.checks[0].tests[0]', 'unbound');
    // Admitted, but `a.test.ts` is a filter to vitest that selects sub/a.test.ts as well.
    await writeChecks(workspace, [{ ...acceptance, tests: ['a.test.ts'] }]);
    await expectInvalid(await start({ ...granted, artifacts: { ...ARTIFACTS, acceptanceTests: [...ARTIFACTS.acceptanceTests, 'a.test.ts'] } }), 'manifest.checks[0].tests', 'unbound');
  });

  test('a manifest or a graph that is not JSON is refused', async () => {
    await writeFile(join(workspace, 'verify.json'), '{ checks: [');
    await expectInvalid(await start(), 'artifacts.verificationManifest', 'not-json');
  });
});

describe('S1 finding 7: artifact paths', () => {
  test('an absolute path is refused before anything is read, not thrown after the lock', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'p4-outside-'));
    try {
      await writeFile(join(outside, 'other.md'), 'elsewhere');
      await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: [join(outside, 'other.md')] } }), 'artifacts.spec[0]', 'absolute');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test('a path with a .. segment, an empty list, an empty path, or a path listed twice is refused', async () => {
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['a/../../spec.md'] } }), 'artifacts.spec[0]', 'escapes');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, acceptanceTests: [] } }), 'artifacts.acceptanceTests', 'missing');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, taskGraph: '' } }), 'artifacts.taskGraph', 'empty');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, acceptanceTests: ['spec.md'] } }), 'artifacts.acceptanceTests[0]', 'duplicate');
  });

  test('an artifact that is not in the workspace is refused', async () => {
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['absent.md'] } }), 'artifacts.spec[0]', 'unreadable');
  });

  // R97 (#369): the path is held inside the workspace as the file system resolves it, not as it is spelled.
  test('a drive-relative path is refused as absolute', async () => {
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['C:spec.md'] } }), 'artifacts.spec[0]', 'absolute');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, verificationManifest: 'd:verify.json' } }), 'artifacts.verificationManifest', 'absolute');
  });

  test('an artifact that is a link out of the workspace, or lies under one, is refused, whichever artifact it is', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'r97-outside-'));
    try {
      for (const name of ['spec.md', 'acceptance.md', 'verify.json', 'graph.json', 'security.json']) await cp(join(workspace, name), join(outside, name));
      await symlink(outside, join(workspace, 'linked'), 'junction');
      await symlink(join(outside, 'spec.md'), join(workspace, 'linked.md'), 'file');
      await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['linked.md'] } }), 'artifacts.spec[0]', 'escapes');
      await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['linked/spec.md'] } }), 'artifacts.spec[0]', 'escapes');
      await expectInvalid(await start({ artifacts: { ...ARTIFACTS, acceptanceTests: ['linked/acceptance.md'] } }), 'artifacts.acceptanceTests[0]', 'escapes');
      await expectInvalid(await start({ artifacts: { ...ARTIFACTS, verificationManifest: 'linked/verify.json' } }), 'artifacts.verificationManifest', 'escapes');
      await expectInvalid(await start({ artifacts: { ...ARTIFACTS, taskGraph: 'linked/graph.json' } }), 'artifacts.taskGraph', 'escapes');
      await expectInvalid(await start({ artifacts: { ...ARTIFACTS, specParts: { security: 'linked/security.json' } } }), 'artifacts.specParts.security', 'escapes');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test('a directory in an artifact\'s place, and a file over the size, are refused', async () => {
    await mkdir(join(workspace, 'folder'));
    await writeFile(join(workspace, 'huge.md'), new Uint8Array(WORKSPACE_FILE_MAX_BYTES + 1));
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['folder'] } }), 'artifacts.spec[0]', 'unreadable');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, acceptanceTests: ['huge.md'] } }), 'artifacts.acceptanceTests[0]', 'unreadable');
  });
});

describe('R103: a request is bounded as a whole', () => {
  // Read from the fixture, so a file added there moves these with it (review, gemini-6).
  const fixture: readonly string[] = [...ARTIFACTS.spec, ...ARTIFACTS.acceptanceTests, ARTIFACTS.verificationManifest, ARTIFACTS.taskGraph, ...Object.values(ARTIFACTS.specParts)];
  /** Admits, and runs nothing: what a control shows is only that admission did not refuse. */
  const admit = (overrides: Parameters<typeof runRequest>[3] = {}): ReturnType<typeof admitRun> => admitRun(runRequest(runId, workspace, components, overrides));

  /** `count` small spec files, each present. */
  async function specs(count: number): Promise<string[]> {
    await mkdir(join(workspace, 'specs'), { recursive: true });
    const names = Array.from({ length: count }, (_, i) => `specs/${String(i)}.md`);
    for (const name of names) await writeFile(join(workspace, name), name);
    return names;
  }

  /** Spec files that bring the fixture's artifacts to `total` bytes, none over the size of one file. */
  async function bytesTo(total: number): Promise<string[]> {
    let left = total;
    for (const name of fixture) left -= (await stat(join(workspace, name))).size;
    await mkdir(join(workspace, 'large'), { recursive: true });
    const names: string[] = [];
    while (left > 0) {
      const size = Math.min(left, WORKSPACE_FILE_MAX_BYTES);
      const name = `large/${String(names.length)}.md`;
      await writeFile(join(workspace, name), new Uint8Array(size).fill(0x61 + names.length));
      names.push(name);
      left -= size;
    }
    return names;
  }

  test('one artifact over the most a request may name is refused, naming the bound, and the most is not', { timeout: 60_000 }, async () => {
    const over = await specs(ARTIFACTS_MAX_COUNT + 1 - fixture.length);
    const outcome = await start({ artifacts: { ...ARTIFACTS, spec: ['spec.md', ...over] } });
    await expectInvalid(outcome, 'artifacts', 'too-many');
    // Answered once, not once a name.
    if (!outcome.ok && outcome.reason === 'invalid-request') {
      expect(outcome.problems).toHaveLength(1);
      expect(outcome.problems[0]?.message).toContain(String(ARTIFACTS_MAX_COUNT));
    }
    await expect(admit({ artifacts: { ...ARTIFACTS, spec: ['spec.md', ...over.slice(1)] } })).resolves.toMatchObject({ ok: true });
  });

  test('a list of names nobody could read is refused by its count, not read', async () => {
    const outcome = await start({ artifacts: { ...ARTIFACTS, acceptanceTests: Array.from({ length: 5000 }, (_, i) => `absent-${String(i)}.md`) } });
    await expectInvalid(outcome, 'artifacts', 'too-many');
    if (!outcome.ok && outcome.reason === 'invalid-request') expect(outcome.problems).toHaveLength(1);
  });

  test('artifacts one byte over the most a request may hold together are refused, naming the bound, and the most is not', { timeout: 60_000 }, async () => {
    const over = await bytesTo(ARTIFACTS_MAX_BYTES + 1);
    const outcome = await start({ artifacts: { ...ARTIFACTS, spec: ['spec.md', ...over] } });
    await expectInvalid(outcome, 'artifacts', 'too-large');
    if (!outcome.ok && outcome.reason === 'invalid-request') expect(outcome.problems[0]?.message).toContain(String(ARTIFACTS_MAX_BYTES));
    await rm(join(workspace, 'large'), { recursive: true });
    const at = await bytesTo(ARTIFACTS_MAX_BYTES);
    await expect(admit({ artifacts: { ...ARTIFACTS, spec: ['spec.md', ...at] } })).resolves.toMatchObject({ ok: true });
  });

  test('one file under two names is refused at the second, however the two are spelled or linked', async () => {
    await mkdir(join(workspace, 'real'));
    await writeFile(join(workspace, 'real', 'part.md'), 'part');
    await symlink(join(workspace, 'real'), join(workspace, 'linked'), 'junction');
    await symlink(join(workspace, 'spec.md'), join(workspace, 'alias.md'), 'file');
    await link(join(workspace, 'spec.md'), join(workspace, 'hard.md'));
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['spec.md', './spec.md'] } }), 'artifacts.spec[1]', 'duplicate');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, acceptanceTests: ['acceptance.md', './spec.md'] } }), 'artifacts.acceptanceTests[1]', 'duplicate');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['spec.md', 'alias.md'] } }), 'artifacts.spec[1]', 'duplicate');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['real/part.md', 'linked/part.md'] } }), 'artifacts.spec[1]', 'duplicate');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['spec.md', 'hard.md'] } }), 'artifacts.spec[1]', 'duplicate');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, specParts: { security: './acceptance.md' } } }), 'artifacts.specParts.security', 'duplicate');
  });

  // Review fix, codex-3 and gemini-1: only the task graph and the observation plan are drafted; elsewhere 'draft' names a file.
  test("a file named 'draft' where nothing is drafted is read as a file, not skipped", async () => {
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, verificationManifest: 'draft' } }), 'artifacts.verificationManifest', 'unreadable');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, acceptanceManifest: 'draft' } }), 'artifacts.acceptanceManifest', 'unreadable');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, specParts: { security: 'draft' } } }), 'artifacts.specParts.security', 'unreadable');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, specParts: { ...ARTIFACTS.specParts, runRequirements: 'draft' } } }), 'artifacts.specParts.runRequirements', 'unreadable');
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, specParts: { ...ARTIFACTS.specParts, questions: 'draft' } } }), 'artifacts.specParts.questions', 'unreadable');
  });

  // Review fix, gemini-5: what is read is what was validated and counted, the request's own fields, as JSON can only give.
  test('a spec part the request does not hold as its own field is neither read nor counted', async () => {
    const inherited = Object.assign(Object.create({ questions: 'absent.md' }) as Record<string, string>, { security: 'security.json' });
    const outcome = await start({ artifacts: { ...ARTIFACTS, specParts: inherited } });
    if (!outcome.ok && outcome.reason === 'invalid-request') expect(outcome.problems.map((p) => p.path)).not.toContain('artifacts.specParts.questions');
  });

  // Review fix, codex-4: a hole in a list is a name that is not a path, counted like any other, never skipped.
  test('a list with a hole in it is refused at the hole', async () => {
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: new Array<string>(1) } }), 'artifacts.spec[0]', 'empty');
    const holed = ['acceptance.md'];
    holed[2] = 'spec.md';
    await expectInvalid(await start({ artifacts: { ...ARTIFACTS, spec: ['other.md'], acceptanceTests: holed } }), 'artifacts.acceptanceTests[1]', 'empty');
  });

  test('two files with the same bytes are two files', async () => {
    await writeFile(join(workspace, 'copy.md'), await readFile(join(workspace, 'spec.md')));
    await expect(admit({ artifacts: { ...ARTIFACTS, spec: ['spec.md', 'copy.md'] } })).resolves.toMatchObject({ ok: true });
  });
});

describe('the task graph', () => {
  const build = { id: 'b', station: 'build', role: 'builder', dependsOn: [], dependencySet: ['**'] };
  const review = { id: 'r', station: 'review', role: 'reviewer', dependsOn: ['b'], dependencySet: ['**'] };

  test('a build task no review task covers is refused: its work would reach integrate unreviewed', async () => {
    await writeGraph(workspace, [build]);
    await expectInvalid(await start(), 'graph.tasks[0]', 'unreviewed');
  });

  test('a cycle, a dependency on a missing or a review task, and a task at another station are refused', async () => {
    await writeGraph(workspace, [{ ...build, dependsOn: ['c'] }, { ...build, id: 'c', dependsOn: ['b'] }, { ...review, dependsOn: ['b', 'c'] }]);
    await expectInvalid(await start(), 'graph.tasks', 'cycle');
    await writeGraph(workspace, [build, { ...review, dependsOn: ['b', 'nope'] }]);
    await expectInvalid(await start(), 'graph.tasks[1].dependsOn[1]', 'bad-dependency');
    await writeGraph(workspace, [{ ...build, dependsOn: ['r'] }, review]);
    await expectInvalid(await start(), 'graph.tasks[0].dependsOn[0]', 'bad-dependency');
    await writeGraph(workspace, [build, review, { ...build, id: 'i', station: 'integrate' }]);
    await expectInvalid(await start(), 'graph.tasks[2].station', 'bad-station');
  });
});

describe('policy and capabilities, checked before anything is admitted (I4, I5)', () => {
  test('an approved cost that is not a finite number or null is refused, and never reaches a recorded decision', async () => {
    // The HTTP layer refuses these before admission; the runtime's own API must too, since the value
    // would otherwise be copied into a cost-unapproved decision as the caller sent it. External review of P14, codex-4.
    for (const approvedCostUsd of [{ text: 'caller-chosen payload' }, '0.5', Number.NaN, Number.POSITIVE_INFINITY]) {
      await expectInvalid(await start({ requestedLevel: 1, approvedCostUsd: approvedCostUsd as unknown as number }), 'approvedCostUsd', 'not-a-cost');
    }
    const refs = await components.vault.readDecisions(runId);
    const recorded = await Promise.all(refs.map(async (ref) => new TextDecoder().decode(await components.vault.read(ref))));
    expect(recorded).toHaveLength(4);
    for (const text of recorded) {
      expect(text).toContain('"invalid-request"');
      expect(text).not.toContain('caller-chosen payload');
    }
  });

  test('a policy that does not validate is refused', async () => {
    await expectInvalid(await start({ policy: { ...policy(), globalCap: 4 } as never }), 'policy', 'invalid-policy');
  });

  test('a driver without a capability build requires is refused at build, naming it, with no state', async () => {
    const driver = new ChosenDriver({ capabilities: { parallelism: 0 } });
    const outcome = await startRun(runRequest(runId, workspace, { ...components, driver, reviewer: new ChosenDriver() }));
    expect(outcome).toEqual({
      ok: false,
      reason: 'refused',
      at: 'build',
      transition: expect.objectContaining({ reason: 'capability-missing', station: 'build', capability: 'parallelism' }) as unknown,
      state: null,
    });
    expect(driver.requests).toEqual([]);
    await expectNothingWritten(components.vault);
  });

  test('an over-request at a station no role acts at is refused at admission, naming the station', async () => {
    const outcome = await start({ policy: policy({ ...policyDocument(), stationCaps: { integrate: 0 } }) });
    expect(outcome).toMatchObject({ ok: false, reason: 'policy-refused', station: 'integrate', role: null, refusal: { reason: 'exceeds-cap' } });
    await expectNothingWritten(components.vault);
  });

  test('a role the policy does not define is refused at the station the graph schedules it at', async () => {
    const outcome = await start({ policy: policy({ roles: { [BUILDER]: roleScope('builder') } }) });
    expect(outcome).toMatchObject({ ok: false, reason: 'policy-refused', station: 'review', role: 'reviewer', refusal: { reason: 'capability-missing' } });
    await expectNothingWritten(components.vault);
  });
});

describe('the roles directory (R20)', () => {
  test('a relative roles path is refused before anything is compiled', async () => {
    await expectInvalid(await start({ roles: 'roles' }), 'roles', 'not-absolute');
  });

  test('a roles directory that does not exist refuses admission as roles-refused, naming the directory', async () => {
    const outcome = await start({ roles: join(workspace, '..', 'no-such-roles') });
    expect(outcome).toMatchObject({ ok: false, reason: 'roles-refused', refused: [{ entry: '.', code: 'unreadable' }] });
    await expectNothingWritten(components.vault);
  });
});

describe('R36a gemini-3: a run that already has a base', () => {
  test('is refused as a request, and the base it did not make is left where it stands', async () => {
    await writeChecks(workspace, [ok]);
    const req = runRequest(runId, workspace, components);
    const base = join(components.workspaces.root, runId, 'base');
    await mkdir(base, { recursive: true });
    await writeFile(join(base, 'marker'), 'another admission\n');
    const outcome = await startRun(req);
    expect(outcome.ok).toBe(false);
    if (outcome.ok || outcome.reason !== 'invalid-request') throw new Error(`expected invalid-request, got ${JSON.stringify(outcome)}`);
    expect(outcome.problems.map((p) => p.code)).toEqual(['exists']);
    await expect(readFile(join(base, 'marker'), 'utf8')).resolves.toBe('another admission\n');
  });
});
