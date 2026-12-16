/**
 * What GitHub recorded about the jobs that handed the registry its reports
 * (R108, #413).
 *
 * A report is written by a job that runs the change, and before this unit any
 * job of the run could upload an artifact under another job's name or save a
 * cache under another job's key. GitHub keeps two records per job that no
 * other job's steps can write: the conclusion of each of its steps, and the
 * annotations its own log produced. Each job that hands over a report writes
 * one annotation naming the report and the SHA-256 of its bytes
 * (`REPORT_ANNOTATION_TITLE`). The registry job runs this file, as its own
 * process, before the evaluation: it reads those records through GitHub's API
 * for this run and for every run a downloaded report says produced it, and
 * writes them to `RECORDS_FILE`. The evaluation reads that file and nothing
 * from the network (`provenance.ts`).
 *
 * It imports only Node's own modules, so the registry job runs it with `node`
 * and nothing a change to an application package could have written loads
 * with it. I8.registry-evaluation-loads-no-application-code holds it to that.
 *
 * Every value a report supplies is data from a job that ran the change: a run
 * id is fetched only when it is digits, and at most `MAX_RUNS` runs are. A
 * report that names a run this file did not fetch is refused at the
 * evaluation for want of its record, never accepted.
 *
 * usage (in CI): node packages/conformance/src/kit/job-records.ts
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Where the records are written, relative to the conformance package. */
export const RECORDS_FILE = '.conformance/job-records.json';

/** The annotation title a job that hands over a report writes, and the message's shape. */
export const REPORT_ANNOTATION_TITLE = 'conformance report';
const REPORT_MESSAGE = /^([a-z0-9][a-z0-9-]*) sha256=([0-9a-f]{64})$/u;

/** The workflow whose runs may produce a report the registry counts. */
export const CI_WORKFLOW = '.github/workflows/ci.yml';

/** The most runs fetched: this run, and the runs the kept reports name. */
export const MAX_RUNS = 8;

export const JOB_RECORDS_VERSION = 1;

/** The run that wrote a report, as the reporters record it in CI. */
export interface ProducedBy {
  readonly runId: string;
  readonly runAttempt: number;
}

export interface StepRecord {
  readonly name: string;
  /** `success`, `failure`, `skipped`, `cancelled`, or null while it runs. */
  readonly conclusion: string | null;
}

/** One report a job's annotation says it handed over. */
export interface HandedOver {
  readonly artifact: string;
  readonly sha256: string;
}

export interface JobRecord {
  readonly id: number;
  readonly name: string;
  readonly runAttempt: number;
  readonly status: string;
  /**
   * When it started and finished. A re-run of failed jobs lists every job
   * that had passed again, under the new attempt and a new id, with the same
   * two times and the same steps and none of its annotations; the two times
   * are how a copy is told from the job that ran (`provenance.ts`).
   */
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly steps: readonly StepRecord[];
  readonly reports: readonly HandedOver[];
}

export interface RunRecord {
  readonly runId: string;
  /** The workflow file the run executed. */
  readonly path: string;
  /** Whether the run's head repository is this repository, and not a fork. */
  readonly sameRepository: boolean;
  readonly jobs: readonly JobRecord[];
}

export interface JobRecords {
  readonly version: number;
  /** The run the evaluation is part of. */
  readonly runId: string;
  /** Whether this run is a fork's pull request, which runs the fork's own workflow file. */
  readonly fork: boolean;
  readonly runs: readonly RunRecord[];
  /**
   * Runs a report named that GitHub answered it does not have: deleted, or
   * past its retention. Only the report naming one is refused for it.
   */
  readonly unavailable?: readonly string[];
}

/** Digits only: a run id is a number GitHub assigned, and anything else is not fetched. */
export function isRunId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9]{1,20}$/u.test(value);
}

/** The run a report says produced it, or undefined when it names none or names one malformed. */
export function producedByOf(value: unknown): ProducedBy | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record: Record<string, unknown> = { ...value };
  const { runId, runAttempt } = record;
  if (!isRunId(runId) || typeof runAttempt !== 'number' || !Number.isInteger(runAttempt) || runAttempt < 1) return undefined;
  return { runId, runAttempt };
}

