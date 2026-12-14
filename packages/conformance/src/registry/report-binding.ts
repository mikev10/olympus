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
import { entryFileOf, localReconciler } from '../kit/reconcile.js';
import { RUN_REPORT_VERSION, type ShardReport } from '../kit/run-report.js';
import { INVARIANT_IDS, type AssertionId, type InvariantId, type LocalAssertion } from '../kit/types.js';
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

/** The invariant whose entries a file under `test/registry/` runs, if it is one invariant's. */
function invariantOf(file: string): InvariantId | undefined {
  return INVARIANT_IDS.find((id) => file === `test/registry/${id}.test.ts`);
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
      "a shard's report vouches only for the entries of the files the workflow gives its job: one that carries another shard's entry, whichever file it names the entry from, or that comes under a name the workflow gives no files, is refused where the registry is evaluated",
    run: () => {
      const { shards, problems } = shardAssignment(readWorkflow(workspaceRoot()));
      if (problems.length > 0) throw new Error(`I8: the workflow's shard assignment does not read whole\n  ${problems.join('\n  ')}`);
      const files = readdirSync(join(conformanceRoot(), 'test', 'registry')).filter((f) => f.endsWith('.test.ts')).map((f) => `test/registry/${f}`);
      const given = [...shards.values()].flat();
      const ungiven = files.filter((f) => !given.includes(f));
      if (ungiven.length > 0) throw new Error(`I8: no shard is given ${ungiven.join(', ')}, so its entries are refused in CI`);
      // Two shards that are each given an invariant's file: one to report,
      // one whose entry it tries to vouch for.
      const withInvariant = [...shards].flatMap(([shard, given]) => {
        const invariant = given.map(invariantOf).find((id) => id !== undefined);
        return invariant === undefined ? [] : [{ shard, file: entryFileOf(`${invariant}.x`), invariant }];
      });
      const [first, second] = withInvariant;
      if (first === undefined || second === undefined) throw new Error('I8: the workflow gives fewer than two shards an invariant\'s entry file, so no shard can be shown refused another\'s entry');
      const entry = (id: AssertionId): LocalAssertion => runtime({ id, title: 'holds', run: () => undefined });
      const reconcile = (report: ShardReport, id: AssertionId) => localReconciler({ reports: [report], treeHash: TREE, assignment: shards })(entry(id));
      const ownId: AssertionId = `${first.invariant}.own`;
      if (!reconcile(shardReport(first.shard, ownId, first.file), ownId).ok) throw new Error(`I8: shard ${first.shard}'s own entry from ${first.file} was refused`);
      const otherId: AssertionId = `${second.invariant}.other`;
      // The other shard's entry, named from the other shard's file, and then
      // relabelled as coming from this shard's own file.
      for (const module of [second.file, first.file]) {
        const forged = reconcile(shardReport(first.shard, otherId, module), otherId);
        if (forged.ok || forged.refusal !== 'entry-outside-shard') {
          throw new Error(
            `I8: shard ${first.shard}'s report carried ${otherId}, an entry of ${second.file}, which the workflow gives to shard ${second.shard}, `
              + `reported from ${module}, and it was ${forged.ok ? 'counted' : `refused as ${forged.refusal}`}`,
          );
        }
      }
      const local = reconcile(shardReport('local', ownId, first.file), ownId);
      if (local.ok) throw new Error('I8: a report under a name the workflow gives no files was counted');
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
