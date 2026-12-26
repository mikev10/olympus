/**
 * R108's I8 entries: a registry report is evidence the change it judges did
 * not write, as far as GitHub's own runners allow (#413).
 *
 * Each runs the evaluation's own checks against fixtures shaped like the CI
 * run's, and the workflow as it stands, so each fails when its check is
 * removed: the reconciler's shard check, the provenance check, or a producing
 * job's record of what it hands over.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runtime } from '../kit/assert.js';
import type { JobRecord, JobRecords } from '../kit/job-records.js';
import { PACKAGE_PRODUCERS, producerWorkflowProblems, readWorkflow, shardAssignment, shardProducer, verifyProvenance, type Producer } from '../kit/provenance.js';
import { entryFileOf, entryFilesOf, localReconciler } from '../kit/reconcile.js';
import { RUN_REPORT_VERSION, type ShardReport } from '../kit/run-report.js';
import { INVARIANT_IDS, type AssertionId, type ClaimId, type InvariantId } from '../kit/types.js';
import { conformanceRoot, workspaceRoot } from '../kit/workspace.js';

const TREE = '0'.repeat(64);
const RUN = '1';
const SHA = '1'.repeat(64);
const FORGED = '2'.repeat(64);

function shardReport(name: string, id: string, module: string): ShardReport {
  return {
    name,
    report: {
      version: RUN_REPORT_VERSION,
      package: '@olympus-ai/conformance',
      startedFromHash: TREE,
      treeHash: TREE,
      generatedAt: '2026-12-14T00:00:00.000Z',
      tests: [{ id, name: `[${id}] holds`, state: 'passed', module }],
      producedBy: { runId: RUN, runAttempt: 1 },
    },
  };
}

/** An entry file, and whose entries it runs: an invariant's, whole or one part of them (R132), or a capability claim's. */
interface EntryFile {
  readonly file: string;
  readonly owner: InvariantId | 'claims';
}

/** Every file the registry says runs its entries, whatever is on disk or in the workflow. */
function entryFiles(): readonly EntryFile[] {
  return [
    ...INVARIANT_IDS.flatMap((owner) => entryFilesOf(owner).map((file): EntryFile => ({ file, owner }))),
    { file: entryFileOf(CLAIM), owner: 'claims' },
  ];
}

/** An id shaped as a claim's is: every one runs from the claims file. */
const CLAIM: ClaimId = 'driver.tools.allowed';

/** An id of the owner's that the registry has the file run: the id alone says which file runs an entry. */
function idRunBy({ file, owner }: EntryFile): AssertionId | ClaimId {
  if (owner === 'claims') return CLAIM;
  for (let k = 0; k < 1000; k++) {
    const id: AssertionId = `${owner}.entry-${String(k)}`;
    if (entryFileOf(id) === file) return id;
  }
  throw new Error(`I8: no ${owner} id is run by ${file}`);
}

/** An entry file, the shard the workflow gives it, and an entry it runs. */
interface Placement {
  readonly shard: string;
  readonly file: string;
  readonly id: AssertionId | ClaimId;
}

/**
 * What the registry's meta-test must hold for the records to bind anything:
 * in CI it builds its evidence from them and gives it to both reconcilers.
 * Without it every check above is a function nothing calls (gemini-7). Read
 * as text, whitespace aside: a rewrite that keeps the wiring and changes the
 * words fails here and says what to keep.
 */
const META_TEST = 'test/registry.test.ts';
const META_TEST_WIRING = [
  "process.env.GITHUB_ACTIONS === 'true' ? ciEvidence(readJobRecordsFile(conformanceRoot()), readWorkflow(workspaceRoot())) : undefined",
  'reconcileLocal: localReconciler(ci?.local ?? {})',
  'reconcile: (assertion: ExternalAssertion) => reconcileExternalAssertion(assertion, ci.external)',
];

function metaTestWiringProblems(): string[] {
  const source = readFileSync(join(conformanceRoot(), META_TEST), 'utf8').replace(/\s+/gu, ' ');
  return META_TEST_WIRING.filter((line) => !source.includes(line)).map((line) => `${META_TEST} no longer holds \`${line}\``);
}

function producingJob(producer: Producer, sha: string, conclusion: string): JobRecord {
  return {
    id: 1,
    name: producer.job,
    runAttempt: 1,
    status: 'completed',
    startedAt: '2026-12-14T00:00:00Z',
    completedAt: '2026-12-14T00:01:00Z',
    steps: [{ name: producer.step, conclusion }],
    reports: [{ artifact: producer.artifact, sha256: sha }],
  };
}

function recordsOf(jobs: readonly JobRecord[]): JobRecords {
  return { version: 1, runId: RUN, fork: false, runs: [{ runId: RUN, path: '.github/workflows/ci.yml', sameRepository: true, jobs }] };
}

