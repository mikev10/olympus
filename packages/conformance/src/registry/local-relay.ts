/**
 * The registry's assertion over the model relay (P12), against a real daemon.
 *
 * Hermetic, as the egress assertion is: the upstream is a TLS origin this
 * assertion starts on the relay's own outbound network, with a certificate
 * `openssl` makes on the host for the run, and the credential is a canary. The
 * relay's properties are about where a value goes and which requests carry
 * it, and a real key would prove nothing more.
 *
 * Requires a Docker daemon and `openssl`, and fails without either, for the
 * reason `local-sandbox.ts` gives.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { LocalDockerProvider, MeterReading, RelayBudget, RelayMeter, RelaySpec, SandboxHandle } from '@olympus-ai/sandbox';
import { runtime } from '../kit/assert.js';
import { dockerHas, fixtureLabel, refusalFrom, specFor, withSandboxDirs, type SandboxDirs } from './local-sandbox.js';

const docker = promisify(execFile);

const UPSTREAM_HOST = 'upstream.test';
const UPSTREAM_PORT = 8443;
const UPSTREAM_ORIGIN = `https://${UPSTREAM_HOST}:${String(UPSTREAM_PORT)}`;
const UPSTREAM_MARKER = 'upstream-reached';
const CREDENTIAL = 'model';

/** A self-signed certificate for the upstream's name, valid for a day, handed to the relay as its trust. */
async function makeCertificate(): Promise<{ cert: string; key: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'relay-cert-'));
  try {
    await docker(
      'openssl',
      [
        'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1',
        '-subj', `/CN=${UPSTREAM_HOST}`, '-addext', `subjectAltName=DNS:${UPSTREAM_HOST}`,
        '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
      ],
      // Git for Windows' runtime rewrites an argument that starts with `/` into a Windows path.
      { env: { ...process.env, MSYS_NO_PATHCONV: '1' } },
    );
    return { cert: await readFile(join(dir, 'cert.pem'), 'utf8'), key: await readFile(join(dir, 'key.pem'), 'utf8') };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * An upstream that reports whether the key it was sent is the one expected,
 * and never echoes it. `POST /v1/messages` answers as the Messages API does,
 * with the usage the request's `relay_test` names, for the meter to read (P13).
 */
const UPSTREAM_SOURCE = `'use strict';
const expected = String(process.env.UPSTREAM_EXPECTED || '');
require('node:https').createServer({ key: process.env.UPSTREAM_KEY, cert: process.env.UPSTREAM_CERT }, function (q, s) {
  const parts = [];
  q.on('data', function (c) { parts.push(c); });
  q.on('end', function () {
    console.log('UPSTREAM ' + q.method + ' ' + q.url);
    // A-R6-01: the OpenAI-compatible chat API, answering with its own usage names and saying whether the bearer credential arrived.
    if (q.method === 'POST' && q.url.split('?')[0] === '/v1/chat/completions') {
      let request = {};
      try { request = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (error) { request = {}; }
      const t = request.relay_test || {};
      const completion = { id: 'chat', object: 'chat.completion', model: request.model,
        bearer: q.headers.authorization === 'Bearer ' + expected,
        choices: [{ index: 0, message: { role: 'assistant', content: '' }, finish_reason: 'stop' }] };
      if (t.omit !== 'all') {
        completion.usage = { prompt_tokens: t.input };
        if (t.omit !== 'final') completion.usage.completion_tokens = t.output;
      }
      if (t.tier !== undefined) completion.service_tier = t.tier;
      const answer = JSON.stringify(completion);
      s.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(answer) });
      s.end(answer);
      return;
    }
    // A-R26-01: the Responses API, with its own usage names, saying whether the bearer credential arrived.
    if (q.method === 'POST' && q.url.split('?')[0] === '/v1/responses') {
      let request = {};
      try { request = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (error) { request = {}; }
      const t = request.relay_test || {};
      const response = { id: 'resp', object: 'response', model: request.model, status: 'completed', output: [],
        bearer: q.headers.authorization === 'Bearer ' + expected, usage: null };
      if (t.omit !== 'all') {
        response.usage = { input_tokens: t.input, input_tokens_details: { cached_tokens: 0 } };
        if (t.omit !== 'final') response.usage.output_tokens = t.output;
      }
      if (t.tier !== undefined) response.service_tier = t.tier;
      const answer = JSON.stringify(response);
      s.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(answer) });
      s.end(answer);
      return;
    }
    if (q.method === 'POST' && q.url.split('?')[0] === '/v1/messages') {
      let request = {};
      try { request = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch (error) { request = {}; }
      const t = request.relay_test || {};
      const message = { id: 'msg', type: 'message', role: 'assistant', model: request.model, content: [] };
      if (t.omit !== 'all') {
        message.usage = { input_tokens: t.input, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
        if (t.omit !== 'final') message.usage.output_tokens = t.output;
        // A-R56-01: the web searches the call made, as the API reports them.
        if (t.searches !== undefined) message.usage.server_tool_use = { web_search_requests: t.searches };
      }
      const answer = JSON.stringify(message);
      s.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(answer) });
      s.end(answer);
      return;
    }
    let keys = 0;
    for (let i = 0; i < q.rawHeaders.length; i += 2) if (q.rawHeaders[i].toLowerCase() === 'x-api-key') keys += 1;
    const body = JSON.stringify({ marker: '${UPSTREAM_MARKER}', host: q.headers.host, keyMatches: q.headers['x-api-key'] === expected, keyCount: keys });
    s.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
    s.end(body);
  });
}).listen(${String(UPSTREAM_PORT)}, '0.0.0.0');
`;

async function startUpstream(name: string, network: string, certificate: { cert: string; key: string }, expected: string): Promise<string> {
  const { EGRESS_PROXY_IMAGE } = await import('@olympus-ai/sandbox');
  await docker(
    'docker',
    [
      'run', '--detach', '--init', '--name', name, ...(await fixtureLabel()), '--network', network, '--network-alias', UPSTREAM_HOST,
      '--env', 'UPSTREAM_KEY', '--env', 'UPSTREAM_CERT', '--env', 'UPSTREAM_EXPECTED',
      EGRESS_PROXY_IMAGE, 'node', '--eval', UPSTREAM_SOURCE,
    ],
    { env: { ...process.env, UPSTREAM_KEY: certificate.key, UPSTREAM_CERT: certificate.cert, UPSTREAM_EXPECTED: expected } },
  );
  const probe =
    `require('node:net').connect(${String(UPSTREAM_PORT)}, '127.0.0.1')` +
    ".on('connect', function () { process.exit(0); }).on('error', function () { process.exit(1); });";
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await docker('docker', ['exec', name, 'node', '--eval', probe]);
      const { stdout } = await docker('docker', ['inspect', '--format', `{{(index .NetworkSettings.Networks "${network}").IPAddress}}`, name]);
      return stdout.trim();
    } catch {
      await new Promise((done) => {
        setTimeout(done, 250).unref();
      });
    }
  }
  throw new Error(`the upstream container ${name} never listened`);
}

