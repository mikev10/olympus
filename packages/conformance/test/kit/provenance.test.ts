/**
 * R108: a report the registry counts in CI is bound, by GitHub's records, to
 * the job that handed it over and the job that produced it, and a shard's
 * report vouches only for the files the workflow gave its job. These tests
 * are about each refusal, and about what the summary says a counted entry
 * rests on.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { runtime } from '../../src/kit/assert.js';
import {
  GitHubAnswerError,
  MAX_RUNS,
  REPORT_ANNOTATION_TITLE,
  downloadedReports,
  handedOverIn,
  namedRuns,
  producedByFromEnvironment,
  readJobRecords,
  type Get,
  type JobRecord,
  type JobRecords,
  type RunRecord,
} from '../../src/kit/job-records.js';
import {
  LOCAL_BASIS,
  OWN_WORD,
  PACKAGE_PRODUCERS,
  ciEvidence,
  readWorkflow,
  sha256File,
  shardAssignment,
  shardProducer,
  verifyProvenance,
} from '../../src/kit/provenance.js';
import { ENTRY_PARTS, entryFileOf, entryFilesOf, entryPartsOf, localReconciler, reconcileExternalAssertion } from '../../src/kit/reconcile.js';
import { evaluateRegistry, formatReport } from '../../src/kit/registry.js';
import {
  RUN_REPORT_VERSION,
  packageTreeHash,
  readShardReports,
  writeShardReport,
  type ConformanceRunReport,
  type ReportedTest,
  type ShardReport,
} from '../../src/kit/run-report.js';
import { RegistryShardReporter } from '../../src/kit/shard-reporter.js';
import { INVARIANTS, type ExternalAssertion, type InvariantId, type LocalAssertion, type Registry } from '../../src/kit/types.js';
import { conformanceRoot, workspaceRoot, type WorkspacePackage } from '../../src/kit/workspace.js';

/** `expect.stringContaining`, typed as the string it stands in for. */
const containing = (text: string): string => expect.stringContaining(text) as string;

const TREE = 'a'.repeat(64);
const RUN = '1001';
const EARLIER = '900';
const noop = (): void => undefined;

const I4_ENTRY: LocalAssertion = runtime({ id: 'I4.something', title: 'holds', run: noop });
const I3_ENTRY: LocalAssertion = runtime({ id: 'I3.other', title: 'holds too', run: noop });

function passing(id: string, module: string, invariant: string): ReportedTest {
  return { id, name: `${invariant} > [${id}] ${id === 'I4.something' ? 'holds' : 'holds too'}`, state: 'passed', module };
}

function report(tests: readonly ReportedTest[], overrides: Partial<ConformanceRunReport> = {}): ConformanceRunReport {
  return {
    version: RUN_REPORT_VERSION,
    package: '@olympus-ai/conformance',
    startedFromHash: TREE,
    treeHash: TREE,
    generatedAt: '2026-12-14T00:00:00.000Z',
    tests,
    producedBy: { runId: RUN, runAttempt: 1 },
    ...overrides,
  };
}

const ASSIGNMENT: ReadonlyMap<string, readonly string[]> = new Map([
  ['shard-1', ['test/registry/I4.test.ts']],
  ['shard-4', ['test/registry/I3.test.ts']],
]);

function job(name: string, overrides: Partial<JobRecord> = {}): JobRecord {
  const id = overrides.id ?? 1;
  return { id, name, runAttempt: 1, status: 'completed', startedAt: `t${String(id)}`, completedAt: `u${String(id)}`, steps: [], reports: [], ...overrides };
}

function run(runId: string, jobs: readonly JobRecord[], overrides: Partial<RunRecord> = {}): RunRecord {
  return { runId, path: '.github/workflows/ci.yml', sameRepository: true, jobs, ...overrides };
}

function records(runs: readonly RunRecord[], fork = false): JobRecords {
  return { version: 1, runId: RUN, fork, runs };
}

const SHA = 'b'.repeat(64);
const OTHER = 'c'.repeat(64);
const SHARD_4 = shardProducer('shard-4');
const CLAUDE = PACKAGE_PRODUCERS['@olympus-ai/driver-claude-code'];
if (CLAUDE === undefined) throw new Error('the Claude Code driver has a producer');

