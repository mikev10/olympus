/**
 * Slack's Events API shapes, read into the `chat` schema (R33). This file and
 * `github.ts` are the only readers of `UntrustedPayload.raw` in the workspace,
 * each through the one cast the cast scan allows for it
 * (`I7.no-cast-outside-extractor`).
 *
 * The route has already verified Slack's signature over the timestamp and the
 * exact bytes, found the body's digest new, and refused a stale timestamp, so
 * no time inside the body is read here. What is read, in this order:
 *
 * 1. a body that is not JSON, or not an object, is a schema defect;
 * 2. a `url_verification` body is the handshake: its challenge, held to a
 *    class and a cap, goes back to the sender alone and nowhere else;
 * 3. anything but an `event_callback` whose event is an `app_mention` is
 *    `ignored`;
 * 4. a `team_id` that is not the grant's workspace is refused as
 *    `workspace`, and nothing more of the body is read;
 * 5. a channel the grant does not list is `ignored`;
 * 6. a mention with a `subtype`, an `edited` or a `bot_id` is `ignored`: an
 *    edit and another app's message are not a person asking;
 * 7. the author's trust is the trust the grant gives the event's `user`,
 *    capped by the ceiling; a user it does not list, or none, is `anonymous`.
 *
 * The message's text is never read: no command word, no parameter (I7). The
 * user's id is read to find the trust and goes no further. No name, profile,
 * team or channel of anyone's is read.
 */
import { capTrust, checkFields, type AuthorTrust, type FieldDefect, type TriggerSubscription } from '@olympus-ai/core';
import type { UntrustedPayload } from './types.js';

/** A handshake's challenge as it may be echoed: letters, digits, `-` and `_`, at most 128 (R33). */
export const CHALLENGE_CLASS = /^[A-Za-z0-9_-]{1,128}$/u;

export type SlackOutcome =
  | {
      readonly ok: true;
      readonly kind: 'chat';
      /** Checked against the `chat` schema by `checkFields`. */
      readonly extracted: Readonly<Record<string, string>>;
      readonly authorTrust: AuthorTrust;
    }
  /** The handshake: `challenge` is answered to the sender and written to no record and no log. */
  | { readonly ok: false; readonly outcome: 'challenge'; readonly challenge: string }
  | { readonly ok: false; readonly outcome: 'ignored'; readonly why: string }
  | { readonly ok: false; readonly outcome: 'refused'; readonly cause: 'schema'; readonly defects: readonly FieldDefect[] }
  | { readonly ok: false; readonly outcome: 'refused'; readonly cause: 'workspace' };

const decoder = new TextDecoder('utf-8', { fatal: true });

type Json = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function at(value: unknown, key: string): unknown {
  return isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
}

const defect = (field: string, problem: FieldDefect['problem']): SlackOutcome => ({ ok: false, outcome: 'refused', cause: 'schema', defects: [{ field, problem }] });

/** Reads a verified, fresh, new body for a `chat` subscription. */
export function extractSlack(subscription: TriggerSubscription, payload: UntrustedPayload): SlackOutcome {
  const grant = subscription.chat;
  if (subscription.kind !== 'chat' || grant === null) return defect('(kind)', 'unknown');
  // The one read of untrusted bytes in this file (I7): the route wrapped them in `untrustedBody`.
  const bytes = payload.raw as unknown as Uint8Array;
  let body: unknown;
  try {
    body = JSON.parse(decoder.decode(bytes));
  } catch {
    return defect('(body)', 'missing');
  }
  if (!isObject(body)) return defect('(body)', 'missing');
  const type = at(body, 'type');
  if (type === 'url_verification') {
    const challenge = at(body, 'challenge');
    if (typeof challenge !== 'string') return defect('challenge', typeof challenge === 'undefined' ? 'missing' : 'not-a-string');
    // Echoed only whole and within its class: a value outside it is refused and nothing is echoed (I5).
    return CHALLENGE_CLASS.test(challenge) ? { ok: false, outcome: 'challenge', challenge } : defect('challenge', 'out-of-class');
  }
  const event = at(body, 'event');
  if (type !== 'event_callback' || at(event, 'type') !== 'app_mention') return { ok: false, outcome: 'ignored', why: 'an event other than a mention of the app' };
  // A workspace nobody granted is refused, and nothing more of the body is read (I4).
  const workspace = at(body, 'team_id');
  if (workspace !== grant.workspace) return { ok: false, outcome: 'refused', cause: 'workspace' };
  const channel = at(event, 'channel');
  if (typeof channel !== 'string' || !grant.channels.includes(channel)) return { ok: false, outcome: 'ignored', why: 'a mention in a channel the grant does not list' };
  if (at(event, 'subtype') !== undefined || at(event, 'edited') !== undefined || at(event, 'bot_id') !== undefined) {
    return { ok: false, outcome: 'ignored', why: 'an edited mention, or one another app posted' };
  }
  const user = at(event, 'user');
  const listed = typeof user === 'string' ? grant.authors.find((a) => a.user === user) : undefined;
  const trust = capTrust(listed?.trust ?? 'anonymous', subscription.trustCeiling);
  const ts = at(event, 'ts');
  const threadTs = at(event, 'thread_ts');
  // The thread is named by its first message's time: the mention's own where it opened no thread.
  const checked = checkFields('chat', { workspace, channel, thread: threadTs === undefined ? ts : threadTs, mention: ts, authorTrust: trust });
  if (!checked.ok) return { ok: false, outcome: 'refused', cause: 'schema', defects: checked.defects };
  return { ok: true, kind: 'chat', extracted: checked.fields, authorTrust: trust };
}
