/**
 * R108's I8 entries: a registry report is evidence the change it judges did
 * not write, as far as GitHub's own runners allow (#413).
 *
 * Each runs the evaluation's own checks against fixtures shaped like the CI
 * run's, and the workflow as it stands, so each fails when its check is
 * removed: the reconciler's shard check, the provenance check, or a producing
 * job's record of what it hands over.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runtime } from '../kit/assert.js';
import type { JobRecord, JobRecords } from '../kit/job-records.js';
import { PACKAGE_PRODUCERS, producerWorkflowProblems, readWorkflow, shardAssignment, shardProducer, verifyProvenance, type Producer } from '../kit/provenance.js';
import { localReconciler } from '../kit/reconcile.js';
import { RUN_REPORT_VERSION, type ShardReport } from '../kit/run-report.js';
import type { LocalAssertion } from '../kit/types.js';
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
      "a shard's report vouches only for the entry files the workflow gives its job: one that names an entry from another shard's file, or under a name the workflow gives no files, is refused where the registry is evaluated",
    run: () => {
      const { shards, problems } = shardAssignment(readWorkflow(workspaceRoot()));
      if (problems.length > 0) throw new Error(`I8: the workflow's shard assignment does not read whole\n  ${problems.join('\n  ')}`);
      const files = readdirSync(join(conformanceRoot(), 'test', 'registry')).filter((f) => f.endsWith('.test.ts')).map((f) => `test/registry/${f}`);
      const given = [...shards.values()].flat();
      const ungiven = files.filter((f) => !given.includes(f));
      if (ungiven.length > 0) throw new Error(`I8: no shard is given ${ungiven.join(', ')}, so its entries are refused in CI`);
      const [[first, firstFiles], [second, secondFiles]] = [...shards] as [[string, readonly string[]], [string, readonly string[]]];
      const own = firstFiles[0];
      const other = secondFiles[0];
      if (own === undefined || other === undefined) throw new Error('I8: the workflow gives a shard no file');
      const entry = (id: `I4.${string}`): LocalAssertion => runtime({ id, title: 'holds', run: () => undefined });
      const reconcile = (report: ShardReport, id: `I4.${string}`) => localReconciler({ reports: [report], treeHash: TREE, assignment: shards })(entry(id));
      if (!reconcile(shardReport(first, 'I4.own', own), 'I4.own').ok) throw new Error(`I8: shard ${first}'s own entry from ${own} was refused`);
      const forged = reconcile(shardReport(first, 'I4.forged', other), 'I4.forged');
      if (forged.ok || forged.refusal !== 'entry-outside-shard') {
        throw new Error(`I8: shard ${first}'s report carried an entry from ${other}, which the workflow gives to shard ${second}, and it was ${forged.ok ? 'counted' : `refused as ${forged.refusal}`}`);
      }
      const local = reconcile(shardReport('local', 'I4.local', own), 'I4.local');
      if (local.ok) throw new Error('I8: a report under a name the workflow gives no files was counted');
    },
  }),
  runtime({
    id: 'I8.registry-refuses-report-another-job-handed-over',
    title:
      "in CI a report counts only on GitHub's records of the job that handed it over and the job that ran the step writing it: an artifact another job uploaded under its name, or a kept report whose job did not run that step, is refused where the registry is evaluated, and every producing job records its report's digest",
    run: () => {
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
