/**
 * How a trigger event becomes an intake candidate (R22). A delivery arrives
 * on `POST /events/<subscription>`, the one route outside the local token, and
 * is refused at the first check it fails:
 *
 * 1. the subscription is one the policy names, before the body is read (I4);
 * 2. the body is within its byte cap, held to it while it is read;
 * 3. its HMAC-SHA256 under the subscription's secret verifies, in constant
 *    time, before anything parses it;
 * 4. its digest is not one the Vault holds, so a body sent again is refused
 *    before it is parsed (D-R22-02);
 * 5. its own signed time is within the policy's age, and its fields are the
 *    kind's schema, checked whole (I7);
 * 6. the budget has room.
 *
 * The first three, and a replay, are counted per subscription and hour and
 * never written one by one: anyone can send them (D-R22-03). Every other
 * outcome is written once, under the body's digest, with its candidate in the
 * same write. A candidate starts nothing: a person reads it and may admit a
 * run from it through `POST /runs` (D-A-TF-01).
 *
 * A Slack subscription (R33) verifies Slack's own scheme in step 3, which
 * signs a timestamp with the body: a timestamp more than five minutes old, or
 * older than the policy's age, is refused before the body is parsed. Slack's
 * URL handshake is answered with its challenge and starts nothing. A chat
 * candidate may be answered in its thread by `ChatPoster`, with what the
 * runtime derived, and only where the grant names a token (A-R33-06).
 *
 * The secret is resolved on the host, from a variable the subscription names
 * and only one with the webhook prefix (D-A-TF-05). No sandbox spec carries
 * it, and no driver request carries any byte of a body.
 */
import {
  SIGNAL_ONLY_KINDS, WEBHOOK_SECRET_PREFIX, checkFields, isJobTemplate, isSignalTemplate, type AuthorTrust, type CandidateId, type JobSchema, type SchemaKind, type JobTemplateId, type Policy, type RunId,
  type TemplateId, type TriggerLineage, type TriggerSchedule, type TriggerSubscription,
} from '@olympus-ai/core';
import { SLACK_TOLERANCE_MS, bodyDigest, extractGithub, extractSlack, signatureVerifies, slackSignatureVerifies, untrustedBody } from '@olympus-ai/triggers';
import {
  intakeId, type AdmissionRecord, type CandidateRecord, type CountedRefusalCause,
  type TriggerDecision, type Vault,
} from '@olympus-ai/vault';
import type { ChatPoster } from './chat-post.js';
import { readIntegration } from './line.js';
import type { NightlyJobs } from './nightly.js';

/** Where a host's secrets come from. Only a name with the webhook prefix is ever asked for. */
export type SecretSource = (name: string) => string | undefined;

export interface IntakeOptions {
  readonly vault: Vault;
  readonly secrets: SecretSource;
  /** The runtime's clock, in ms. */
  readonly now?: () => number;
  /** What runs a schedule whose template is a job (R13a). Absent, a job's firing is recorded as refused and nothing runs (I5). */
  readonly jobs?: NightlyJobs;
  /** What posts into a chat candidate's thread once it is recorded (R33). Absent, nothing is posted. */
  readonly chat?: ChatPoster;
}

/** What a delivery came to, as the route answers it. Nothing here is the body's text. */
export type DeliveryOutcome =
  | { readonly outcome: 'candidate'; readonly candidate: CandidateId }
  | { readonly outcome: 'ignored' }
  /** Recorded as an observation and no candidate (R8a). */
  | { readonly outcome: 'observed' }
  | { readonly outcome: 'refused'; readonly cause: CountedRefusalCause | 'stale' | 'schema' | 'budget' | 'not-enabled' | 'workspace' }
  /**
   * A Slack handshake from a verified, fresh, new body, recorded as `ignored` (R33). The route answers the
   * challenge to the sender alone, as `text/plain`; it is written to no record and no log, and no JSON answer
   * carries it.
   */
  | { readonly outcome: 'challenge'; readonly challenge: string };

