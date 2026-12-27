/**
 * The closed template registry and the per-kind field schemas (R22,
 * D-A-TF-01, D-A-TF-04, D-R22-05).
 *
 * I7: an event's payload is data. A trigger selects a template from this
 * registry, never one the payload names, and only fields a kind's schema
 * declares leave the extractor. Each field has a byte cap and a character
 * class, checked whole; a value outside either refuses the event and is never
 * truncated or cleaned to fit. No schema has a field for free text — no
 * title, body, comment, commit message, or log.
 *
 * They live in core, not in `triggers`, because the policy validator reads
 * them and core cannot import a package that depends on it. Schemas are code,
 * not policy: a policy-declared schema could widen a field to carry free text
 * by one edit, and this file changes only through a reviewed pull request.
 */
import type { AuthorTrust, TriggerKind } from '../run/types.js';

/**
 * What an admitted event does. `intake-candidate` records the event in the
 * Vault for a person to read; nothing runs. A job template takes the
 * schedule's id as its only input, seats no model, and never enters the
 * build: `nightly-integrity` re-hashes the Vault and checks R2's rates,
 * `nightly-security` scans the default branch and audits its lockfile
 * (R13a, A-R13a-01). Two jobs seat a read-only reviewer and never enter the
 * build either: `nightly-findings-review` reviews a day of the runtime's
 * records as typed fields, and `nightly-tree-review` reviews the default
 * branch's tree (R13b, A-R13b-01). `observe-history` walks the default
 * branch for reverts and closes observation windows (R8a). `learn-proposals`
 * reads the runs admitted in the policy's learning window and records what it
 * proposes about their grants, seating no model (R11, A-R11-02). A job template is
 * valid only on `scheduled`. `observe-signal` records a push, a failed
 * check, or a deploy's result against the change whose commit it names, and
 * is valid only on `post-merge`, `ci-failure` and `deploy-status`
 * (D-A-OB-02, A-R30-03); it is the only template valid on `deploy-status`. `bug-fix` records an issue as a
 * candidate exactly as `intake-candidate` does, and a run admitted from it is
 * a bug-fix run; it is valid only on `issue` (A-R16-01). No template starts a
 * build (D-A-TF-01).
 */
export type TemplateId = 'intake-candidate' | RunTemplateId | SignalTemplateId | JobTemplateId;

/**
 * The templates a run itself can take: a person's own run, where the policy's
 * `runTemplates` lists it, or a run admitted from a candidate recorded under
 * it (A-R16-01, A-R16-02).
 */
export type RunTemplateId = 'bug-fix';

/** The kinds `bug-fix` is valid on: a tracker's issue, the one kind that is a report (A-R16-01). */
export const BUG_FIX_KINDS: readonly TriggerKind[] = Object.freeze(['issue']);

export function isRunTemplate(value: unknown): value is RunTemplateId {
  return value === 'bug-fix';
}

/** The template that records a delivery as an observation in place of a candidate (R8a, D-A-OB-02). */
export type SignalTemplateId = 'observe-signal';

/** The kinds a signal template is valid on: the three GitHub events that name a commit. */
export const SIGNAL_KINDS: readonly TriggerKind[] = Object.freeze(['post-merge', 'ci-failure', 'deploy-status']);

/** The kinds that are a signal and nothing else: no other template is valid on one, so it never records a candidate (R30). */
export const SIGNAL_ONLY_KINDS: readonly TriggerKind[] = Object.freeze(['deploy-status']);

/** The templates that run a job in place of recording a candidate (A-R13a-01). */
export type JobTemplateId = 'nightly-integrity' | 'nightly-security' | 'observe-history' | 'learn-proposals' | ReviewJobTemplateId;

/** The job templates that seat a reviewer (A-R13b-01). */
export type ReviewJobTemplateId = 'nightly-findings-review' | 'nightly-tree-review';

/** The templates that need the policy's observation window (D-R8a-05). */
export type ObserveTemplateId = SignalTemplateId | 'observe-history';

const JOB_TEMPLATE_SET: Readonly<Record<JobTemplateId, true>> = {
  'nightly-integrity': true, 'nightly-security': true, 'observe-history': true, 'learn-proposals': true, 'nightly-findings-review': true, 'nightly-tree-review': true,
};
const TEMPLATE_SET: Readonly<Record<TemplateId, true>> = { 'intake-candidate': true, 'bug-fix': true, 'observe-signal': true, ...JOB_TEMPLATE_SET };