/** A job that ran its producing step and recorded these bytes. */
function producing(producer: { job: string; step: string; artifact: string }, sha: string, overrides: Partial<JobRecord> = {}): JobRecord {
  return job(producer.job, { steps: [{ name: producer.step, conclusion: 'success' }], reports: [{ artifact: producer.artifact, sha256: sha }], ...overrides });
}

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('the shard assignment, read from the workflow', () => {
  test('the real workflow gives every entry file to exactly one shard, after-reports included', () => {
    const { shards, problems } = shardAssignment(readWorkflow(workspaceRoot()));
    expect(problems).toEqual([]);
    expect([...shards.keys()].sort()).toEqual(['after-reports', 'shard-1', 'shard-2', 'shard-3', 'shard-4']);
    const given = [...shards.values()].flat().sort();
    const files = readdirSync(join(conformanceRoot(), 'test', 'registry')).filter((f) => f.endsWith('.test.ts')).map((f) => `test/registry/${f}`).sort();
    expect(given).toEqual(files);
    expect(shards.get('after-reports')).toEqual(['test/registry/I8.test.ts']);
  });

  test('a file given twice, a shard named twice, and a command it cannot read are problems', () => {
    const job = (key: string, shard: string, files: string): string =>
      `  ${key}:\n    steps:\n      - name: Registry entries\n        env:\n          CONFORMANCE_SHARD: ${shard}\n        run: pnpm --filter @olympus-ai/conformance exec vitest run --config vitest.config.entries.ts ${files}\n`;
    expect(shardAssignment(`jobs:\n${job('a', 'one', 'x.ts')}${job('b', 'two', 'x.ts')}`).problems).toEqual(['x.ts is given to shard one and to shard two']);
    expect(shardAssignment(`jobs:\n${job('a', 'one', 'x.ts')}${job('b', 'one', 'y.ts')}`).problems).toEqual(['shard one is named twice']);
    expect(shardAssignment(`jobs:\n${job('a', 'one', '${{ inputs.files }}')}`).problems).toContainEqual(containing('files this check cannot read'));
    expect(shardAssignment('jobs:\n  a:\n    steps:\n      - run: pnpm test\n').problems).toEqual(['the workflow gives no shard any entry file']);
  });
});

describe('a shard vouches only for the files its job was given', () => {
  const reconcile = (shards: readonly ShardReport[], entry: LocalAssertion) =>
    localReconciler({ reports: shards, treeHash: TREE, assignment: ASSIGNMENT })(entry);

  test('an entry from the shard\'s own files is counted', () => {
    expect(reconcile([{ name: 'shard-1', report: report([passing('I4.something', 'test/registry/I4.test.ts', 'I4')]) }], I4_ENTRY)).toMatchObject({ ok: true });
  });

  test('a report that names an entry its job did not run is refused, and names the shard that owns it', () => {
    const forged = { name: 'shard-1', report: report([passing('I3.other', 'test/registry/I3.test.ts', 'I3')]) };
    expect(reconcile([forged], I3_ENTRY)).toEqual({
      ok: false,
      refusal: 'entry-outside-shard',
      detail: 'I3.other: shard shard-1 reported it from test/registry/I3.test.ts, which the workflow gives to shard shard-4; a shard vouches only for the files its job ran',
    });
  });

  test('a report that relabels another shard\'s entry as coming from its own file is refused: the file is the entry\'s, not the report\'s', () => {
    // codex-2, gemini-1: the module is the report's word; the entry's file is the registry's.
    const relabelled = { name: 'shard-1', report: report([passing('I3.other', 'test/registry/I4.test.ts', 'I3')]) };
    expect(reconcile([relabelled], I3_ENTRY)).toEqual({
      ok: false,
      refusal: 'entry-outside-shard',
      detail: 'I3.other: shard shard-1 reported it from test/registry/I4.test.ts, and only test/registry/I3.test.ts runs it; a shard vouches only for the entries of the files its job ran',
    });
  });

  test('an invariant\'s entries are its own file\'s, and every capability claim\'s are the claims file\'s', () => {
    expect(entryFileOf('I1.x')).toBe('test/registry/I1.test.ts');
    expect(entryFileOf('I10.x')).toBe('test/registry/I10.test.ts');
    expect(entryFileOf('driver.tools.allowed')).toBe('test/registry/claims.test.ts');
    expect(entryFileOf('sandbox.os')).toBe('test/registry/claims.test.ts');
  });

  test('a report under a name the workflow gives no files, `local` included, vouches for nothing in CI', () => {
    const local = { name: 'local', report: report([passing('I4.something', 'test/registry/I4.test.ts', 'I4')]) };
    expect(reconcile([local], I4_ENTRY)).toMatchObject({ ok: false, refusal: 'entry-outside-shard', detail: containing('the workflow names no such shard') });
  });

  test('with no assignment, as on one machine, any report may carry any entry', () => {
    const local = { name: 'local', report: report([passing('I3.other', 'test/registry/I3.test.ts', 'I3')]) };
    expect(localReconciler({ reports: [local], treeHash: TREE })(I3_ENTRY)).toMatchObject({ ok: true });
  });

  test('with no assignment too, a report that names an entry from a file that does not run it is refused', () => {
    const local = { name: 'local', report: report([passing('I3.other', 'test/registry/I4.test.ts', 'I3')]) };
    expect(localReconciler({ reports: [local], treeHash: TREE })(I3_ENTRY)).toMatchObject({ ok: false, refusal: 'entry-outside-shard' });
  });
});