/** The UTC hour a count is kept under. */
export function utcHour(ms: number): string {
  return new Date(ms).toISOString().slice(0, 13);
}

/**
 * One delivery at a time per service: the budget is read and the candidate
 * written under one turn, so two deliveries cannot both take the last place.
 */
export class Intake {
  readonly #vault: Vault;
  readonly #secrets: SecretSource;
  readonly #now: () => number;
  readonly #jobs: NightlyJobs | null;
  readonly #chat: ChatPoster | null;
  #turn: Promise<unknown> = Promise.resolve();

  constructor(options: IntakeOptions) {
    this.#vault = options.vault;
    this.#secrets = options.secrets;
    this.#now = options.now ?? Date.now;
    this.#jobs = options.jobs ?? null;
    this.#chat = options.chat ?? null;
  }

  /** The subscription a delivery names, or null; null is counted as `not-subscribed` and the body is never read. */
  subscription(policy: Policy, id: string): TriggerSubscription | null {
    return (policy.triggers.subscriptions ?? []).find((s) => s.id === id) ?? null;
  }

  /** Counts a refusal that writes no record of its own (D-R22-03). */
  async count(bucket: string, cause: CountedRefusalCause): Promise<DeliveryOutcome> {
    await this.#vault.countRefusedDelivery(bucket, utcHour(this.#now()), cause);
    return { outcome: 'refused', cause };
  }

