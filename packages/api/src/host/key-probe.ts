/**
 * The start-up check of the model key (R55, #176). A host that listens with a
 * key the provider rejects admits a run and then fails every attempt of it
 * until it parks. So start-up asks the provider once, with a request that
 * spends nothing, and the host listens only if the provider accepted the key
 * (I5): a rejected key refuses, and so does a check that could not be made.
 *
 * The origin and the header are the relay's own (`MODEL_RELAY`), so the key
 * is checked against the provider the relay will send it to. Nothing in the
 * environment turns the check off or points it elsewhere.
 *
 * The Codex key and an endpoint's key are checked here too (R65, #239), each
 * with its own request, below.
 */
import { KEY_VARIABLE, MODEL_RELAY } from '@olympus-ai/driver-claude-code';
import { MODEL_RELAY as CODEX_RELAY } from '@olympus-ai/driver-codex';

/** The relay's provider. A relay to a local upstream would have no provider to ask, and the host does not load. */
function providerOrigin(): string {
  if (typeof MODEL_RELAY.upstream !== 'string') throw new Error('factory-host: the model relay names a local upstream, so there is no provider to check the model key with');
  return MODEL_RELAY.upstream;
}

/** The one request: a list of models, one entry long. A `GET`, which the provider does not bill. */
export const MODEL_KEY_PROBE_URL = `${providerOrigin()}/v1/models?limit=1`;

/** The API version the request names; the provider refuses a request that names none. */
const API_VERSION = '2023-06-01';

/** How long the provider has to answer before the key counts as unchecked. */
export const MODEL_KEY_PROBE_TIMEOUT_MS = 10_000;

/** A key's check: null when the provider accepted it, or the line start-up lists. */
export type KeyProbe = (key: string) => Promise<string | null>;

/** What went wrong reaching the provider, as a code or an error's name: never its message, which is not ours to print. */
function failure(error: unknown): string {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  if (typeof cause?.code === 'string') return cause.code;
  return error instanceof Error ? error.name : 'unknown error';
}

/**
 * Asks the provider whether it accepts `key`. Null only for a 2xx answer.
 * Neither line holds the key or anything the provider sent but its status.
 * A redirect is an error rather than followed, so the key goes to the one
 * origin named here. A provider that has not answered in `timeoutMs` is one
 * that could not be reached.
 */