describe('an invariant whose entries run from more than one file (R132)', () => {
  const PARTS = ENTRY_PARTS.I5 ?? 0;
  /** The part the entry's id falls in, computed here without the kit's function. */
  const partOf = (id: string): number => 1 + (createHash('sha256').update(id).digest().readUInt32BE(0) % PARTS);
  /** An I5 id whose entry runs from the given part's file. */
  const idInPart = (part: number, stem: string): `I5.${string}` => {
    for (let k = 0; k < 1000; k++) if (partOf(`I5.${stem}-${String(k)}`) === part) return `I5.${stem}-${String(k)}`;
    throw new Error(`no I5 id falls in part ${String(part)}`);
  };
  const file = (part: number): string => `test/registry/I5.part-${String(part)}.test.ts`;
  const one = idInPart(1, 'own');
  const two = idInPart(2, 'other');
  const entryOf = (id: `I5.${string}`): LocalAssertion => runtime({ id, title: 'holds', run: noop });
  const carrying = (id: string, module: string): ReportedTest => ({ id, name: `I5 > [${id}] holds`, state: 'passed', module });
  const PARTED: ReadonlyMap<string, readonly string[]> = new Map([
    ['shard-1', [file(1)]],
    ['shard-2', [file(2)]],
  ]);
  const reconcile = (shards: readonly ShardReport[], id: `I5.${string}`, assignment: ReadonlyMap<string, readonly string[]> | 'none' = PARTED) =>
    localReconciler({ reports: shards, treeHash: TREE, ...(assignment === 'none' ? {} : { assignment }) })(entryOf(id));

  test('I5 is split, and an entry\'s file is its part\'s, computed from its id alone', () => {
    expect(PARTS).toBeGreaterThanOrEqual(2);
    expect(entryFilesOf('I5')).toEqual(Array.from({ length: PARTS }, (_, i) => file(i + 1)));
    for (const id of [one, two, 'I5.x', 'I5.release-carries-the-locked-tree']) expect(entryFileOf(id)).toBe(file(partOf(id)));
    expect(entryFilesOf('I4')).toEqual(['test/registry/I4.test.ts']);
  });

  test('a part count that is not a whole number of at least two is refused by name, not read as no file or a file that cannot exist', () => {
    // gemini-3: 0 gave no files and a part NaN; 1.5 gave a part 1.5.
    for (const count of [0, 1, -4, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => entryPartsOf('I5', { I5: count })).toThrow(`ENTRY_PARTS splits I5 into ${String(count)}`);
    }
    expect(entryPartsOf('I5', { I5: 2 })).toBe(2);
    expect(entryPartsOf('I4', { I5: 2 })).toBeUndefined();
  });

  test('an entry from the shard\'s own part is counted', () => {
    expect(reconcile([{ name: 'shard-1', report: report([carrying(one, file(1))]) }], one)).toMatchObject({ ok: true, ranIn: `shard-1 ${file(1)}` });
  });

  test('another part\'s entry, named from either file, is refused as outside the shard', () => {
    expect(reconcile([{ name: 'shard-1', report: report([carrying(two, file(1))]) }], two)).toEqual({
      ok: false,
      refusal: 'entry-outside-shard',
      detail: `${two}: shard shard-1 reported it from ${file(1)}, and only ${file(2)} runs it; a shard vouches only for the entries of the files its job ran`,
    });
    expect(reconcile([{ name: 'shard-1', report: report([carrying(two, file(2))]) }], two)).toMatchObject({
      ok: false,
      refusal: 'entry-outside-shard',
      detail: containing('which the workflow gives to shard shard-2'),
    });
  });

  test('with no assignment too, another part\'s file does not run the entry', () => {
    expect(reconcile([{ name: 'local', report: report([carrying(two, file(1))]) }], two, 'none')).toMatchObject({ ok: false, refusal: 'entry-outside-shard' });
  });

  test('an entry two files report is refused as run twice, naming both', () => {
    const verdict = reconcile([
      { name: 'shard-2', report: report([carrying(two, file(2))]) },
      { name: 'shard-1', report: report([carrying(two, file(1))]) },
    ], two);
    expect(verdict).toEqual({
      ok: false,
      refusal: 'id-ran-twice',
      detail: `${two}: carried 2 times (shard-2 ${file(2)}, shard-1 ${file(1)}); an entry runs in exactly one shard, so one copy cannot vouch for another`,
    });
  });
});