/** The run a reporter is writing in, from the variables GitHub sets on every step; undefined off CI. */
export function producedByFromEnvironment(env: NodeJS.ProcessEnv = process.env): ProducedBy | undefined {
  if (env.GITHUB_ACTIONS !== 'true') return undefined;
  return producedByOf({ runId: env.GITHUB_RUN_ID, runAttempt: Number(env.GITHUB_RUN_ATTEMPT) });
}

/** The reports a job's annotations say it handed over: notices under the title, in the message's shape. */
export function handedOverIn(annotations: readonly unknown[]): HandedOver[] {
  const out: HandedOver[] = [];
  for (const annotation of annotations) {
    if (typeof annotation !== 'object' || annotation === null) continue;
    const record: Record<string, unknown> = { ...annotation };
    if (record.annotation_level !== 'notice' || record.title !== REPORT_ANNOTATION_TITLE || typeof record.message !== 'string') continue;
    const match = REPORT_MESSAGE.exec(record.message);
    if (match?.[1] !== undefined && match[2] !== undefined) out.push({ artifact: match[1], sha256: match[2] });
  }
  return out;
}

/** Every report file the registry job downloaded: each package's `run.json` and each shard's artifact. */
export function downloadedReports(workspace: string): string[] {
  const files: string[] = [];
  const packages = join(workspace, 'packages');
  const dirs = (dir: string): string[] =>
    existsSync(dir) ? readdirSync(dir).map((d) => join(dir, d)).filter((d) => statSync(d).isDirectory()) : [];
  for (const dir of [...dirs(packages), ...dirs(join(packages, 'drivers'))]) {
    const report = join(dir, '.conformance', 'run.json');
    if (existsSync(report)) files.push(report);
  }
  for (const artifact of dirs(join(packages, 'conformance', '.conformance', 'registry'))) {
    for (const file of readdirSync(artifact)) if (file.endsWith('.json')) files.push(join(artifact, file));
  }
  return files;
}

/** The runs the downloaded reports say produced them, in the order first named. */
export function namedRuns(files: readonly string[]): string[] {
  const runs: string[] = [];
  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) continue;
    const produced = producedByOf(field(parsed, 'producedBy'));
    if (produced !== undefined && !runs.includes(produced.runId)) runs.push(produced.runId);
  }
  return runs;
}

/** A GET against GitHub's REST API, answering the parsed body. */
export type Get = (path: string) => Promise<unknown>;

/** GitHub answered a request with something other than success. */
export class GitHubAnswerError extends Error {
  // Fields, not parameter properties: CI runs this file under Node's type
  // stripping, which refuses TypeScript it cannot simply erase.
  readonly path: string;
  readonly status: number;

  constructor(path: string, status: number) {
    super(`job-records: GET ${path} answered ${String(status)}`);
    this.path = path;
    this.status = status;
  }
}

/** Not found, or gone: what GitHub answers for a run deleted or past its retention. */
const GONE = [404, 410];

