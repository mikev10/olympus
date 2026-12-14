/**
 * Shard reports (R78): the registry's own entries run as several files, on
 * several runners, and one evaluation decides whether each ran and passed.
 * These tests are about that evaluation refusing: a shard that did not run,
 * ran other bytes, or left an entry out is a failure, never a quiet pass.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runtime } from '../../src/kit/assert.js';
import { localReconciler } from '../../src/kit/reconcile.js';
import { RegistryShardReporter } from '../../src/kit/shard-reporter.js';
import { evaluateRegistry, formatReport } from '../../src/kit/registry.js';
import {
  RUN_REPORT_VERSION,
  SHARD_REPORT_DIR,
  isShardName,
  readShardReports,
  workspaceTreeHash,
  writeShardReport,
  type ConformanceRunReport,
  type ReportedTest,
  type ShardReport,
} from '../../src/kit/run-report.js';
import { INVARIANTS, type InvariantEntry, type InvariantId, type LocalAssertion, type Registry } from '../../src/kit/types.js';

const CONFORMANCE = '@olympus-ai/conformance';
const TREE = 'a'.repeat(64);
const noop = (): void => undefined;

const ENTRY: LocalAssertion = runtime({ id: 'I4.something', title: 'holds', run: noop });

function passing(overrides: Partial<ReportedTest> = {}): ReportedTest {
  return { id: 'I4.something', name: 'I4 Default deny > [I4.something] holds', state: 'passed', module: 'test/registry/I4.test.ts', ...overrides };
}

function shard(name: string, tests: readonly ReportedTest[], overrides: Partial<ConformanceRunReport> = {}): ShardReport {
  return {
    name,
    report: { version: RUN_REPORT_VERSION, package: CONFORMANCE, startedFromHash: TREE, treeHash: TREE, generatedAt: '2026-11-28T00:00:00.000Z', tests, ...overrides },
  };
}

function reconcile(reports: readonly ShardReport[], assertion: LocalAssertion = ENTRY) {
  return localReconciler({ reports, treeHash: TREE })(assertion);
}

describe('localReconciler', () => {
  test('accepts an entry one shard ran and passed against the tree being evaluated, and says where', () => {
    expect(reconcile([shard('shard-1', [passing()])])).toEqual({ ok: true, ranIn: 'shard-1 test/registry/I4.test.ts' });
  });

  test('refuses every entry when no shard wrote a report', () => {
    expect(reconcile([])).toMatchObject({ ok: false, refusal: 'report-missing' });
  });

  test('refuses an entry no shard carried, however many others it ran', () => {
    const verdict = reconcile([shard('shard-1', [passing({ id: 'I4.other', name: 'I4 Default deny > [I4.other] holds' })])]);
    expect(verdict).toMatchObject({ ok: false, refusal: 'id-not-run' });
  });

  test('refuses a report written from other bytes than the ones being evaluated', () => {
    const verdict = reconcile([shard('shard-1', [passing()], { treeHash: 'b'.repeat(64), startedFromHash: 'b'.repeat(64) })]);
    expect(verdict).toMatchObject({ ok: false, refusal: 'tree-changed' });
  });

  test('refuses a report whose tree moved while the shard ran', () => {
    expect(reconcile([shard('shard-1', [passing()], { startedFromHash: 'c'.repeat(64) })])).toMatchObject({ ok: false, refusal: 'tree-moved-during-run' });
  });

  test('refuses a report another kit version or another package wrote', () => {
    expect(reconcile([shard('shard-1', [passing()], { version: RUN_REPORT_VERSION + 1 })])).toMatchObject({ ok: false, refusal: 'report-version' });
    expect(reconcile([shard('shard-1', [passing()], { package: '@olympus-ai/sandbox' })])).toMatchObject({ ok: false, refusal: 'report-foreign' });
  });

  test.each([
    ['failed', 'test-failed'],
    ['skipped', 'test-skipped'],
    ['pending', 'test-incomplete'],
  ] as const)('refuses an entry a shard reported as %s', (state, refusal) => {
    expect(reconcile([shard('shard-1', [passing({ state })])])).toMatchObject({ ok: false, refusal });
  });

  test('refuses an entry two reports carry: one passing copy must not vouch for another that did not', () => {
    const verdict = reconcile([shard('shard-1', [passing()]), shard('shard-2', [passing({ state: 'failed' })])]);
    expect(verdict).toMatchObject({ ok: false, refusal: 'id-ran-twice' });
    expect(reconcile([shard('shard-1', [passing(), passing()])])).toMatchObject({ ok: false, refusal: 'id-ran-twice' });
  });

  test('refuses a passing test that carries the id under another title', () => {
    const verdict = reconcile([shard('shard-1', [passing({ name: 'I4 Default deny > [I4.something] something easier' })])]);
    expect(verdict).toMatchObject({ ok: false, refusal: 'title-mismatch' });
  });
});

function registryOf(assertions: readonly LocalAssertion[]): Registry {
  const invariants = Object.fromEntries(
    (Object.keys(INVARIANTS) as InvariantId[]).map((id) => {
      const entry: InvariantEntry = { title: INVARIANTS[id], assertions: assertions.filter((a) => a.id.startsWith(`${id}.`)), pending: [] };
      return [id, entry];
    }),
  ) as Record<InvariantId, InvariantEntry>;
  return { invariants, claims: {} };
}

describe('evaluateRegistry with a local reconciler', () => {
  const entries = (Object.keys(INVARIANTS) as InvariantId[]).map((id) => runtime({ id: `${id}.something`, title: 'holds', run: noop }));
  const tests = entries.map((a) => {
    const invariant = a.id.split('.')[0] ?? '';
    return passing({ id: a.id, name: `${invariant} x > [${a.id}] holds`, module: `test/registry/${invariant}.test.ts` });
  });

  test('a registry whose every entry ran in a shard has no problems', () => {
    const evaluation = evaluateRegistry(registryOf(entries), { reconcileLocal: localReconciler({ reports: [shard('shard-1', tests)], treeHash: TREE }) });
    expect(evaluation.problems).toEqual([]);
    expect(evaluation.counts).toMatchObject({ asserted: 10, missing: 0, local: 10, localAccepted: 10 });
    expect(evaluation.local.get('I4.something')).toEqual({ ok: true, ranIn: 'shard-1 test/registry/I4.test.ts' });
  });

  test('an entry the shards left out is a problem, and an invariant with no other live assertion is missing', () => {
    const evaluation = evaluateRegistry(registryOf(entries), {
      reconcileLocal: localReconciler({ reports: [shard('shard-1', tests.filter((t) => t.id !== 'I4.something'))], treeHash: TREE }),
    });
    expect(evaluation.problems.some((p) => p.startsWith('I4.something: ') && p.endsWith('(registry shard report: id-not-run)'))).toBe(true);
    expect(evaluation.problems).toContain('I4: missing (no assertion and no pending owner)');
    expect(evaluation.counts).toMatchObject({ asserted: 9, missing: 1, local: 10, localAccepted: 9 });
  });

  test('with no shard report at all every entry is refused, and the report says how many ran', () => {
    const evaluation = evaluateRegistry(registryOf(entries), { reconcileLocal: localReconciler({ reports: [], treeHash: TREE }) });
    expect(evaluation.counts).toMatchObject({ missing: 10, localAccepted: 0 });
    expect(formatReport(evaluation)).toContain('Local entries: 10, of which 0 ran and passed in a shard report');
  });

  test('without a local reconciler a local entry counts as it always did, and nothing is recorded as reconciled', () => {
    const evaluation = evaluateRegistry(registryOf(entries));
    expect(evaluation.problems).toEqual([]);
    expect(evaluation.local.size).toBe(0);
    expect(formatReport(evaluation)).not.toContain('Local entries');
  });
});

describe('shard report files', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'conformance-shard-report-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  test('every report written is read back under its name, in name order', () => {
    writeShardReport(dir, 'shard-2', shard('shard-2', [passing()]).report);
    writeShardReport(dir, 'shard-1', shard('shard-1', []).report);
    expect(readShardReports(dir).map((r) => r.name)).toEqual(['shard-1', 'shard-2']);
    expect(readShardReports(dir)[1]?.report.tests).toEqual([passing()]);
  });

  test('no directory is no reports, and a file that is not a report throws', () => {
    expect(readShardReports(dir)).toEqual([]);
    mkdirSync(join(dir, SHARD_REPORT_DIR), { recursive: true });
    writeFileSync(join(dir, SHARD_REPORT_DIR, 'shard-1.json'), '{"version":2}\n');
    expect(() => readShardReports(dir)).toThrow(/missing fields/);
  });

  test("a shard's downloaded artifact is read from its own directory, and may hold only that shard's report (gemini-2)", () => {
    const artifact = (name: string, files: Record<string, string>): void => {
      const at = join(dir, SHARD_REPORT_DIR, `registry-shard-${name}`);
      mkdirSync(at, { recursive: true });
      for (const [file, text] of Object.entries(files)) writeFileSync(join(at, file), text);
    };
    const text = (name: string): string => `${JSON.stringify(shard(name, [passing()]).report)}\n`;
    artifact('shard-1', { 'shard-1.json': text('shard-1') });
    artifact('shard-2', { 'shard-2.json': text('shard-2') });
    expect(readShardReports(dir).map((r) => r.name)).toEqual(['shard-1', 'shard-2']);
    // One shard's artifact carrying another's report, as a directory uploaded in its file's place would.
    artifact('shard-1', { 'shard-2.json': text('shard-2') });
    expect(() => readShardReports(dir)).toThrow(/artifact of shard shard-1 holds shard-1.json, shard-2.json, where it may hold only shard-1.json/);
    rmSync(join(dir, SHARD_REPORT_DIR), { recursive: true, force: true });
    artifact('shard-1', { 'shard-2.json': text('shard-2') });
    expect(() => readShardReports(dir)).toThrow(/holds shard-2.json, where it may hold only shard-1.json/);
    rmSync(join(dir, SHARD_REPORT_DIR), { recursive: true, force: true });
    mkdirSync(join(dir, SHARD_REPORT_DIR, 'registry-shard-shard-1', 'shard-1.json'), { recursive: true });
    expect(() => readShardReports(dir)).toThrow(/may hold only shard-1.json/);
    rmSync(join(dir, SHARD_REPORT_DIR), { recursive: true, force: true });
    mkdirSync(join(dir, SHARD_REPORT_DIR, 'elsewhere'), { recursive: true });
    expect(() => readShardReports(dir)).toThrow(/not a shard's artifact/);
  });

  test('a shard name is lower-case letters, digits, and hyphens, so it can never leave the report directory', () => {
    expect(isShardName('shard-1')).toBe(true);
    for (const bad of ['', '../x', 'a/b', 'A', 'a.json', '-a']) expect(isShardName(bad), bad).toBe(false);
    expect(() => { writeShardReport(dir, '../escape', shard('x', []).report); }).toThrow(/shard name/);
  });
});

describe('workspaceTreeHash', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'conformance-workspace-hash-'));
    writeFileSync(join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n");
    for (const name of ['one', 'two']) {
      mkdirSync(join(root, 'packages', name, 'src'), { recursive: true });
      writeFileSync(join(root, 'packages', name, 'package.json'), `${JSON.stringify({ name: `@olympus-ai/${name}` })}\n`);
      writeFileSync(join(root, 'packages', name, 'src', 'index.ts'), 'export const value = 1;\n');
    }
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  test('is stable on an unchanged workspace and moves when any package changes, though no package depends on it', () => {
    const before = workspaceTreeHash(root);
    expect(workspaceTreeHash(root)).toBe(before);
    writeFileSync(join(root, 'packages', 'two', 'src', 'index.ts'), 'export const value = 2;\n');
    expect(workspaceTreeHash(root)).not.toBe(before);
  });

  test('moves when a file at the root, or under a root directory beside the packages, changes (codex-3, gemini-3)', () => {
    writeFileSync(join(root, 'tsconfig.base.json'), '{"compilerOptions":{"strict":true}}\n');
    mkdirSync(join(root, 'scripts'), { recursive: true });
    writeFileSync(join(root, 'scripts', 'tool.ts'), 'export const tool = 1;\n');
    mkdirSync(join(root, '.github', 'workflows'), { recursive: true });
    writeFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'name: CI\n');
    const before = workspaceTreeHash(root);
    writeFileSync(join(root, 'tsconfig.base.json'), '{"compilerOptions":{"strict":false}}\n');
    const afterConfig = workspaceTreeHash(root);
    expect(afterConfig).not.toBe(before);
    writeFileSync(join(root, 'scripts', 'tool.ts'), 'export const tool = 2;\n');
    const afterScript = workspaceTreeHash(root);
    expect(afterScript).not.toBe(afterConfig);
    writeFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'name: other\n');
    expect(workspaceTreeHash(root)).not.toBe(afterScript);
  });

  test('does not move for a tool directory at the root, or for dependencies there', () => {
    const before = workspaceTreeHash(root);
    for (const skipped of ['.claude', '.conformance', 'node_modules']) {
      mkdirSync(join(root, skipped), { recursive: true });
      writeFileSync(join(root, skipped, 'x.json'), '{}\n');
    }
    expect(workspaceTreeHash(root)).toBe(before);
  });

  test('does not move for a report, a dependency directory, or build output', () => {
    const before = workspaceTreeHash(root);
    for (const skipped of ['.conformance', 'node_modules', 'dist']) {
      mkdirSync(join(root, 'packages', 'one', skipped), { recursive: true });
      writeFileSync(join(root, 'packages', 'one', skipped, 'x.json'), '{}\n');
    }
    expect(workspaceTreeHash(root)).toBe(before);
  });
});

describe('RegistryShardReporter', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'conformance-shard-reporter-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  const run = (shardName: string | undefined): void => {
    const reporter = new RegistryShardReporter({ conformanceDir: dir, shard: shardName, treeHash: () => TREE });
    reporter.onTestRunStart();
    reporter.onTestRunEnd([]);
  };

  test('a run with no name is the whole registry: it removes every earlier report and writes one', () => {
    writeShardReport(dir, 'shard-1', shard('shard-1', [passing()]).report);
    run(undefined);
    const reports = readShardReports(dir);
    expect(reports.map((r) => r.name)).toEqual(['local']);
    expect(reports[0]?.report).toMatchObject({ package: CONFORMANCE, treeHash: TREE, startedFromHash: TREE, tests: [] });
  });

  test('a named run writes its own report and leaves the others, so one job can collect every shard', () => {
    writeShardReport(dir, 'shard-1', shard('shard-1', [passing()]).report);
    run('shard-2');
    expect(readShardReports(dir).map((r) => r.name)).toEqual(['shard-1', 'shard-2']);
  });

  test('a name that is empty, a path, or the whole run\'s own is refused before any test runs', () => {
    for (const bad of ['', '../x', 'local']) {
      expect(() => new RegistryShardReporter({ conformanceDir: dir, shard: bad }), bad).toThrow(/not a shard name/);
    }
  });
});
