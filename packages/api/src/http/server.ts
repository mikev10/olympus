/**
 * The runtime as a service over HTTP (I9). It serves the run lifecycle —
 * create, status, approve, cancel, and an event stream — and nothing it does
 * reads a terminal, argv, or the process's streams: its host constructs it,
 * hands it the components and the local token, and tells it where to listen.
 * Every route needs the local token except `POST /events/<subscription>`,
 * which a delivery's signature authenticates instead (R22).
 *
 * The components are the host's (D-P9-01). The policy is read from the file
 * the host names, through the hardened loader, on every create. Run state is
 * the Vault's; this server keeps in memory only what routes events to open
 * streams and which runs it is driving now.
 */
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { isAbsolute } from 'node:path';
import { DRAFT_STATIONS, isApprovalKey, isRunTemplate, type CandidateId, type DraftStation, type RunCancellation, type RunId, type RunState, type TaskId } from '@olympus-ai/core';
import { MAX_DELIVERY_BYTES } from '@olympus-ai/triggers';
import { DISMISSAL_CAUSES, PROPOSAL_DISMISSAL_CAUSES, UNSUBSCRIBED_BUCKET, isNoRunState, type AdmissionRecord, type AttemptFailure, type CandidateRecord, type DismissalCause, type IntakeEntry, type ProposalDismissalCause } from '@olympus-ai/vault';
import { ChatPoster, type ChatTransport } from '../chat-post.js';
import { Intake, type DeliveryOutcome, type SecretSource } from '../intake.js';
import { startSchedules, type Scheduler } from '../schedule.js';
import { NightlyJobs, type NightlyTarget } from '../nightly.js';

import { awaitingKey, readDraft } from '../draft-view.js';
import { loadPolicyFile } from '../policy-file.js';
import { summarize } from '@olympus-ai/readiness';
import type { ReadinessScanner } from '../readiness-scan.js';
import { admitRun, approveStation, cancelRun, rejectDraft, resumeRun, runStanding, type DriveHooks, type RunOutcome } from '../run.js';
import { imageFor, type BuiltGraph } from '../graph.js';
import { runReport, type RunReport } from '../report.js';
import { outcomes, readRunRecords, type OutcomeWindow } from '../outcomes.js';
import { removeDiscarded, type LeftBehind } from '../workspace.js';
import { dismissFinding, listFindings } from '../findings.js';
import { dismissProposal, listProposals } from '../learning.js';
import { telemetryOf, type TelemetryExport } from '../telemetry.js';
import { answerHeaders, PreviewClosed, Previews } from '../preview.js';
import type { ApproveBody, BugFixIntentBody, CandidateSummary, CandidateView, CreateRunBody, DismissBody, CreatedRun, DeliveryAnswer, DraftView, DriveEnd, ErrorBody, ErrorCode, PreviewClosedView, PreviewView, ReadinessBody, RejectBody, RunEvent, RunView } from './wire.js';

export interface ApiServerOptions {
  readonly components: BuiltGraph;
  /** The local token every request must bear. At least 32 characters; a shorter one is refused at construction. */
  readonly token: string;
  /** Who a request bearing the token is, as approvals and cancellations record it. */
  readonly principal: string;
  /** The `policy.yaml` every run is admitted under. */
  readonly policyFile: string;
  /** The roles directory every run's seats are compiled from at admission, read again for each run (D-A-RC-01). */
  readonly rolesDirectory: string;
  /** The rubrics directory a drafting run's critics are given, read at each such run's admission (R19); null where the server drafts nothing. */
  readonly rubricsDirectory?: string | null;
  /**
   * Where a subscription's secret is read from, on the host (D-A-TF-05). Only
   * a name with the webhook prefix is asked for; absent, no delivery verifies.
   */
  readonly secrets?: SecretSource;
  /**
   * Where a chat grant's token is read from, on the host (R33). Only a name with the chat token's prefix is asked
   * for; absent, a granted post is recorded as failed for want of one and no request is made.
   */
  readonly chatTokens?: SecretSource;
  /** What sends a chat post's request to its one fixed address; absent, `fetch`. A test stands a listener there. */
  readonly chatTransport?: ChatTransport;
  /**
   * The checkout and branch the `nightly-security` job scans: the target's
   * default branch (R13a, D-R13a-04). Absent or null, that job is refused
   * `no-target`, never run over something else.
   */
  readonly nightlyTarget?: NightlyTarget | null;
  /**
   * The readiness scan `GET /readiness` runs (R35, #125). Absent or null, the
   * route is refused: a server over stub components has no repository to scan.
   */
  readonly readiness?: ReadinessScanner | null;
  /**
   * Where the service writes one line per failed attempt, for the host to
   * log (#149, D-R36a-06). The service touches no stream itself (I9).
   */
  readonly log?: (line: string) => void;
}

/** Control characters spaced out, so a line logged stays one line. */
function flat(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f]+/gu, ' ');
}

/**
 * One line for a directory a discard left that the service's start-up could not remove either (R109). Its path holds
 * names read from the store and its reason an error's message, so both are flattened as an attempt's line is (gemini-6).
 */
export function leftLine(left: LeftBehind): string {
  const then = left.retried === 'at-host-start' ? 'tried again when the service next starts' : 'remove it by hand';
  return `a refused run's directory ${flat(left.directory)} could not be removed (${flat(left.reason)}); ${then}`;
}

/**
 * One line a failed attempt is logged as. Control characters in every text it interpolates are spaced out, so it
 * stays one line: the failure's detail is a model's or a container's output, the layer an adapter's, and a task id
 * the requester's, admitted with no character class (gemini-2).
 */
export function attemptLine(runId: RunId, task: TaskId, failure: AttemptFailure): string {
  return `run ${runId} task ${flat(task)}: attempt failed (${failure.source} ${flat(failure.layer)}, retry ${String(failure.retries)}): ${flat(failure.untrustedDetail)}`;
}

export interface ApiServer {
  /** Resolves with the URL the server is reachable at. */
  listen(port: number, host: string): Promise<string>;
  /** Stops accepting, ends open streams, and waits for every drive in flight to finish. */
  close(): Promise<void>;
}

const MAX_BODY_BYTES = 64 * 1024;
/** The shortest local token the server accepts; start-up checks it too, beside every other problem. */
export const MIN_TOKEN_LENGTH = 32;

interface Tracked {
  drive: Promise<void> | null;
  cancel: RunCancellation | null;
  lastOutcome: DriveEnd | null;
  readonly streams: Set<(event: RunEvent) => void>;
}