/** Every item of a paged list, read `per_page=100` at a time. */
async function paged(get: Get, path: string, key: string | undefined): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let page = 1; page <= 20; page++) {
    const body = await get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${String(page)}`);
    const items: unknown = key === undefined ? body : typeof body === 'object' && body !== null ? { ...body }[key] : undefined;
    if (!Array.isArray(items)) throw new Error(`job-records: ${path} answered no list`);
    out.push(...(items as unknown[]));
    if (items.length < 100) return out;
  }
  throw new Error(`job-records: ${path} has more than 2000 items`);
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? { ...value }[key] : undefined;
}

/** One run's records: its workflow file, whether its head is this repository, and each job's steps and reports. */
export async function readRun(get: Get, repository: string, runId: string): Promise<RunRecord> {
  const run = await get(`/repos/${repository}/actions/runs/${runId}`);
  const path = field(run, 'path');
  const repo = field(field(run, 'repository'), 'id');
  const head = field(field(run, 'head_repository'), 'id');
  const jobs: JobRecord[] = [];
  for (const job of await paged(get, `/repos/${repository}/actions/runs/${runId}/jobs?filter=all`, 'jobs')) {
    const id = field(job, 'id');
    const name = field(job, 'name');
    const runAttempt = field(job, 'run_attempt');
    const status = field(job, 'status');
    const steps = field(job, 'steps');
    const startedAt = field(job, 'started_at');
    const completedAt = field(job, 'completed_at');
    if (typeof id !== 'number' || typeof name !== 'string' || typeof runAttempt !== 'number' || typeof status !== 'string') {
      throw new Error(`job-records: run ${runId} lists a job without an id, a name, an attempt, or a status`);
    }
    const stepRecords: StepRecord[] = (Array.isArray(steps) ? steps : []).map((step: unknown) => {
      const stepName = field(step, 'name');
      const conclusion = field(step, 'conclusion');
      return { name: typeof stepName === 'string' ? stepName : '', conclusion: typeof conclusion === 'string' ? conclusion : null };
    });
    // A job still running has written no record yet that the evaluation reads.
    const reports = status === 'completed' ? handedOverIn(await paged(get, `/repos/${repository}/check-runs/${String(id)}/annotations`, undefined)) : [];
    jobs.push({
      id,
      name,
      runAttempt,
      status,
      startedAt: typeof startedAt === 'string' ? startedAt : null,
      completedAt: typeof completedAt === 'string' ? completedAt : null,
      steps: stepRecords,
      reports,
    });
  }
  return { runId, path: typeof path === 'string' ? path : '', sameRepository: typeof repo === 'number' && repo === head, jobs };
}

/** This run's records and those of every run the reports name, up to `MAX_RUNS`. */
export async function readJobRecords(get: Get, repository: string, runId: string, named: readonly string[]): Promise<JobRecords> {
  const ids = [runId, ...named.filter((id) => id !== runId)].slice(0, MAX_RUNS);
  const runs: RunRecord[] = [];
  const unavailable: string[] = [];
  for (const id of ids) {
    try {
      runs.push(await readRun(get, repository, id));
    } catch (error) {
      // An earlier run GitHub no longer has binds nothing, and refuses only
      // the report naming it (codex-5, gemini-2). This run, or any other
      // answer, stops the step, and every report is refused for want of records.
      if (id === runId || !(error instanceof GitHubAnswerError) || !GONE.includes(error.status)) throw error;
      unavailable.push(id);
    }
  }
  // A fork's pull request is a run whose head is another repository; the
  // head repository being a fork of something says nothing (gemini-6).
  const fork = runs.find((run) => run.runId === runId)?.sameRepository !== true;
  return { version: JOB_RECORDS_VERSION, runId, fork, runs, unavailable };
}

async function main(): Promise<void> {
  const { GH_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: runId, GITHUB_API_URL: api } = process.env;
  if (token === undefined || token === '' || repository === undefined || !/^[\w.-]+\/[\w.-]+$/u.test(repository) || !isRunId(runId)) {
    throw new Error('job-records: needs GH_TOKEN, GITHUB_REPOSITORY, and GITHUB_RUN_ID, as a CI step has them');
  }
  const base = api ?? 'https://api.github.com';
  const get: Get = async (path) => {
    const response = await fetch(`${base}${path}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    });
    if (!response.ok) throw new GitHubAnswerError(path, response.status);
    const body: unknown = await response.json();
    return body;
  };
  const conformance = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const workspace = resolve(conformance, '..', '..');
  const records = await readJobRecords(get, repository, runId, namedRuns(downloadedReports(workspace)));
  const out = join(conformance, RECORDS_FILE);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(records, null, 2)}\n`, 'utf8');
  const jobs = records.runs.reduce((n, run) => n + run.jobs.length, 0);
  process.stdout.write(`job-records: ${String(records.runs.length)} run(s), ${String(jobs)} job(s), written to ${RECORDS_FILE}\n`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
