/**
 * Whose word a report is (R108, #413).
 *
 * In CI every report the registry counts was written by a job that ran the
 * change. Before R108 the registry took a report on the strength of its
 * artifact's name, and any job of the run could upload under any name or
 * save a cache under any key. Here a report is counted only when GitHub's own
 * records (`job-records.ts`) bind its bytes to two jobs: the one of the
 * expected name in this run that handed it over, and the one of the same name
 * that produced it, in this run or, for a kept report, in the run the report
 * names. That producing job must have run the step that writes the report.
 *
 * What this does not close (D-R108-05): a job's own report is its word,
 * because the change runs on its runner with root. The summary says so for
 * every counted entry.
 *
 * And a shard's report is counted only for entries in the files its job was
 * given, read from the workflow (`shardAssignment`), so one shard cannot
 * vouch for another's entries.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LocalReconcileOptions, ReconcileOptions } from './reconcile.js';
import { CI_WORKFLOW, JOB_RECORDS_VERSION, RECORDS_FILE, type JobRecord, type JobRecords, type ProducedBy, type RunRecord } from './job-records.js';

/** The job that hands over one kind of report, and the step of it that writes the report. */
export interface Producer {
  /** The artifact the report travels in. */
  readonly artifact: string;
  /** The job's name as GitHub records it. */
  readonly job: string;
  /** The step that writes the report, by name. */
  readonly step: string;
}

/** The shard that runs I8's entries after the four suites' reports (R81). */
export const AFTER_REPORTS_SHARD = 'after-reports';

/** The producer of a shard's report: the matrix leg or the after-reports job. */
export function shardProducer(shard: string): Producer {
  return {
    artifact: `registry-shard-${shard}`,
    job: `registry entries (${shard})`,
    step: shard === AFTER_REPORTS_SHARD ? "Registry entries that read the suites' reports" : 'Registry entries',
  };
}

/** The producer of each package's run report the registry job downloads. */
export const PACKAGE_PRODUCERS: Readonly<Record<string, Producer>> = {
  '@olympus-ai/driver-claude-code': {
    artifact: 'registry-input-claude-code',
    job: 'Claude Code driver suite',
    step: 'Driver assertions, which write the conformance run report',
  },
  '@olympus-ai/driver-codex': {
    artifact: 'registry-input-codex',
    job: 'Codex driver suite',
    step: 'Codex driver assertions, which write the conformance run report',
  },
  '@olympus-ai/api': {
    artifact: 'registry-input-line',
    job: 'composed line suite',
    step: "Line assertions, which write the api package's conformance run report",
  },
  '@olympus-ai/driver-openai-compatible': {
    artifact: 'registry-input-openai-compatible',
    job: 'openai-compatible driver suite',
    step: 'openai-compatible driver tests, which write its conformance run report',
  },
};

export type ProvenanceRefusal = 'records-missing' | 'hand-over-unbound' | 'producer-unbound';

export type ProvenanceVerdict =
  | { readonly ok: true; readonly restsOn: string }
  | { readonly ok: false; readonly refusal: ProvenanceRefusal; readonly detail: string };

/** The SHA-256 of a file's bytes, as `sha256sum` prints it. */
export function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** The records the registry job gathered, or undefined when there is no file. A file that is not records throws. */
export function readJobRecordsFile(conformanceDir: string): JobRecords | undefined {
  const file = join(conformanceDir, RECORDS_FILE);
  if (!existsSync(file)) return undefined;
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const record: Record<string, unknown> = typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
  if (record.version !== JOB_RECORDS_VERSION || !Array.isArray(record.runs)) {
    throw new Error(`conformance: ${RECORDS_FILE} is not job records of version ${String(JOB_RECORDS_VERSION)}`);
  }
  return parsed as JobRecords;
}

/**
 * The job that ran, for a job a re-run copied: re-running failed jobs lists
 * each job that had passed again, under the new attempt, with its times and
 * steps and without its annotations. A job of the same name in an earlier
 * attempt with the same start and finish is the one that ran.
 */
function original(run: RunRecord, job: JobRecord): JobRecord {
  if (job.startedAt === null || job.completedAt === null) return job;
  return run.jobs
    .filter((j) => j.name === job.name && j.startedAt === job.startedAt && j.completedAt === job.completedAt)
    .reduce((first, j) => (j.runAttempt < first.runAttempt ? j : first), job);
}