describe('verifyProvenance', () => {
  const verify = (r: JobRecords | undefined, producedBy = { runId: RUN, runAttempt: 1 }, sha = SHA) => verifyProvenance(r, SHARD_4, producedBy, sha, 'the report');

  test('a report its own job handed over, produced and recorded is counted, and says on whose word', () => {
    expect(verify(records([run(RUN, [producing(SHARD_4, SHA)])]))).toEqual({
      ok: true,
      restsOn: `job 'registry entries (shard-4)' of run ${RUN} attempt 1, which ran 'Registry entries' and recorded these bytes`,
    });
  });

  test('no records is no evidence', () => {
    expect(verify(undefined)).toMatchObject({ ok: false, refusal: 'records-missing' });
  });

  test('an artifact uploaded under another job\'s name is refused: the named job recorded other bytes', () => {
    expect(verify(records([run(RUN, [producing(SHARD_4, OTHER)])]))).toMatchObject({
      ok: false,
      refusal: 'hand-over-unbound',
      detail: containing('an artifact another job uploaded under its name, or replaced, is not its report'),
    });
  });

  test('an artifact no job of that name recorded handing over is refused', () => {
    expect(verify(records([run(RUN, [producing(SHARD_4, SHA, { name: 'package tests' })])]))).toMatchObject({ ok: false, refusal: 'hand-over-unbound' });
    expect(verify(records([run(RUN, [job(SHARD_4.job, { steps: [{ name: SHARD_4.step, conclusion: 'success' }] })])]))).toMatchObject({
      ok: false,
      refusal: 'hand-over-unbound',
      detail: containing('recorded handing over nothing under that name'),
    });
  });

  test('a job that recorded two reports under one name has handed over neither', () => {
    const two = producing(SHARD_4, SHA, { reports: [{ artifact: SHARD_4.artifact, sha256: SHA }, { artifact: SHARD_4.artifact, sha256: OTHER }] });
    expect(verify(records([run(RUN, [two])]))).toMatchObject({ ok: false, refusal: 'hand-over-unbound' });
  });

  test('the latest attempt of the job is the one that handed it over', () => {
    const first = producing(SHARD_4, OTHER, { id: 1 });
    const second = producing(SHARD_4, SHA, { id: 2, runAttempt: 2 });
    expect(verify(records([run(RUN, [first, second])]), { runId: RUN, runAttempt: 2 })).toMatchObject({ ok: true });
    expect(verify(records([run(RUN, [second, first])]), { runId: RUN, runAttempt: 1 })).toMatchObject({ ok: false, refusal: 'producer-unbound' });
  });

  test('a re-run of failed jobs lists a passed job again without its annotations, and the job that ran is the one bound', () => {
    // As run 49212225940 shows: attempt 2 lists the attempt-1 job under a new id, same times and steps, no annotations.
    const ran = producing(SHARD_4, SHA, { id: 1, startedAt: 's', completedAt: 'c' });
    const copy = job(SHARD_4.job, { id: 2, runAttempt: 2, startedAt: 's', completedAt: 'c', steps: ran.steps });
    expect(verify(records([run(RUN, [ran, copy])]))).toMatchObject({ ok: true, restsOn: containing('attempt 1') });
    expect(verify(records([run(RUN, [ran, copy])]), { runId: RUN, runAttempt: 2 })).toMatchObject({ ok: true });
    const rerun = job(SHARD_4.job, { id: 3, runAttempt: 2, startedAt: 's2', completedAt: 'c2', steps: ran.steps });
    expect(verify(records([run(RUN, [ran, rerun])]))).toMatchObject({ ok: false, refusal: 'hand-over-unbound' });
  });

  test('a report that names no producing run is refused', () => {
    expect(verifyProvenance(records([run(RUN, [producing(SHARD_4, SHA)])]), SHARD_4, undefined, SHA, 'the report')).toMatchObject({
      ok: false,
      refusal: 'producer-unbound',
      detail: containing('names no run that produced it'),
    });
  });

  test('a producing job that did not run the step that writes the report did not produce it', () => {
    const skipped = producing(SHARD_4, SHA, { steps: [{ name: SHARD_4.step, conclusion: 'skipped' }] });
    expect(verify(records([run(RUN, [skipped])]))).toMatchObject({ ok: false, refusal: 'producer-unbound', detail: containing('(skipped)') });
    const absent = producing(SHARD_4, SHA, { steps: [] });
    expect(verify(records([run(RUN, [absent])]))).toMatchObject({ ok: false, refusal: 'producer-unbound', detail: containing('(no such step)') });
  });

  describe('a kept report: a cache hit, or a merged pull request\'s artifact', () => {
    const handing = producing(CLAUDE, SHA, { id: 7, steps: [{ name: CLAUDE.step, conclusion: 'skipped' }] });
    const kept = (earlier: RunRecord) => verifyProvenance(records([run(RUN, [handing]), earlier]), CLAUDE, { runId: EARLIER, runAttempt: 1 }, SHA, 'the report');

    test('is counted on the earlier run\'s records of the job that ran the suite and recorded these bytes', () => {
      expect(kept(run(EARLIER, [producing(CLAUDE, SHA, { id: 3 })]))).toEqual({
        ok: true,
        restsOn: `job 'Claude Code driver suite' of run ${EARLIER} attempt 1, which ran '${CLAUDE.step}' and recorded these bytes, kept and handed over by run ${RUN} attempt 1`,
      });
    });

    test('is refused when the job that handed it over names itself, having run no suite: a cache another job saved', () => {
      expect(verifyProvenance(records([run(RUN, [handing])]), CLAUDE, { runId: RUN, runAttempt: 1 }, SHA, 'the report')).toMatchObject({
        ok: false,
        refusal: 'producer-unbound',
        detail: containing('did not run'),
      });
    });

    test('is refused when the earlier run is a fork\'s, ran another workflow, or holds nothing', () => {
      expect(kept(run(EARLIER, [producing(CLAUDE, SHA, { id: 3 })], { sameRepository: false }))).toMatchObject({ ok: false, detail: containing("a fork's run") });
      expect(kept(run(EARLIER, [producing(CLAUDE, SHA, { id: 3 })], { path: '.github/workflows/benchmark-model.yml' }))).toMatchObject({ ok: false, refusal: 'producer-unbound' });
      expect(verifyProvenance(records([run(RUN, [handing])]), CLAUDE, { runId: EARLIER, runAttempt: 1 }, SHA, 'the report')).toMatchObject({
        ok: false,
        detail: containing('of which the records hold nothing'),
      });
    });

    test('is refused when the earlier job recorded other bytes, or a job of another name ran', () => {
      expect(kept(run(EARLIER, [producing(CLAUDE, OTHER, { id: 3 })]))).toMatchObject({ ok: false, refusal: 'producer-unbound' });
      expect(kept(run(EARLIER, [producing({ ...CLAUDE, job: 'package tests' }, SHA, { id: 3 })]))).toMatchObject({ ok: false, refusal: 'producer-unbound' });
    });
  });
});