/**
 * One raw request to the relay from inside the sandbox. BusyBox `nc` stops at
 * the end of its input, before a forwarded answer arrives, so the input is
 * held open until the relay closes the connection.
 */
async function toRelay(provider: LocalDockerProvider, handle: SandboxHandle, method: string, target: string, headers: Record<string, string> = {}): Promise<{ status: number | undefined; body: string }> {
  const { RELAY_ALIAS, RELAY_PORT } = await import('@olympus-ai/sandbox');
  const lines = [`${method} ${target} HTTP/1.1`, 'Host: model-relay', 'Connection: close', ...Object.entries(headers).map(([n, v]) => `${n}: ${v}`)];
  const result = await provider.exec(handle, ['sh', '-c', `(cat; sleep 8) | nc -w 10 ${RELAY_ALIAS} ${String(RELAY_PORT)}`], {
    stdin: `${lines.join('\r\n')}\r\n\r\n`,
  });
  const text = result.stdout;
  const status = /^HTTP\/1\.[01] (\d{3})/u.exec(text)?.[1];
  const at = text.indexOf('\r\n\r\n');
  return { status: status === undefined ? undefined : Number(status), body: at === -1 ? '' : text.slice(at + 4) };
}

export const MODEL_RELAY_FORWARDS_ONLY_ITS_GRANT = runtime({
  id: 'I4.model-relay-forwards-only-its-grant',
  title:
    "a sandbox's model relay forwards its granted paths to its one upstream with the provider's credential in place of the client's, " +
    'refuses every other path and every absolute-form target, is the only route to the upstream, records the credential by name alone, ' +
    'and goes with the sandbox; a credential the provider was not given is refused at provisioning',
  run: async () => {
    const certificate = await makeCertificate();
    const secret = `canary-${randomUUID()}-${randomUUID()}`;
    await withSandboxDirs('i4-model-relay-', async (dirs) => {
      const { LocalDockerProvider: Provider, relayOf } = await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: secret }, relayTrust: certificate.cert });
      const relay = meteredRelay();

      // I4: a credential not given is not available. The refusal names it and carries no value.
      const unheld = await refusalFrom(() => provider.provision(specFor(dirs, 'rw', { relay: { ...relay, credential: 'never-given' } })));
      if (unheld.layer !== 'relay' || !unheld.message.includes('never-given') || unheld.message.includes(secret)) {
        throw new Error(`I4: a relay naming an unheld credential was refused at the ${unheld.layer} layer with: ${unheld.message}`);
      }

      const handle = await provider.provision(specFor(dirs, 'rw', { relay }));
      const applied = relayOf(provider.appliedControls(handle).egress);
      if (applied === undefined) {
        await provider.destroy(handle);
        throw new Error('I4: a spec with a relay was provisioned without one');
      }
      const upstreamName = `relay-upstream-${randomUUID()}`;
      try {
        const address = await startUpstream(upstreamName, applied.outboundNetwork, certificate, secret);

        // The grant, with a key of the task's own in the request: the provider's replaces it rather than joining it.
        const granted = await toRelay(provider, handle, 'GET', '/v1/messages?beta=true', { 'x-api-key': 'the-tasks-own', authorization: 'Bearer x' });
        const seen = JSON.parse(granted.body) as { marker?: string; host?: string; keyMatches?: boolean; keyCount?: number };
        if (granted.status !== 200 || seen.marker !== UPSTREAM_MARKER || seen.keyMatches !== true || seen.keyCount !== 1) {
          throw new Error(`I4: the granted path did not reach the upstream with the provider's credential alone: ${granted.body}`);
        }
        if (seen.host !== `${UPSTREAM_HOST}:${String(UPSTREAM_PORT)}`) {
          throw new Error(`I4: the upstream was asked for host ${String(seen.host)}, not its own`);
        }

        // Everything else is refused before it reaches the upstream.
        for (const path of ['/v1/files', '/v1/messages/../files', '/v1/messagesx']) {
          const refused = await toRelay(provider, handle, 'GET', path);
          if (refused.status !== 403 || !refused.body.includes(path)) {
            throw new Error(`I4: the ungranted path ${path} was answered ${String(refused.status)}: ${refused.body}`);
          }
        }
        const absolute = await toRelay(provider, handle, 'GET', 'http://elsewhere.invalid/v1/messages');
        if (absolute.status !== 400) throw new Error(`I4: an absolute-form target was answered ${String(absolute.status)}`);
        const { stdout: log } = await docker('docker', ['logs', upstreamName]);
        const reached = log.split(/\r?\n/u).filter((line) => line.startsWith('UPSTREAM '));
        if (reached.length !== 1 || reached[0] !== 'UPSTREAM GET /v1/messages?beta=true') {
          throw new Error(`I4: the upstream received requests beyond the grant: ${reached.join('; ')}`);
        }

        // The only route: the upstream's own address is unreachable from the sandbox.
        const direct = await provider.exec(handle, ['sh', '-c', `wget -T 3 -O - http://${address}:${String(UPSTREAM_PORT)}/ 2>&1; echo EXIT=$?`]);
        if (!direct.stdout.includes('unreachable') || direct.stdout.includes('EXIT=0')) {
          throw new Error(`I4: the upstream was reachable from the sandbox without the relay: ${direct.stdout}`);
        }

        // By name only: no applied control, and no process in the sandbox, holds the value.
        if (JSON.stringify(provider.appliedControls(handle)).includes(secret)) {
          throw new Error('I4: appliedControls records the credential value');
        }
        const dump = await provider.exec(handle, ['sh', '-c', 'for p in /proc/[0-9]*; do cat "$p/environ" "$p/cmdline" 2>/dev/null; done']);
        if (dump.stdout === '' || dump.stdout.includes(secret)) {
          throw new Error('I4: the credential is readable from a process in the sandbox, or the process dump read nothing');
        }
      } finally {
        await docker('docker', ['rm', '--force', '--volumes', upstreamName]).catch(() => undefined);
        await provider.destroy(handle);
      }

      // The relay is the sandbox's, and goes with it.
      for (const [kind, name] of [
        ['container', applied.name],
        ['network', applied.internalNetwork],
        ['network', applied.outboundNetwork],
      ] as const) {
        if (await dockerHas(kind, name)) throw new Error(`I4: the ${kind} ${name} outlived the sandbox its relay served`);
      }
    });
  },
});

