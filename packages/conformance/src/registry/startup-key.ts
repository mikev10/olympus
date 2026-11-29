/**
 * R55 (#176): the host refuses a model key its provider rejects, before it
 * listens, in the same list as every other start-up problem. A check that
 * could not be made refuses too: only an accepted key starts the host (I5).
 *
 * No request leaves this process. The provider's answers are stood in for by
 * a `fetch` the assertion passes, and by one put in the global's place for
 * the default path, so what is proven is what start-up does with each answer
 * and that start-up asks at all. That the real provider accepts a real key is
 * the paid init suite's to prove (`packages/api/test/paid/`). The installed
 * host's own refusal is in `release.ts`.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { workspaceRoot } from '../kit/workspace.js';

const api = async () => import('@olympus-ai/api');

const KEY = 'sk-ant-made-up-for-the-start-up-assertion';

interface Seen { url: string; init: RequestInit | undefined }

/** A provider that answers every request with `status`, and records what it was asked. */
function answering(status: number, seen: Seen[]): typeof fetch {
  return (input, init) => {
    seen.push({ url: input instanceof Request ? input.url : String(input), init });
    return Promise.resolve(new Response('{"note":"a body start-up must not print"}', { status }));
  };
}

export const HOST_REFUSES_A_REJECTED_KEY: LocalAssertion = runtime({
  id: 'I5.host-refuses-a-rejected-key',
  title:
    "start-up asks the model provider once, with a GET that carries the key in the relay's header to the relay's origin and no body, and refuses unless the answer is a 2xx: " +
    '401 and 403 as a rejected key, any other status or no answer as a key that could not be checked, each beside the other start-up problems, naming the variable and never its value; ' +
    'an unset key is listed once and not asked about; and a caller that passes no probe gets the real one (R55, #176)',
  run: async () => {
    const { checkStartup, probeModelKey, MODEL_KEY_PROBE_URL } = await api();
    const { MODEL_RELAY } = await import('@olympus-ai/driver-claude-code');
    const dir = await mkdtemp(join(tmpdir(), 'r55-startup-'));
    const facts = { uids: true };
    const env: Record<string, string> = {
      FACTORY_API_TOKEN: 'x'.repeat(32), FACTORY_LISTEN_PORT: '7300', FACTORY_POLICY_FILE: '/p.yaml', FACTORY_ROLES_DIR: '/roles',
      FACTORY_VAULT_STORE: '/store', FACTORY_REPOSITORY: '/repo', FACTORY_TREES: join(dir, 'trees'), ANTHROPIC_API_KEY: KEY,
      FACTORY_GIT_REPOSITORY: 'o/r', FACTORY_GIT_BASE_BRANCH: 'main', FACTORY_GIT_TOKEN: 't',
    };
    try {
      // An accepted key starts, and the request is the one named.
      const seen: Seen[] = [];
      const accepted = await checkStartup(env, undefined, facts, (key) => probeModelKey(key, answering(200, seen)));
      if (!accepted.ok) throw new Error(`I5: start-up refused a key the provider accepted: ${accepted.problems.join('; ')}`);
      const [asked] = seen;
      if (seen.length !== 1 || asked === undefined) throw new Error(`I5: start-up asked the provider ${String(seen.length)} times, not once`);
      if (asked.url !== MODEL_KEY_PROBE_URL || typeof MODEL_RELAY.upstream !== 'string' || !asked.url.startsWith(`${MODEL_RELAY.upstream}/`)) throw new Error(`I5: the key was sent to ${asked.url}, not to the relay's own origin`);
      const headers = new Headers(asked.init?.headers);
      if (headers.get(MODEL_RELAY.header) !== KEY) throw new Error(`I5: the key was not sent in ${MODEL_RELAY.header}, the header the relay sends it in`);
      if ((asked.init?.method ?? 'GET') !== 'GET' || asked.init?.body != null) throw new Error('I5: the check is not a GET with no body, so it may spend');
      if (asked.init?.redirect !== 'error') throw new Error('I5: the check follows a redirect, which would carry the key to another origin');
      if (!(asked.init.signal instanceof AbortSignal)) throw new Error('I5: the check carries no time limit, so a provider that never answers would hold start-up open');

      // A provider that never answers is a key that could not be checked, within the limit given (review: codex).
      const never: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => { reject(init.signal?.reason instanceof Error ? init.signal.reason : new Error('aborted')); });
      });
      const silent = await checkStartup(env, undefined, facts, (key) => probeModelKey(key, never, 50));
      if (silent.ok || !silent.problems.some((p) => p.includes('could not be checked') && p.includes('TimeoutError'))) {
        throw new Error(`I5: a provider that never answered did not refuse start-up as unchecked: ${JSON.stringify(silent.ok ? [] : silent.problems)}`);
      }

      // Every other answer refuses, and says which kind of refusal it is.
      const refusedWith = async (probe: typeof fetch, what: string): Promise<string> => {
        const result = await checkStartup(env, undefined, facts, (key) => probeModelKey(key, probe));
        if (result.ok) throw new Error(`I5: the host would start although ${what}`);
        const [line] = result.problems;
        if (result.problems.length !== 1 || line === undefined) throw new Error(`I5: ${what}, and start-up listed ${JSON.stringify(result.problems)}`);
        if (!line.startsWith('ANTHROPIC_API_KEY ')) throw new Error(`I5: the refusal does not name the variable: ${line}`);
        if (line.includes(KEY) || line.includes('must not print')) throw new Error(`I5: the refusal prints the key or the provider's body: ${line}`);
        return line;
      };
      for (const status of [401, 403]) {
        const line = await refusedWith(answering(status, []), `the provider answered ${String(status)}`);
        if (!line.includes('was rejected') || !line.includes(String(status))) throw new Error(`I5: a ${String(status)} is not reported as a rejected key: ${line}`);
      }
      for (const status of [400, 404, 429, 500, 529]) {
        const line = await refusedWith(answering(status, []), `the provider answered ${String(status)}`);
        if (!line.includes('could not be checked') || !line.includes(String(status))) throw new Error(`I5: a ${String(status)} is not reported as a key that could not be checked: ${line}`);
      }
      const unreachable = await refusedWith(() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })), 'the provider could not be reached');
      if (!unreachable.includes('could not be checked') || !unreachable.includes('ENOTFOUND')) throw new Error(`I5: an unreachable provider is not reported as such: ${unreachable}`);

      // Beside the other problems, in one list.
      const several = await checkStartup({ ...env, FACTORY_API_TOKEN: 'short' }, undefined, facts, (key) => probeModelKey(key, answering(401, [])));
      if (several.ok || several.problems.length !== 2 || !several.problems.some((p) => p.includes('FACTORY_API_TOKEN')) || !several.problems.some((p) => p.includes('was rejected'))) {
        throw new Error(`I5: a rejected key is not listed beside the other start-up problems: ${JSON.stringify(several.ok ? [] : several.problems)}`);
      }

      // An unset key is the missing variable's line, once; there is nothing to ask the provider.
      const unasked: Seen[] = [];
      const { ANTHROPIC_API_KEY: _unset, ...without } = env;
      const missing = await checkStartup(without, undefined, facts, (key) => probeModelKey(key, answering(200, unasked)));
      if (missing.ok || unasked.length !== 0 || missing.problems.filter((p) => p.includes('ANTHROPIC_API_KEY')).length !== 1) {
        throw new Error(`I5: an unset key was not refused once, unasked: ${JSON.stringify(missing.ok ? [] : missing.problems)}`);
      }

      // No probe passed: the real one runs. The global is stood in for here, so the request goes nowhere.
      const real = globalThis.fetch;
      const byDefault: Seen[] = [];
      globalThis.fetch = answering(401, byDefault);
      try {
        const result = await checkStartup(env, undefined, facts);
        if (result.ok || !result.problems.some((p) => p.includes('was rejected'))) throw new Error('I5: start-up with no probe named does not check the key');
        if (byDefault.length !== 1 || byDefault[0]?.url !== MODEL_KEY_PROBE_URL) throw new Error(`I5: start-up's own probe asked ${JSON.stringify(byDefault.map((s) => s.url))}`);
      } finally {
        globalThis.fetch = real;
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
});