describe('the CI evaluation, end to end over files on disk', () => {
  function onDisk(shards: Record<string, ConformanceRunReport>): ShardReport[] {
    dir = mkdtempSync(join(tmpdir(), 'provenance-'));
    for (const [name, r] of Object.entries(shards)) {
      const artifact = join(dir, '.conformance', 'registry', `registry-shard-${name}`);
      mkdirSync(artifact, { recursive: true });
      writeFileSync(join(artifact, `${name}.json`), `${JSON.stringify(r, null, 2)}\n`);
    }
    return readShardReports(dir);
  }
  const workflow = readWorkflow(workspaceRoot());
  // The shard the workflow as it stands gives I4's file, so a repacking of the shares moves this with it.
  const i4Shard = [...shardAssignment(workflow).shards].find(([, files]) => files.includes('test/registry/I4.test.ts'))?.[0] ?? 'none';
  const shard1 = shardProducer(i4Shard);

  test('a shard report whose bytes match its job\'s record is counted; one changed after it is refused', () => {
    const reports = onDisk({ [i4Shard]: report([passing('I4.something', 'test/registry/I4.test.ts', 'I4')]) });
    const [read] = reports;
    if (read?.file === undefined) throw new Error('read from a file');
    const sha = sha256File(read.file);
    const ci = ciEvidence(records([run(RUN, [producing(shard1, sha)])]), workflow);
    expect(localReconciler({ reports, treeHash: TREE, ...ci.local })(I4_ENTRY)).toMatchObject({ ok: true, restsOn: containing(`job 'registry entries (${i4Shard})'`) });
    writeFileSync(read.file, `${readFileSync(read.file, 'utf8')} `);
    expect(localReconciler({ reports, treeHash: TREE, ...ci.local })(I4_ENTRY)).toMatchObject({ ok: false, refusal: 'hand-over-unbound' });
  });

  test('with no records file every report is refused', () => {
    const reports = onDisk({ [i4Shard]: report([passing('I4.something', 'test/registry/I4.test.ts', 'I4')]) });
    const ci = ciEvidence(undefined, workflow);
    expect(localReconciler({ reports, treeHash: TREE, ...ci.local })(I4_ENTRY)).toMatchObject({ ok: false, refusal: 'records-missing' });
  });

  test('a package with no job that hands over its report is refused', () => {
    const ci = ciEvidence(records([]), workflow);
    expect(ci.external.provenance?.('@olympus-ai/someone-else', report([]), 'x')).toMatchObject({ ok: false, detail: containing('no CI job hands over') });
  });

  test('an external entry is held to its package report\'s records', () => {
    dir = mkdtempSync(join(tmpdir(), 'provenance-'));
    const pkgDir = join(dir, 'pkg');
    mkdirSync(join(pkgDir, '.conformance'), { recursive: true });
    writeFileSync(join(pkgDir, 'package.json'), '{"name":"@olympus-ai/driver-claude-code"}');
    const entry: ExternalAssertion = { kind: 'external', id: 'I4.thing', title: 'works', level: 'runtime' as const, package: '@olympus-ai/driver-claude-code', file: 'test/x.test.ts' };
    const packages: WorkspacePackage[] = [{ name: '@olympus-ai/driver-claude-code', dir: pkgDir, relativeDir: 'pkg', main: undefined, types: undefined, entry: undefined, isPrivate: true }];
    // The package's tree hash is recomputed by the reconciler, so the report is written with it.
    const probe = reconcileExternalAssertion(entry, { packages });
    expect(probe).toMatchObject({ ok: false, refusal: 'report-missing' });
    const hash = packageTreeHash(pkgDir);
    const file = join(pkgDir, '.conformance', 'run.json');
    writeFileSync(
      file,
      JSON.stringify(report([{ id: 'I4.thing', name: '[I4.thing] works', state: 'passed', module: 'test/x.test.ts' }], { package: '@olympus-ai/driver-claude-code', treeHash: hash, startedFromHash: hash })),
    );
    const sha = sha256File(file);
    const bound = ciEvidence(records([run(RUN, [producing(CLAUDE, sha)])]), workflow);
    const unbound = ciEvidence(records([run(RUN, [producing(CLAUDE, OTHER)])]), workflow);
    const withRoot = (options: typeof bound.external) => ({ ...options, packages });
    expect(reconcileExternalAssertion(entry, withRoot(bound.external))).toMatchObject({ ok: true, restsOn: containing("job 'Claude Code driver suite'") });
    expect(reconcileExternalAssertion(entry, withRoot(unbound.external))).toMatchObject({ ok: false, refusal: 'hand-over-unbound' });
  });
});