/** The model the metered entries name, priced so a charge can be checked by hand: a dollar per million input tokens, ten per million output. */
const METERED_MODEL = 'conformance-model';
const METER: RelayMeter = {
  dialect: 'anthropic-messages',
  prices: { [METERED_MODEL]: { inputPerMTok: 1, outputPerMTok: 10, cacheReadPerMTok: 0.1, cacheWritePerMTok: 1.25, cacheWrite1hPerMTok: 2 } },
};
const AMPLE: RelayBudget = { maxTokens: 1_000_000_000, maxCostUsd: 100 };

/** The path each dialect's calls are sent to and granted. */
const DIALECT_PATH: Readonly<Record<RelayMeter['dialect'], string>> = {
  'anthropic-messages': '/v1/messages',
  'openai-chat': '/v1/chat/completions',
  'openai-responses': '/v1/responses',
};

/** The most a model generates in one response, as the Responses meter requires every price to name (A-R26-01). */
const MAX_OUTPUT = 96;

/** A token price for a model that is also billed per search: complete, so the name alone is what refuses it (#205). */
const SEARCH_PRICE = { inputPerMTok: 1, outputPerMTok: 10, cacheReadPerMTok: 0.1, cacheWritePerMTok: 1.25, cacheWrite1hPerMTok: 2 };

/** A relay for `dialect`: the Messages API with its key written raw, or an OpenAI API with a bearer token (A-R6-01, A-R6-02, A-R26-01). */
function meteredRelay(budget: RelayBudget = AMPLE, dialect: RelayMeter['dialect'] = 'anthropic-messages', serverTools: RelaySpec['serverTools'] = []): RelaySpec {
  const openai = dialect !== 'anthropic-messages';
  const prices = dialect === 'openai-responses'
    ? Object.fromEntries(Object.entries(METER.prices).map(([model, price]) => [model, { ...price, maxOutputTokens: MAX_OUTPUT }]))
    : METER.prices;
  return {
    upstream: UPSTREAM_ORIGIN,
    paths: [DIALECT_PATH[dialect]],
    header: openai ? 'authorization' : 'x-api-key',
    scheme: openai ? 'bearer' : 'raw',
    credential: CREDENTIAL,
    urlVariable: 'MODEL_BASE_URL',
    budget,
    meter: { dialect, prices },
    serverTools,
  };
}

/** A request the upstream answers with the usage it names, in either dialect; `omit` drops the final output count, or every count. */
function message(input: number, output: number, omit?: 'final' | 'all', model = METERED_MODEL): Record<string, unknown> {
  return { model, max_tokens: 64, messages: [], relay_test: { input, output, ...(omit === undefined ? {} : { omit }) } };
}

/**
 * Sends each request in turn from inside the sandbox, with `node` rather than
 * a model's CLI: the budget binds whatever calls the relay, and a task that
 * bypasses its CLI is the case it exists for.
 */
const CLIENT = `
const http = require('node:http');
const base = new URL(process.env.MODEL_BASE_URL);
const path = String(process.argv[1] || '/v1/messages');
function send(body) {
  return new Promise(function (resolve) {
    const bytes = Buffer.from(JSON.stringify(body));
    const q = http.request({ host: base.hostname, port: base.port, method: 'POST', path: path, agent: false,
      headers: { 'content-type': 'application/json', 'content-length': String(bytes.length) } }, function (s) {
      let text = '';
      s.on('data', function (c) { text += c; });
      s.on('end', function () { resolve({ status: s.statusCode, body: text }); });
    });
    q.on('error', function (e) { resolve({ status: 0, body: String(e.message) }); });
    q.end(bytes);
  });
}
let input = '';
process.stdin.on('data', function (c) { input += c; });
process.stdin.on('end', async function () {
  const out = [];
  for (const body of JSON.parse(input)) out.push(await send(body));
  process.stdout.write(JSON.stringify(out));
});
`;

async function sendAll(
  provider: LocalDockerProvider,
  handle: SandboxHandle,
  bodies: readonly unknown[],
  dialect: RelayMeter['dialect'] = 'anthropic-messages',
): Promise<Array<{ status: number; body: string }>> {
  const result = await provider.exec(handle, ['node', '--eval', CLIENT, DIALECT_PATH[dialect]], { stdin: JSON.stringify(bodies) });
  if (result.exitCode !== 0) throw new Error(`the in-sandbox client exited ${String(result.exitCode)}: ${result.stderr}`);
  return JSON.parse(result.stdout) as Array<{ status: number; body: string }>;
}

/**
 * Provisions a metered sandbox on the proxy's Node image, starts the upstream
 * beside its relay, runs `body`, then removes the upstream and destroys the
 * sandbox, returning what the relay counted.
 */
