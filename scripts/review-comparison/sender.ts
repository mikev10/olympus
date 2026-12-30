import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { findLeakedSecrets } from '../run-external-review.ts';
import type { CliResult, RunCliOptions } from '../review-runner/codex.ts';
import { runCli } from '../review-runner/codex.ts';
import { PAYLOAD_BYTES_CEILING } from '../review-runner/cost.ts';
import { outcomeOf, redactEnv, type Outcome } from '../review-runner/evidence.ts';
import { verifyIngestion } from '../review-runner/ingestion.ts';
import { bundleMarkers, verifyEcho } from '../review-runner/integrity.ts';
import { sha256 } from '../review-runner/payload.ts';
import { claudeArgv, claudeEnv, parseClaudeStream, resolveClaude, SYSTEM_PROMPT } from './claude-cli.ts';
import { METHOD_PATH, methodSha256, parseMethod } from './method.ts';
import { rebuildPayload, type PopulationEntry } from './population.ts';

/**
 * Sends one sampled pair's committed payload, unchanged, to the new reviewer,
 * and writes what came back under `docs/proof/r99/runs/`, never under
 * `docs/reviews/`, where a merge reads a unit's two reviews. Every refusal is
 * made before anything is sent, and writes nothing (I5).
 */

export const USAGE = 'usage: node scripts/review-comparison.ts <pair> <run> [--dry-run]';
export const SAMPLE_PATH = 'docs/proof/r99/sample.json';
export const RUNS_DIR = 'docs/proof/r99/runs';
export const REVIEWS_DIR = 'docs/reviews';
export const TIMEOUT_MS = 900_000;
/** A run that does not count is run once more under its number, and no more. */
export const ATTEMPTS_PER_RUN = 2;

export interface SendArgs {
  readonly pair: string;
  readonly run: number;
  readonly dryRun: boolean;
}

export function parseArgs(argv: readonly string[]): SendArgs {
  const dryRun = argv.includes('--dry-run');
  const rest = argv.filter((arg) => arg !== '--dry-run');
  const [pair, runText] = rest;
  if (rest.length !== 2 || pair === undefined || runText === undefined || !/^[1-9]\d*$/.test(runText)) throw new Error(USAGE);
  return { pair, run: Number(runText), dryRun };
}

export interface SenderDeps {
  readonly repoRoot: string;
  readonly homeDir: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly platform: NodeJS.Platform;
  /** Runs git in the repository; throws where git exits non-zero. */
  readonly git: (args: readonly string[]) => string;
  /** Starts the tool. The only way anything leaves the machine. */
  readonly runCli: (options: RunCliOptions) => Promise<CliResult>;
  readonly resolveClaude: () => string;
  /** An empty work folder outside any checkout. */
  readonly makeScratch: () => string;
  readonly removeScratch: (path: string) => void;
  readonly log: (line: string) => void;
}

export function defaultDeps(repoRoot: string): SenderDeps {
  return {
    repoRoot,
    homeDir: homedir(),
    env: process.env,
    platform: process.platform,
    git: (args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
    runCli,
    resolveClaude: () => resolveClaude(process.env, process.platform, homedir()),
    makeScratch: () => mkdtempSync(join(tmpdir(), 'factory-r99-scratch-')),
    removeScratch: (path) => {
      rmSync(path, { recursive: true, force: true });
    },
    log: (line) => {
      console.log(line);
    },
  };
}

export class Refusal extends Error {}

function refuse(why: string): never {
  throw new Refusal(`refused before sending: ${why}`);
}

interface SampleFile {
  readonly methodSha256: string;
  readonly reviewerModel: string;
  readonly pairs: readonly PopulationEntry[];
}

function readSample(text: string): SampleFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    refuse(`${SAMPLE_PATH} is not JSON`);
  }
  if (typeof parsed !== 'object' || parsed === null) refuse(`${SAMPLE_PATH} is not an object`);
  // JSON boundary: narrowed to an object above, and each field read is checked below.
  const sample = parsed as Partial<SampleFile>;
  if (typeof sample.methodSha256 !== 'string' || typeof sample.reviewerModel !== 'string' || !Array.isArray(sample.pairs)) {
    refuse(`${SAMPLE_PATH} lacks methodSha256, reviewerModel or pairs`);
  }
  return sample as SampleFile;
}