  /**
   * Steps 3 to 6, for a body already read within its cap. `signature` is the header the subscription's source
   * signs with, and `timestamp` Slack's signed timestamp, read only on a `slack` subscription (R33).
   */
  async deliver(policy: Policy, subscription: TriggerSubscription, signature: string | undefined, body: Uint8Array, timestamp?: string): Promise<DeliveryOutcome> {
    return this.#serial(async () => {
      const name = subscription.secret;
      const secret = name.startsWith(WEBHOOK_SECRET_PREFIX) ? (this.#secrets(name) ?? '') : '';
      // The scheme is the subscription's source, never the header a request happened to carry (R33).
      const slackAt = subscription.source === 'slack' ? slackSignatureVerifies(body, signature, timestamp, secret) : null;
      const verified = subscription.source === 'slack' ? slackAt !== null : signatureVerifies(body, signature, secret);
      if (!verified) return this.count(subscription.id, 'unverified');
      const digest = bodyDigest(body);
      if (await this.#vault.hasTriggerDecision(subscription.id, digest)) return this.count(subscription.id, 'replayed');
      const now = this.#now();
      const decide = (outcome: TriggerDecision['outcome']): TriggerDecision => ({
        source: subscription.id, key: digest, decidedAt: new Date(now).toISOString(), outcome, collectedBy: 'runtime',
      });
      const write = async (decision: TriggerDecision, candidate: CandidateRecord | null, result: DeliveryOutcome): Promise<DeliveryOutcome> => {
        // A key written between the check and here is the same body sent twice: the second is a replay.
        if (!(await this.#vault.recordTriggerDecision(decision, candidate))) return this.count(subscription.id, 'replayed');
        return result;
      };
      if (!policy.triggers.enabled.includes(subscription.kind)) {
        return write(decide({ kind: 'refused', cause: 'not-enabled' }), null, { outcome: 'refused', cause: 'not-enabled' });
      }
      // The validator requires the age while a non-human kind is enabled; absent, nothing is fresh (I5).
      const maxAge = policy.triggers.maxDeliveryAgeMs ?? 0;
      const stale = (signedAt: number): Promise<DeliveryOutcome> =>
        write(decide({ kind: 'refused', cause: 'stale', signedAt: new Date(signedAt).toISOString() }), null, { outcome: 'refused', cause: 'stale' });
      let extracted: { readonly kind: SchemaKind; readonly extracted: Readonly<Record<string, string>>; readonly authorTrust: AuthorTrust; readonly signedAt: number; readonly commit: string | null };
      if (slackAt !== null) {
        // Slack signs its timestamp, so a stale delivery is refused before its body is parsed, at the lower of Slack's own figure and the policy's (R33).
        if (Math.abs(now - slackAt) > Math.min(SLACK_TOLERANCE_MS, maxAge)) return stale(slackAt);
        const read = extractSlack(subscription, untrustedBody(body, `slack:${subscription.id}`));
        if (!read.ok) {
          // The challenge goes back to the sender alone: the decision written is `ignored`, and holds none of it.
          if (read.outcome === 'challenge') return write(decide({ kind: 'ignored' }), null, { outcome: 'challenge', challenge: read.challenge });
          if (read.outcome === 'ignored') return write(decide({ kind: 'ignored' }), null, { outcome: 'ignored' });
          if (read.cause === 'workspace') return write(decide({ kind: 'refused', cause: 'workspace' }), null, { outcome: 'refused', cause: 'workspace' });
          return write(decide({ kind: 'refused', cause: 'schema', defects: read.defects }), null, { outcome: 'refused', cause: 'schema' });
        }
        // A mention names no commit, so its lineage is depth 0.
        extracted = { kind: read.kind, extracted: read.extracted, authorTrust: read.authorTrust, signedAt: slackAt, commit: null };
      } else {
        const read = extractGithub(subscription, untrustedBody(body, `github:${subscription.id}`), now, maxAge);
        if (!read.ok) {
          if (read.outcome === 'ignored') return write(decide({ kind: 'ignored' }), null, { outcome: 'ignored' });
          if (read.cause === 'stale') return stale(read.signedAt);
          return write(decide({ kind: 'refused', cause: 'schema', defects: read.defects }), null, { outcome: 'refused', cause: 'schema' });
        }
        extracted = read;
      }
      // A signal records no candidate, so it is routed before the budget, which counts candidates a person must read (D-R8a-11).
      const routed = policy.triggers.taskTemplate[extracted.kind];
      if (isSignalTemplate(routed)) {
        if (this.#jobs === null || (extracted.kind !== 'post-merge' && extracted.kind !== 'ci-failure' && extracted.kind !== 'deploy-status')) {
          return write(decide({ kind: 'refused', cause: 'not-enabled' }), null, { outcome: 'refused', cause: 'not-enabled' });
        }
        // The extracted fields alone, checked whole against the kind's schema; nothing else in the body is read (I7).
        const observation = await this.#jobs.signal(extracted.kind, extracted.extracted, extracted.signedAt);
        return write(decide({ kind: 'observed', observation }), null, { outcome: 'observed' });
      }
      // A kind that is a signal and nothing else writes no candidate, whatever a policy that was never validated routes it to (R30).
      if (SIGNAL_ONLY_KINDS.includes(extracted.kind)) return write(decide({ kind: 'refused', cause: 'not-enabled' }), null, { outcome: 'refused', cause: 'not-enabled' });
      if (await this.#overBudget(policy, now)) return write(decide({ kind: 'refused', cause: 'budget' }), null, { outcome: 'refused', cause: 'budget' });
      const template = policy.triggers.taskTemplate[extracted.kind];
      if (template === undefined) return write(decide({ kind: 'refused', cause: 'not-enabled' }), null, { outcome: 'refused', cause: 'not-enabled' });
      const id = intakeId(subscription.id, digest);
      const candidate: CandidateRecord = {
        id,
        kind: extracted.kind,
        template,
        schema: extracted.kind,
        extracted: extracted.extracted,
        authorTrust: extracted.authorTrust,
        lineage: await this.#lineage(extracted.commit, now),
        signedAt: new Date(extracted.signedAt).toISOString(),
        body: { sha256: digest, base64: Buffer.from(body).toString('base64') },
        recordedAt: new Date(now).toISOString(),
        collectedBy: 'runtime',
      };
      const recorded = await write(decide({ kind: 'candidate', candidate: id }), candidate, { outcome: 'candidate', candidate: id });
      // Posted outside this turn and never awaited, so a slow platform holds up no delivery (R33).
      if (recorded.outcome === 'candidate' && extracted.kind === 'chat' && this.#chat !== null) void this.#chat.post(policy, id, 'recorded', null, null);
      return recorded;
    });
  }

  /**
   * A schedule's firing for a UTC date: a candidate whose one field is the
   * schedule's id, written once under `schedule:<id>` and the date. Its
   * author is the policy's, so its trust is `owner`.
   */
  async fire(policy: Policy, schedule: TriggerSchedule, date: string): Promise<DeliveryOutcome | null> {
    const template = schedule.template;
    if (isJobTemplate(template)) return this.#fireJob(policy, { ...schedule, template }, date);
    return this.#serial(async () => {
      const source = `schedule:${schedule.id}`;
      const now = this.#now();
      const decision = (outcome: TriggerDecision['outcome']): TriggerDecision => ({ source, key: date, decidedAt: new Date(now).toISOString(), outcome, collectedBy: 'runtime' });
      const write = async (d: TriggerDecision, c: CandidateRecord | null, result: DeliveryOutcome): Promise<DeliveryOutcome | null> => ((await this.#vault.recordTriggerDecision(d, c)) ? result : null);
      if (!policy.triggers.enabled.includes('scheduled')) return write(decision({ kind: 'refused', cause: 'not-enabled' }), null, { outcome: 'refused', cause: 'not-enabled' });
      if (await this.#overBudget(policy, now)) return write(decision({ kind: 'refused', cause: 'budget' }), null, { outcome: 'refused', cause: 'budget' });
      const fields = checkFields('scheduled', { schedule: schedule.id });
      if (!fields.ok) return write(decision({ kind: 'refused', cause: 'schema', defects: fields.defects }), null, { outcome: 'refused', cause: 'schema' });
      const id = intakeId(source, date);
      const candidate: CandidateRecord = {
        id, kind: 'scheduled', template: schedule.template satisfies TemplateId, schema: 'scheduled', extracted: fields.fields, authorTrust: 'owner' satisfies AuthorTrust,
        lineage: { depth: 0, chain: [], windowStart: new Date(now).toISOString() }, signedAt: null, body: null,
        recordedAt: new Date(now).toISOString(), collectedBy: 'runtime',
      };
      return write(decision({ kind: 'candidate', candidate: id }), candidate, { outcome: 'candidate', candidate: id });
    });
  }

  /**
   * A job's firing (R13a). The job runs outside the turn, so a long scan holds
   * no delivery up. The firing is written under `schedule:<id>` and the date,
   * naming the record the job wrote, so the date is covered and a missed one
   * is still found (D-R13a-07). A date already written runs nothing.
   */
  async #fireJob(policy: Policy, schedule: TriggerSchedule & { readonly template: JobTemplateId }, date: string): Promise<DeliveryOutcome | null> {
    const source = `schedule:${schedule.id}`;
    const decision = (outcome: TriggerDecision['outcome']): TriggerDecision => ({ source, key: date, decidedAt: new Date(this.#now()).toISOString(), outcome, collectedBy: 'runtime' });
    if (await this.#vault.hasTriggerDecision(source, date)) return null;
    if (!policy.triggers.enabled.includes('scheduled') || this.#jobs === null) {
      const refused = await this.#serial(() => this.#vault.recordTriggerDecision(decision({ kind: 'refused', cause: 'not-enabled' }), null));
      return refused ? { outcome: 'refused', cause: 'not-enabled' } : null;
    }
    const { sha256 } = await this.#jobs.run(policy, schedule, date, this);
    const written = await this.#serial(() => this.#vault.recordTriggerDecision(decision({ kind: 'job', nightly: sha256 }), null));
    return written ? { outcome: 'ignored' } : null;
  }

  /**
   * A nightly finding as a candidate (A-R13a-03, A-R13a-07, A-R13b-01). Its
   * kind is `scheduled`, so it is admitted under the schedule's route; its
   * fields are checked whole against its job schema, a scanner's
   * `nightly-finding` or a reviewer's; and it is held to the same budget
   * as every candidate. It is written under `nightly:<schedule id>`, apart
   * from the firing's own source, whose keys are dates.
   */
  async recordFinding(
    policy: Policy, schedule: TriggerSchedule, key: string, fields: Readonly<Record<string, string>>, schema: JobSchema = 'nightly-finding',
  ): Promise<{ readonly id: CandidateId } | { readonly none: 'budget' | 'schema' | 'recorded-before' }> {
    return this.#serial(async () => {
      const source = `nightly:${schedule.id}`;
      const now = this.#now();
      const decision = (outcome: TriggerDecision['outcome']): TriggerDecision => ({ source, key, decidedAt: new Date(now).toISOString(), outcome, collectedBy: 'runtime' });
      if (await this.#vault.hasTriggerDecision(source, key)) return { none: 'recorded-before' };
      const checked = checkFields(schema, fields);
      if (!checked.ok) {
        await this.#vault.recordTriggerDecision(decision({ kind: 'refused', cause: 'schema', defects: checked.defects }), null);
        return { none: 'schema' };
      }
      if (await this.#overBudget(policy, now)) {
        await this.#vault.recordTriggerDecision(decision({ kind: 'refused', cause: 'budget' }), null);
        return { none: 'budget' };
      }
      const id = intakeId(source, key);
      const extracted: Readonly<Record<string, string>> = checked.fields;
      const candidate: CandidateRecord = {
        id, kind: 'scheduled', template: schedule.template, schema, extracted, authorTrust: 'owner',
        lineage: { depth: 0, chain: [], windowStart: new Date(now).toISOString() }, signedAt: null, body: null,
        recordedAt: new Date(now).toISOString(), collectedBy: 'runtime',
      };
      return (await this.#vault.recordTriggerDecision(decision({ kind: 'candidate', candidate: id }), candidate)) ? { id } : { none: 'recorded-before' };
    });
  }

  /** Records firings a stopped service missed, as one entry, and never runs them (D-A-TF-08). */
  async missed(schedule: TriggerSchedule, first: string, last: string): Promise<void> {
    await this.#serial(async () => {
      await this.#vault.recordTriggerDecision({
        source: `schedule:${schedule.id}`, key: `missed:${first}:${last}`, decidedAt: new Date(this.#now()).toISOString(),
        outcome: { kind: 'missed', first, last }, collectedBy: 'runtime',
      }, null);
    });
  }

  async #serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(work, work);
    this.#turn = run.catch(() => undefined);
    return run;
  }

  /** Candidates recorded across every kind in the sliding window, against the policy's budget (D-R22-07). */
  async #overBudget(policy: Policy, now: number): Promise<boolean> {
    const { runs, windowMs } = policy.triggers.budgetPerWindow;
    const since = now - windowMs;
    let recorded = 0;
    for (const entry of await this.#vault.readTriggerDecisions()) {
      if (entry.candidate !== null && Date.parse(entry.candidate.recordedAt) > since) recorded += 1;
    }
    return recorded >= runs;
  }

  /**
   * An event naming a commit an Olympus run merged carries that run's chain
   * plus the run, one deeper. Read from the runtime's own integration and
   * admission records, never from the payload's say-so.
   */
  async #lineage(commit: string | null, now: number): Promise<TriggerLineage> {
    const windowStart = new Date(now).toISOString();
    if (commit === null) return { depth: 0, chain: [], windowStart };
    for (const runId of await this.#vault.listRuns()) {
      const merged = (await readIntegration(this.#vault, runId)).some((r) => r.kind === 'merged' && r.mergeCommit === commit);
      if (!merged) continue;
      const parent = await this.#parentLineage(runId);
      return { depth: parent.depth + 1, chain: [...parent.chain, runId], windowStart };
    }
    return { depth: 0, chain: [], windowStart };
  }

  async #parentLineage(runId: RunId): Promise<TriggerLineage> {
    const state = await this.#vault.readRunState(runId);
    const record = JSON.parse(new TextDecoder().decode(await this.#vault.read(state.admission))) as AdmissionRecord;
    return record.run.trigger.lineage;
  }
}