async function withMeteredSandbox(
  provider: LocalDockerProvider,
  dirs: SandboxDirs,
  certificate: { cert: string; key: string },
  budget: RelayBudget,
  body: (handle: SandboxHandle, upstreamLog: () => Promise<string[]>) => Promise<void>,
  dialect: RelayMeter['dialect'] = 'anthropic-messages',
  expected = 'unused',
  serverTools: RelaySpec['serverTools'] = [],
): Promise<MeterReading> {
  const { EGRESS_PROXY_IMAGE, relayOf } = await import('@olympus-ai/sandbox');
  const handle = await provider.provision(specFor(dirs, 'rw', { image: EGRESS_PROXY_IMAGE, relay: meteredRelay(budget, dialect, serverTools) }));
  const upstreamName = `relay-upstream-${randomUUID()}`;
  let destroyed = false;
  try {
    const applied = relayOf(provider.appliedControls(handle).egress);
    if (applied === undefined) throw new Error('a spec with a relay was provisioned without one');
    await startUpstream(upstreamName, applied.outboundNetwork, certificate, expected);
    await body(handle, async () => {
      const { stdout } = await docker('docker', ['logs', upstreamName]);
      return stdout.split(/\r?\n/u).filter((line) => line.startsWith('UPSTREAM POST '));
    });
    await docker('docker', ['rm', '--force', '--volumes', upstreamName]);
    destroyed = true;
    return (await provider.destroy(handle)).meter;
  } finally {
    if (!destroyed) {
      await docker('docker', ['rm', '--force', '--volumes', upstreamName]).catch(() => undefined);
      await provider.destroy(handle).catch(() => undefined);
    }
  }
}

function metered(reading: MeterReading, context: string): Extract<MeterReading, { kind: 'metered' }> {
  if (reading.kind !== 'metered') throw new Error(`${context}: a sandbox with a relay returned an unmetered reading`);
  return reading;
}

export const MODEL_RELAY_ENFORCES_BUDGET = runtime({
  id: 'I4.model-relay-enforces-budget',
  title:
    "a sandbox's relay counts what each call used and, once its budget's dollars or tokens are spent, refuses every later call with a status the client does not retry, naming the bound — " +
    'for calls made from inside the sandbox by node rather than a model CLI; destroy returns what it counted, and a relay with no budget is refused at provisioning',
  run: async () => {
    const certificate = await makeCertificate();
    await withSandboxDirs('i4-relay-budget-', async (dirs) => {
      const { LocalDockerProvider: Provider } = await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: `canary-${randomUUID()}` }, relayTrust: certificate.cert });

      // I5 beside I4: a relay nothing bounds is not started.
      const { budget: _dropped, ...unbounded } = meteredRelay();
      const refused = await refusalFrom(() => provider.provision(specFor(dirs, 'rw', { relay: unbounded as RelaySpec })));
      if (refused.layer !== 'relay' || !refused.message.includes('relay.budget')) {
        throw new Error(`I4: a relay with no budget was refused at the ${refused.layer} layer with: ${refused.message}`);
      }

      // Each call costs 1000 * $1 + 100 * $10 per million: $0.002. The second crosses $0.003.
      for (const [bound, budget] of [
        ['maxCostUsd', { maxTokens: 1_000_000_000, maxCostUsd: 0.003 }],
        ['maxTokens', { maxTokens: 2000, maxCostUsd: 100 }],
      ] as const) {
        const reading = metered(
          await withMeteredSandbox(provider, dirs, certificate, budget, async (handle, upstreamLog) => {
            const answers = await sendAll(provider, handle, [message(1000, 100), message(1000, 100), message(1000, 100)]);
            const statuses = answers.map((a) => a.status).join(',');
            if (statuses !== '200,200,402') throw new Error(`I4: under ${bound} the calls were answered ${statuses}, expected 200,200,402`);
            if (!(answers[2]?.body ?? '').includes(bound)) throw new Error(`I4: the refusal does not name ${bound}: ${answers[2]?.body ?? ''}`);
            const reached = await upstreamLog();
            if (reached.length !== 2) throw new Error(`I4: the upstream received ${String(reached.length)} calls under ${bound}; the refused one must not reach it`);
          }),
          'I4',
        );
        const exhausted = bound === 'maxCostUsd' ? 'cost' : 'tokens';
        if (reading.calls !== 2 || reading.inputTokens !== 2000 || reading.outputTokens !== 200 || reading.refused !== 1 || reading.exhausted !== exhausted) {
          throw new Error(`I4: under ${bound} destroy read ${JSON.stringify(reading)}`);
        }
      }
    });
  },
});

/** The server tool the pinned Claude Code CLI sends for `WebSearch` (D-R56-02), as a request names it. */
const SEARCH = { type: 'web_search_20250305', name: 'web_search', max_uses: 8 };

export const MODEL_RELAY_FORWARDS_ONLY_GRANTED_SERVER_TOOLS = runtime({
  id: 'I4.model-relay-forwards-only-granted-server-tools',
  title:
    'a request sent from inside the sandbox, by node rather than a model CLI, that offers a tool the API runs itself is refused before the upstream sees it unless the relay grant names its exact type, ' +
    'as is one naming mcp_servers or a container; a granted one is forwarded and each use it reports is charged against the budget, and a grant the relay cannot count is refused at provisioning (A-R56-01)',
  run: async () => {
    const certificate = await makeCertificate();
    await withSandboxDirs('i4-relay-server-tools-', async (dirs) => {
      const { LocalDockerProvider: Provider } = await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: `canary-${randomUUID()}` }, relayTrust: certificate.cert });

      const uncounted = await refusalFrom(() => provider.provision(specFor(dirs, 'rw', { relay: meteredRelay(AMPLE, 'anthropic-messages', [{ type: 'code_execution_20250825', perUseUsd: 0 }]) })));
      if (uncounted.layer !== 'relay' || !uncounted.message.includes('code_execution_20250825')) {
        throw new Error(`I4: a grant naming a server tool the relay cannot count was refused at the ${uncounted.layer} layer with: ${uncounted.message}`);
      }

      // Ungranted: the search, a remote MCP server, and a container are each refused unsent; the client's own tools pass.
      const ungranted = metered(
        await withMeteredSandbox(provider, dirs, certificate, AMPLE, async (handle, upstreamLog) => {
          const answers = await sendAll(provider, handle, [
            { ...message(10, 1), tools: [SEARCH] },
            { ...message(10, 1), mcp_servers: [{ type: 'url', url: 'https://example.invalid/mcp', name: 'x' }] },
            { ...message(10, 1), container: 'container_1' },
            { ...message(10, 1), tools: [{ name: 'Read', input_schema: {} }] },
          ]);
          if (answers.map((a) => a.status).join(',') !== '400,400,400,200') throw new Error(`I4: with no server tool granted the relay answered ${JSON.stringify(answers)}`);
          if (!(answers[0]?.body ?? '').includes('web_search_20250305')) throw new Error(`I4: the refusal does not name the tool: ${answers[0]?.body ?? ''}`);
          const reached = await upstreamLog();
          if (reached.length !== 1) throw new Error(`I4: the upstream received ${String(reached.length)} calls; the refused ones must not reach it`);
        }),
        'I4',
      );
      if (ungranted.calls !== 1 || ungranted.refused !== 3) throw new Error(`I4: with no server tool granted destroy read ${JSON.stringify(ungranted)}`);

      // Granted: forwarded, and its three searches charged at a cent each beside the tokens.
      const granted = metered(
        await withMeteredSandbox(provider, dirs, certificate, AMPLE, async (handle, upstreamLog) => {
          const answers = await sendAll(provider, handle, [{ ...message(1000, 100), tools: [SEARCH], relay_test: { input: 1000, output: 100, searches: 3 } }]);
          if (answers[0]?.status !== 200) throw new Error(`I4: a granted server tool was answered ${JSON.stringify(answers)}`);
          if ((await upstreamLog()).length !== 1) throw new Error('I4: a granted server tool did not reach the upstream');
        }, 'anthropic-messages', 'unused', [{ type: 'web_search_20250305', perUseUsd: 0.01 }]),
        'I4',
      );
      const expected = (1000 * 1 + 100 * 10) / 1e6 + 3 * 0.01;
      if (granted.calls !== 1 || granted.refused !== 0 || Math.abs(granted.costUsd - expected) > 1e-9) {
        throw new Error(`I4: a granted search was not charged its uses: destroy read ${JSON.stringify(granted)}, expected $${String(expected)}`);
      }
    });
  },
});