export async function probeModelKey(
  key: string, request: typeof fetch = (input, init) => fetch(input, init), timeoutMs: number = MODEL_KEY_PROBE_TIMEOUT_MS,
): Promise<string | null> {
  const host = new URL(MODEL_KEY_PROBE_URL).host;
  let status: number;
  try {
    const response = await request(MODEL_KEY_PROBE_URL, {
      method: 'GET',
      headers: { [MODEL_RELAY.header]: key, 'anthropic-version': API_VERSION },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    // The body is not read: only the status decides, and nothing of it is printed.
    await response.body?.cancel();
  } catch (error) {
    return `${KEY_VARIABLE} could not be checked: ${host} could not be reached (${failure(error)}); the host does not start on a key it could not check`;
  }
  if (status >= 200 && status < 300) return null;
  if (status === 401 || status === 403) return `${KEY_VARIABLE} was rejected by ${host} (${String(status)}): every model call would fail, so set a key the provider accepts`;
  return `${KEY_VARIABLE} could not be checked: ${host} answered ${String(status)}; the host does not start on a key it could not check`;
}

/** The variable the Codex relay's key is set in, as the refusal names it. */
const CODEX_KEY_VARIABLE = 'FACTORY_CODEX_KEY';

/** The Codex relay's provider and the one path the relay grants, which is the path the check asks. */
function codexProbeUrl(): string {
  const [path] = CODEX_RELAY.paths;
  if (typeof CODEX_RELAY.upstream !== 'string' || path === undefined || CODEX_RELAY.paths.length !== 1) {
    throw new Error('factory-host: the Codex relay does not name one provider and one path, so there is no request to check its key with');
  }
  return `${CODEX_RELAY.upstream}${path}`;
}

/**
 * The Codex key's one request (R65, #239): a `POST` of an empty object to the
 * path the relay grants. It names no model, so no model runs and nothing is
 * billed, and it is the request a model call makes, so a key that may not
 * make it cannot run a model and one that may is not refused for lacking
 * some other permission. A restricted key allowed only to write responses is
 * answered as an unrestricted one is; one allowed only to list models is
 * rejected (D-R65-05).
 */
export const CODEX_KEY_PROBE_URL = codexProbeUrl();

/** The body: no model, so the provider refuses the request after it has accepted the key. */
export const CODEX_KEY_PROBE_BODY = '{}';

/**
 * The status that says the key was accepted, when its body names the missing
 * `model`. The provider reads the key before the body, so a request it
 * refuses for its missing `model` is one whose key it accepted. A 2xx is not
 * an acceptance: this request cannot succeed, and an answer that says it did
 * is not one the check understands.
 */
export const CODEX_KEY_ACCEPTED_STATUS = 400;

/** The most of a 400's body the check reads. The provider's refusal is a few hundred bytes. */
const CODEX_REFUSAL_BYTES = 8192;

/** At most `CODEX_REFUSAL_BYTES` of a response's body, as text; the rest is not read. */
async function boundedText(response: Response): Promise<string> {
  const body: ReadableStream<Uint8Array> | null = response.body;
  if (body === null) return '';
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let held = 0;
  while (held < CODEX_REFUSAL_BYTES) {
    const read = await reader.read();
    if (read.done) break;
    const value = read.value;
    chunks.push(value);
    held += value.byteLength;
  }
  await reader.cancel();
  return Buffer.concat(chunks).subarray(0, CODEX_REFUSAL_BYTES).toString('utf8');
}

/**
 * Whether a 400's body is the provider's refusal of a request for its missing
 * `model`, which it gives only after accepting the key (D-R65-07). A 400 from
 * anything else on the way, or for another reason, is not an acceptance
 * (review: codex-2, gemini-2).
 */
function namesTheMissingModel(body: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return false;
  }
  const error = (parsed as { error?: unknown } | null)?.error;
  if (typeof error !== 'object' || error === null) return false;
  const { code, param } = error as { code?: unknown; param?: unknown };
  return code === 'missing_required_parameter' && param === 'model';
}

/**
 * Asks the Codex relay's provider whether it accepts `key`. Null only for
 * the one status above with the provider's own refusal as its body. The key goes in the relay's own header and scheme to
 * the relay's own origin; a redirect is an error. Neither line holds the key
 * or anything the provider sent but its status.
 */
export async function probeCodexKey(
  key: string, request: typeof fetch = (input, init) => fetch(input, init), timeoutMs: number = MODEL_KEY_PROBE_TIMEOUT_MS,
): Promise<string | null> {
  const host = new URL(CODEX_KEY_PROBE_URL).host;
  let status: number;
  let recognised = false;
  try {
    const response = await request(CODEX_KEY_PROBE_URL, {
      method: 'POST',
      headers: { [CODEX_RELAY.header]: CODEX_RELAY.scheme === 'bearer' ? `Bearer ${key}` : key, 'content-type': 'application/json' },
      body: CODEX_KEY_PROBE_BODY,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    // Only a 400's body is read, to tell the provider's own refusal from another's; nothing of any body is printed.
    if (status === CODEX_KEY_ACCEPTED_STATUS) recognised = namesTheMissingModel(await boundedText(response));
    else await response.body?.cancel();
  } catch (error) {
    return `${CODEX_KEY_VARIABLE} could not be checked: ${host} could not be reached (${failure(error)}); the host does not start on a key it could not check`;
  }
  if (status === CODEX_KEY_ACCEPTED_STATUS && recognised) return null;
  if (status === CODEX_KEY_ACCEPTED_STATUS) {
    return `${CODEX_KEY_VARIABLE} could not be checked: ${host} answered 400 without naming the missing model, so the answer is not known to be the provider's own; the host does not start on a key it could not check`;
  }
  if (status === 401 || status === 403) return `${CODEX_KEY_VARIABLE} was rejected by ${host} (${String(status)}): every call of the seats it fills would fail, so set a key the provider accepts for model calls`;
  return `${CODEX_KEY_VARIABLE} could not be checked: ${host} answered ${String(status)}; the host does not start on a key it could not check`;
}

/** The variable an endpoint's key is set in, as the refusal names it. */
const ENDPOINT_KEY_VARIABLE = 'FACTORY_ENDPOINT_KEY';

/**
 * What the endpoint file declares for its key's check (R65, #239): the
 * endpoint's own origin, the header and scheme it reads a key in, and
 * `keyCheckPath`, a path the operator states a `GET` may ask, that spends
 * nothing, and that the endpoint answers only for a key it accepts. Only an endpoint with a key and a declared path has one.
 */
export interface EndpointKeyCheck {
  readonly origin: string;
  readonly path: string;
  readonly header: string;
  readonly scheme: 'raw' | 'bearer';
  readonly key: string;
}

/** An endpoint key's check: null when the endpoint accepted it, or the line start-up lists. */
export type EndpointKeyProbe = (check: EndpointKeyCheck) => Promise<string | null>;

/**
 * Asks the endpoint whether it accepts its key, at the path the file
 * declared. Two `GET`s: the first carries no credential and must be refused
 * with a 401 or a 403, which shows the path asks for one; only then is the
 * key sent, written as the relay writes it. A path that answers without a
 * credential would accept any key, so it checks nothing and is refused as
 * such, and the key is never sent to it (review: codex-1, gemini-1).
 *
 * Both go to the origin the relay sends the key to and no other: a redirect
 * is an error, and a path that would leave that origin is refused before
 * anything is sent. Null only for a 2xx answer to the second, under the same
 * rules as the model key's check.
 */
export async function probeEndpointKey(
  check: EndpointKeyCheck, request: typeof fetch = (input, init) => fetch(input, init), timeoutMs: number = MODEL_KEY_PROBE_TIMEOUT_MS,
): Promise<string | null> {
  const url = `${check.origin}${check.path}`;
  // The origin is the endpoint's own or nothing is sent: `parseEndpointFile` and the driver's check guarantee it, and this holds for any other caller (review: gemini-7).
  let target: URL | undefined;
  try {
    target = new URL(url);
  } catch {
    target = undefined;
  }
  if (target?.protocol !== 'https:' || target.origin !== check.origin || target.href !== url) {
    return `${ENDPOINT_KEY_VARIABLE} could not be checked: the declared check is not a path on the endpoint's own https origin; the host does not start on a key it could not check`;
  }
  const host = target.host;
  let status: number;
  try {
    const bare = await request(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    await bare.body?.cancel();
    if (bare.status !== 401 && bare.status !== 403) {
      return `${ENDPOINT_KEY_VARIABLE} could not be checked: ${host} answered ${String(bare.status)} at ${check.path} to a request with no credential, so that path does not show whether a key is accepted; name a path that requires the key, or leave keyCheckPath out`;
    }
    const response = await request(url, {
      method: 'GET',
      headers: { [check.header]: check.scheme === 'bearer' ? `Bearer ${check.key}` : check.key },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    // The body is not read: only the status decides, and nothing of it is printed.
    await response.body?.cancel();
  } catch (error) {
    return `${ENDPOINT_KEY_VARIABLE} could not be checked: ${host} could not be reached (${failure(error)}); the host does not start on a key it could not check`;
  }
  if (status >= 200 && status < 300) return null;
  if (status === 401 || status === 403) return `${ENDPOINT_KEY_VARIABLE} was rejected by ${host} (${String(status)}): every call to the endpoint would fail, so set a key it accepts`;
  return `${ENDPOINT_KEY_VARIABLE} could not be checked: ${host} answered ${String(status)} at ${check.path}; the host does not start on a key it could not check`;
}

/** The checks of the keys other than the model's. A caller that names none gets the real ones; only a test passes another. */
export interface OtherKeyProbes {
  readonly codex?: KeyProbe;
  readonly endpoint?: EndpointKeyProbe;
}