function assertCommittedAndPushed(deps: SenderDeps, path: string): void {
  let tracked: string;
  try {
    tracked = deps.git(['ls-files', '--error-unmatch', '--', path]);
  } catch {
    refuse(`${path} is not committed`);
  }
  if (tracked.trim() === '') refuse(`${path} is not committed`);
  if (deps.git(['status', '--porcelain', '--', path]).trim() !== '') refuse(`${path} has uncommitted changes`);
  const last = deps.git(['log', '-1', '--format=%H', '--', path]).trim();
  if (last === '') refuse(`no commit touches ${path}`);
  try {
    deps.git(['merge-base', '--is-ancestor', last, '@{u}']);
  } catch {
    refuse(`the commit that last touched ${path} is not pushed`);
  }
}

interface RunFiles {
  readonly stem: string;
  readonly reply: string;
  readonly manifest: string;
  readonly session: string;
}

function runFiles(pair: string, run: number, attempt?: number): RunFiles {
  const stem = `${pair}-run${String(run)}${attempt === undefined ? '' : `.attempt-${String(attempt)}`}`;
  return { stem, reply: `${stem}.md`, manifest: `${stem}.run.json`, session: `${stem}.session.jsonl` };
}

function recordedOutcome(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? (parsed as { outcome?: unknown }).outcome : undefined;
  } catch {
    return undefined;
  }
}

interface Prepared {
  readonly entry: PopulationEntry;
  readonly payload: string;
  readonly bundleText: string;
  readonly promptFile: string;
  readonly bundleFile: string;
  readonly methodHash: string;
  readonly model: string;
  readonly vendor: string;
  readonly requestsMade: number;
  readonly requestBound: number;
  readonly earlierAttempts: number;
}