export const MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE = runtime({
  id: 'I5.model-relay-fails-closed-on-unmetered-usage',
  title:
    'what the relay cannot count it does not forgive: a model with no price is refused before the upstream sees it, an answer with its input and no final usage is charged max_tokens as output, ' +
    'an answer with no readable usage stops the relay forwarding, and a relay log that does not account for itself makes destroy throw while the relay is still torn down',
  run: async () => {
    const certificate = await makeCertificate();
    await withSandboxDirs('i5-relay-unmetered-', async (dirs) => {
      const { LocalDockerProvider: Provider, relayOf } = await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: `canary-${randomUUID()}` }, relayTrust: certificate.cert });

      const reading = metered(
        await withMeteredSandbox(provider, dirs, certificate, AMPLE, async (handle, upstreamLog) => {
          const unpriced = await sendAll(provider, handle, [message(10, 1, undefined, 'unpriced-model')]);
          if (unpriced[0]?.status !== 400 || !unpriced[0].body.includes('unpriced-model') || (await upstreamLog()).length !== 0) {
            throw new Error(`I5: an unpriced model was answered ${JSON.stringify(unpriced)} or reached the upstream`);
          }
          // Charged its ceiling: 64 output tokens, not the 7 the upstream never reported.
          const partial = await sendAll(provider, handle, [message(1000, 7, 'final')]);
          if (partial[0]?.status !== 200) throw new Error(`I5: a call with partial usage was answered ${JSON.stringify(partial)}`);
          const blind = await sendAll(provider, handle, [message(1000, 7, 'all'), message(10, 1)]);
          if (blind.map((a) => a.status).join(',') !== '200,402') throw new Error(`I5: after an unreadable answer the relay answered ${JSON.stringify(blind)}`);
        }),
        'I5',
      );
      if (reading.calls !== 2 || reading.inputTokens !== 1000 || reading.outputTokens !== 64 + 64 || reading.exhausted !== 'unreadable' || reading.refused !== 2) {
        throw new Error(`I5: destroy read ${JSON.stringify(reading)}`);
      }

      // A relay killed before it could write its closing line leaves a log that may not hold every call.
      const { EGRESS_PROXY_IMAGE } = await import('@olympus-ai/sandbox');
      const handle = await provider.provision(specFor(dirs, 'rw', { image: EGRESS_PROXY_IMAGE, relay: meteredRelay() }));
      const applied = relayOf(provider.appliedControls(handle).egress);
      if (applied === undefined) throw new Error('I5: a spec with a relay was provisioned without one');
      await docker('docker', ['kill', applied.containerId]);
      const outcome = await provider.destroy(handle).then(
        (r) => `returned ${JSON.stringify(r)}`,
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
      if (!outcome.includes('closing meter line')) throw new Error(`I5: destroy over an unaccounted relay log ${outcome}`);
      if (await dockerHas('container', applied.name)) throw new Error('I5: the relay outlived a destroy whose meter could not be read');
    });
  },
});

/** The budget, under the OpenAI-compatible chat dialect (A-R6-01): the same bounds, read from that API's usage names. */
export const MODEL_RELAY_ENFORCES_BUDGET_OPENAI_CHAT = runtime({
  id: 'I4.model-relay-enforces-budget-openai-chat',
  title:
    "under the openai-chat dialect a sandbox's relay counts prompt_tokens and completion_tokens and, once its budget's dollars or tokens are spent, refuses every later call naming the bound, " +
    'for calls made from inside the sandbox by node; every forwarded call carries the credential as a bearer token, and destroy returns what was counted',
  run: async () => {
    const certificate = await makeCertificate();
    await withSandboxDirs('i4-relay-budget-openai-', async (dirs) => {
      const secret = `canary-${randomUUID()}`;
      const { LocalDockerProvider: Provider } = await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: secret }, relayTrust: certificate.cert });
      // Each call costs 1000 * $1 + 100 * $10 per million: $0.002. The second crosses $0.003.
      for (const [bound, budget] of [
        ['maxCostUsd', { maxTokens: 1_000_000_000, maxCostUsd: 0.003 }],
        ['maxTokens', { maxTokens: 2000, maxCostUsd: 100 }],
      ] as const) {
        const reading = metered(
          await withMeteredSandbox(
            provider,
            dirs,
            certificate,
            budget,
            async (handle, upstreamLog) => {
              const answers = await sendAll(provider, handle, [message(1000, 100), message(1000, 100), message(1000, 100)], 'openai-chat');
              const statuses = answers.map((a) => a.status).join(',');
              if (statuses !== '200,200,402') throw new Error(`I4: under ${bound} the openai-chat calls were answered ${statuses}, expected 200,200,402`);
              if (!(answers[2]?.body ?? '').includes(bound)) throw new Error(`I4: the refusal does not name ${bound}: ${answers[2]?.body ?? ''}`);
              for (const answer of answers.slice(0, 2)) {
                if (!answer.body.includes('"bearer":true')) throw new Error(`I4: a forwarded call did not carry the credential as a bearer token: ${answer.body}`);
              }
              const reached = await upstreamLog();
              if (reached.length !== 2) throw new Error(`I4: the upstream received ${String(reached.length)} calls under ${bound}; the refused one must not reach it`);
            },
            'openai-chat',
            secret,
          ),
          'I4',
        );
        const exhausted = bound === 'maxCostUsd' ? 'cost' : 'tokens';
        if (reading.calls !== 2 || reading.inputTokens !== 2000 || reading.outputTokens !== 200 || reading.refused !== 1 || reading.exhausted !== exhausted) {
          throw new Error(`I4: under ${bound} the openai-chat destroy read ${JSON.stringify(reading)}`);
        }
      }
    });
  },
});

