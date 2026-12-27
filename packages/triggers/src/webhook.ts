/**
 * The signed-webhook transport (D-A-TF-06, D-R22-02, R33). Every check here runs
 * on the exact bytes, before anything parses them.
 *
 * GitHub signs the body alone, with HMAC-SHA256 under the subscription's
 * secret, in `X-Hub-Signature-256: sha256=<hex>`. It signs no timestamp and no
 * delivery id, so neither is read: replay is the body's digest, and staleness
 * is the body's own time, checked by the extractor.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** The cap a body is held to before it is read (D-R22-10). */
export const MAX_DELIVERY_BYTES = 1024 * 1024;

const SIGNATURE = /^sha256=([0-9a-f]{64})$/u;

/**
 * Whether `header` is the HMAC-SHA256 of `body` under `secret`, compared in
 * constant time. A header that is absent or not the one shape is false, and
 * so is an empty secret: a subscription whose secret the host lacks verifies
 * nothing (I5).
 */
export function signatureVerifies(body: Uint8Array, header: string | undefined, secret: string): boolean {
  if (secret === '' || header === undefined) return false;
  const match = SIGNATURE.exec(header);
  const presented = match?.[1];
  if (presented === undefined) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(Buffer.from(presented, 'hex'), expected);
}

/** The SHA-256 of the exact body, hex: the replay key, stored in the same write as the delivery's outcome. */
export function bodyDigest(body: Uint8Array): string {
  return createHash('sha256').update(body).digest('hex');
}

/** What a sender computes: for tests and fixtures, which sign as GitHub does. */
export function signBody(body: Uint8Array, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

/**
 * Slack's scheme (R33). Slack signs a timestamp with the body: HMAC-SHA256
 * under the app's signing secret of `v0:<timestamp>:<body>`, in
 * `X-Slack-Signature: v0=<hex>`, with the timestamp, Unix seconds, in
 * `X-Slack-Request-Timestamp`. Which scheme verifies a delivery is the
 * subscription's source, never which header a request carries.
 */
const SLACK_SIGNATURE = /^v0=([0-9a-f]{64})$/u;

/** A Slack timestamp as the header carries one: Unix seconds, at most twelve digits, no sign and no fraction. */
const SLACK_TIMESTAMP = /^[0-9]{1,12}$/u;

/**
 * The furthest a Slack delivery's signed timestamp may be from the runtime's
 * clock, either way, whatever a policy allows: Slack's own figure (R33). A
 * policy's `maxDeliveryAgeMs` below it applies instead.
 */
export const SLACK_TOLERANCE_MS = 5 * 60_000;

function slackBase(timestamp: string, body: Uint8Array): Buffer {
  return Buffer.concat([Buffer.from(`v0:${timestamp}:`, 'utf8'), body]);
}

/**
 * The signed time of a Slack delivery in ms, when `timestamp` and `header`
 * are the HMAC-SHA256 of `v0:<timestamp>:<body>` under `secret`, compared in
 * constant time; otherwise null. A header or timestamp absent or not its one
 * shape is null, and so is an empty secret (I5). Nothing in the body is read.
 */
export function slackSignatureVerifies(body: Uint8Array, header: string | undefined, timestamp: string | undefined, secret: string): number | null {
  if (secret === '' || header === undefined || timestamp === undefined || !SLACK_TIMESTAMP.test(timestamp)) return null;
  const presented = SLACK_SIGNATURE.exec(header)?.[1];
  if (presented === undefined) return null;
  const expected = createHmac('sha256', secret).update(slackBase(timestamp, body)).digest();
  return timingSafeEqual(Buffer.from(presented, 'hex'), expected) ? Number(timestamp) * 1000 : null;
}

/** What Slack computes: for tests and fixtures, which sign as Slack does. */
export function signSlack(body: Uint8Array, timestamp: string, secret: string): string {
  return `v0=${createHmac('sha256', secret).update(slackBase(timestamp, body)).digest('hex')}`;
}