export function isSignalTemplate(value: unknown): value is SignalTemplateId {
  return value === 'observe-signal';
}

export function isObserveTemplate(value: unknown): value is ObserveTemplateId {
  return value === 'observe-signal' || value === 'observe-history';
}
const REVIEW_TEMPLATE_SET: Readonly<Record<ReviewJobTemplateId, true>> = { 'nightly-findings-review': true, 'nightly-tree-review': true };

export function isReviewJobTemplate(value: unknown): value is ReviewJobTemplateId {
  return typeof value === 'string' && Object.hasOwn(REVIEW_TEMPLATE_SET, value);
}

export function isJobTemplate(value: unknown): value is JobTemplateId {
  return typeof value === 'string' && Object.hasOwn(JOB_TEMPLATE_SET, value);
}

export const TEMPLATE_IDS: readonly TemplateId[] = Object.freeze(Object.keys(TEMPLATE_SET).filter(isTemplateId));

export function isTemplateId(value: unknown): value is TemplateId {
  return typeof value === 'string' && Object.hasOwn(TEMPLATE_SET, value);
}

/** A whole-tree finding's category: what it makes vulnerable, or what it makes reachable that need not be (R9's role). */
export const TREE_CATEGORIES = Object.freeze([
  'unchecked-input', 'exposed-secret', 'unenforced-authorization', 'weakened-check',
  'reachable-before-authentication', 'unnamed-surface', 'unsafe-default', 'weakening-combination',
] as const);
export type TreeCategory = (typeof TREE_CATEGORIES)[number];

/**
 * A run's reviewer's finding category: one per question its role asks (R28).
 * The security seat's are `TREE_CATEGORIES`.
 */
export const REVIEW_CATEGORIES = Object.freeze([
  'spec-mismatch', 'beyond-spec', 'untested-behavior', 'check-bypassed', 'uncovered-breakage',
] as const);
export type ReviewCategory = (typeof REVIEW_CATEGORIES)[number];

/** A findings-review finding's category: what the day's records show. */
export const RECORD_CATEGORIES = Object.freeze([
  'repeated-refusal', 'repeated-park', 'violation', 'failed-check', 'record-drift', 'refused-deliveries', 'security-finding', 'control-gap',
] as const);
export type RecordCategory = (typeof RECORD_CATEGORIES)[number];

/**
 * The character classes a field may be in. Each is anchored and admits no
 * whitespace, so no field can hold a sentence. A failed check is named by
 * its run's id, never by its name, which is text a repository's CI
 * configuration chose (D-R22-11).
 */
export type CharClass =
  | 'identifier' | 'repository' | 'branch-ref' | 'commit-sha'
  | 'failure-conclusion' | 'decimal' | 'label-list' | 'author-trust'
  | 'deploy-state' | 'environment' | 'deploy-producer' | 'chat-id' | 'chat-time'
  | 'nightly-scanner' | 'finding-rule' | 'tree-path' | 'tree-category' | 'record-category' | 'day-record';

/** The most bytes a deployment status's producer may hold: the kind, its colon, and a name of at most 100 characters. */
export const PRODUCER_MAX_BYTES = 105;

/**
 * A producer as a subscription's list and the `deploy-status` schema name one (R111): `app:<slug>` for a status a
 * GitHub App posted, `user:<login>` for one a person's token posted. The kind is part of the value, so a person whose
 * login is an app's slug is never read as that app.
 */
export const PRODUCER_CLASS = /^(?:app|user):[A-Za-z0-9](?:[A-Za-z0-9-]{0,98}[A-Za-z0-9])?$/u;

/**
 * The app every workflow's own token posts as. A change can add a workflow, so a status from this app is evidence the
 * change being judged could have written, and no subscription may list it (R111, I3).
 */
export const WORKFLOW_PRODUCER = 'app:github-actions';

/**
 * A producer as compared: GitHub holds logins and app slugs unique without regard to case, so `user:MikeV10` and
 * `user:mikev10` name one account, and every comparison of two producers, and the refusal of the workflow's app,
 * is made on this (R111).
 */
export function producerKey(producer: string): string {
  return producer.toLowerCase();
}