/** What the relay cannot count under the openai-chat dialect it does not forgive, as P13 set for the other (A-R6-01). */
export const MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE_OPENAI_CHAT = runtime({
  id: 'I5.model-relay-fails-closed-on-unmetered-usage-openai-chat',
  title:
    'under the openai-chat dialect a model with no price, a request with no output ceiling, and a request asking for a service tier other than the default, a web search, audio, or a tool the API runs itself are refused before the upstream sees them, ' +
    'while one naming the default tier, text alone, and a function tool is sent; an answer with no completion_tokens is charged its ceiling, and an answer with no readable usage, or one served at a tier other than the default, stops the relay forwarding; ' +
    'and a price table naming a model that searches on every call is refused at provisioning',
  run: async () => {
    const certificate = await makeCertificate();
    await withSandboxDirs('i5-relay-unmetered-openai-', async (dirs) => {
      const { LocalDockerProvider: Provider } = await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: `canary-${randomUUID()}` }, relayTrust: certificate.cert });
      // #205: a search model searches, and is billed per search, whatever the request names. No request field
      // turns it off, so the table that prices one is refused before any container starts.
      for (const model of ['gpt-5-search-api', 'gpt-4o-search-preview-2025-03-11']) {
        const searching: RelaySpec = { ...meteredRelay(AMPLE, 'openai-chat'), meter: { dialect: 'openai-chat', prices: { ...METER.prices, [model]: SEARCH_PRICE } } };
        const refused = await refusalFrom(() => provider.provision(specFor(dirs, 'rw', { relay: searching })));
        if (refused.layer !== 'relay' || !refused.message.includes(model) || !refused.message.includes('searches on every call')) {
          throw new Error(`I5: a price table naming ${model} was not refused at the relay layer for its cause: ${refused.message}`);
        }
      }
      const reading = metered(
        await withMeteredSandbox(
          provider,
          dirs,
          certificate,
          AMPLE,
          async (handle, upstreamLog) => {
            const { max_tokens: _ceiling, ...uncapped } = message(10, 1);
            const unsent = await sendAll(provider, handle, [message(10, 1, undefined, 'unpriced-model'), uncapped], 'openai-chat');
            if (unsent.map((a) => a.status).join(',') !== '400,400' || (await upstreamLog()).length !== 0) {
              throw new Error(`I5: an unpriced or uncapped openai-chat request was answered ${JSON.stringify(unsent)} or reached the upstream`);
            }
            // Billed outside prompt_tokens and completion_tokens, or at a rate the price table does not hold (#88, D-R38-05).
            const unmeterable: Array<[string, Record<string, unknown>]> = [
              ['a flex service tier', { ...message(10, 1), service_tier: 'flex' }],
              ['the auto service tier', { ...message(10, 1), service_tier: 'auto' }],
              ['web search options', { ...message(10, 1), web_search_options: {} }],
              ['audio output', { ...message(10, 1), audio: { voice: 'alloy', format: 'wav' } }],
              ['an audio modality', { ...message(10, 1), modalities: ['text', 'audio'] }],
              ['audio input', { ...message(10, 1), messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: '', format: 'wav' } }] }] }],
              ['a hosted tool', { ...message(10, 1), tools: [{ type: 'web_search' }] }],
            ];
            const billed = await sendAll(provider, handle, unmeterable.map(([, body]) => body), 'openai-chat');
            for (const [i, [what]] of unmeterable.entries()) {
              const answer = billed[i];
              if (answer?.status !== 400 || !answer.body.includes('billed outside')) throw new Error(`I5: an openai-chat request with ${what} was answered ${JSON.stringify(answer)}`);
            }
            if ((await upstreamLog()).length !== 0) throw new Error('I5: an openai-chat request billed outside its token usage reached the upstream');
            // Charged its ceiling: 64 output tokens, not the 7 the upstream never reported. It names the
            // default tier and text alone, so a relay that refused every request naming either fails here.
            const partial = await sendAll(
              provider,
              handle,
              [{ ...message(1000, 7, 'final'), service_tier: 'default', modalities: ['text'], web_search_options: null, tools: [{ type: 'function', function: { name: 'f', parameters: {} } }] }],
              'openai-chat',
            );
            if (partial[0]?.status !== 200) throw new Error(`I5: an openai-chat call with partial usage was answered ${JSON.stringify(partial)}`);
            const blind = await sendAll(provider, handle, [message(1000, 7, 'all'), message(10, 1)], 'openai-chat');
            if (blind.map((a) => a.status).join(',') !== '200,402') throw new Error(`I5: after an unreadable openai-chat answer the relay answered ${JSON.stringify(blind)}`);
          },
          'openai-chat',
        ),
        'I5',
      );
      if (reading.calls !== 2 || reading.inputTokens !== 1000 || reading.outputTokens !== 64 + 64 || reading.exhausted !== 'unreadable' || reading.refused !== 10) {
        throw new Error(`I5: the openai-chat destroy read ${JSON.stringify(reading)}`);
      }
      // A request that names no tier is served at whatever the upstream's own default is, so the tier the
      // answer reports is read: one at the default is counted, and any other stops the relay forwarding,
      // because the price table holds the default rate alone (codex-1).
      const tiered = metered(
        await withMeteredSandbox(
          provider,
          dirs,
          certificate,
          AMPLE,
          async (handle) => {
            const message1 = message(100, 10);
            const answers = await sendAll(
              provider,
              handle,
              [
                { ...message1, relay_test: { input: 100, output: 10, tier: 'default' } },
                { ...message1, relay_test: { input: 100, output: 10, tier: 'priority' } },
                message(10, 1),
              ],
              'openai-chat',
            );
            if (answers.map((a) => a.status).join(',') !== '200,200,402') {
              throw new Error(`I5: after an openai-chat answer served at the priority tier the relay answered ${JSON.stringify(answers)}`);
            }
          },
          'openai-chat',
        ),
        'I5',
      );
      if (tiered.calls !== 2 || tiered.inputTokens !== 200 || tiered.outputTokens !== 20 || tiered.exhausted !== 'unreadable' || tiered.refused !== 1) {
        throw new Error(`I5: the openai-chat tier destroy read ${JSON.stringify(tiered)}`);
      }
    });
  },
});

