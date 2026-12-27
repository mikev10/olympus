/**
 * What the runtime posts into a chat candidate's thread (R33, Part 2). Off
 * unless the subscription's grant names a token in `post`: with `post` null,
 * nothing here does anything and no request leaves the host.
 *
 * Three posts, each at most once: when a candidate is recorded, when a run is
 * admitted from it, and when that run is first derived to have ended. Each is
 * one sentence fixed in this file, whose only holes are the candidate's id,
 * the run's id and the ending's name from a closed set. No byte of a payload,
 * an intent, a spec, a claim, a finding or a model's output is in a post, and
 * no link (I2, I7).
 *
 * A post is recorded in the Vault before its request is made, and its result
 * after. A post whose record cannot be written is not sent, and a failed post
 * is neither retried nor queued. A post is not a control and not evidence: a
 * run's records, its ending, its report and its cost are the same whether a
 * post was sent, failed, or was never granted.
 */
import { CHAT_TOKEN_PREFIX, type CandidateId, type Policy, type RunId } from '@olympus-ai/core';
import type { ChatPostEnding, ChatPostFailure, ChatPostKind, ChatPostRecord, ChatPostResult, Vault } from '@olympus-ai/vault';
import type { SecretSource } from './intake.js';

/** The one address a post is sent to. Nothing in a payload or a policy names it. */
export const CHAT_POST_ADDRESS = 'https://slack.com/api/chat.postMessage';

/** How long a post's request may take before it is recorded as `timeout`. */
export const CHAT_POST_TIMEOUT_MS = 10_000;

/** The one request a post makes. */
export interface ChatPostRequest {
  readonly method: 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
}

/** What sends a post's request: `fetch`, following no redirect, unless a test stands a listener where the address is. */
export type ChatTransport = (address: string, request: ChatPostRequest) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

const fetchTransport: ChatTransport = (address, request) => fetch(address, { ...request, redirect: 'error' });

/** The sentence a post says: fixed here, with holes for two ids and an ending from a closed set, and nothing else. */
export function chatPostText(kind: ChatPostKind, candidate: CandidateId, run: RunId | null, ending: ChatPostEnding | null): string {
  switch (kind) {
    case 'recorded':
      return `The factory recorded intake candidate ${candidate}. Nothing runs until a person admits a run from it.`;
    case 'admitted':
      return `The factory admitted run ${String(run)} from intake candidate ${candidate}.`;
    case 'ended':
      return `Run ${String(run)}, admitted from intake candidate ${candidate}, ended: ${String(ending)}.`;
  }
}

export interface ChatPosterOptions {
  readonly vault: Vault;
  /** Where a grant's token comes from. Only a name with the chat token's prefix is ever asked for. */
  readonly tokens: SecretSource;
  readonly transport?: ChatTransport;
  /** The runtime's clock, in ms. */
  readonly now?: () => number;
}

export class ChatPoster {
  readonly #vault: Vault;
  readonly #tokens: SecretSource;
  readonly #transport: ChatTransport;
  readonly #now: () => number;

  constructor(options: ChatPosterOptions) {
    this.#vault = options.vault;
    this.#tokens = options.tokens;
    this.#transport = options.transport ?? fetchTransport;
    this.#now = options.now ?? Date.now;
  }

  /**
   * Makes one post, if the candidate is a chat candidate whose subscription's grant names a token, and if this
   * post was not recorded before. Never throws: a post is a courtesy, and the records hold the truth.
   */
  async post(policy: Policy, candidate: CandidateId, kind: ChatPostKind, run: RunId | null, ending: ChatPostEnding | null): Promise<void> {
    try {
      const entry = await this.#vault.readCandidate(candidate);
      if (entry?.candidate?.kind !== 'chat') return;
      const subscription = (policy.triggers.subscriptions ?? []).find((s) => s.id === entry.decision.source && s.kind === 'chat');
      const name = subscription?.chat?.post ?? null;
      if (name === null) return;
      const record: ChatPostRecord = { candidate, kind, run, ending, recordedAt: new Date(this.#now()).toISOString(), collectedBy: 'runtime' };
      // Recorded before it is sent; a post recorded before is not sent again, and one whose record fails is not sent.
      if (!(await this.#vault.recordChatPost(record))) return;
      const result = await this.#send(name, entry.candidate.extracted, chatPostText(kind, candidate, run, ending));
      await this.#vault.recordChatPostResult(record, result);
    } catch {
      // The post is unrecorded, unsent, or its result unrecorded; none of the three changes the run.
    }
  }

  async #send(name: string, fields: Readonly<Record<string, string>>, text: string): Promise<ChatPostResult> {
    const failed = (cause: ChatPostFailure): ChatPostResult => ({ outcome: 'failed', cause, at: new Date(this.#now()).toISOString() });
    const token = name.startsWith(CHAT_TOKEN_PREFIX) && name.length > CHAT_TOKEN_PREFIX.length ? this.#tokens(name) : undefined;
    if (token === undefined || token === '') return failed('no-token');
    const channel = fields.channel;
    const thread = fields.thread;
    if (channel === undefined || thread === undefined) return failed('refused');
    let answer: { readonly status: number; json(): Promise<unknown> };
    try {
      answer = await this.#transport(CHAT_POST_ADDRESS, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ channel, thread_ts: thread, text, mrkdwn: false, unfurl_links: false, unfurl_media: false }),
        signal: AbortSignal.timeout(CHAT_POST_TIMEOUT_MS),
      });
    } catch (error) {
      return failed(error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError') ? 'timeout' : 'transport');
    }
    if (answer.status < 200 || answer.status > 299) return failed('http');
    let body: unknown;
    try {
      body = await answer.json();
    } catch {
      return failed('refused');
    }
    // The platform says whether it posted in its answer's `ok`; nothing else of the answer is read or kept.
    const ok = typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true;
    return ok ? { outcome: 'sent', at: new Date(this.#now()).toISOString() } : failed('refused');
  }
}