const PRICE = { inputPerMTok: 1, outputPerMTok: 1, cacheReadPerMTok: 1, cacheWritePerMTok: 0, cacheWrite1hPerMTok: 0 };

/** An endpoint file, as an operator writes one, with whatever `extra` adds or replaces. */
function endpointFile(extra: Record<string, unknown>): string {
  return JSON.stringify({
    upstream: 'https://models.example', path: '/v1/chat/completions', header: 'api-key', scheme: 'raw',
    provider: 'example', family: 'example-family', version: '1', models: { fast: 'm', standard: 'm', deep: 'm' }, prices: { m: PRICE },
    maxOutputTokens: 1024, ceilingField: 'max_tokens', parallelism: 1, maxTurns: 10, seats: ['reviewer'], ...extra,
  });
}

const ENDPOINT_KEY = 'made-up-endpoint-key-for-the-start-up-assertion';

/** Whether a recorded request carried a credential in either header the assertion's endpoint files name. */
function credentialed(asked: Seen): boolean {
  const headers = new Headers(asked.init?.headers);
  return headers.has('api-key') || headers.has('authorization');
}

/**
 * An endpoint whose path asks for a credential: a request with none is
 * answered `bare`, 401 unless given, and one with any is answered `status`.
 */
function demanding(status: number, seen: Seen[], bare = 401): typeof fetch {
  return (input, init) => {
    const asked = { url: input instanceof Request ? input.url : String(input), init };
    seen.push(asked);
    return Promise.resolve(new Response('{"note":"a body start-up must not print"}', { status: credentialed(asked) ? status : bare }));
  };
}