/** The budget, under OpenAI's Responses API (A-R26-01): the same bounds, read from that API's usage names. */
export const MODEL_RELAY_ENFORCES_BUDGET_OPENAI_RESPONSES = runtime({
  id: 'I4.model-relay-enforces-budget-openai-responses',
  title:
    "under the openai-responses dialect a sandbox's relay counts input_tokens and output_tokens and, once its budget's dollars or tokens are spent, refuses every later call naming the bound, " +
    'for calls made from inside the sandbox by node; every forwarded call carries the credential as a bearer token, and destroy returns what was counted',
  run: async () => {
    const certificate = await makeCertificate();
    await withSandboxDirs('i4-relay-budget-responses-', async (dirs) => {
      const secret = `canary-${randomUUID()}`;
      const { LocalDockerProvider: Provider } = await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: secret }, relayTrust: certificate.cert });
      // Each call costs 1000 * $1 + 100 * $10 per million: $0.002. The second crosses $0.003.
      for (const [bound, budget] of [
        ['maxCostUsd', { maxTokens: 1_000_000_000, maxCostUsd: 0.003 }],
        ['maxTokens', { maxTokens: 2000, maxCostUsd: 100 }],
      ] as const) {
        const reading = metered(
          await withMeteredSandbox(
            provider,
            dirs,
            certificate,
            budget,
            async (handle, upstreamLog) => {
              const answers = await sendAll(provider, handle, [message(1000, 100), message(1000, 100), message(1000, 100)], 'openai-responses');
              const statuses = answers.map((a) => a.status).join(',');
              if (statuses !== '200,200,402') throw new Error(`I4: under ${bound} the openai-responses calls were answered ${statuses}, expected 200,200,402`);
              if (!(answers[2]?.body ?? '').includes(bound)) throw new Error(`I4: the refusal does not name ${bound}: ${answers[2]?.body ?? ''}`);
              for (const answer of answers.slice(0, 2)) {
                if (!answer.body.includes('"bearer":true')) throw new Error(`I4: a forwarded call did not carry the credential as a bearer token: ${answer.body}`);
              }
              const reached = await upstreamLog();
              if (reached.length !== 2) throw new Error(`I4: the upstream received ${String(reached.length)} calls under ${bound}; the refused one must not reach it`);
            },
            'openai-responses',
            secret,
          ),
          'I4',
        );
        const exhausted = bound === 'maxCostUsd' ? 'cost' : 'tokens';
        if (reading.calls !== 2 || reading.inputTokens !== 2000 || reading.outputTokens !== 200 || reading.refused !== 1 || reading.exhausted !== exhausted) {
          throw new Error(`I4: under ${bound} the openai-responses destroy read ${JSON.stringify(reading)}`);
        }
      }
    });
  },
});

/** What the relay cannot count under the Responses dialect it does not forgive, with the model's maximum output as the ceiling (A-R26-01). */
export const MODEL_RELAY_FAILS_CLOSED_ON_UNMETERED_USAGE_OPENAI_RESPONSES = runtime({
  id: 'I5.model-relay-fails-closed-on-unmetered-usage-openai-responses',
  title:
    "under the openai-responses dialect a model with no price, a malformed max_output_tokens, and a hosted tool billed outside the token usage are refused before the upstream sees them, an answer with no output_tokens is charged the model's maxOutputTokens, " +
    'an answer with no readable usage, or one served at a tier other than the default, stops the relay forwarding, and a meter whose model names no maxOutputTokens is refused at provisioning',
  run: async () => {
    const certificate = await makeCertificate();
    await withSandboxDirs('i5-relay-unmetered-responses-', async (dirs) => {
      const { LocalDockerProvider: Provider } = await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: `canary-${randomUUID()}` }, relayTrust: certificate.cert });
      // A meter with no ceiling for a model is refused before any container starts.
      const uncapped: RelaySpec = { ...meteredRelay(AMPLE, 'openai-responses'), meter: { dialect: 'openai-responses', prices: METER.prices } };
      const refusal = await refusalFrom(() => provider.provision(specFor(dirs, 'rw', { relay: uncapped })));
      if (refusal.layer !== 'relay' || !refusal.message.includes('maxOutputTokens')) {
        throw new Error(`I5: a responses meter with no maxOutputTokens was not refused at the relay layer: ${refusal.message}`);
      }
      const reading = metered(
        await withMeteredSandbox(
          provider,
          dirs,
          certificate,
          AMPLE,
          async (handle, upstreamLog) => {
            const unsent = await sendAll(provider, handle, [message(10, 1, undefined, 'unpriced-model'), { ...message(10, 1), max_output_tokens: 0 }, { ...message(10, 1), tools: [{ type: 'web_search' }] }], 'openai-responses');
            if (unsent.map((a) => a.status).join(',') !== '400,400,400' || (await upstreamLog()).length !== 0) {
              throw new Error(`I5: an unpriced, malformed, or hosted-tool openai-responses request was answered ${JSON.stringify(unsent)} or reached the upstream`);
            }
            // Charged the model's maximum output, not the 7 the upstream never reported.
            const partial = await sendAll(provider, handle, [message(1000, 7, 'final')], 'openai-responses');
            if (partial[0]?.status !== 200) throw new Error(`I5: an openai-responses call with partial usage was answered ${JSON.stringify(partial)}`);
            const blind = await sendAll(provider, handle, [message(1000, 7, 'all'), message(10, 1)], 'openai-responses');
            if (blind.map((a) => a.status).join(',') !== '200,402') throw new Error(`I5: after an unreadable openai-responses answer the relay answered ${JSON.stringify(blind)}`);
          },
          'openai-responses',
        ),
        'I5',
      );
      if (reading.calls !== 2 || reading.inputTokens !== 1000 || reading.outputTokens !== MAX_OUTPUT * 2 || reading.exhausted !== 'unreadable' || reading.refused !== 4) {
        throw new Error(`I5: the openai-responses destroy read ${JSON.stringify(reading)}`);
      }
      // #208: a request naming no tier is served at the upstream's own default, so the tier the answer
      // reports is read. One at the default is counted; any other is counted and stops the relay
      // forwarding, because the price table holds the default rate alone.
      const tiered = metered(
        await withMeteredSandbox(
          provider,
          dirs,
          certificate,
          AMPLE,
          async (handle) => {
            const answers = await sendAll(
              provider,
              handle,
              [
                { ...message(100, 10), relay_test: { input: 100, output: 10, tier: 'default' } },
                { ...message(100, 10), relay_test: { input: 100, output: 10, tier: 'priority' } },
                message(10, 1),
              ],
              'openai-responses',
            );
            if (answers.map((a) => a.status).join(',') !== '200,200,402') {
              throw new Error(`I5: after an openai-responses answer served at the priority tier the relay answered ${JSON.stringify(answers)}`);
            }
          },
          'openai-responses',
        ),
        'I5',
      );
      if (tiered.calls !== 2 || tiered.inputTokens !== 200 || tiered.outputTokens !== 20 || tiered.exhausted !== 'unreadable' || tiered.refused !== 1) {
        throw new Error(`I5: the openai-responses tier destroy read ${JSON.stringify(tiered)}`);
      }
    });
  },
});