/** The job that ran for the latest attempt of this name that completed in the run; undefined when none did. */
function latestJob(run: RunRecord, name: string): JobRecord | undefined {
  const latest = run.jobs
    .filter((job) => job.name === name && job.status === 'completed')
    .reduce<JobRecord | undefined>((best, job) => (best === undefined || job.runAttempt > best.runAttempt ? job : best), undefined);
  return latest === undefined ? undefined : original(run, latest);
}

/** The distinct digests the job's annotations name for the artifact. */
function digests(job: JobRecord, artifact: string): string[] {
  return [...new Set(job.reports.filter((r) => r.artifact === artifact).map((r) => r.sha256))];
}

const short = (sha: string): string => sha.slice(0, 12);

/**
 * Whether GitHub's records bind these bytes to the job that handed them over
 * and to the job that produced them. `subject` names the report in a refusal.
 */
export function verifyProvenance(
  records: JobRecords | undefined,
  producer: Producer,
  producedBy: ProducedBy | undefined,
  sha256: string,
  subject: string,
): ProvenanceVerdict {
  const refuse = (refusal: ProvenanceRefusal, detail: string): ProvenanceVerdict => ({ ok: false, refusal, detail: `${subject}: ${detail}` });
  if (records === undefined) {
    return refuse('records-missing', `no ${RECORDS_FILE}: in CI a report counts only on GitHub's records of the job that handed it over`);
  }
  const current = records.runs.find((run) => run.runId === records.runId);
  const handing = current === undefined ? undefined : latestJob(current, producer.job);
  if (handing === undefined) {
    return refuse('hand-over-unbound', `no job named '${producer.job}' completed in run ${records.runId}, so nothing binds ${producer.artifact} to it`);
  }
  const handed = digests(handing, producer.artifact);
  if (handed.length !== 1 || handed[0] !== sha256) {
    const said = handed.length === 0 ? 'recorded handing over nothing under that name' : `recorded ${handed.map(short).join(', ')}`;
    return refuse(
      'hand-over-unbound',
      `${producer.artifact} holds ${short(sha256)}, and job '${producer.job}' ${said}; an artifact another job uploaded under its name, or replaced, is not its report`,
    );
  }
  if (producedBy === undefined) {
    return refuse('producer-unbound', 'names no run that produced it, so no record binds it to the job that ran its suite');
  }
  const run = records.runs.find((r) => r.runId === producedBy.runId);
  if (run === undefined && records.unavailable?.includes(producedBy.runId) === true) {
    return refuse(
      'producer-unbound',
      `names run ${producedBy.runId}, which GitHub no longer has, deleted or past its retention; nothing binds it, so its suite must run again: `
        + "delete the kept report's cache entry, or change the package",
    );
  }
  if (run === undefined) return refuse('producer-unbound', `names run ${producedBy.runId}, of which the records hold nothing`);
  if (run.path !== CI_WORKFLOW) return refuse('producer-unbound', `names run ${run.runId}, which ran ${run.path || 'no workflow'} and not ${CI_WORKFLOW}`);
  if (run.runId !== records.runId && !run.sameRepository) {
    return refuse('producer-unbound', `names run ${run.runId}, a fork's run, which executed the fork's own workflow file`);
  }
  const listed = run.jobs.find((j) => j.name === producer.job && j.runAttempt === producedBy.runAttempt && j.status === 'completed');
  const job = listed === undefined ? undefined : original(run, listed);
  if (job === undefined) {
    return refuse('producer-unbound', `names run ${run.runId} attempt ${String(producedBy.runAttempt)}, which has no completed job named '${producer.job}'`);
  }
  const step = job.steps.find((s) => s.name === producer.step);
  if (step?.conclusion !== 'success' && step?.conclusion !== 'failure') {
    return refuse(
      'producer-unbound',
      `job '${producer.job}' of run ${run.runId} attempt ${String(job.runAttempt)} did not run '${producer.step}' (${step === undefined ? 'no such step' : String(step.conclusion)}), so it did not write this report`,
    );
  }
  const produced = digests(job, producer.artifact);
  if (produced.length !== 1 || produced[0] !== sha256) {
    return refuse(
      'producer-unbound',
      `job '${producer.job}' of run ${run.runId} attempt ${String(job.runAttempt)} recorded ${produced.length === 0 ? 'no report' : produced.map(short).join(', ')}, not ${short(sha256)}`,
    );
  }
  const by = `job '${producer.job}' of run ${run.runId} attempt ${String(job.runAttempt)}`;
  const restsOn =
    job.id === handing.id
      ? `${by}, which ran '${producer.step}' and recorded these bytes`
      : `${by}, which ran '${producer.step}' and recorded these bytes, kept and handed over by run ${records.runId} attempt ${String(handing.runAttempt)}`;
  return { ok: true, restsOn };
}