class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly refusal: unknown;

  constructor(status: number, code: ErrorCode, message: string, refusal?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.refusal = refusal;
  }
}

function digest(text: string): Buffer {
  return createHash('sha256').update(text, 'utf8').digest();
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'unknown error';
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function sendError(res: ServerResponse, error: HttpError): void {
  const body: ErrorBody = error.refusal === undefined
    ? { error: error.code, message: error.message }
    : { error: error.code, message: error.message, refusal: error.refusal };
  if (error.status === 401) res.setHeader('www-authenticate', 'Bearer');
  send(res, error.status, body);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    length += buffer.byteLength;
    if (length > MAX_BODY_BYTES) throw new HttpError(413, 'too-large', `the request body exceeds ${String(MAX_BODY_BYTES)} bytes`);
    chunks.push(buffer);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed;
  } catch {
    throw new HttpError(400, 'bad-request', 'the request body is not JSON');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Default deny on the wire too: a key the body does not define is refused, not ignored. */
function exactKeys(value: Record<string, unknown>, keys: readonly string[], at: string): void {
  const extra = Object.keys(value).filter((key) => !keys.includes(key));
  const missing = keys.filter((key) => !Object.hasOwn(value, key));
  if (extra.length > 0 || missing.length > 0) {
    const parts = [...missing.map((k) => `missing ${at}${k}`), ...extra.map((k) => `unknown ${at}${k}`)];
    throw new HttpError(400, 'bad-request', parts.join('; '));
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

/** `POST /readiness`: the manifest whose security checks are run before the scan, and optionally the revision (R64). */
function readinessBody(value: unknown): ReadinessBody {
  if (!isRecord(value)) throw new HttpError(400, 'bad-request', 'the body must be an object');
  const { revision, ...required } = value;
  exactKeys(required, ['manifest'], '');
  const { manifest } = required;
  if (typeof manifest !== 'string') throw new HttpError(400, 'bad-request', "manifest is the verification manifest's path in the workspace");
  if (revision !== undefined && (typeof revision !== 'string' || revision === '')) throw new HttpError(400, 'bad-request', 'revision must be a non-empty string');
  return revision === undefined ? { manifest } : { manifest, revision };
}

function createBody(value: unknown): CreateRunBody {
  if (!isRecord(value)) throw new HttpError(400, 'bad-request', 'the body must be an object');
  // `intent` is the person's text a drafted spec is drafted from (R19); `candidate`, the intake candidate the run is admitted from (R22).
  // `template` names the run's template, and with `bug-fix` the intent is its three parts (A-R16-02).
  const { intent, candidate, template, ...required } = value;
  if (candidate !== undefined && (typeof candidate !== 'string' || !/^[0-9a-f]{64}$/.test(candidate))) throw new HttpError(400, 'bad-request', 'candidate is the id of an intake candidate');
  exactKeys(required, ['workspace', 'baseCommit', 'requestedLevel', 'artifacts', 'approvedCostUsd'], '');
  if (template !== undefined && !isRunTemplate(template)) throw new HttpError(400, 'bad-request', "template is a run template: 'bug-fix'");
  let bugFix: BugFixIntentBody | undefined;
  // The shape is read whatever the body names: a run from a candidate takes the candidate's template without naming it,
  // so admission, which resolves the template, decides whether the shape fits (codex-2).
  if (template === 'bug-fix' && intent !== undefined && !isRecord(intent)) throw new HttpError(400, 'bad-request', 'a bug-fix intent is { steps, actual, expected }');
  if (isRecord(intent)) {
    exactKeys(intent, ['steps', 'actual', 'expected'], 'intent.');
    const { steps, actual, expected } = intent;
    // Each part is checked again at admission, which names a blank one; here only its type.
    if (typeof steps !== 'string' || typeof actual !== 'string' || typeof expected !== 'string') throw new HttpError(400, 'bad-request', 'intent.steps, intent.actual, and intent.expected are strings');
    bugFix = { steps, actual, expected };
  } else if (intent !== undefined && (typeof intent !== 'string' || intent.trim() === '')) throw new HttpError(400, 'bad-request', 'intent is the text a drafted spec is drafted from');
  const { workspace, baseCommit, requestedLevel, artifacts, approvedCostUsd } = required;
  if (typeof workspace !== 'string' || !isAbsolute(workspace)) throw new HttpError(400, 'bad-request', 'workspace must be an absolute path on the server');
  if (typeof baseCommit !== 'string' || baseCommit === '') throw new HttpError(400, 'bad-request', 'baseCommit must be a non-empty string');
  if (requestedLevel !== 0 && requestedLevel !== 1 && requestedLevel !== 2 && requestedLevel !== 3) {
    throw new HttpError(400, 'bad-request', 'requestedLevel must be 0, 1, 2, or 3');
  }
  if (approvedCostUsd !== null && (typeof approvedCostUsd !== 'number' || !Number.isFinite(approvedCostUsd))) {
    throw new HttpError(400, 'bad-request', 'approvedCostUsd must be a number or null');
  }
  if (!isRecord(artifacts)) throw new HttpError(400, 'bad-request', 'artifacts must be an object');
  // `specParts` and `acceptanceManifest` are optional: a spec admitted without its security part is refused at the
  // `spec` exit, naming the part (R17), and an acceptance manifest sits beside supplied tests or not at all (R19).
  const { specParts, acceptanceManifest, ...listed } = artifacts;
  exactKeys(listed, ['spec', 'acceptanceTests', 'verificationManifest', 'taskGraph'], 'artifacts.');
  const { spec, acceptanceTests, verificationManifest, taskGraph } = listed;
  const listOrDraft = (v: unknown): v is string[] | 'draft' => v === 'draft' || isStringArray(v);
  if (!listOrDraft(spec) || !listOrDraft(acceptanceTests) || typeof verificationManifest !== 'string' || typeof taskGraph !== 'string') {
    throw new HttpError(400, 'bad-request', "artifacts: spec and acceptanceTests are string arrays or 'draft'; verificationManifest and taskGraph are strings");
  }
  if (acceptanceManifest !== undefined && typeof acceptanceManifest !== 'string') throw new HttpError(400, 'bad-request', 'artifacts.acceptanceManifest is a string');
  let parts: { security?: string; runRequirements?: string; questions?: string } | undefined;
  if (specParts !== undefined) {
    if (!isRecord(specParts)) throw new HttpError(400, 'bad-request', 'artifacts.specParts must be an object');
    const { security, runRequirements, questions, ...rest } = specParts;
    exactKeys(rest, [], 'artifacts.specParts.');
    for (const [name, part] of [['security', security], ['runRequirements', runRequirements], ['questions', questions]] as const) {
      if (part !== undefined && typeof part !== 'string') throw new HttpError(400, 'bad-request', `artifacts.specParts.${name} is a string`);
    }
    parts = {
      ...(typeof security === 'string' ? { security } : {}),
      ...(typeof runRequirements === 'string' ? { runRequirements } : {}),
      ...(typeof questions === 'string' ? { questions } : {}),
    };
  }
  return {
    workspace,
    baseCommit,
    requestedLevel,
    artifacts: {
      spec,
      acceptanceTests,
      verificationManifest,
      taskGraph,
      ...(typeof acceptanceManifest === 'string' ? { acceptanceManifest } : {}),
      ...(parts === undefined ? {} : { specParts: parts }),
    },
    approvedCostUsd,
    ...(bugFix !== undefined ? { intent: bugFix } : typeof intent === 'string' ? { intent } : {}),
    ...(typeof candidate === 'string' ? { candidate: candidate as CandidateId } : {}),
    ...(template === 'bug-fix' ? { template } : {}),
  };
}

function dismissBody(value: unknown): DismissBody {
  if (!isRecord(value)) throw new HttpError(400, 'bad-request', 'the body must be an object');
  exactKeys(value, ['cause'], '');
  const { cause } = value;
  if (typeof cause !== 'string' || !DISMISSAL_CAUSES.includes(cause as DismissalCause)) {
    throw new HttpError(400, 'bad-request', `cause is one of ${DISMISSAL_CAUSES.join(', ')}; a dismissal carries no text`);
  }
  return { cause: cause as DismissalCause };
}

/** A proposal's dismissal: a cause from its own closed set, and no text (R11, D-R11-14). */
function proposalDismissBody(value: unknown): { readonly cause: ProposalDismissalCause } {
  if (!isRecord(value)) throw new HttpError(400, 'bad-request', 'the body must be an object');
  exactKeys(value, ['cause'], '');
  const { cause } = value;
  if (typeof cause !== 'string' || !PROPOSAL_DISMISSAL_CAUSES.includes(cause as ProposalDismissalCause)) {
    throw new HttpError(400, 'bad-request', `cause is one of ${PROPOSAL_DISMISSAL_CAUSES.join(', ')}; a dismissal carries no text`);
  }
  return { cause: cause as ProposalDismissalCause };
}

/** How much of a refused delivery's body is read for nothing, past the refusal, before the connection is let go (A-R96-01). */
export const REFUSED_DRAIN_BYTES = 4 * MAX_DELIVERY_BYTES;

/** How long a refused delivery's body may take to arrive before the connection is let go, however few bytes it holds (A-R96-04). */
export const REFUSED_DRAIN_MS = 10_000;

/** How long a let-go connection is still read after the server ends its side, before it is destroyed (A-R96-01). */
export const REFUSED_LINGER_MS = 2_000;

/**
 * Connections whose server side was ended after a refusal. Nothing more sent
 * on one is dispatched: its answer could not be written, so what the request
 * did would go unanswered (A-R96-04).
 */
const endedAfterRefusal = new WeakSet<Socket>();

/**
 * Reads and throws away the rest of a refused delivery's body, buffering and
 * parsing none of it, so the answer is written before the connection closes
 * (A-R96-01). A body that ends within `REFUSED_DRAIN_BYTES` and
 * `REFUSED_DRAIN_MS` keeps the connection, as any answered request does:
 * closing it as the body's last byte arrives loses the answer to a client
 * still finishing its write (#366). A body declared past the bound, one read
 * past it, or one still arriving at the deadline is let go: once the answer is
 * written, the server ends its own side, reads on until the sender ends or
 * `REFUSED_LINGER_MS` passes, then destroys the socket. That bounds how long a
 * sender holds the connection. It makes a reset before the sender reads the
 * answer unlikely, not impossible: a sender can still stop reading (A-R96-04).
 */
function discard(req: IncomingMessage, res: ServerResponse): void {
  const socket = req.socket;
  let seen = 0;
  let letGo = false;
  const linger = (): void => {
    endedAfterRefusal.add(socket);
    const close = (): void => {
      socket.destroy();
    };
    const timer = setTimeout(close, REFUSED_LINGER_MS);
    timer.unref();
    socket.once('close', () => {
      clearTimeout(timer);
    });
    socket.once('end', close);
    socket.end();
  };
  const letItGo = (): void => {
    if (letGo) return;
    letGo = true;
    clearTimeout(deadline);
    if (res.writableFinished) linger();
    else res.once('finish', linger);
  };
  const deadline = setTimeout(letItGo, REFUSED_DRAIN_MS);
  deadline.unref();
  const arrived = (): void => {
    clearTimeout(deadline);
  };
  req.once('end', arrived);
  req.once('close', arrived);
  const declared = Number(req.headers['content-length'] ?? '0');
  if (Number.isFinite(declared) && declared > REFUSED_DRAIN_BYTES) letItGo();
  req.on('data', (chunk: Buffer) => {
    seen += chunk.byteLength;
    if (seen > REFUSED_DRAIN_BYTES) letItGo();
  });
  req.resume();
}

/**
 * Reads a delivery's body, held to `cap` while it is read: a body over it is
 * never buffered past the cap, and is refused as oversize (D-A-TF-06). Read by
 * its events rather than iterated: leaving a `for await` early destroys the
 * request, and with it the connection the refusal is answered on (A-R96-01).
 */
async function readCapped(req: IncomingMessage, cap: number): Promise<Buffer | 'oversize'> {
  const declared = Number(req.headers['content-length'] ?? '0');
  if (Number.isFinite(declared) && declared > cap) return 'oversize';
  return new Promise<Buffer | 'oversize'>((resolve, reject) => {
    // The route awaits the policy before this runs: a sender that closed meanwhile has emitted every event already (A-R96-04).
    if (req.destroyed) {
      reject(new Error('server: a delivery closed its connection before its body was read'));
      return;
    }
    const chunks: Buffer[] = [];
    let length = 0;
    const settle = (): void => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('close', onClose);
    };
    const onData = (chunk: Buffer): void => {
      length += chunk.byteLength;
      if (length > cap) {
        settle();
        req.pause();
        resolve('oversize');
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = (): void => {
      settle();
      resolve(Buffer.concat(chunks));
    };
    const onError = (error: Error): void => {
      settle();
      reject(error);
    };
    const onClose = (): void => {
      settle();
      reject(new Error('server: a delivery closed its connection before its body ended'));
    };
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('error', onError);
    req.once('close', onClose);
  });
}

/** A delivery's answer: 202 for what was recorded, and the cause's status for a refusal. */
function deliveryStatus(outcome: DeliveryAnswer): number {
  if (outcome.outcome !== 'refused') return 202;
  switch (outcome.cause) {
    case 'not-subscribed': return 404;
    case 'unverified': return 401;
    // Verified, and from a workspace the policy did not grant (R33).
    case 'workspace': return 403;
    case 'oversize': return 413;
    case 'replayed': return 409;
    case 'budget': return 429;
    case 'stale':
    case 'schema':
    case 'not-enabled':
      return 422;
  }
}

function summary(entry: IntakeEntry & { candidate: CandidateRecord }): CandidateSummary {
  const c = entry.candidate;
  return {
    id: c.id, kind: c.kind, template: c.template, extracted: c.extracted, authorTrust: c.authorTrust,
    lineage: c.lineage, recordedAt: c.recordedAt, admittedAs: entry.admittedAs, expiredAt: entry.expiredAt, dismissed: entry.dismissed,
  };
}

function approveBody(value: unknown): ApproveBody {
  if (!isRecord(value)) throw new HttpError(400, 'bad-request', 'the body must be an object');
  const { draft, ...rest } = value;
  exactKeys(rest, ['key'], '');
  if (!isApprovalKey(rest.key)) throw new HttpError(400, 'bad-request', `'${String(rest.key)}' is not a station:level approval key`);
  if (draft !== undefined && typeof draft !== 'string') throw new HttpError(400, 'bad-request', 'draft is the hash of the draft approved');
  return { key: rest.key, ...(typeof draft === 'string' ? { draft } : {}) };
}

function rejectBody(value: unknown): RejectBody {
  if (!isRecord(value)) throw new HttpError(400, 'bad-request', 'the body must be an object');
  const { notes, reason, ...rest } = value;
  exactKeys(rest, ['key', 'draft'], '');
  if (!isApprovalKey(rest.key)) throw new HttpError(400, 'bad-request', `'${String(rest.key)}' is not a station:level approval key`);
  if (typeof rest.draft !== 'string') throw new HttpError(400, 'bad-request', 'draft is the hash of the draft rejected');
  if (notes !== undefined && typeof notes !== 'string') throw new HttpError(400, 'bad-request', 'notes are text');
  if (reason !== undefined && typeof reason !== 'string') throw new HttpError(400, 'bad-request', 'reason is one of the fixed reasons');
  return {
    key: rest.key,
    draft: rest.draft,
    ...(typeof notes === 'string' ? { notes } : {}),
    ...(typeof reason === 'string' ? { reason: reason as RejectBody['reason'] & string } : {}),
  };
}

/** HTTP status for a refusal before or on the line: the caller's input, or the runtime saying no. */
function refusalStatus(outcome: Exclude<RunOutcome, { ok: true }>): number {
  return outcome.reason === 'invalid-request' ? 400 : 422;
}

export function createApiServer(options: ApiServerOptions): ApiServer {
  if (typeof options.token !== 'string' || options.token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`api server: the local token must be at least ${String(MIN_TOKEN_LENGTH)} characters`);
  }
  if (typeof options.principal !== 'string' || options.principal.trim() === '') throw new Error('api server: principal must name who the token is');
  const expected = digest(`Bearer ${options.token}`);
  const { components, principal } = options;
  const runs = new Map<RunId, Tracked>();
  const open = new Set<ServerResponse>();
  const previews = new Previews({ components, principal, log: options.log });
  // The nightly jobs are given the sandbox, the scanners, and the Vault, and no builder or integrator (I2). The two
  // reviewer jobs seat the reviewer driver, under the roles runs are admitted with (R13b, D-R13b-03, D-R13b-07).
  const jobs = new NightlyJobs({
    vault: components.vault, sandbox: components.sandbox, workspaces: components.workspaces,
    limits: components.profile === null ? null : components.profile.limits, scanners: components.scanners,
    target: options.nightlyTarget ?? null,
    seat: {
      driver: components.reviewer, roles: options.rolesDirectory,
      image: components.profile === null ? 'none' : imageFor(components.profile, components.reviewer),
    },
  });
  const chat = new ChatPoster({ vault: components.vault, tokens: options.chatTokens ?? (() => undefined), ...(options.chatTransport === undefined ? {} : { transport: options.chatTransport }) });
  const intake = new Intake({ vault: components.vault, secrets: options.secrets ?? (() => undefined), jobs, chat });

  /**
   * Posts a chat run's ending into its candidate's thread, once per ending, after the fact is recorded and outside
   * any request's turn (R33). A run from any other kind, or one still unfinished, posts nothing.
   */
  const postEnding = async (runId: RunId): Promise<void> => {
    try {
      const state = await components.vault.readRunState(runId);
      const record = JSON.parse(new TextDecoder().decode(await components.vault.read(state.admission))) as AdmissionRecord;
      if (record.run.trigger.kind !== 'chat') return;
      const { ending } = await readRunRecords(components.vault, runId);
      if (ending === 'unfinished') return;
      const policy = await loadPolicyFile(options.policyFile);
      if (!policy.ok) return;
      await chat.post(policy.policy, record.run.trigger.eventId as CandidateId, 'ended', runId, ending);
    } catch {
      // A post is a courtesy: a run whose records cannot be read here posts nothing, and the run is unchanged.
    }
  };
  let scheduler: Scheduler | null = null;

  const tracked = (runId: RunId): Tracked => {
    let entry = runs.get(runId);
    if (entry === undefined) {
      entry = { drive: null, cancel: null, lastOutcome: null, streams: new Set() };
      runs.set(runId, entry);
    }
    return entry;
  };

  const publish = (entry: Tracked, event: RunEvent): void => {
    for (const stream of entry.streams) stream(event);
  };

  /** Drives a run in the background; the returned promise never rejects. */
  const drive = (runId: RunId, start: (hooks: DriveHooks) => Promise<RunOutcome>): void => {
    const entry = tracked(runId);
    entry.cancel = null;
    const hooks: DriveHooks = {
      cancelRequested: () => entry.cancel,
      onCommit: (state) => { publish(entry, { event: 'state', data: state }); },
      onAttemptFailed: (task, failure) => {
        publish(entry, { event: 'attempt-failed', data: { task, failure } });
        options.log?.(attemptLine(runId, task, failure));
      },
      onGateFailed: (task, failure) => {
        publish(entry, { event: 'gate-failed', data: { task, failure } });
      },
    };
    entry.drive = start(hooks)
      .then((outcome): DriveEnd => ({ kind: 'outcome', outcome }), (error: unknown): DriveEnd => ({ kind: 'error', message: describe(error) }))
      .then((end) => (end.kind === 'error' ? halt(runId, end) : end))
      .then(async (end) => {
        entry.lastOutcome = end;
        entry.drive = null;
        entry.cancel = null;
        const standing = await runStanding(components.vault, components.workspaces, runId).then((s) => s.standing, () => undefined);
        if (standing !== undefined) publish(entry, { event: 'standing', data: standing });
        publish(entry, { event: 'end', data: end });
        void postEnding(runId);
      });
  };

  /**
   * A drive that ended in an error, rather than a refusal the line committed,
   * left the run's state as it was mid-step, which status would read as open
   * and a cancel would relabel. The halt is committed so the stop is the
   * Vault's record, and survives this process (A-P9-02). A run already
   * cancelled keeps that record instead; if the halt cannot be committed, the
   * drive's end says so.
   */
  const halt = async (runId: RunId, end: DriveEnd & { kind: 'error' }): Promise<DriveEnd> => {
    try {
      const state = await components.vault.readRunState(runId);
      if (state.cancelled !== null || state.halted !== null) return end;
      await components.vault.commitRunState({ ...state, halted: { at: new Date().toISOString(), message: end.message } }, state.version);
      return end;
    } catch (error) {
      return { kind: 'error', message: `${end.message}; the halt could not be recorded: ${describe(error)}` };
    }
  };

  /** The per-run report, read from the Vault alone (D-I1b-07). */
  const report = async (runId: RunId): Promise<RunReport> => {
    try {
      await components.vault.readRunState(runId);
    } catch (error) {
      throw new HttpError(404, 'not-found', `no run ${runId}: ${describe(error)}`);
    }
    return runReport(components.vault, components.workspaces, runId);
  };

  /**
   * The run's records as OTLP/JSON, for the client to send where its operator
   * chooses: the service itself never makes an outbound request (D-R12-02).
   */
  const telemetry = async (runId: RunId): Promise<TelemetryExport> => {
    try {
      await components.vault.readRunState(runId);
    } catch (error) {
      // A state that cannot be read is a fault, never absence (I5). A run refused at admission has no
      // state and is still exported; only a run with no record at all is absent.
      if (!isNoRunState(error)) throw error;
      if ((await components.vault.readDecisions(runId)).length === 0) throw new HttpError(404, 'not-found', `no run ${runId}: ${describe(error)}`);
    }
    const result = await telemetryOf(components.vault, runId);
    if (!result.ok) throw new HttpError(409, 'not-finished', `run ${runId} has not finished, so its records may still change and it is not exported`);
    return result.export;
  };

  const view = async (runId: RunId): Promise<RunView> => {
    // Taken before the read, not after: a drive that ends while the state is read has committed
    // past what was read, and a view saying `driving: false` beside that state would present a
    // stale standing as settled. Read first, a drive running at the start is still reported.
    const entry = runs.get(runId);
    const driving = entry?.drive != null;
    const lastOutcome = entry?.lastOutcome ?? null;
    let read: { state: RunState; standing: RunView['standing'] };
    try {
      read = await runStanding(components.vault, components.workspaces, runId);
    } catch (error) {
      throw new HttpError(404, 'not-found', `no run ${runId}: ${describe(error)}`);
    }
    return { runId, state: read.state, standing: read.standing, driving, lastOutcome };
  };

  /**
   * The station's latest recorded draft, for a person to read before deciding
   * it (R55, #175). One read of the run gives both the draft and whether it is
   * the one waiting, so the two cannot describe different moments. Bytes that
   * no longer hash to the recorded hash are refused, never shown (I5).
   */
  const draft = async (runId: RunId, station: string | null): Promise<DraftView> => {
    const named = DRAFT_STATIONS.find((s) => s === station);
    if (named === undefined) throw new HttpError(400, 'bad-request', `station is one of ${DRAFT_STATIONS.join(', ')}: the stations a run can draft at`);
    const drafting: DraftStation = named;
    const now = await view(runId);
    const read = await readDraft(components.vault, now.state, drafting);
    if (!read.ok) throw new HttpError(read.reason === 'no-draft' ? 404 : 500, read.reason === 'no-draft' ? 'not-found' : 'internal', read.message);
    return { runId, station: drafting, draft: read.draft, awaiting: awaitingKey(now.standing, drafting, read.draft), files: read.files, questions: read.questions };
  };

  const create = async (body: CreateRunBody): Promise<CreatedRun> => {
    const policy = await loadPolicyFile(options.policyFile);
    if (!policy.ok) throw new HttpError(422, 'refused', `the server's policy file is refused: ${policy.message}`, policy);
    const runId = randomUUID() as RunId;
    const { intent, ...request } = body;
    const admission = await admitRun({
      runId,
      ...request,
      // Only this route, authenticated as the principal, supplies an intent (R19, I7), a bug fix's as its parts (A-R16-02).
      intent: intent === undefined ? null : typeof intent === 'string' ? { text: intent, from: 'principal' } : { ...intent, from: 'principal', template: 'bug-fix' },
      rubrics: options.rubricsDirectory ?? null,
      policy: policy.policy,
      roles: options.rolesDirectory,
      components,
      // The host's scanner, so a run above its base commit's ceiling is refused (R40); none, and the record says no scan ran.
      readiness: options.readiness ?? null,
    });
    if (!admission.ok) throw new HttpError(refusalStatus(admission), 'refused', `run refused: ${admission.reason}`, admission);
    const { admitted } = admission;
    // A chat candidate's thread is told the run was admitted, before it is driven, and never awaited (R33).
    if (request.candidate != null) void chat.post(policy.policy, request.candidate, 'admitted', runId, null);
    drive(runId, (hooks) => admitted.drive(hooks));
    return { runId, worstCase: admitted.worstCase, state: admitted.state };
  };

  const approve = async (runId: RunId, body: ApproveBody): Promise<RunView> => {
    const entry = tracked(runId);
    if (entry.drive !== null) throw new HttpError(409, 'conflict', `run ${runId} is being driven; it is not waiting for an approval`);
    await view(runId);
    const outcome = await approveStation({ runId, key: body.key, draft: body.draft ?? null, approvedBy: principal, vault: components.vault, workspaces: components.workspaces });
    if (!outcome.ok) throw new HttpError(outcome.reason === 'invalid-request' ? 400 : 409, 'refused', outcome.message, outcome);
    // The judgement the view was opened for is made, so it closes before the run goes on (D-R32-08).
    await previews.end(runId, 'approved');
    drive(runId, (hooks) => resumeRun({ runId, components }, hooks));
    return view(runId);
  };

  const reject = async (runId: RunId, body: RejectBody): Promise<RunView> => {
    const entry = tracked(runId);
    if (entry.drive !== null) throw new HttpError(409, 'conflict', `run ${runId} is being driven; it is not waiting for a decision on a draft`);
    await view(runId);
    const outcome = await rejectDraft({ runId, key: body.key, draft: body.draft, notes: body.notes ?? null, reason: body.reason ?? null, rejectedBy: principal, vault: components.vault, workspaces: components.workspaces });
    if (!outcome.ok) throw new HttpError(outcome.reason === 'invalid-request' ? 400 : 409, 'refused', outcome.message, outcome);
    await previews.end(runId, 'rejected');
    // A draft sent back is drafted again; a parked run is driven only to record where it stopped.
    drive(runId, (hooks) => resumeRun({ runId, components }, hooks));
    return view(runId);
  };

  const cancel = async (runId: RunId): Promise<RunView> => {
    await view(runId);
    const entry = tracked(runId);
    const inFlight = entry.drive;
    if (inFlight !== null) {
      entry.cancel = { by: principal, at: new Date().toISOString() };
      await inFlight;
      const after = await view(runId);
      if (after.state.cancelled === null) {
        throw new HttpError(409, 'refused', `run ${runId} finished before the cancellation was taken; there is nothing to cancel`, after.standing);
      }
      return after;
    }
    const outcome = await cancelRun({ runId, by: principal, vault: components.vault, workspaces: components.workspaces });
    if (!outcome.ok) throw new HttpError(outcome.reason === 'finished' ? 409 : 400, 'refused', outcome.message, outcome);
    await previews.end(runId, 'cancelled');
    const now = await view(runId);
    publish(entry, { event: 'state', data: now.state });
    publish(entry, { event: 'standing', data: now.standing });
    void postEnding(runId);
    return now;
  };

  const viewPath = (runId: RunId): string => `/runs/${encodeURIComponent(runId)}/preview/`;

  /** Opens the run's one view of its accepted change, or answers why not, naming the reason the record holds (R32). */
  const openPreview = async (runId: RunId): Promise<PreviewView> => {
    await view(runId);
    const opened = await previews.open(runId, () => (runs.get(runId)?.drive ?? null) !== null);
    if (!opened.ok) {
      const { reason, startExitCode } = opened;
      const ungranted = reason === 'not-granted' || reason === 'unavailable';
      throw new HttpError(ungranted ? 422 : 409, 'refused', `no view was opened: ${opened.message}`, { reason, startExitCode });
    }
    const { preview, port, diffSha256, closesBy } = opened;
    return { runId, preview, path: viewPath(runId), port, diffSha256, closesBy };
  };

  /**
   * One read through the run's open view. The sandbox's server is sent the
   * method, the path and the query; a body, another method, and an upgrade
   * are refused here, and no header of the caller's goes further (R32, I4).
   * The answer carries what `answerHeaders` allows and nothing else.
   */
  const readPreview = async (runId: RunId, path: string, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const { method } = req;
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method-not-allowed', `a view is read with GET or HEAD, not ${String(method)}`);
    if (req.headers.upgrade !== undefined) throw new HttpError(400, 'bad-request', 'a view does not upgrade a connection');
    if (req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? '0') !== 0) throw new HttpError(400, 'bad-request', 'a read through a view carries no body');
    const answer = await previews.read(runId, { method, path }).catch((error: unknown) => {
      throw error instanceof PreviewClosed ? new HttpError(409, 'conflict', error.message) : error;
    });
    if (answer.kind === 'no-response') throw new HttpError(502, 'no-answer', `the server in the view's sandbox gave no answer: ${answer.reason}`);
    if (answer.kind === 'oversized') throw new HttpError(502, 'no-answer', `the answer passed the ${String(answer.limitBytes)} bytes a view carries, and none of it is handed on`);
    // Three digits is all the client's parser asks of a status; one no final answer has is not handed on as one.
    if (answer.status < 200 || answer.status > 599) throw new HttpError(502, 'no-answer', `the server in the view's sandbox answered with status ${String(answer.status)}`);
    // A body is what this answer holds, so its length is counted here; a HEAD, a 204, and a 304 hold none, and claim none.
    const bodiless = method === 'HEAD' || answer.status === 204 || answer.status === 304;
    res.writeHead(answer.status, { ...answerHeaders(answer.headers, req.headers.host, viewPath(runId)), ...(bodiless ? {} : { 'content-length': String(answer.body.byteLength) }) });
    res.end(bodiless ? undefined : answer.body);
  };

  const events = async (runId: RunId, res: ServerResponse): Promise<void> => {
    const now = await view(runId);
    const entry = tracked(runId);
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
    open.add(res);
    const write = (event: RunEvent): void => {
      res.write(`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`);
    };
    const finish = (): void => {
      entry.streams.delete(stream);
      open.delete(res);
      res.end();
    };
    const stream = (event: RunEvent): void => {
      write(event);
      if (event.event === 'end') finish();
    };
    write({ event: 'state', data: now.state });
    write({ event: 'standing', data: now.standing });
    if (entry.drive === null) {
      write({ event: 'end', data: entry.lastOutcome });
      open.delete(res);
      res.end();
      return;
    }
    entry.streams.add(stream);
    res.on('close', () => {
      entry.streams.delete(stream);
      open.delete(res);
    });
  };

  /**
   * `POST /events/<subscription>`, the one route outside the local token: a
   * delivery authenticates by its signature (D-A-TF-06). The subscription is
   * checked before the body is read, and nothing a refusal answers with is
   * the body's text.
   */
  const deliver = async (req: IncomingMessage, res: ServerResponse, id: string): Promise<void> => {
    const policy = await loadPolicyFile(options.policyFile);
    // A policy that does not load grants no subscription; nothing is read or recorded against it (I5).
    if (!policy.ok) throw new HttpError(503, 'refused', 'the server has no policy that loads, so no subscription is granted');
    const subscription = intake.subscription(policy.policy, id);
    let outcome: DeliveryOutcome;
    if (subscription === null) {
      outcome = await intake.count(UNSUBSCRIBED_BUCKET, 'not-subscribed');
      discard(req, res);
    } else {
      const body = await readCapped(req, MAX_DELIVERY_BYTES);
      if (body === 'oversize') {
        outcome = await intake.count(subscription.id, 'oversize');
        discard(req, res);
      } else if (subscription.source === 'slack') {
        // Slack's two headers and no other: GitHub's on a Slack subscription verifies nothing (R33).
        const signature = req.headers['x-slack-signature'];
        const timestamp = req.headers['x-slack-request-timestamp'];
        outcome = await intake.deliver(policy.policy, subscription, typeof signature === 'string' ? signature : undefined, body, typeof timestamp === 'string' ? timestamp : undefined);
      } else {
        const signature = req.headers['x-hub-signature-256'];
        outcome = await intake.deliver(policy.policy, subscription, typeof signature === 'string' ? signature : undefined, body);
      }
    }
    if (outcome.outcome === 'challenge') {
      // The one answer that carries any of a body's text: a verified handshake's challenge, checked against its
      // class, to the sender alone. It is written to no record and no log (R33).
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(outcome.challenge) });
      res.end(outcome.challenge);
      return;
    }
    // A recorded outcome is final for its body, so a retry could only be counted as a replay: Slack is told not to send one (R33).
    if (outcome.outcome === 'refused' && subscription?.source === 'slack') res.setHeader('x-slack-no-retry', '1');
    send(res, deliveryStatus(outcome), outcome satisfies DeliveryAnswer);
  };

  const listIntake = async (): Promise<CandidateSummary[]> => {
    const entries = await components.vault.readTriggerDecisions();
    return entries.flatMap((entry) => (entry.candidate === null ? [] : [summary({ ...entry, candidate: entry.candidate })]));
  };

  const readIntake = async (id: string): Promise<CandidateView> => {
    const entry = /^[0-9a-f]{64}$/.test(id) ? await components.vault.readCandidate(id as CandidateId) : null;
    if (entry?.candidate == null) throw new HttpError(404, 'not-found', `no intake candidate ${id}`);
    const c = entry.candidate;
    return { ...summary({ ...entry, candidate: c }), body: c.body, signedAt: c.signedAt, decisionSha256: entry.sha256 };
  };

  /** A person's dismissal: once, of a candidate neither admitted nor expired, with a cause and no text (A-R16-05). */
  const dismissIntake = async (id: string, body: DismissBody): Promise<CandidateSummary> => {
    const entry = /^[0-9a-f]{64}$/.test(id) ? await components.vault.readCandidate(id as CandidateId) : null;
    if (entry?.candidate == null) throw new HttpError(404, 'not-found', `no intake candidate ${id}`);
    if (entry.expiredAt !== null) throw new HttpError(409, 'conflict', `candidate ${id} expired at ${entry.expiredAt}; an expired candidate is already recorded as not worked`);
    if (!(await components.vault.dismissCandidate(entry.candidate.id, body.cause, new Date().toISOString()))) {
      throw new HttpError(409, 'conflict', `candidate ${id} was admitted or dismissed before`);
    }
    const after = await components.vault.readCandidate(entry.candidate.id);
    if (after?.candidate == null) throw new Error(`server: candidate ${id} is gone after its dismissal`);
    return summary({ ...after, candidate: after.candidate });
  };

  /**
   * `GET /readiness`: the scan's report for one revision, as a stream. A bad
   * revision is refused before the stream opens; then `started` names the
   * commit, a comment every 15 s keeps a client waiting through a scan that
   * outlasts its header timeout, and one `report` or `failed` event ends it.
   * A `summary` event precedes the report: the same scan as what to fix (R42).
   * Read-only: nothing is written, and admission does not read the ceiling.
   *
   * `POST /readiness` names a manifest too (R64): before the scan, each
   * security check it pins is run once over the commit, and one `security`
   * event carries what each did. A manifest admission would refuse ends the
   * stream with one `refused` event naming every problem, and nothing is
   * scanned. Neither changes what a run is admitted on.
   */
  const readiness = async (revision: string, manifest: string | null, res: ServerResponse): Promise<void> => {
    const scanner = options.readiness ?? null;
    if (scanner === null) throw new HttpError(409, 'refused', 'this server scans no repository; readiness is served by factory-host over its FACTORY_REPOSITORY');
    let commit: string;
    try {
      commit = await scanner.resolve(revision);
    } catch (error) {
      throw new HttpError(400, 'bad-request', error instanceof Error ? error.message : String(error));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
    open.add(res);
    res.write(`event: started\ndata: ${JSON.stringify({ revision, commit })}\n\n`);
    const beat = setInterval(() => { res.write(': scanning\n\n'); }, 15_000);
    try {
      if (manifest !== null) {
        const precheck = await scanner.securityChecks(commit, manifest);
        if (!precheck.ok) {
          res.write(`event: refused\ndata: ${JSON.stringify({ problems: precheck.problems })}\n\n`);
          return;
        }
        res.write(`event: security\ndata: ${JSON.stringify(precheck)}\n\n`);
      }
      const report = await scanner.scan(commit);
      // What to fix, derived beside the ceiling and sent before the report it was derived from (R42, #142).
      res.write(`event: summary\ndata: ${JSON.stringify(summarize(report))}\n\n`);
      res.write(`event: report\ndata: ${JSON.stringify(report)}\n\n`);
    } catch (error) {
      res.write(`event: failed\ndata: ${JSON.stringify({ message: error instanceof Error ? error.message : String(error) })}\n\n`);
    } finally {
      clearInterval(beat);
      open.delete(res);
      res.end();
    }
  };

  const route = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://server.invalid');
    const parts = url.pathname.split('/').filter((p) => p !== '');
    const method = req.method ?? 'GET';
    if (parts[0] === 'events') {
      if (parts.length !== 2 || method !== 'POST') throw new HttpError(404, 'not-found', `no route ${url.pathname}`);
      await deliver(req, res, decodeURIComponent(parts[1] ?? ''));
      return;
    }
    const presented = digest(req.headers.authorization ?? '');
    if (!timingSafeEqual(presented, expected)) throw new HttpError(401, 'unauthorized', 'a valid local token is required');
    if (parts[0] === 'intake' && parts.length === 3 && parts[2] === 'dismiss') {
      if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await dismissIntake(decodeURIComponent(parts[1] ?? ''), dismissBody(await readJson(req))));
      return;
    }
    if (parts[0] === 'intake' && parts.length <= 2) {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, parts.length === 1 ? await listIntake() : await readIntake(decodeURIComponent(parts[1] ?? '')));
      return;
    }
    // A finding's outcome (R28): listed for a person to read, and dismissed by one, with a cause and no text.
    if (parts[0] === 'findings' && parts.length === 1) {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await listFindings(components.vault));
      return;
    }
    if (parts[0] === 'findings' && parts.length === 3 && parts[2] === 'dismiss') {
      if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      const id = decodeURIComponent(parts[1] ?? '');
      const done = await dismissFinding(components.vault, id, dismissBody(await readJson(req)).cause, new Date().toISOString());
      if (done.kind === 'unknown') throw new HttpError(404, 'not-found', `no located finding ${id}`);
      if (done.kind === 'decided') throw new HttpError(409, 'conflict', `finding ${id} is already ${done.outcome.kind}; a finding has one outcome`);
      send(res, 200, done.finding);
      return;
    }
    // A learning proposal (R11): listed for a person to read, and dismissed by one, with a cause and no text. Nothing here applies one.
    if (parts[0] === 'proposals' && parts.length === 1) {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await listProposals(components.vault));
      return;
    }
    if (parts[0] === 'proposals' && parts.length === 3 && parts[2] === 'dismiss') {
      if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      const id = decodeURIComponent(parts[1] ?? '');
      const done = await dismissProposal(components.vault, id, proposalDismissBody(await readJson(req)).cause, new Date().toISOString());
      if (done.kind === 'unknown') throw new HttpError(404, 'not-found', `no proposal ${id}`);
      if (done.kind === 'decided') throw new HttpError(409, 'conflict', `proposal ${id} is already dismissed (${done.cause}); a proposal is dismissed once`);
      send(res, 200, await listProposals(components.vault));
      return;
    }
    if (parts[0] === 'nightly' && parts.length === 1) {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await components.vault.readNightly());
      return;
    }
    if (parts[0] === 'outcomes' && parts.length === 1) {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await outcomes(components.vault, outcomeWindow(url.searchParams)));
      return;
    }
    if (parts[0] === 'readiness' && parts.length === 1) {
      if (method === 'POST') {
        const body = readinessBody(await readJson(req));
        await readiness(body.revision ?? 'HEAD', body.manifest, res);
        return;
      }
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      await readiness(url.searchParams.get('revision') ?? 'HEAD', null, res);
      return;
    }
    const read = /^\/runs\/([^/]+)\/preview(\/.*)$/u.exec(url.pathname);
    if (read !== null) {
      await readPreview(decodeURIComponent(read[1] ?? '') as RunId, `${read[2] ?? '/'}${url.search}`, req, res);
      return;
    }
    if (parts[0] !== 'runs' || parts.length > 3) throw new HttpError(404, 'not-found', `no route ${url.pathname}`);
    if (parts.length === 1) {
      if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 201, await create(createBody(await readJson(req))));
      return;
    }
    const runId = decodeURIComponent(parts[1] ?? '') as RunId;
    const action = parts[2];
    if (action === undefined) {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await view(runId));
      return;
    }
    if (action === 'preview') {
      if (method === 'POST') {
        send(res, 201, await openPreview(runId));
        return;
      }
      if (method !== 'DELETE') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}; a read of a view names a path, ${url.pathname}/ being its root`);
      const ended = await previews.end(runId, 'requested');
      if (ended === 'none') throw new HttpError(404, 'not-found', `run ${runId} has no view open`);
      if (ended === 'left') throw new HttpError(500, 'internal', `run ${runId}'s view answers no more, but its sandbox could not be removed; its closing is not recorded, and the service tries again`);
      const closed: PreviewClosedView = { runId, closed: true };
      send(res, 200, closed);
      return;
    }
    if (action === 'draft') {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await draft(runId, url.searchParams.get('station')));
      return;
    }
    if (action === 'report') {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await report(runId));
      return;
    }
    if (action === 'telemetry') {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      send(res, 200, await telemetry(runId));
      return;
    }
    if (action === 'events') {
      if (method !== 'GET') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      await events(runId, res);
      return;
    }
    if (action === 'approve' || action === 'cancel' || action === 'reject') {
      if (method !== 'POST') throw new HttpError(405, 'method-not-allowed', `${method} ${url.pathname}`);
      if (action === 'approve') send(res, 200, await approve(runId, approveBody(await readJson(req))));
      else if (action === 'reject') send(res, 200, await reject(runId, rejectBody(await readJson(req))));
      else send(res, 200, await cancel(runId));
      return;
    }
    throw new HttpError(404, 'not-found', `no route ${url.pathname}`);
  };

  const server: Server = createServer((req, res) => {
    // A request sent behind a refusal whose connection the server already ended is never dispatched (A-R96-04).
    if (endedAfterRefusal.has(req.socket)) {
      req.socket.destroy();
      return;
    }
    route(req, res).catch((error: unknown) => {
      const http = error instanceof HttpError ? error : new HttpError(500, 'internal', describe(error));
      if (res.headersSent) {
        res.end();
        return;
      }
      sendError(res, http);
    });
  });

  return {
    listen: async (port, host) => {
      // What a discard could not remove is removed before the first request is taken, and what still cannot be is said,
      // one line each, never passed over (R109, D-R109-04).
      for (const left of await removeDiscarded(components.workspaces)) options.log?.(leftLine(left));
      // The schedule is the service's: what a stop missed is recorded before the first request is taken (D-A-TF-08).
      scheduler ??= await startSchedules(async () => {
        const loaded = await loadPolicyFile(options.policyFile);
        return loaded.ok ? loaded.policy : null;
      }, components.vault, intake);
      return new Promise((resolveUrl, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          const address = server.address();
          if (address === null || typeof address === 'string') {
            reject(new Error('api server: listening on something other than a TCP port'));
            return;
          }
          const shown = address.family === 'IPv6' ? `[${address.address}]` : address.address;
          resolveUrl(`http://${shown}:${String(address.port)}`);
        });
      });
    },
    close: async () => {
      scheduler?.stop();
      scheduler = null;
      for (const res of open) res.end();
      open.clear();
      await new Promise<void>((done) => {
        server.close(() => { done(); });
        server.closeAllConnections();
      });
      // Before the drives are waited for: a view holds a container, and nobody is left to read it.
      await previews.endAll();
      await Promise.all([...runs.values()].flatMap((entry) => (entry.drive === null ? [] : [entry.drive])));
    },
  };
}

/**
 * An ISO 8601 date-time with `Z` or an offset. Without a zone `Date.parse`
 * reads a time in the server's own, so one request would name a different
 * window on every host.
 */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** `from` and `to`, each an ISO time if given; anything else is refused, never read as no bound. */
function outcomeWindow(params: URLSearchParams): OutcomeWindow {
  const window: { from?: string; to?: string } = {};
  for (const key of ['from', 'to'] as const) {
    const value = params.get(key);
    if (value === null) continue;
    if (!ISO_TIME.test(value) || Number.isNaN(Date.parse(value))) throw new HttpError(400, 'bad-request', `${key} is not an ISO time with a zone: ${value}`);
    window[key] = value;
  }
  return window;
}