/** The most bytes a chat platform's id may hold: a workspace's, a channel's or a user's (R33). */
export const CHAT_ID_MAX_BYTES = 32;

/**
 * A chat platform's id, as Slack writes a workspace's, a channel's and a user's: upper-case letters and digits
 * (R33). The cap is wider than any id the platform's documentation shows, so a longer one is not refused on a guess.
 */
export const CHAT_ID_CLASS = /^[A-Z0-9]{1,32}$/u;

/** The most bytes a chat message's time may hold: ten digits of seconds, a dot, six of the fraction (R33). */
export const CHAT_TIME_MAX_BYTES = 17;

export const CHAR_CLASSES: Readonly<Record<CharClass, RegExp>> = Object.freeze({
  identifier: /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u,
  repository: /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/u,
  // A branch, never a tag; no `..`, no component starting with a dot.
  'branch-ref': /^refs\/heads\/(?!.*\.\.)(?!.*\/\.)(?!\.)[A-Za-z0-9._/-]+$/u,
  'commit-sha': /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u,
  'failure-conclusion': /^(?:failure|timed_out|action_required|startup_failure)$/u,
  decimal: /^[1-9][0-9]{0,18}$/u,
  // Labels from the subscription's allowlist, comma-joined; empty when none matched.
  'label-list': /^(?:[A-Za-z0-9._:/-]+(?:,[A-Za-z0-9._:/-]+)*)?$/u,
  'author-trust': /^(?:owner|collaborator|outside|anonymous)$/u,
  // A deployment's final states, and no other: one that is not final is ignored before this is read, and one unknown is refused (R30).
  'deploy-state': /^(?:success|failure|error)$/u,
  // An environment as a subscription's allowlist names one: a label's characters, so never a sentence (D-R30-01).
  environment: /^[A-Za-z0-9._:/-]+$/u,
  // Who posted a deployment status, as the signed body names its creator: an app by its slug, a person by their login, and which of the two (R111).
  'deploy-producer': PRODUCER_CLASS,
  // A chat platform's workspace, channel or user, by the id the platform gave it, never a name a person chose (R33).
  'chat-id': CHAT_ID_CLASS,
  // A chat message's time, which the platform uses as the message's id: seconds, a dot, the fraction (R33).
  'chat-time': /^[0-9]{1,10}\.[0-9]{1,6}$/u,
  'nightly-scanner': /^(?:secret-scan|static-analysis|dependency-audit)$/u,
  // A scanner's rule id or an advisory's GHSA id: dotted, dashed, coloned, never a sentence.
  'finding-rule': /^[A-Za-z0-9](?:[A-Za-z0-9._:-]*[A-Za-z0-9])?$/u,
  // Relative to the tree, forward slashes, no `..` component, no leading slash or dot-slash, no whitespace.
  'tree-path': /^(?!\/)(?!\.\/)(?!(?:.*\/)?\.\.(?:\/|$))[A-Za-z0-9._@+=,~/-]+$/u,
  // The questions R9's security reviewer asks, one category each (D-R13b-08).
  'tree-category': new RegExp(`^(?:${TREE_CATEGORIES.join('|')})$`, 'u'),
  'record-category': new RegExp(`^(?:${RECORD_CATEGORIES.join('|')})$`, 'u'),
  // An id the runtime gave one record of the day it reviewed, never a name a model chose (D-R13b-04).
  'day-record': /^(?:(?:decision|trigger):[0-9a-f]{64}|nightly:[0-9a-f]{64}:[0-9]{1,6}|deliveries:[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[A-Za-z0-9._:-]{1,128})$/u,
});

/** A single label as the policy's allowlist names one: the elements of `label-list`. */
export const LABEL_CLASS = /^[A-Za-z0-9._:/-]{1,50}$/u;

/** The most bytes an environment's name may hold. */
export const ENVIRONMENT_MAX_BYTES = 100;

/** A single environment as the policy's allowlist and a plan name one: the `environment` class within its cap (R30). */
export const ENVIRONMENT_CLASS = /^[A-Za-z0-9._:/-]{1,100}$/u;

/** The states of a deployment that are not final: a delivery in one is ignored, never recorded (R30). */
export const DEPLOY_STATES_NOT_FINAL: readonly string[] = Object.freeze(['pending', 'queued', 'in_progress']);

export interface FieldSpec {
  readonly maxBytes: number;
  readonly charClass: CharClass;
}

/**
 * Every kind with a schema, and its closed field set. Every field is
 * required. `human` has none: a person's run carries no payload. Neither does
 * `review-feedback`, so it cannot be enabled (D-A-TF-04).
 */
export const FIELD_SCHEMAS = Object.freeze({
  scheduled: Object.freeze({
    schedule: { maxBytes: 64, charClass: 'identifier' },
  }),
  'post-merge': Object.freeze({
    repository: { maxBytes: 140, charClass: 'repository' },
    ref: { maxBytes: 255, charClass: 'branch-ref' },
    commit: { maxBytes: 64, charClass: 'commit-sha' },
  }),
  'ci-failure': Object.freeze({
    repository: { maxBytes: 140, charClass: 'repository' },
    commit: { maxBytes: 64, charClass: 'commit-sha' },
    checkRun: { maxBytes: 19, charClass: 'decimal' },
    conclusion: { maxBytes: 20, charClass: 'failure-conclusion' },
  }),
  issue: Object.freeze({
    repository: { maxBytes: 140, charClass: 'repository' },
    number: { maxBytes: 10, charClass: 'decimal' },
    labels: { maxBytes: 1024, charClass: 'label-list' },
    authorTrust: { maxBytes: 12, charClass: 'author-trust' },
  }),
  /**
   * A deployment's result, as GitHub relays it: where, which deployment, how it ended, and who posted it. Its
   * description and URLs are no field (A-R30-03); of its creator, only the producer the extractor derives (R111).
   */
  'deploy-status': Object.freeze({
    repository: { maxBytes: 140, charClass: 'repository' },
    commit: { maxBytes: 64, charClass: 'commit-sha' },
    deployment: { maxBytes: 19, charClass: 'decimal' },
    state: { maxBytes: 7, charClass: 'deploy-state' },
    environment: { maxBytes: ENVIRONMENT_MAX_BYTES, charClass: 'environment' },
    producer: { maxBytes: PRODUCER_MAX_BYTES, charClass: 'deploy-producer' },
  }),
  /**
   * A mention of the app in a chat thread (R33, A-R33-03): which workspace, which channel, which thread (the time
   * of its first message), which mention (its own time), and the trust the subscription's grant gives its author. No field holds
   * the message's text, the author's name or id, or a channel's name.
   */
  chat: Object.freeze({
    workspace: { maxBytes: CHAT_ID_MAX_BYTES, charClass: 'chat-id' },
    channel: { maxBytes: CHAT_ID_MAX_BYTES, charClass: 'chat-id' },
    thread: { maxBytes: CHAT_TIME_MAX_BYTES, charClass: 'chat-time' },
    mention: { maxBytes: CHAT_TIME_MAX_BYTES, charClass: 'chat-time' },
    authorTrust: { maxBytes: 12, charClass: 'author-trust' },
  }),
} as const satisfies Partial<Record<TriggerKind, Readonly<Record<string, FieldSpec>>>>);

export type SchemaKind = keyof typeof FIELD_SCHEMAS;

/**
 * The schemas a job's output is checked against, apart from the per-kind
 * event schemas: a job is not an event source, and its candidate's kind is
 * the `scheduled` kind that fired it (A-R13a-03, A-R13a-07). A
 * `nightly-finding` names where a scanner found something and which rule
 * found it, and nothing the scanner said about it.
 */
export const JOB_FIELD_SCHEMAS = Object.freeze({
  'nightly-finding': Object.freeze({
    scanner: { maxBytes: 20, charClass: 'nightly-scanner' },
    rule: { maxBytes: 200, charClass: 'finding-rule' },
    path: { maxBytes: 1024, charClass: 'tree-path' },
    line: { maxBytes: 10, charClass: 'decimal' },
  }),
  /** Where the whole-tree reviewer found something, and which question it answers (A-R13b-01, D-R13b-08). */
  'nightly-tree-finding': Object.freeze({
    category: { maxBytes: 40, charClass: 'tree-category' },
    path: { maxBytes: 1024, charClass: 'tree-path' },
    line: { maxBytes: 10, charClass: 'decimal' },
  }),
  /** Which of the day's records the findings reviewer names, and what it shows (A-R13b-01, D-R13b-08). */
  'nightly-record-finding': Object.freeze({
    category: { maxBytes: 40, charClass: 'record-category' },
    record: { maxBytes: 200, charClass: 'day-record' },
  }),
} as const satisfies Readonly<Record<string, Readonly<Record<string, FieldSpec>>>>);

export type JobSchema = keyof typeof JOB_FIELD_SCHEMAS;

export function isJobSchema(value: unknown): value is JobSchema {
  return typeof value === 'string' && Object.hasOwn(JOB_FIELD_SCHEMAS, value);
}
/** Every schema a candidate's fields can have been checked against: a kind's, or a job's output schema. */
export type CandidateSchema = SchemaKind | JobSchema;

const ALL_SCHEMAS: Readonly<Record<CandidateSchema, Readonly<Record<string, FieldSpec>>>> = { ...FIELD_SCHEMAS, ...JOB_FIELD_SCHEMAS };

export function isCandidateSchema(value: unknown): value is CandidateSchema {
  return typeof value === 'string' && Object.hasOwn(ALL_SCHEMAS, value);
}

type AllSchemas = typeof FIELD_SCHEMAS & typeof JOB_FIELD_SCHEMAS;
export type FieldName<K extends CandidateSchema> = keyof AllSchemas[K] & string;
/** The typed record an extractor yields for a schema: exactly the schema's fields (A-R22-03). */
export type ExtractedFields<K extends CandidateSchema> = Readonly<Record<FieldName<K>, string>>;

export function hasFieldSchema(kind: TriggerKind): kind is SchemaKind {
  return Object.hasOwn(FIELD_SCHEMAS, kind);
}

/** The schema's fields, in declaration order. */
export function schemaFields(kind: SchemaKind): ReadonlyArray<readonly [string, FieldSpec]> {
  return Object.entries(FIELD_SCHEMAS[kind]);
}

/** Why a value was refused: the field and which rule it broke. Never the value, which is the payload's. */
export interface FieldDefect {
  readonly field: string;
  readonly problem: 'unknown' | 'missing' | 'not-a-string' | 'over-cap' | 'out-of-class';
}

const encoder = new TextEncoder();

/**
 * Checks a candidate record against a kind's or a job's schema: every field present,
 * no other field, each a string within its cap and wholly in its class. The
 * value is returned as given or not at all (I5).
 */
export function checkFields<K extends CandidateSchema>(
  kind: K, fields: Readonly<Record<string, unknown>>,
): { readonly ok: true; readonly fields: ExtractedFields<K> } | { readonly ok: false; readonly defects: readonly FieldDefect[] } {
  const schema: Readonly<Record<string, FieldSpec>> = ALL_SCHEMAS[kind];
  const defects: FieldDefect[] = [];
  for (const field of Object.keys(fields)) {
    if (!Object.hasOwn(schema, field)) defects.push({ field, problem: 'unknown' });
  }
  const out: Record<string, string> = {};
  for (const [field, spec] of Object.entries(schema)) {
    if (!Object.hasOwn(fields, field)) {
      defects.push({ field, problem: 'missing' });
      continue;
    }
    const value = fields[field];
    if (typeof value !== 'string') {
      defects.push({ field, problem: 'not-a-string' });
      continue;
    }
    // The cap is checked on bytes, before the class, so an oversized value is never matched against a pattern.
    if (encoder.encode(value).byteLength > spec.maxBytes) {
      defects.push({ field, problem: 'over-cap' });
      continue;
    }
    if (!CHAR_CLASSES[spec.charClass].test(value)) {
      defects.push({ field, problem: 'out-of-class' });
      continue;
    }
    out[field] = value;
  }
  if (defects.length > 0) return { ok: false, defects };
  // Every schema field was checked into `out` and nothing else was; the cast names that record's type.
  return { ok: true, fields: out as ExtractedFields<K> };
}

/** Author trust, lowest first: a floor is met by its own rank or above. */
const TRUST_RANK: Readonly<Record<AuthorTrust, number>> = { anonymous: 0, outside: 1, collaborator: 2, owner: 3 };

export function trustRank(trust: AuthorTrust): number {
  return TRUST_RANK[trust];
}

/** The lower of two trusts: an association capped by a subscription's ceiling. */
export function capTrust(trust: AuthorTrust, ceiling: AuthorTrust): AuthorTrust {
  return TRUST_RANK[trust] <= TRUST_RANK[ceiling] ? trust : ceiling;
}