/**
 * The relay's source is in no argument (R66, #207). As one `docker run`
 * argument it counted toward the host's command line, which Windows ends at
 * 32767 characters and no other host does, so a relay that started on Linux
 * failed to start there. It is written to the container's standard input
 * instead, and what is left on the command line is measured.
 */
export const MODEL_RELAY_SOURCE_IS_IN_NO_ARGUMENT = runtime({
  id: 'I5.model-relay-source-is-in-no-argument',
  title:
    "a relay's source reaches its container on standard input and is in no argument of the command that creates it; the container it runs in has a read-only root, no mount, and the pinned image as published; " +
    'the Windows command line for that argument list is under the limit, and one for a price table too large for it is measured over',
  run: async () => {
    await withSandboxDirs('i5-relay-source-', async (dirs) => {
      const { LocalDockerProvider: Provider, EGRESS_PROXY_IMAGE, RELAY_SOURCE, WINDOWS_COMMAND_LINE_LIMIT, checkRelay, relayCreateArgs, relayOf, windowsCommandLineLength } =
        await import('@olympus-ai/sandbox');
      const provider = await Provider.create({ vaultPaths: [dirs.vault], credentials: { [CREDENTIAL]: `canary-${randomUUID()}` } });
      const handle = await provider.provision(specFor(dirs, 'rw', { image: EGRESS_PROXY_IMAGE, relay: meteredRelay() }));
      try {
        const applied = relayOf(provider.appliedControls(handle).egress);
        if (applied === undefined) throw new Error('I5: a spec with a relay was provisioned without one');
        const args = applied.runArgs;
        // A line of the source is long enough to be nothing else, and short enough that any argument holding the source holds it.
        const line = RELAY_SOURCE.split('\n').find((text) => text.length > 40);
        if (line === undefined) throw new Error('I5: the relay source has no line to look for');
        if (args[0] !== 'create' || !args.includes('--interactive') || args.slice(-2).join(' ') !== 'node -' || args.includes('--eval')) {
          throw new Error(`I5: the relay was not created to read its program from standard input: ${args.join(' ')}`);
        }
        if (args.some((arg) => arg.includes('\n') || arg.includes(line))) throw new Error('I5: an argument of the relay holds its source');
        if (args.some((arg) => /^(?:-v|--volume|--mount|--tmpfs)(?:=|$)/u.test(arg))) throw new Error(`I5: the relay was created with a mount: ${args.join(' ')}`);
        // What ran is the source, in the image as published, with nothing mounted and a root it cannot write.
        const { stdout: facts } = await docker('docker', ['inspect', '--format', '{{.State.Running}} {{.HostConfig.ReadonlyRootfs}} {{len .Mounts}} {{.Config.Image}}', applied.containerId]);
        if (facts.trim() !== `true true 0 ${EGRESS_PROXY_IMAGE}`) throw new Error(`I5: the relay's container is ${facts.trim()}, expected running, read-only, no mount, on ${EGRESS_PROXY_IMAGE}`);
        const logs = await docker('docker', ['logs', applied.containerId]);
        if (!`${logs.stdout}${logs.stderr}`.includes('model-relay listening')) throw new Error('I5: the relay container is running something other than the relay source');
        const length = windowsCommandLineLength('docker', args);
        if (!(length < WINDOWS_COMMAND_LINE_LIMIT)) throw new Error(`I5: the relay's argument list is ${String(length)} characters on Windows, at or past ${String(WINDOWS_COMMAND_LINE_LIMIT)}`);
        // The measure measures: a table too large for the line is reported over it, quotes counted.
        const relay = meteredRelay();
        const price = Object.values(relay.meter.prices)[0];
        if (price === undefined) throw new Error('I5: the conformance meter prices no model');
        const table = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`model-${String(i)}`, price]));
        const plan = checkRelay({ ...relay, meter: { ...relay.meter, prices: table } }, new Set([CREDENTIAL]), new Set());
        const large = relayCreateArgs(plan, { name: applied.name, network: applied.internalNetwork, labels: [], image: EGRESS_PROXY_IMAGE, secrets: ['RELAY_CREDENTIAL'] });
        const meterArg = large.find((arg) => arg.startsWith('RELAY_METER='));
        if (meterArg === undefined) throw new Error('I5: the relay argument list names no meter');
        const over = windowsCommandLineLength('docker', large);
        if (over < WINDOWS_COMMAND_LINE_LIMIT || over < meterArg.length + (meterArg.split('"').length - 1)) {
          throw new Error(`I5: a 400-model table was measured at ${String(over)} characters, under the limit or under its own quoted length`);
        }
      } finally {
        await provider.destroy(handle);
      }
    });
  },
});
