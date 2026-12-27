/**
 * What crosses the HTTP surface, in both directions. The CLI reads these
 * types and nothing else from this package: it is a client of the wire, not of
 * the runtime (I9).
 *
 * Every body is JSON and every field is data. A run's state and outcome are
 * what the runtime derived and recorded (I2); nothing a model wrote is
 * presented as status, and nothing here is ever placed in a prompt (I7).
 */
import type { ApprovalKey, AutonomyLevel, CandidateId, RejectionReason, RunId, RunState, RunTemplateId, TaskId } from '@olympus-ai/core';
import type { AttemptFailure, CandidateDismissal, CandidateRecord, DismissalCause } from '@olympus-ai/vault';
import type { DeliveryOutcome } from '../intake.js';
import type { GateFailure } from '../line.js';
import type { WorstCaseCost } from '../cost.js';
import type { RequestedArtifacts, RunOutcome, RunStanding } from '../run.js';

/** `GET /runs/:id/draft`: a draft for a person to read before deciding it (R55). */
export type { DraftQuestions, DraftView } from '../draft-view.js';

/** `POST /runs`. The components and the policy are the server's own; a request names neither (D-P9-01). */
export interface CreateRunBody {
  /** Absolute, on the server's host. */
  readonly workspace: string;
  readonly baseCommit: string;
  readonly requestedLevel: AutonomyLevel;
  readonly artifacts: RequestedArtifacts;
  /** The worst-case figure approved, or null to be told it. Above L0 a run is refused until it matches. */
  readonly approvedCostUsd: number | null;
  /**
   * The person's intent a drafted spec is drafted from, or absent (R19). This
   * route is the human principal's channel, the only one an intent comes
   * through (I7).
   */
  readonly intent?: string | BugFixIntentBody;
  /** The intake candidate the run is admitted from (R22): the person writes the intent, and the candidate supplies the trigger. */
  readonly candidate?: CandidateId;
  /** The run's template (A-R16-02): with `bug-fix`, `intent` is the three parts a person wrote from the report. */
  readonly template?: RunTemplateId;
}

/** `POST /readiness`: the readiness scan, with the security checks of the manifest at this workspace-relative path run first (R64). */
export interface ReadinessBody {
  readonly manifest: string;
  /** Default `HEAD`. */
  readonly revision?: string;
}

/** A bug fix's intent on the wire: the three parts, each the person's text (A-R16-02). */
export interface BugFixIntentBody {
  readonly steps: string;
  readonly actual: string;
  readonly expected: string;
}

/** `POST /intake/:id/dismiss`: why a person did not work the candidate, from a closed set and with no text (A-R16-05). */
export interface DismissBody {
  readonly cause: DismissalCause;
}

/** `POST /runs/:id/approve`. Who approved is the token's principal, never a field (D-P9-06). */
export interface ApproveBody {
  readonly key: ApprovalKey;
  /** The hash of the draft approved, at a drafted exit (R19). */
  readonly draft?: string;
}

/**
 * `POST /runs/:id/reject`: a person's rejection of the draft waiting (R19).
 * Notes at `spec`; a reason from the fixed set at `test-design`, and no text.
 */
export interface RejectBody {
  readonly key: ApprovalKey;
  readonly draft: string;
  readonly notes?: string;
  readonly reason?: RejectionReason;
}

/** 201 from `POST /runs`: admitted and recorded; the line is driving it. */
export interface CreatedRun {
  readonly runId: RunId;
  readonly worstCase: WorstCaseCost;
  readonly state: RunState;
}

/** `GET /runs/:id`, and the body of every successful lifecycle call. */
export interface RunView {
  readonly runId: RunId;
  readonly state: RunState;
  readonly standing: RunStanding;
  /** Whether this server is driving the run now. */
  readonly driving: boolean;
  /**
   * How the last drive this server ran ended, or null if it ran none. Held in
   * memory only: a restarted server has none, and `standing`, read from the
   * Vault, is the authority.
   */
  readonly lastOutcome: DriveEnd | null;
}