/**
 * R65 (#239): the endpoint's key is checked at the path its file declares,
 * and a file that declares none is accepted and said to be unchecked. As
 * above, no request leaves this process.
 */
export const HOST_CHECKS_THE_ENDPOINT_KEY: LocalAssertion = runtime({
  id: 'I5.host-checks-the-endpoint-key',
  title:
    "an endpoint file's keyCheckPath is asked twice, each a GET with no body to the endpoint's own origin: first with no credential, which the endpoint must refuse with a 401 or a 403, " +
    'and only then with the key as the relay writes it, and start-up refuses unless that answer is a 2xx: 401 and 403 as a rejected key, a path that answers without a credential, ' +
    'any other status or no answer as a key that could not be checked, naming the variable and never its value, and the key is never sent to a path that asked for none; ' +
    'a file that names no keyCheckPath is accepted, asked nothing, and reported as unchecked on the accepted result, which the host executable prints; ' +
    'and a keyCheckPath that is not a plain path, or that stands beside scheme none or a local upstream, is refused (R65, #239)',
  run: async () => {
    const { checkStartup, probeEndpointKey, ENDPOINT_KEY_UNCHECKED, LOCAL_ENDPOINT_KEY_UNCHECKED } = await api();
    const dir = await mkdtemp(join(tmpdir(), 'r65-startup-'));
    const facts = { uids: true };
    const accepted = (): Promise<null> => Promise.resolve(null);
    const base: Record<string, string> = {
      FACTORY_API_TOKEN: 'x'.repeat(32), FACTORY_LISTEN_PORT: '7300', FACTORY_POLICY_FILE: '/p.yaml', FACTORY_ROLES_DIR: '/roles',
      FACTORY_VAULT_STORE: '/store', FACTORY_REPOSITORY: '/repo', FACTORY_TREES: join(dir, 'trees'), ANTHROPIC_API_KEY: KEY,
      FACTORY_GIT_REPOSITORY: 'o/r', FACTORY_GIT_BASE_BRANCH: 'main', FACTORY_GIT_TOKEN: 't',
    };
    let files = 0;
    /** Start-up over an endpoint file holding `extra`, with the endpoint's answers stood in for by `request`. */
    const start = async (extra: Record<string, unknown>, request: typeof fetch | null, key: string = ENDPOINT_KEY, timeoutMs?: number): Promise<Awaited<ReturnType<typeof checkStartup>>> => {
      files += 1;
      const file = join(dir, `endpoint-${String(files)}.json`);
      await writeFile(file, endpointFile(extra));
      const env = { ...base, FACTORY_ENDPOINT_CONFIG: file, ...(key === '' ? {} : { FACTORY_ENDPOINT_KEY: key }) };
      return checkStartup(env, undefined, facts, accepted, request === null ? {} : { endpoint: (check) => probeEndpointKey(check, request, timeoutMs) });
    };
    try {
      // An accepted key starts, with nothing to report, and the request is the one the file declared.
      const seen: Seen[] = [];
      const ok = await start({ keyCheckPath: '/v1/models' }, demanding(200, seen));
      if (!ok.ok) throw new Error(`I5: start-up refused an endpoint key the endpoint accepted: ${ok.problems.join('; ')}`);
      if (ok.notices.length !== 0) throw new Error(`I5: a checked endpoint key is reported: ${JSON.stringify(ok.notices)}`);
      const [bare, asked] = seen;
      if (seen.length !== 2 || bare === undefined || asked === undefined) throw new Error(`I5: start-up asked the endpoint ${String(seen.length)} times, not twice`);
      // The first request shows the path asks for a credential, and carries none (review: codex-1, gemini-1).
      if (credentialed(bare) || bare.url !== asked.url || (bare.init?.method ?? 'GET') !== 'GET' || bare.init?.body != null || bare.init?.redirect !== 'error' || !(bare.init.signal instanceof AbortSignal)) {
        throw new Error('I5: the request that shows the path asks for a credential is not a GET of the same path with no credential, no body, no redirect, and a time limit');
      }
      if (asked.url !== 'https://models.example/v1/models') throw new Error(`I5: the endpoint key was sent to ${asked.url}, not to the declared path on the endpoint's own origin`);
      if (new Headers(asked.init?.headers).get('api-key') !== ENDPOINT_KEY) throw new Error('I5: the endpoint key was not sent raw in the header the file names');
      if ((asked.init?.method ?? 'GET') !== 'GET' || asked.init?.body != null) throw new Error('I5: the endpoint check is not a GET with no body, so it may spend');
      if (asked.init?.redirect !== 'error') throw new Error('I5: the endpoint check follows a redirect, which would carry the key to another origin');
      if (!(asked.init.signal instanceof AbortSignal)) throw new Error('I5: the endpoint check carries no time limit');

      // Under the bearer scheme the key is written as the relay writes it.
      const bearer: Seen[] = [];
      const withBearer = await start({ keyCheckPath: '/v1/models', header: 'authorization', scheme: 'bearer' }, demanding(201, bearer));
      if (!withBearer.ok || new Headers(bearer[1]?.init?.headers).get('authorization') !== `Bearer ${ENDPOINT_KEY}`) throw new Error('I5: under the bearer scheme the endpoint key was not sent as a bearer token');

      // Every other answer refuses, and says which kind of refusal it is.
      const refusedWith = async (request: typeof fetch, what: string, timeoutMs?: number): Promise<string> => {
        const result = await start({ keyCheckPath: '/v1/models' }, request, ENDPOINT_KEY, timeoutMs);
        if (result.ok) throw new Error(`I5: the host would start although ${what}`);
        const [line] = result.problems;
        if (result.problems.length !== 1 || line === undefined) throw new Error(`I5: ${what}, and start-up listed ${JSON.stringify(result.problems)}`);
        if (!line.startsWith('FACTORY_ENDPOINT_KEY ')) throw new Error(`I5: the refusal does not name the variable: ${line}`);
        if (line.includes(ENDPOINT_KEY) || line.includes('must not print')) throw new Error(`I5: the refusal prints the key or the endpoint's body: ${line}`);
        return line;
      };
      for (const status of [401, 403]) {
        const line = await refusedWith(demanding(status, []), `the endpoint answered ${String(status)}`);
        if (!line.includes('was rejected') || !line.includes(String(status))) throw new Error(`I5: a ${String(status)} is not reported as a rejected endpoint key: ${line}`);
      }
      for (const status of [301, 400, 404, 429, 500]) {
        const line = await refusedWith(demanding(status, []), `the endpoint answered ${String(status)}`);
        if (!line.includes('could not be checked') || !line.includes(String(status))) throw new Error(`I5: a ${String(status)} is not reported as an endpoint key that could not be checked: ${line}`);
      }
      // A path that answers a request with no credential would accept any key: it checks nothing, and the key is not sent to it.
      for (const open of [200, 204, 301, 400, 404, 500]) {
        const toOpen: Seen[] = [];
        const body = open === 204 ? null : '{"note":"a body start-up must not print"}';
        const line = await refusedWith((input, init) => {
          toOpen.push({ url: input instanceof Request ? input.url : String(input), init });
          return Promise.resolve(new Response(body, { status: open }));
        }, `the declared path answered ${String(open)} to a request with no credential`);
        if (!line.includes('could not be checked') || !line.includes('no credential') || !line.includes(String(open))) throw new Error(`I5: a path that answers ${String(open)} without a credential is not refused as one that checks nothing: ${line}`);
        if (toOpen.length !== 1 || toOpen.some(credentialed)) throw new Error(`I5: the key was sent to a path that answered ${String(open)} without a credential`);
      }
      // A caller that hands the check a path leaving the endpoint's origin is refused before anything is sent (review: gemini-7).
      const elsewhere: Seen[] = [];
      for (const [origin, path] of [['https://models.example', '@elsewhere.example/v1/models'], ['https://models.example', '/../v1/models'], ['http://models.example', '/v1/models'], ['not an origin', '/v1/models'], ['https://models.example/', '/v1/models']] as const) {
        const line = await probeEndpointKey({ origin, path, header: 'api-key', scheme: 'raw', key: ENDPOINT_KEY }, demanding(200, elsewhere));
        if (line === null || !line.includes('could not be checked') || line.includes(ENDPOINT_KEY)) throw new Error(`I5: a check of ${origin}${path} was not refused: ${String(line)}`);
      }
      if (elsewhere.length !== 0) throw new Error('I5: a check that left the endpoint\'s origin sent a request');
      const unreachable = await refusedWith(() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })), 'the endpoint could not be reached');
      if (!unreachable.includes('could not be checked') || !unreachable.includes('ENOTFOUND')) throw new Error(`I5: an unreachable endpoint is not reported as such: ${unreachable}`);
      const never: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => { reject(init.signal?.reason instanceof Error ? init.signal.reason : new Error('aborted')); });
      });
      const silent = await refusedWith(never, 'the endpoint never answered', 50);
      if (!silent.includes('could not be checked') || !silent.includes('TimeoutError')) throw new Error(`I5: an endpoint that never answered is not reported as unchecked: ${silent}`);

      // No check declared: accepted, asked nothing, and said to be unchecked.
      const unasked: Seen[] = [];
      /** How many requests reached an endpoint that should have been asked nothing. */
      const reached = (): number => unasked.length;
      const undeclared = await start({}, answering(401, unasked));
      if (!undeclared.ok) throw new Error(`I5: an endpoint file that names no keyCheckPath was refused: ${undeclared.problems.join('; ')}`);
      if (reached() !== 0) throw new Error('I5: an endpoint whose file declares no check was asked something');
      if (undeclared.notices.length !== 1 || undeclared.notices[0] !== ENDPOINT_KEY_UNCHECKED || !ENDPOINT_KEY_UNCHECKED.startsWith('FACTORY_ENDPOINT_KEY is unchecked')) {
        throw new Error(`I5: an endpoint key with no declared check is not reported as unchecked: ${JSON.stringify(undeclared.notices)}`);
      }
      // The executable prints what start-up reports: the accepted result's notices go to stderr from the host's entry.
      const entry = await readFile(join(workspaceRoot(), 'packages', 'api', 'src', 'host', 'main.ts'), 'utf8');
      if (!entry.includes('for (const notice of startup.notices) process.stderr.write(')) throw new Error('I5: the host executable does not print the notices start-up reports, so an unchecked key is never said to be one');

      // A local endpoint with no key has none to check and nothing to report.
      const local = { upstream: { local: 'docker-host', port: 11434 }, scheme: 'none' };
      const keyless = await start(local, answering(401, unasked), '');
      if (!keyless.ok || keyless.notices.length !== 0 || reached() !== 0) throw new Error('I5: a keyless local endpoint was refused, asked, or reported');

      // A declared check start-up cannot make as declared is refused when the file is read.
      const misdeclared: ReadonlyArray<[Record<string, unknown>, string, RegExp]> = [
        [{ keyCheckPath: '/v1/models?limit=1' }, ENDPOINT_KEY, /plain path/u],
        [{ keyCheckPath: 'https://elsewhere.example/v1/models' }, ENDPOINT_KEY, /plain path/u],
        [{ keyCheckPath: '/v1/../admin' }, ENDPOINT_KEY, /plain path/u],
        [{ keyCheckPath: '' }, ENDPOINT_KEY, /plain path/u],
        [{ keyCheckPath: 7 }, ENDPOINT_KEY, /plain path/u],
        [{ keyCheckPath: null }, ENDPOINT_KEY, /plain path/u],
        [{ ...local, keyCheckPath: '/v1/models' }, '', /scheme 'none'/u],
        [{ ...local, scheme: 'bearer', keyCheckPath: '/v1/models' }, ENDPOINT_KEY, /local upstream/u],
      ];
      for (const [extra, key, why] of misdeclared) {
        const result = await start(extra, answering(200, unasked), key);
        if (result.ok || result.problems.length !== 1 || !why.test(result.problems[0] ?? '')) {
          throw new Error(`I5: an endpoint file with ${JSON.stringify(extra)} was not refused for its keyCheckPath: ${JSON.stringify(result.ok ? [] : result.problems)}`);
        }
      }
      // A key pasted into keyCheckPath is refused without being printed (review: codex-3).
      const pasted = await start({ keyCheckPath: ENDPOINT_KEY }, answering(200, unasked));
      if (pasted.ok || pasted.problems.length !== 1 || !(pasted.problems[0] ?? '').includes('plain path') || pasted.problems.some((p) => p.includes(ENDPOINT_KEY))) {
        throw new Error(`I5: a key written in keyCheckPath was accepted, or printed in the refusal: ${JSON.stringify(pasted.ok ? [] : pasted.problems.map((p) => p.replaceAll(ENDPOINT_KEY, '<the key>')))}`);
      }
      // A keyed endpoint on a local upstream cannot declare a check, and is told that, not that it left one out (review: gemini-6).
      const keyedLocal = await start({ ...local, scheme: 'bearer' }, answering(200, unasked));
      if (!keyedLocal.ok || keyedLocal.notices.length !== 1 || keyedLocal.notices[0] !== LOCAL_ENDPOINT_KEY_UNCHECKED
        || !LOCAL_ENDPOINT_KEY_UNCHECKED.startsWith('FACTORY_ENDPOINT_KEY is unchecked') || LOCAL_ENDPOINT_KEY_UNCHECKED.includes('keyCheckPath')) {
        throw new Error(`I5: a keyed local endpoint is not reported as unchecked for being local: ${JSON.stringify(keyedLocal.ok ? keyedLocal.notices : keyedLocal.problems)}`);
      }
      if (reached() !== 0) throw new Error('I5: a refused endpoint file was asked about anyway');

      // No check passed: the real one runs. The global is stood in for here, so the request goes nowhere.
      const real = globalThis.fetch;
      const byDefault: Seen[] = [];
      globalThis.fetch = answering(401, byDefault);
      try {
        const result = await start({ keyCheckPath: '/v1/models' }, null);
        if (result.ok || !result.problems.some((p) => p.startsWith('FACTORY_ENDPOINT_KEY was rejected'))) throw new Error('I5: start-up with no endpoint check named does not check the endpoint key');
        if (byDefault.length !== 2 || byDefault.some((s) => s.url !== 'https://models.example/v1/models')) throw new Error(`I5: start-up's own endpoint check asked ${JSON.stringify(byDefault.map((s) => s.url))}`);
      } finally {
        globalThis.fetch = real;
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
});