describe('the summary says what each counted entry rests on', () => {
  function registryOf(assertions: readonly LocalAssertion[]): Registry {
    const invariants = Object.fromEntries(
      (Object.keys(INVARIANTS) as InvariantId[]).map((id) => [id, { title: INVARIANTS[id], assertions: id === 'I4' ? assertions : [], pending: id === 'I4' ? [] : [{ id: `${id}.owed`, owner: 'R1', reason: 'later' }] }]),
    );
    return { invariants, claims: {} } as unknown as Registry;
  }

  test('in CI, one line per basis with its count, and the limit every CI basis carries', () => {
    const shards = [{ name: 'shard-1', report: report([passing('I4.something', 'test/registry/I4.test.ts', 'I4')]) }];
    const evaluation = evaluateRegistry(registryOf([I4_ENTRY]), {
      reconcileLocal: localReconciler({ reports: shards, treeHash: TREE, assignment: ASSIGNMENT, provenance: () => ({ ok: true, restsOn: 'job X of run 1' }) }),
    });
    const text = formatReport(evaluation);
    expect(text).toContain('What the counted entries rest on\n  1    job X of run 1');
    expect(text).toContain(OWN_WORD);
  });

  test('off CI, the entries rest on a report written on this machine, and no limit line is printed', () => {
    const shards = [{ name: 'local', report: report([passing('I4.something', 'test/registry/I4.test.ts', 'I4')]) }];
    const text = formatReport(evaluateRegistry(registryOf([I4_ENTRY]), { reconcileLocal: localReconciler({ reports: shards, treeHash: TREE }) }));
    expect(text).toContain(`  1    ${LOCAL_BASIS}`);
    expect(text).not.toContain(OWN_WORD);
  });
});