/** What a report written off CI rests on: nothing GitHub recorded. */
export const LOCAL_BASIS = 'a report written on this machine, which no CI record binds to a job';

/** The limit every CI basis carries (D-R108-05). */
export const OWN_WORD =
  "each is its producing job's word: that job ran the change on its runner, with root, so GitHub's records bind the report to the job and the step that wrote it, not its contents to the tests (R108, D-R108-05)";

// ---------------------------------------------------------------------------
// The shard assignment, read from the workflow.

/** The command a shard runs its entry files with; the files follow it. */
const ENTRY_COMMAND = 'pnpm --filter @olympus-ai/conformance exec vitest run --config vitest.config.entries.ts ';
const MATRIX_SHARD = '${{ matrix.shard }}';
const MATRIX_FILES = '${{ matrix.files }}';

export interface ShardAssignment {
  /** Each shard's name, and the entry files its job runs, relative to the conformance package. */
  readonly shards: ReadonlyMap<string, readonly string[]>;
  readonly problems: readonly string[];
}

function bare(line: string): string {
  return line.replace(/\s+#.*$/u, '').replace(/^\s*#.*$/u, '');
}

/** The value of `key:` on the line, unquoted, or undefined when the line is not that key. */
function valueOf(line: string, key: string): string | undefined {
  const match = new RegExp(`^\\s*(?:- )?${key}:\\s+(.*?)\\s*$`, 'u').exec(bare(line));
  return match?.[1]?.replace(/^(['"])(.*)\1$/u, '$2');
}

/**
 * Which entry files each shard's job is given, read from the workflow: every
 * job that names `CONFORMANCE_SHARD` and runs the entry command, the matrix
 * expanded where the shard and its files come from it. A file given twice, a
 * shard named twice, or a shard whose command this cannot read is a problem.
 */
export function shardAssignment(workflow: string): ShardAssignment {
  const lines = workflow.split(/\r?\n/u);
  const shards = new Map<string, string[]>();
  const problems: string[] = [];
  const add = (shard: string, files: readonly string[]): void => {
    if (shards.has(shard)) problems.push(`shard ${shard} is named twice`);
    shards.set(shard, [...files]);
  };
  // Jobs start at two spaces of indent; everything to the next one is the job.
  const starts = lines.flatMap((line, i) => (/^ {2}[A-Za-z0-9_-]+:\s*$/u.test(bare(line)) ? [i] : []));
  starts.forEach((start, n) => {
    const job = lines.slice(start, starts[n + 1] ?? lines.length);
    const shardLine = job.find((line) => valueOf(line, 'CONFORMANCE_SHARD') !== undefined);
    if (shardLine === undefined) return;
    const shard = valueOf(shardLine, 'CONFORMANCE_SHARD') ?? '';
    const runs = job.map((line) => valueOf(line, 'run')).filter((run): run is string => run?.startsWith(ENTRY_COMMAND) === true);
    const [run, second] = runs;
    const key = bare(lines[start] ?? '').trim();
    if (run === undefined || second !== undefined) {
      problems.push(`job ${key} names CONFORMANCE_SHARD and does not run \`${ENTRY_COMMAND.trim()}\` exactly once`);
      return;
    }
    const files = run.slice(ENTRY_COMMAND.length);
    if (shard === MATRIX_SHARD) {
      if (files !== MATRIX_FILES) {
        problems.push(`job ${key} takes its shard from the matrix and its files from elsewhere (${files})`);
        return;
      }
      job.forEach((line, i) => {
        const name = valueOf(line, 'shard');
        if (name === undefined || !line.trimStart().startsWith('- shard:')) return;
        const given = valueOf(job[i + 1] ?? '', 'files');
        if (given === undefined) problems.push(`job ${key}'s matrix gives shard ${name} no files on the line after it`);
        else add(name, given.split(/\s+/u));
      });
    } else if (files.includes('${{')) {
      problems.push(`job ${key} runs shard ${shard} on files this check cannot read (${files})`);
    } else {
      add(shard, files.split(/\s+/u));
    }
  });
  const owner = new Map<string, string>();
  for (const [shard, files] of shards) {
    for (const file of files) {
      const other = owner.get(file);
      if (other !== undefined) problems.push(`${file} is given to shard ${other} and to shard ${shard}`);
      owner.set(file, shard);
    }
  }
  if (shards.size === 0) problems.push('the workflow gives no shard any entry file');
  return { shards, problems };
}

/** The workflow the registry is evaluated under, from the workspace root. */
export function readWorkflow(workspace: string): string {
  return readFileSync(join(workspace, CI_WORKFLOW), 'utf8');
}

// ---------------------------------------------------------------------------
// The evaluation's reconcilers in CI.

/** The reconcilers' options a CI evaluation takes, and what stopped it reading its inputs. */
export interface CiEvidence {
  readonly records: JobRecords | undefined;
  readonly local: LocalReconcileOptions;
  readonly external: ReconcileOptions;
  readonly problems: readonly string[];
}

/**
 * In CI, every report is held to its records and every shard to its files.
 * Built from what the registry job holds: the records file `job-records.ts`
 * wrote, and the workflow it checked out. No records file is no evidence, and
 * every report is refused for it (I5).
 */
export function ciEvidence(records: JobRecords | undefined, workflow: string): CiEvidence {
  const { shards, problems } = shardAssignment(workflow);
  const local: LocalReconcileOptions = {
    assignment: shards,
    provenance: (shard) =>
      shard.file === undefined
        ? { ok: false, refusal: 'hand-over-unbound', detail: `shard ${shard.name}'s report: read from no file, so its bytes are bound to nothing` }
        : verifyProvenance(records, shardProducer(shard.name), shard.report.producedBy, sha256File(shard.file), `shard ${shard.name}'s report`),
  };
  const external: ReconcileOptions = {
    provenance: (name, report, file) => {
      const producer = PACKAGE_PRODUCERS[name];
      if (producer === undefined) {
        return { ok: false, refusal: 'hand-over-unbound', detail: `${name}'s report: no CI job hands over this package's report` };
      }
      return verifyProvenance(records, producer, report.producedBy, sha256File(file), `${name}'s report`);
    },
  };
  return { records, local, external, problems };
}

// ---------------------------------------------------------------------------
// The workflow's side: every producing job records what it hands over.

/** The workflow's jobs, each as its lines, key line included. */
function jobBlocks(workflow: string): string[][] {
  const lines = workflow.split(/\r?\n/u);
  const starts = lines.flatMap((line, i) => (/^ {2}[A-Za-z0-9_-]+:\s*$/u.test(bare(line)) ? [i] : []));
  return starts.map((start, n) => lines.slice(start, starts[n + 1] ?? lines.length));
}

/** The annotation command a producing job runs, up to the digest it computes. */
export function recordCommand(artifact: string): string {
  return `echo "::notice title=conformance report::${artifact} sha256=$(sha256sum `;
}

/**
 * Whether every job the registry counts a report from is in the workflow under
 * its producer's name, with the step that writes the report and the step that
 * records the report's digest. A producer the workflow lost would refuse every
 * report it handed over; this names the drift instead.
 */
export function producerWorkflowProblems(workflow: string): string[] {
  const blocks = jobBlocks(workflow);
  const problems: string[] = [];
  const check = (job: string, step: string, artifact: string): void => {
    const block = blocks.find((b) => b.some((line) => valueOf(line, 'name') === job && /^ {4}name:/u.test(bare(line))));
    if (block === undefined) {
      problems.push(`no job is named '${job}', and the registry counts its report`);
      return;
    }
    if (!block.some((line) => valueOf(line, 'name') === step && line.trimStart().startsWith('- name:'))) problems.push(`job '${job}' has no step '${step}'`);
    if (!block.some((line) => valueOf(line, 'run')?.startsWith(recordCommand(artifact)) === true)) {
      problems.push(`job '${job}' does not record the digest of ${artifact} with \`${recordCommand(artifact)}…\``);
    }
  };
  for (const producer of Object.values(PACKAGE_PRODUCERS)) check(producer.job, producer.step, producer.artifact);
  // The matrix's legs share one job, named and recorded through the matrix.
  check(shardProducer(MATRIX_SHARD).job, shardProducer(MATRIX_SHARD).step, shardProducer(MATRIX_SHARD).artifact);
  const after = shardProducer(AFTER_REPORTS_SHARD);
  check(after.job, after.step, after.artifact);
  return problems;
}