/** Every refusal, in order. Nothing here sends or writes. */
export function prepare(args: SendArgs, deps: SenderDeps): Prepared {
  const at = (relative: string): string => join(deps.repoRoot, relative);
  for (const path of [METHOD_PATH, SAMPLE_PATH]) if (!existsSync(at(path))) refuse(`${path} does not exist`);
  const methodText = readFileSync(at(METHOD_PATH), 'utf8');
  const method = parseMethod(methodText);
  const methodHash = methodSha256(methodText);
  const sample = readSample(readFileSync(at(SAMPLE_PATH), 'utf8'));
  if (sample.methodSha256 !== methodHash) refuse(`${SAMPLE_PATH} was drawn under another method`);
  if (sample.reviewerModel !== method.reviewer.model) refuse(`${SAMPLE_PATH} names another reviewer`);
  for (const path of [METHOD_PATH, SAMPLE_PATH]) assertCommittedAndPushed(deps, path);

  const entry = sample.pairs.find((candidate) => candidate.pair === args.pair);
  if (entry === undefined) refuse(`${args.pair} is not in the committed sample`);
  if (args.run > method.runsPerBundle) refuse(`run ${String(args.run)} is past the method's ${String(method.runsPerBundle)} runs for each bundle`);

  const promptFile = `${args.pair}-review-prompt.txt`;
  const bundleFile = `${args.pair}-review-bundle.txt`;
  const read = (name: string): string | null => (existsSync(at(`${REVIEWS_DIR}/${name}`)) ? readFileSync(at(`${REVIEWS_DIR}/${name}`), 'utf8') : null);
  const promptText = read(promptFile);
  const bundleText = read(bundleFile);
  if (promptText === null || bundleText === null) refuse(`${args.pair} has no committed prompt and bundle`);
  const payload = rebuildPayload(promptText, bundleFile, bundleText);
  if (payload === null) refuse(`the payload of ${args.pair} cannot be rebuilt`);
  const payloadHash = sha256(payload);
  for (const family of ['codex', 'gemini']) {
    const manifest = read(`${args.pair}-review-${family}.run.json`);
    const recorded = manifest === null ? null : (JSON.parse(manifest) as { payloadSha256?: unknown }).payloadSha256;
    if (recorded !== payloadHash) refuse(`the payload built is not the one the ${family} manifest records`);
  }
  if (payloadHash !== entry.payloadSha256) refuse('the payload built is not the one the sample records');
  const payloadBytes = Buffer.byteLength(payload, 'utf8');
  if (payloadBytes > PAYLOAD_BYTES_CEILING) refuse(`the payload is ${String(payloadBytes)} bytes, over the runner's ceiling of ${String(PAYLOAD_BYTES_CEILING)}`);

  const runsDir = at(RUNS_DIR);
  const onDisk = existsSync(runsDir) ? readdirSync(runsDir) : [];
  const requestsMade = onDisk.filter((name) => name.endsWith('.run.json')).length;
  if (requestsMade >= method.requestBound) refuse(`${String(requestsMade)} requests are recorded, and the method's bound is ${String(method.requestBound)}`);

  const files = runFiles(args.pair, args.run);
  const earlierAttempts = onDisk.filter((name) => name.startsWith(`${files.stem}.attempt-`) && name.endsWith('.run.json')).length;
  if (onDisk.includes(files.manifest)) {
    const outcome = recordedOutcome(readFileSync(join(runsDir, files.manifest), 'utf8'));
    if (outcome === 'counted') refuse(`${files.manifest} already records a counted review`);
    if (outcome === undefined) refuse(`${files.manifest} cannot be read`);
    if (earlierAttempts + 1 >= ATTEMPTS_PER_RUN) refuse(`run ${String(args.run)} of ${args.pair} has had its ${String(ATTEMPTS_PER_RUN)} attempts`);
  }

  return {
    entry,
    payload,
    bundleText,
    promptFile,
    bundleFile,
    methodHash,
    model: method.reviewer.model,
    vendor: method.reviewer.vendor,
    requestsMade,
    requestBound: method.requestBound,
    earlierAttempts: onDisk.includes(files.manifest) ? earlierAttempts + 1 : 0,
  };
}

export interface SendResult {
  readonly outcome: Outcome | 'dry-run';
  /** The run showed a key in place of the subscription: the unit stops. */
  readonly billed: boolean;
}