describe('the records', () => {
  test('the records script loads under plain node, as the registry job runs it, with no build step', () => {
    // CI runs it as `node packages/conformance/src/kit/job-records.ts`: Node strips its types and
    // refuses any TypeScript it cannot strip, which vitest's transform would have compiled.
    const script = pathToFileURL(join(conformanceRoot(), 'src', 'kit', 'job-records.ts')).href;
    const loaded = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(script)});`], { encoding: 'utf8' });
    expect(loaded.stderr).not.toContain('ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX');
    expect(loaded.status).toBe(0);
  });

  test('a job\'s report annotations are read in their one shape, and nothing else is', () => {
    const sha = 'd'.repeat(64);
    expect(
      handedOverIn([
        { annotation_level: 'notice', title: REPORT_ANNOTATION_TITLE, message: `registry-shard-shard-1 sha256=${sha}` },
        { annotation_level: 'warning', title: REPORT_ANNOTATION_TITLE, message: `registry-shard-shard-2 sha256=${sha}` },
        { annotation_level: 'notice', title: '', message: `registry-shard-shard-3 sha256=${sha}` },
        { annotation_level: 'notice', title: REPORT_ANNOTATION_TITLE, message: `registry-shard-shard-4 sha256=${sha} and more` },
        { annotation_level: 'notice', title: REPORT_ANNOTATION_TITLE, message: `../x sha256=${sha}` },
        'not an annotation',
      ]),
    ).toEqual([{ artifact: 'registry-shard-shard-1', sha256: sha }]);
  });

  test('this run, and each run a report names, are read: every job, its steps, and a completed job\'s annotations', async () => {
    const calls: string[] = [];
    const get: Get = (path) => Promise.resolve().then((): unknown => {
      calls.push(path);
      if (/\/actions\/runs\/\d+$/u.test(path)) return { path: '.github/workflows/ci.yml', repository: { id: 5 }, head_repository: { id: path.includes(EARLIER) ? 6 : 5 } };
      if (path.includes('/jobs?')) {
        return { jobs: [{ id: 11, name: 'registry entries (shard-1)', run_attempt: 1, status: 'completed', started_at: 'a', completed_at: 'b', steps: [{ name: 'Registry entries', conclusion: 'success' }] }, { id: 12, name: 'conformance registry', run_attempt: 1, status: 'in_progress', steps: [] }] };
      }
      if (path.includes('/check-runs/11/annotations')) return [{ annotation_level: 'notice', title: REPORT_ANNOTATION_TITLE, message: `registry-shard-shard-1 sha256=${SHA}` }];
      throw new Error(`unexpected ${path}`);
    });
    const read = await readJobRecords(get, 'o/r', RUN, [EARLIER, RUN]);
    // This run's head is this repository, whatever the head repository is a fork of (gemini-6).
    expect(read.fork).toBe(false);
    expect(read.runs.map((r) => [r.runId, r.sameRepository])).toEqual([[RUN, true], [EARLIER, false]]);
    expect(read.runs[0]?.jobs[0]).toEqual({ id: 11, name: 'registry entries (shard-1)', runAttempt: 1, status: 'completed', startedAt: 'a', completedAt: 'b', steps: [{ name: 'Registry entries', conclusion: 'success' }], reports: [{ artifact: 'registry-shard-shard-1', sha256: SHA }] });
    expect(calls.some((c) => c.includes('/check-runs/12/'))).toBe(false);
  });

  test('a named run GitHub no longer has is recorded as gone, and refuses only the report that names it; this run gone, or any other answer, stops the step', async () => {
    // codex-5, gemini-2: one kept report whose run was deleted must not take every report down with it.
    const answering = (earlier: number, current = 200): Get => (path) => Promise.resolve().then((): unknown => {
      const status = path.includes(EARLIER) ? earlier : current;
      if (status !== 200) throw new GitHubAnswerError(path, status);
      return path.includes('/jobs?') ? { jobs: [] } : { path: '.github/workflows/ci.yml', repository: { id: 1 }, head_repository: { id: 1 } };
    });
    const read = await readJobRecords(answering(404), 'o/r', RUN, [EARLIER]);
    expect(read.runs.map((r) => r.runId)).toEqual([RUN]);
    expect(read.unavailable).toEqual([EARLIER]);
    // This run's job handed the kept report over; the run that produced it is gone.
    const handedOver = { ...read, runs: read.runs.map((r) => ({ ...r, jobs: [producing(CLAUDE, SHA)] })) };
    expect(verifyProvenance(handedOver, CLAUDE, { runId: EARLIER, runAttempt: 1 }, SHA, 'the report')).toEqual({
      ok: false,
      refusal: 'producer-unbound',
      detail: `the report: names run ${EARLIER}, which GitHub no longer has, deleted or past its retention; nothing binds it, so its suite must run again: delete the kept report's cache entry, or change the package`,
    });
    await expect(readJobRecords(answering(500), 'o/r', RUN, [EARLIER])).rejects.toThrow('answered 500');
    await expect(readJobRecords(answering(200, 404), 'o/r', RUN, [EARLIER])).rejects.toThrow('answered 404');
  });

  test('this run is a fork\'s exactly when its head repository is another repository', async () => {
    const run = (head: number): Get => (path) => Promise.resolve().then((): unknown => (path.includes('/jobs?') ? { jobs: [] } : { path: '.github/workflows/ci.yml', repository: { id: 1 }, head_repository: { id: head } }));
    expect((await readJobRecords(run(2), 'o/r', RUN, [])).fork).toBe(true);
    expect((await readJobRecords(run(1), 'o/r', RUN, [])).fork).toBe(false);
  });

  test('at most MAX_RUNS runs are read, this one first', async () => {
    const seen = new Set<string>();
    const get: Get = (path) => Promise.resolve().then((): unknown => {
      const id = /\/runs\/(\d+)/u.exec(path)?.[1];
      if (id !== undefined) seen.add(id);
      return path.includes('/jobs?') ? { jobs: [] } : { path: '.github/workflows/ci.yml', repository: { id: 1 }, head_repository: { id: 1 } };
    });
    const named = Array.from({ length: MAX_RUNS + 3 }, (_, i) => String(2000 + i));
    const read = await readJobRecords(get, 'o/r', RUN, named);
    expect(read.runs).toHaveLength(MAX_RUNS);
    expect(read.runs[0]?.runId).toBe(RUN);
    expect(seen.size).toBe(MAX_RUNS);
  });

  test('the runs a downloaded report names are read from its producedBy, and a malformed one is ignored', () => {
    dir = mkdtempSync(join(tmpdir(), 'records-'));
    const write = (path: string, body: unknown): void => {
      mkdirSync(join(dir ?? '', path, '..'), { recursive: true });
      writeFileSync(join(dir ?? '', path), JSON.stringify(body));
    };
    write('packages/drivers/claude-code/.conformance/run.json', { producedBy: { runId: EARLIER, runAttempt: 2 } });
    write('packages/api/.conformance/run.json', { producedBy: { runId: '1 OR 1', runAttempt: 1 } });
    write('packages/conformance/.conformance/registry/registry-shard-shard-1/shard-1.json', { producedBy: { runId: RUN, runAttempt: 1 } });
    write('packages/conformance/.conformance/registry/registry-shard-shard-2/shard-2.json', 'not json at all');
    expect(downloadedReports(dir)).toHaveLength(4);
    expect(namedRuns(downloadedReports(dir)).sort()).toEqual([RUN, EARLIER].sort());
  });

  test('a reporter in CI names the run it wrote in, and off CI names none', () => {
    expect(producedByFromEnvironment({ GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: RUN, GITHUB_RUN_ATTEMPT: '2' })).toEqual({ runId: RUN, runAttempt: 2 });
    expect(producedByFromEnvironment({ GITHUB_RUN_ID: RUN, GITHUB_RUN_ATTEMPT: '2' })).toBeUndefined();
    expect(producedByFromEnvironment({ GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: 'x', GITHUB_RUN_ATTEMPT: '2' })).toBeUndefined();
  });

  test('the shard reporter writes producedBy, and a report whose producedBy is malformed is refused when read', () => {
    dir = mkdtempSync(join(tmpdir(), 'records-'));
    const reporter = new RegistryShardReporter({ conformanceDir: dir, shard: 'shard-1', treeHash: () => TREE, producedBy: { runId: RUN, runAttempt: 3 } });
    reporter.onTestRunStart();
    reporter.onTestRunEnd([]);
    expect(readShardReports(dir)[0]?.report.producedBy).toEqual({ runId: RUN, runAttempt: 3 });
    writeShardReport(dir, 'shard-2', { ...report([]), producedBy: { runId: 'x', runAttempt: 0 } });
    expect(() => readShardReports(dir ?? '')).toThrow(/names the run that produced it in a form this kit cannot read/u);
  });
});