/**
 * One entry of `GET /runs?standing=awaiting-approval` (R133): a run stopped
 * at a gate the policy holds for a person, with the standing `GET /runs/:id`
 * derives for it, which names the gate's key and, at a drafted exit, the
 * draft being decided. Derived by the runtime, as that route's is (I2).
 */
export interface WaitingRunView {
  readonly runId: RunId;
  readonly standing: Extract<RunStanding, { readonly standing: 'awaiting-approval' }>;
}

export type DriveEnd =
  | { readonly kind: 'outcome'; readonly outcome: RunOutcome }
  | { readonly kind: 'error'; readonly message: string };

/** One server-sent event on `GET /runs/:id/events`: its `event:` name and its JSON `data:`. */
export type RunEvent =
  | { readonly event: 'state'; readonly data: RunState }
  | { readonly event: 'standing'; readonly data: RunStanding }
  /** A failed attempt, as its record holds it; `untrustedDetail` is the CLI's or a container's text, data only (I7, #149). */
  | { readonly event: 'attempt-failed'; readonly data: { readonly task: TaskId; readonly failure: AttemptFailure } }
  /** A failed gate, as its decision records it; a check that did not start carries its evidence's `untrustedReason`, data only (I7, R37). */
  | { readonly event: 'gate-failed'; readonly data: { readonly task: TaskId; readonly failure: GateFailure } }
  | { readonly event: 'end'; readonly data: DriveEnd | null };

export type ErrorCode =
  | 'unauthorized'
  | 'not-found'
  | 'method-not-allowed'
  | 'bad-request'
  | 'too-large'
  | 'refused'
  | 'conflict'
  /** A run whose records may still change is not exported (D-R12-04). */
  | 'not-finished'
  /** The server in a view's sandbox gave no answer a view can hand on: none in time, or one past the cap (R32). */
  | 'no-answer'
  | 'internal';

/**
 * 201 from `POST /runs/:id/preview`: a view of the run's accepted change is
 * open (R32). A read is a `GET` or a `HEAD` of `path` followed by the path
 * asked of the server in the sandbox; `DELETE /runs/:id/preview` closes it.
 */
export interface PreviewView {
  readonly runId: RunId;
  /** The id the enforcement record names the view by. */
  readonly preview: string;
  readonly path: string;
  /** The one port of the sandbox's loopback the view reaches, as the policy grants it. */
  readonly port: number;
  /** The accepted diff whose tree it shows, as the evidence bundle names it. */
  readonly diffSha256: string;
  /** The latest the view can stay open. A decided gate, a close, or the server's stop ends it sooner. */
  readonly closesBy: string;
}

/** 200 from `DELETE /runs/:id/preview`. */
export interface PreviewClosedView {
  readonly runId: RunId;
  readonly closed: true;
}

/** Every non-2xx body. `refusal` carries the runtime's typed outcome where there is one, so a client reads fields, never prose. */
export interface ErrorBody {
  readonly error: ErrorCode;
  readonly message: string;
  readonly refusal?: unknown;
}

/**
 * One candidate on `GET /intake`, with no body: the kind, the schema's fields,
 * and where it stands (R22). Every field is the runtime's or the schema's;
 * nothing here is the payload's free text (I7).
 */
export interface CandidateSummary {
  readonly id: CandidateId;
  readonly kind: CandidateRecord['kind'];
  readonly template: CandidateRecord['template'];
  readonly extracted: CandidateRecord['extracted'];
  readonly authorTrust: CandidateRecord['authorTrust'];
  readonly lineage: CandidateRecord['lineage'];
  readonly recordedAt: string;
  readonly admittedAs: RunId | null;
  readonly expiredAt: string | null;
  /** A person's dismissal, with its cause and no text; null if it has not been dismissed (A-R16-05). */
  readonly dismissed: CandidateDismissal | null;
}

/** `GET /intake/:id`: the candidate, its raw body for the principal to read, and the hash of the decision that recorded it. */
export interface CandidateView extends CandidateSummary {
  readonly body: CandidateRecord['body'];
  readonly signedAt: string | null;
  readonly decisionSha256: string;
}

/** 202 from `POST /events/:subscription`: what the delivery came to. A refusal is a 4xx with the cause, and no body text. */
export type DeliveryAnswer = DeliveryOutcome;