export async function send(args: SendArgs, deps: SenderDeps): Promise<SendResult> {
  const p = prepare(args, deps);
  const command = deps.resolveClaude();
  const argv = claudeArgv(p.model);
  const env = claudeEnv(deps.env);
  deps.log(`pair     ${args.pair} (unit ${p.entry.unit}), run ${String(args.run)}`);
  deps.log(`payload  ${p.entry.payloadSha256}, ${String(p.entry.payloadBytes)} bytes`);
  deps.log(`method   ${p.methodHash}`);
  deps.log(`command  ${command} ${argv.map((arg) => JSON.stringify(arg)).join(' ')} < payload`);
  deps.log(`env      ${Object.keys(env).sort().join(', ')}`);
  deps.log(`requests ${String(p.requestsMade)} recorded; ${String(p.requestBound - p.requestsMade)} left under the bound of ${String(p.requestBound)}`);
  if (args.dryRun) {
    deps.log('dry run: nothing sent');
    return { outcome: 'dry-run', billed: false };
  }

  const runsDir = join(deps.repoRoot, RUNS_DIR);
  mkdirSync(runsDir, { recursive: true });
  const files = runFiles(args.pair, args.run);
  if (p.earlierAttempts > 0) {
    const archived = runFiles(args.pair, args.run, p.earlierAttempts);
    for (const key of ['reply', 'manifest', 'session'] as const) {
      if (existsSync(join(runsDir, files[key]))) renameSync(join(runsDir, files[key]), join(runsDir, archived[key]));
    }
  }

  const scratch = deps.makeScratch();
  let manifest: Record<string, unknown>;
  let replyBytes: Buffer | null = null;
  let session: string;
  let billed: boolean;
  try {
    const workDirBefore = readdirSync(scratch);
    const version = await deps.runCli({ command, args: ['--version'], cwd: scratch, env, stdin: '', timeoutMs: 30_000 });
    const cliVersion = version.stdout.trim();
    const startedAt = new Date();
    const result = await deps.runCli({ command, args: argv, cwd: scratch, env, stdin: p.payload, timeoutMs: TIMEOUT_MS });
    const endedAt = new Date();
    const run = parseClaudeStream(result.stdout, p.model);
    const faults = [...run.faults];
    billed = run.apiKeySource !== null && run.apiKeySource !== 'none';
    const reply = run.reply;
    session = run.session;
    if (reply !== null) {
      const leaked = findLeakedSecrets([reply, session], Object.fromEntries(Object.entries(deps.env).filter((pair): pair is [string, string] => pair[1] !== undefined)));
      if (leaked.length > 0) {
        faults.push(`the reply or the session record holds the value of ${leaked.join(', ')}, so neither was written`);
        session = '';
      } else {
        replyBytes = Buffer.from(reply, 'utf8');
      }
    }
    const ingestion = verifyIngestion(p.entry.payloadBytes, run.inputTokens);
    const integrity = verifyEcho(bundleMarkers(p.bundleText), reply ?? '');
    const facts = {
      invocation: {
        kind: 'agent' as const,
        command,
        argv,
        envNames: Object.keys(env).sort(),
        envOverrides: redactEnv(env),
        modelRequested: p.model,
        agentSha256: sha256(SYSTEM_PROMPT),
        toolSteps: run.toolSteps,
        streamFaults: faults,
      },
      modelReported: run.model,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      recordedApprovalPolicy: null,
      ingestion,
      integrity,
    };
    manifest = {
      comparison: 'R99',
      pair: args.pair,
      unit: p.entry.unit,
      run: args.run,
      attempt: p.earlierAttempts + 1,
      vendor: p.vendor,
      methodSha256: p.methodHash,
      artifacts: { promptFile: p.promptFile, bundleFile: p.bundleFile },
      ...facts,
      workDirBefore,
      loaded: run.loaded,
      apiKeySource: run.apiKeySource,
      allowance: run.allowance,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationMs: endedAt.getTime() - startedAt.getTime(),
      cliVersion,
      tokenUsage: run.usage,
      payloadSha256: p.entry.payloadSha256,
      payloadBytes: p.entry.payloadBytes,
      postRunFileCount: readdirSync(scratch).length,
      bundleSha256: sha256(p.bundleText),
      replySha256: replyBytes === null ? null : sha256(replyBytes),
      outcome: outcomeOf(facts),
    };
  } finally {
    deps.removeScratch(scratch);
  }

  if (replyBytes !== null) writeFileSync(join(runsDir, files.reply), replyBytes);
  if (session !== '') writeFileSync(join(runsDir, files.session), `${session}\n`);
  writeFileSync(join(runsDir, files.manifest), `${JSON.stringify(manifest, null, 2)}\n`);
  const outcome = manifest.outcome as Outcome;
  deps.log(`outcome  ${outcome}`);
  for (const fault of (manifest.invocation as { streamFaults: readonly string[] }).streamFaults) deps.log(`  fault  ${fault}`);
  if (billed) deps.log('STOP: this run did not use the subscription. Nothing more is sent until the maintainer says how.');
  return { outcome, billed };
}