export const R108_I8 = [
  runtime({
    id: 'I8.registry-refuses-entry-outside-its-shard',
    title:
      "a shard's report vouches only for the entries of the files the workflow gives its job: one that carries another shard's entry, whichever file it names the entry from and whether that entry is another invariant's or another part of its own, or that comes under a name the workflow gives no files, is refused where the registry is evaluated; an entry two files report is refused as run twice; and every file that runs an entry is given to a shard",
    run: () => {
      const { shards, problems } = shardAssignment(readWorkflow(workspaceRoot()));
      if (problems.length > 0) throw new Error(`I8: the workflow's shard assignment does not read whole\n  ${problems.join('\n  ')}`);
      const files = readdirSync(join(conformanceRoot(), 'test', 'registry')).filter((f) => f.endsWith('.test.ts')).map((f) => `test/registry/${f}`);
      const given = [...shards.values()].flat();
      const ungiven = files.filter((f) => !given.includes(f));
      if (ungiven.length > 0) throw new Error(`I8: no shard is given ${ungiven.join(', ')}, so its entries are refused in CI`);
      // Every file the registry says runs an entry, each part of a split
      // invariant's (R132) and the claims file included, is on disk and is one
      // a shard is given.
      const named = entryFiles();
      const absent = named.filter(({ file }) => !files.includes(file)).map(({ file }) => file);
      if (absent.length > 0) throw new Error(`I8: the registry runs entries from ${absent.join(', ')}, and there is no such file, so no shard can run them`);
      const placed: Placement[] = named.map((entryFile) => {
        const shard = [...shards].find(([, list]) => list.includes(entryFile.file))?.[0];
        if (shard === undefined) throw new Error(`I8: the registry runs entries from ${entryFile.file}, and no shard is given it, so those entries are refused in CI`);
        return { shard, file: entryFile.file, id: idRunBy(entryFile) };
      });
      if (new Set(placed.map((p) => p.shard)).size < 2) {
        throw new Error('I8: the workflow gives fewer than two shards an entry file, so no shard can be shown refused another\'s entry');
      }
      const reconcile = (reports: readonly ShardReport[], id: AssertionId | ClaimId) =>
        localReconciler({ reports, treeHash: TREE, assignment: shards })(runtime({ id, title: 'holds', run: () => undefined }));
      for (const own of placed) {
        if (!reconcile([shardReport(own.shard, own.id, own.file)], own.id).ok) throw new Error(`I8: shard ${own.shard}'s own entry from ${own.file} was refused`);
        const local = reconcile([shardReport('local', own.id, own.file)], own.id);
        if (local.ok || local.refusal !== 'entry-outside-shard') {
          throw new Error(`I8: a report under a name the workflow gives no files carried ${own.id}, and it was ${local.ok ? 'counted' : `refused as ${local.refusal}`}`);
        }
        // Every other file's entry, not one pair of them: a check that exempts
        // one file, or two parts from each other, is caught whichever they are,
        // and however the workflow packs the files into shards.
        for (const other of placed.filter((p) => p.file !== own.file)) {
          // Relabelled as coming from this shard's own file, which is refused
          // even where the shard runs both files; and, where another shard has
          // it, named from its own file.
          for (const module of other.shard === own.shard ? [own.file] : [own.file, other.file]) {
            const forged = reconcile([shardReport(own.shard, other.id, module)], other.id);
            if (forged.ok || forged.refusal !== 'entry-outside-shard') {
              throw new Error(
                `I8: shard ${own.shard}'s report carried ${other.id}, an entry of ${other.file}, which the workflow gives to shard ${other.shard}, `
                  + `reported from ${module}, and it was ${forged.ok ? 'counted' : `refused as ${forged.refusal}`}`,
              );
            }
          }
          // The entry reported from its own file by its own shard, and again
          // from the other file by the shard that has that one.
          const twice = reconcile([shardReport(other.shard, other.id, other.file), shardReport(own.shard, other.id, own.file)], other.id);
          if (twice.ok || twice.refusal !== 'id-ran-twice') {
            throw new Error(`I8: ${other.id} was reported from ${other.file} and from ${own.file}, and it was ${twice.ok ? 'counted' : `refused as ${twice.refusal}`}`);
          }
        }
      }
    },
  }),
  runtime({
    id: 'I8.registry-refuses-report-another-job-handed-over',
    title:
      "in CI a report counts only on GitHub's records of the job that handed it over and the job that ran the step writing it: an artifact another job uploaded under its name, or a kept report whose job did not run that step, is refused where the registry is evaluated, every producing job records its report's digest, and the registry's evaluation in CI is held to those records",
    run: () => {
      const wiring = metaTestWiringProblems();
      if (wiring.length > 0) throw new Error(`I8: in CI the registry is not evaluated against the jobs' records\n  ${wiring.join('\n  ')}`);
      const workflow = producerWorkflowProblems(readWorkflow(workspaceRoot()));
      if (workflow.length > 0) throw new Error(`I8: a job the registry counts a report from does not record it\n  ${workflow.join('\n  ')}`);
      const shard = shardProducer('shard-1');
      const own = verifyProvenance(recordsOf([producingJob(shard, SHA, 'success')]), shard, { runId: RUN, runAttempt: 1 }, SHA, 'shard-1');
      if (!own.ok) throw new Error(`I8: a report its own job handed over and recorded was refused: ${own.detail}`);
      const impersonated = verifyProvenance(recordsOf([producingJob(shard, SHA, 'success')]), shard, { runId: RUN, runAttempt: 1 }, FORGED, 'shard-1');
      if (impersonated.ok || impersonated.refusal !== 'hand-over-unbound') {
        throw new Error(`I8: an artifact whose bytes its job did not record was ${impersonated.ok ? 'counted' : `refused as ${impersonated.refusal}`}`);
      }
      const driver = PACKAGE_PRODUCERS['@olympus-ai/driver-claude-code'];
      if (driver === undefined) throw new Error('I8: the Claude Code driver has no producer');
      const cached = verifyProvenance(recordsOf([producingJob(driver, SHA, 'skipped')]), driver, { runId: RUN, runAttempt: 1 }, SHA, 'driver');
      if (cached.ok || cached.refusal !== 'producer-unbound') {
        throw new Error(`I8: a report handed over by a job that ran no suite was ${cached.ok ? 'counted' : `refused as ${cached.refusal}`}`);
      }
    },
  }),
];