const CODEX_KEY = 'sk-made-up-codex-key-for-the-start-up-assertion';

/** The body the provider gives a request whose key it accepted and whose model is missing, as it was recorded on 2026-11-28. */
const MISSING_MODEL = JSON.stringify({
  error: { message: 'Missing required parameter: \'model\'. A body start-up must not print.', type: 'invalid_request_error', param: 'model', code: 'missing_required_parameter' },
});

/** A provider that answers every request with `status` and `body`, and records what it was asked. */
function answeringWith(status: number, body: string, seen: Seen[]): typeof fetch {
  return (input, init) => {
    seen.push({ url: input instanceof Request ? input.url : String(input), init });
    return Promise.resolve(new Response(body, { status }));
  };
}

/**
 * R65 (#239): the Codex key is checked with the request a model call makes,
 * emptied of its model. No request leaves this process; what the real
 * provider answers a real key, and a restricted one, is D-R65-05's and the
 * paid suite's.
 */
export const HOST_CHECKS_THE_CODEX_KEY: LocalAssertion = runtime({
  id: 'I5.host-checks-the-codex-key',
  title:
    "where the Codex seats are set, start-up asks the Codex relay's provider once, with a POST of an empty object to the one path the relay grants, carrying the key in the relay's header and scheme, " +
    'and refuses unless the answer is the 400 the provider gives a request whose key it accepted and whose model is missing, read from its body: 401 and 403 as a rejected key, ' +
    'a 400 whose body does not name the missing model, any other status, a 2xx among them, or no answer as a key that could not be checked, naming the variable and never its value or the body; ' +
    'with no Codex seats nothing is asked, and half the pair is listed once and not asked about (R65, #239)',
  run: async () => {
    const { checkStartup, probeCodexKey, CODEX_KEY_PROBE_URL, CODEX_KEY_PROBE_BODY } = await api();
    const { MODEL_RELAY } = await import('@olympus-ai/driver-codex');
    const dir = await mkdtemp(join(tmpdir(), 'r65-codex-'));
    const facts = { uids: true };
    const accepted = (): Promise<null> => Promise.resolve(null);
    const env: Record<string, string> = {
      FACTORY_API_TOKEN: 'x'.repeat(32), FACTORY_LISTEN_PORT: '7300', FACTORY_POLICY_FILE: '/p.yaml', FACTORY_ROLES_DIR: '/roles',
      FACTORY_VAULT_STORE: '/store', FACTORY_REPOSITORY: '/repo', FACTORY_TREES: join(dir, 'trees'), ANTHROPIC_API_KEY: KEY,
      FACTORY_GIT_REPOSITORY: 'o/r', FACTORY_GIT_BASE_BRANCH: 'main', FACTORY_GIT_TOKEN: 't',
      FACTORY_CODEX_SEATS: 'reviewer', FACTORY_CODEX_KEY: CODEX_KEY,
    };
    const start = (over: Record<string, string>, request: typeof fetch, timeoutMs?: number): ReturnType<typeof checkStartup> =>
      checkStartup(over, undefined, facts, accepted, { codex: (key) => probeCodexKey(key, request, timeoutMs) });
    try {
      // An accepted key starts, and the request is the model call's own, with no model in it.
      const seen: Seen[] = [];
      const ok = await start(env, answeringWith(400, MISSING_MODEL, seen));
      if (!ok.ok) throw new Error(`I5: start-up refused a Codex key the provider accepted: ${ok.problems.join('; ')}`);
      const [asked] = seen;
      if (seen.length !== 1 || asked === undefined) throw new Error(`I5: start-up asked the Codex provider ${String(seen.length)} times, not once`);
      const [granted] = MODEL_RELAY.paths;
      if (typeof MODEL_RELAY.upstream !== 'string' || granted === undefined || asked.url !== CODEX_KEY_PROBE_URL || asked.url !== `${MODEL_RELAY.upstream}${granted}`) {
        throw new Error(`I5: the Codex key was sent to ${asked.url}, not to the one path the Codex relay grants on its own origin`);
      }
      if (new Headers(asked.init?.headers).get(MODEL_RELAY.header) !== `Bearer ${CODEX_KEY}`) throw new Error(`I5: the Codex key was not sent as a bearer token in ${MODEL_RELAY.header}`);
      if (asked.init?.method !== 'POST') throw new Error('I5: the Codex check is not the POST a model call makes, so a key that passes it may still be unable to run a model');
      // The body is exactly the empty object: nothing else is known to name no model (review: gemini-8).
      if (asked.init.body !== CODEX_KEY_PROBE_BODY || asked.init.body !== '{}') throw new Error('I5: the Codex check does not send exactly the empty object, so it may name a model and spend');
      if (asked.init.redirect !== 'error') throw new Error('I5: the Codex check follows a redirect, which would carry the key to another origin');
      if (!(asked.init.signal instanceof AbortSignal)) throw new Error('I5: the Codex check carries no time limit');

      // Every other answer refuses, and says which kind of refusal it is.
      const refusedWith = async (request: typeof fetch, what: string, timeoutMs?: number): Promise<string> => {
        const result = await start(env, request, timeoutMs);
        if (result.ok) throw new Error(`I5: the host would start although ${what}`);
        const [line] = result.problems;
        if (result.problems.length !== 1 || line === undefined) throw new Error(`I5: ${what}, and start-up listed ${JSON.stringify(result.problems)}`);
        if (!line.startsWith('FACTORY_CODEX_KEY ')) throw new Error(`I5: the refusal does not name the variable: ${line}`);
        if (line.includes(CODEX_KEY) || line.includes('must not print')) throw new Error(`I5: the refusal prints the key or the provider's body: ${line}`);
        return line;
      };
      for (const status of [401, 403]) {
        const line = await refusedWith(answering(status, []), `the Codex provider answered ${String(status)}`);
        if (!line.includes('was rejected') || !line.includes(String(status))) throw new Error(`I5: a ${String(status)} is not reported as a rejected Codex key: ${line}`);
      }
      // A 400 that is not the provider's own refusal for the missing model is not an acceptance (review: codex-2, gemini-2).
      const notTheProviders = [
        '', '<html><body>400 Bad Request. A body start-up must not print.</body></html>', '[]', 'null', '{"error":"must not print"}',
        JSON.stringify({ error: { code: 'missing_required_parameter', param: 'input', message: 'must not print' } }),
        JSON.stringify({ error: { code: 'invalid_api_key', param: 'model', message: 'must not print' } }),
        `${' '.repeat(9000)}${MISSING_MODEL}`,
      ];
      for (const body of notTheProviders) {
        const line = await refusedWith(answeringWith(400, body, []), `the Codex provider answered 400 with the body ${JSON.stringify(body.slice(0, 60))}`);
        if (!line.includes('could not be checked') || !line.includes('400')) throw new Error(`I5: a 400 that does not name the missing model is not reported as a Codex key that could not be checked: ${line}`);
      }
      for (const status of [200, 201, 404, 422, 429, 500]) {
        const line = await refusedWith(answeringWith(status, MISSING_MODEL, []), `the Codex provider answered ${String(status)}`);
        if (!line.includes('could not be checked') || !line.includes(String(status))) throw new Error(`I5: a ${String(status)} is not reported as a Codex key that could not be checked: ${line}`);
      }
      const unreachable = await refusedWith(() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })), 'the Codex provider could not be reached');
      if (!unreachable.includes('could not be checked') || !unreachable.includes('ENOTFOUND')) throw new Error(`I5: an unreachable Codex provider is not reported as such: ${unreachable}`);
      const never: typeof fetch = (_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => { reject(init.signal?.reason instanceof Error ? init.signal.reason : new Error('aborted')); });
      });
      const silent = await refusedWith(never, 'the Codex provider never answered', 50);
      if (!silent.includes('could not be checked') || !silent.includes('TimeoutError')) throw new Error(`I5: a Codex provider that never answered is not reported as unchecked: ${silent}`);

      // Beside the other problems, in one list.
      const several = await start({ ...env, FACTORY_API_TOKEN: 'short' }, answering(401, []));
      if (several.ok || several.problems.length !== 2 || !several.problems.some((p) => p.includes('FACTORY_API_TOKEN')) || !several.problems.some((p) => p.startsWith('FACTORY_CODEX_KEY was rejected'))) {
        throw new Error(`I5: a rejected Codex key is not listed beside the other start-up problems: ${JSON.stringify(several.ok ? [] : several.problems)}`);
      }

      // No Codex seats: nothing to ask. Half the pair: listed once by the pair's own check, and not asked about.
      const unasked: Seen[] = [];
      const reached = (): number => unasked.length;
      const { FACTORY_CODEX_SEATS: _seats, FACTORY_CODEX_KEY: _key, ...without } = env;
      const none = await start(without, answering(401, unasked));
      if (!none.ok || reached() !== 0) throw new Error('I5: a host with no Codex seats was refused or asked the Codex provider something');
      const half = await start({ ...without, FACTORY_CODEX_KEY: CODEX_KEY }, answering(401, unasked));
      if (half.ok || reached() !== 0 || half.problems.length !== 1 || !(half.problems[0] ?? '').includes('must both be set')) {
        throw new Error(`I5: a Codex key with no seats was not refused once, unasked: ${JSON.stringify(half.ok ? [] : half.problems)}`);
      }

      // No check passed: the real one runs. The global is stood in for here, so the request goes nowhere.
      const real = globalThis.fetch;
      const byDefault: Seen[] = [];
      globalThis.fetch = answering(401, byDefault);
      try {
        const result = await checkStartup(env, undefined, facts, accepted);
        if (result.ok || !result.problems.some((p) => p.startsWith('FACTORY_CODEX_KEY was rejected'))) throw new Error('I5: start-up with no Codex check named does not check the Codex key');
        if (byDefault.length !== 1 || byDefault[0]?.url !== CODEX_KEY_PROBE_URL) throw new Error(`I5: start-up's own Codex check asked ${JSON.stringify(byDefault.map((s) => s.url))}`);
      } finally {
        globalThis.fetch = real;
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
});

export const R55_I5: readonly LocalAssertion[] = [HOST_REFUSES_A_REJECTED_KEY];
export const R65_I5: readonly LocalAssertion[] = [HOST_CHECKS_THE_CODEX_KEY, HOST_CHECKS_THE_ENDPOINT_KEY];
