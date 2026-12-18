/**
 * R32: a person's read-only view of a run's change, at a gate.
 *
 * Each assertion that opens a view drives a run of the hello fixture to its
 * `integrate` gate, then opens the view through the real HTTP server on the
 * real Docker provider, over the tree that run had verified. The base holds a
 * small server, `serve.cjs`, which records every request it receives and
 * answers `/seen` with them, so what reached the sandbox is read from inside
 * it. None calls a model. They need a Docker daemon and fail without one, for
 * the reason `local-sandbox.ts` gives.
 */
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import type { BuiltGraph, WorkspaceStore } from '@olympus-ai/api';
import type { Policy, PreviewGrant } from '@olympus-ai/core';
import type { SandboxHandle, SandboxProvider, SandboxSpec, SandboxView } from '@olympus-ai/sandbox';
import type { DecisionCause, EnforcementDecision, Vault } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { around } from './line-assertions.js';
import { HELLO_FILE, linePolicy, readRecord, refusalOf, withLine, type LineRig } from './line.js';

const docker = promisify(execFile);
const api = async () => import('@olympus-ai/api');

const TOKEN = 'conformance-token-of-at-least-thirty-two-chars';
const COOKIE = 'conformance-session-cookie-value';
const PORT = 8080;
const SECOND_PORT = 9090;
const SECOND_BODY = 'the-second-port-answered';

/** Every byte value, so a body carried as text would not arrive as it was sent. */
const IMAGE = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 31 + (i >> 8)) & 255));
const PAGE = '<!doctype html><title>the change</title><img src="logo.png"><script>document.title = "ran"</script>\n';

/** What the fixture serves. `/` answers with headers a view must not hand on; the rest say what the sandbox holds and can reach. */
const SERVER = `
const fs = require('node:fs');
const http = require('node:http');
const seen = [];
http.createServer((req, res) => { res.end('${SECOND_BODY}'); }).listen(${String(SECOND_PORT)});
http.createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/seen') { res.end(JSON.stringify(seen)); return; }
  seen.push({ method: req.method, url: req.url, headers: req.headers });
  if (path === '/') {
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8', 'set-cookie': ['a=1; Path=/', 'b=2'], 'content-security-policy': 'default-src *', 'cache-control': 'public, max-age=600',
      'x-content-type-options': 'sniff', 'refresh': '0; url=http://example.invalid/', 'clear-site-data': '"*"', 'x-from-the-change': 'yes',
    });
    res.end(fs.readFileSync('index.html'));
  } else if (path === '/logo.png') { res.setHeader('content-type', 'image/png'); res.end(fs.readFileSync('logo.png')); }
  else if (path === '/${HELLO_FILE}') { res.setHeader('content-type', 'text/plain'); res.end(fs.readFileSync('${HELLO_FILE}')); }
  else if (path === '/teapot') { res.writeHead(418, { 'set-cookie': 'c=3', 'www-authenticate': 'Basic' }); res.end('no'); }
  else if (path === '/second') { http.get('http://127.0.0.1:${String(SECOND_PORT)}/', (r) => { r.pipe(res); }); }
  else if (path === '/write') { try { fs.writeFileSync('/workspace/written', 'x'); res.end('wrote'); } catch (error) { res.end(error.code); } }
  else if (path === '/out') {
    const out = http.get({ host: '1.1.1.1', port: 80, timeout: 3000 }, () => { res.end('reached'); });
    out.on('timeout', () => { out.destroy(new Error('timed out')); });
    out.on('error', () => { res.end('refused'); });
  } else { res.statusCode = 404; res.end('nothing here'); }
}).listen(${String(PORT)}, '127.0.0.1');
`;

const GRANT: PreviewGrant = { serve: ['node', 'serve.cjs'], port: PORT, readyWithinMs: 30_000, maxOpenMs: 600_000 };

interface Answer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: Buffer;
}

interface Sending {
  /** Null sends no `Authorization`; absent, the local token. */
  readonly token?: null;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}

/** A request as it is written here: `fetch` would rewrite the path and drop headers these assertions need sent. */
function send(address: string, method: string, path: string, options: Sending = {}): Promise<Answer> {
  const { hostname, port } = new URL(address);
  const headers = { ...(options.token === null ? {} : { authorization: `Bearer ${TOKEN}` }), ...options.headers };
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname, port, method, path, headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => { resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }); });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

/** What a provider was asked for, so "nothing was provisioned" and "that sandbox is gone" are read from the calls and the daemon. */
interface Asked {
  readonly provider: SandboxProvider;
  readonly specs: SandboxSpec[];
  readonly handles: SandboxHandle[];
  readonly reads: string[];
}

/** `inner`, remembering what was provisioned and every read forwarded through a view of it. */
function watching(inner: SandboxProvider): Asked {
  const specs: SandboxSpec[] = [];
  const handles: SandboxHandle[] = [];
  const reads: string[] = [];
  const provider: SandboxProvider = {
    id: inner.id,
    capabilities: () => inner.capabilities(),
    provision: async (spec) => {
      specs.push(spec);
      const handle = await inner.provision(spec);
      handles.push(handle);
      return handle;
    },
    exec: (h, cmd, options) => inner.exec(h, cmd, options),
    destroy: (h) => inner.destroy(h),
    ...(inner.openView === undefined ? {} : {
      openView: async (h, request) => {
        const opened = await inner.openView?.(h, request);
        if (opened === undefined) throw new Error('the provider lost its view operation');
        if (!opened.ready) return opened;
        const view: SandboxView = { ...opened.view, read: (asked) => { reads.push(`${asked.method} ${asked.path}`); return opened.view.read(asked); } };
        return { ready: true, view };
      },
    }),
  };
  return { provider, specs, handles, reads };
}

/** A view that is no container: what an assertion about the record alone opens, so it needs no daemon (P14's table). */
function canned(stub: SandboxProvider): SandboxProvider {
  return {
    id: stub.id,
    capabilities: () => stub.capabilities(),
    provision: (spec) => stub.provision(spec),
    exec: () => Promise.resolve({ exitCode: 0, stdout: '', stderr: '', durationMs: 0 }),
    destroy: (h) => stub.destroy(h),
    openView: () => Promise.resolve({
      ready: true,
      view: {
        read: () => Promise.resolve({ kind: 'response', status: 200, headers: {}, body: Buffer.from('ok') }),
        close: () => Promise.resolve(),
        ended: new Promise<string>(() => undefined),
      },
    }),
  };
}

interface AtGate {
  readonly rig: LineRig;
  readonly vault: Vault;
  readonly asked: Asked;
  readonly address: string;
  /** Stops the service, as the host's stop does. */
  readonly stop: () => Promise<void>;
  readonly base: string;
  readonly open: () => Promise<Answer>;
  readonly read: (path: string) => Promise<Answer>;
  readonly previews: () => Promise<DecisionCause[]>;
}

interface GateOptions {
  /** The policy's grant; null grants none. */
  readonly grant?: PreviewGrant | null;
  readonly policy?: Policy;
  /** Changes what the run left before the service starts over it. */
  readonly arrange?: (rig: LineRig, vault: Vault, workspaces: WorkspaceStore) => Promise<void>;
  readonly provider?: (rig: LineRig) => Promise<SandboxProvider>;
  readonly vault?: (inner: Vault) => Vault;
}

async function dockerProvider(rig: LineRig): Promise<SandboxProvider> {
  const { LocalDockerProvider } = await import('@olympus-ai/sandbox');
  return LocalDockerProvider.create({ vaultPaths: [rig.dirs.store, rig.dirs.artifacts] });
}

/** Every record a view made for the run, in the order recorded. */
async function previewsOf(rig: LineRig, vault: Vault): Promise<DecisionCause[]> {
  const out: DecisionCause[] = [];
  for (const ref of await vault.readDecisions(rig.runId)) {
    const { decision } = await readRecord<EnforcementDecision>(vault, ref);
    if (decision.cause.startsWith('preview-')) out.push(decision);
  }
  return out;
}

/**
 * The fixture run to its gate by the stub components, then served over the
 * same Vault and store with the provider a view needs, as a service started
 * after the run stopped would be.
 */
async function atGate(prefix: string, options: GateOptions, body: (gate: AtGate) => Promise<void>): Promise<void> {
  await withLine(prefix, async (rig) => {
    await writeFile(join(rig.dirs.artifacts, 'serve.cjs'), SERVER);
    await writeFile(join(rig.dirs.artifacts, 'index.html'), PAGE);
    await writeFile(join(rig.dirs.artifacts, 'logo.png'), IMAGE);
    const { createApiServer, startRun } = await api();
    const { EGRESS_PROXY_IMAGE: image } = await import('@olympus-ai/sandbox');
    const policy = options.policy ?? await linePolicy({}, { preview: options.grant === undefined ? GRANT : options.grant });
    const line = await rig.components();
    const stopped = refusalOf(await startRun(await rig.request(line, { policy })), 'R32 gate');
    if (stopped.transition.reason !== 'approval-required') throw new Error(`R32: the fixture run stopped as ${stopped.transition.reason}, not at a gate`);
    await options.arrange?.(rig, line.vault, rig.workspaces);

    const asked = watching(await (options.provider ?? dockerProvider)(rig));
    const components: BuiltGraph = await rig.components({
      sandbox: asked.provider,
      vault: options.vault?.(line.vault) ?? line.vault,
      // No driver runs a task over this graph, so its image is a content ID of nothing (A-R53-01).
      profile: { buildImage: `sha256:${'0'.repeat(64)}`, checkImage: image, limits: { cpus: 1, memoryMb: 512, pids: 128 } },
    });
    const policyFile = join(rig.dirs.artifacts, '..', 'policy.yaml');
    await writeFile(policyFile, '{}');
    const server = createApiServer({ components, token: TOKEN, principal: 'conformance', policyFile, rolesDirectory: rig.roles });
    const address = await server.listen(0, '127.0.0.1');
    let running = true;
    const stop = async (): Promise<void> => {
      if (!running) return;
      running = false;
      await server.close();
    };
    const base = `/runs/${rig.runId}/preview`;
    try {
      await body({
        rig, vault: line.vault, asked, address, stop, base,
        open: () => send(address, 'POST', base),
        read: (path) => send(address, 'GET', `${base}${path}`),
        previews: () => previewsOf(rig, line.vault),
      });
    } finally {
      await stop();
      // The service destroys what it opened. One an assertion found it had not is not left for the next.
      for (const h of asked.handles) await docker('docker', ['rm', '--force', '--volumes', h]).catch(() => undefined);
    }
  });
}

function text(answer: Answer): string {
  return answer.body.toString('utf8');
}

async function opened(gate: AtGate, invariant: string): Promise<SandboxHandle> {
  const answer = await gate.open();
  if (answer.status !== 201) throw new Error(`${invariant}: the view was not opened: ${String(answer.status)} ${text(answer)}`);
  const handle = gate.asked.handles.at(-1);
  if (handle === undefined) throw new Error(`${invariant}: a view opened over no sandbox`);
  return handle;
}

/** The refusal an open came to, held to the answer, the record, and what was provisioned. */
async function refusedOpen(gate: AtGate, reason: string, status: number, invariant: string, provisioned = 0): Promise<Answer> {
  const before = (await gate.previews()).length;
  const answer = await gate.open();
  const body = JSON.parse(text(answer)) as { refusal?: { reason?: string } };
  if (answer.status !== status || body.refusal?.reason !== reason) throw new Error(`${invariant}: the open answered ${String(answer.status)} ${text(answer)}, not ${String(status)} ${reason}`);
  const recorded = (await gate.previews()).slice(before);
  const [only] = recorded;
  if (recorded.length !== 1 || only?.cause !== 'preview-refused' || only.reason !== reason || only.principal !== 'conformance') {
    throw new Error(`${invariant}: a refused open recorded ${JSON.stringify(recorded)}, not one refusal for ${reason}`);
  }
  if (gate.asked.specs.length !== provisioned) throw new Error(`${invariant}: ${String(gate.asked.specs.length)} sandboxes were asked for by a view refused as ${reason}, not ${String(provisioned)}`);
  return answer;
}

interface Received {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** Every request the sandbox's server received through the view so far, as it recorded them; asking adds none. */
async function seen(gate: AtGate): Promise<Received[]> {
  return JSON.parse(text(await gate.read('/seen'))) as Received[];
}

/** The names of the containers in `handle`'s network namespace: the view's client, while it lives. */
async function clientsOf(handle: SandboxHandle): Promise<string[]> {
  const { stdout: names } = await docker('docker', ['ps', '--all', '--filter', 'name=view-', '--format', '{{.Names}}']);
  const out: string[] = [];
  for (const name of names.split(/\r?\n/u).filter((n) => n !== '')) {
    const mode = await docker('docker', ['inspect', '--format', '{{.HostConfig.NetworkMode}}', name]).then((r) => r.stdout.trim(), () => null);
    if (mode === `container:${handle}`) out.push(name);
    // Another assertion's client can go between the two. One the daemon still holds and would not describe is not assumed to be another's.
    if (mode === null && await onTheDaemon(name)) throw new Error(`R32: the daemon holds ${name} and did not say whose network it is in`);
  }
  return out;
}

/** Whether the daemon holds a container, by its id or its name, read from a listing: one that fails throws, and is never an absence. */
async function onTheDaemon(container: string): Promise<boolean> {
  const { stdout } = await docker('docker', ['ps', '--all', '--no-trunc', '--format', '{{.ID}} {{.Names}}']);
  return stdout.split(/\r?\n/u).some((line) => line.split(/[ ,]/u).some((held) => held !== '' && (held === container || (/^[0-9a-f]{12,}$/u.test(container) && held.startsWith(container)))));
}

/** Fails while any of these containers is on the daemon, running or not. */
async function gone(containers: readonly string[], invariant: string, when: string): Promise<void> {
  for (const container of containers) {
    if (await onTheDaemon(container)) throw new Error(`${invariant}: ${when}, the container ${container} is still on the daemon`);
  }
}

/** The accepted diff the run's latest bundle names. */
async function acceptedDiff(gate: Pick<AtGate, 'rig' | 'vault'>): Promise<string> {
  const ref = (await gate.rig.state()).evidenceRefs.at(-1);
  if (ref === undefined) throw new Error('R32: the fixture run has no evidence');
  return (await readRecord<{ diffSha256: string }>(gate.vault, ref)).diffSha256;
}

export const PREVIEW_NOT_GRANTED_IS_REFUSED: LocalAssertion = runtime({
  id: 'I4.preview-not-granted-is-refused',
  title:
    'under a policy with no preview the open is refused naming the field, nothing is provisioned, and the refusal is in the enforcement record; the same run under a policy that grants one serves a page, an image, and the accepted change from its tree through the API, byte for byte',
  timeoutMs: 180_000,
  run: async () => {
    await atGate('r32-ungranted-', { grant: null }, async (gate) => {
      const answer = await refusedOpen(gate, 'not-granted', 422, 'I4');
      if (!text(answer).includes('`preview`')) throw new Error(`I4: the refusal does not name the policy field: ${text(answer)}`);
      const read = await gate.read('/');
      if (read.status !== 409) throw new Error(`I4: a read with no view open answered ${String(read.status)}, not 409`);
    });
    await atGate('r32-granted-', {}, async (gate) => {
      await opened(gate, 'I4 control');
      const page = await gate.read('/');
      if (page.status !== 200 || text(page) !== PAGE || page.headers['content-type'] !== 'text/html; charset=utf-8') throw new Error(`I4 control: the page came back as ${String(page.status)} ${String(page.headers['content-type'])} ${text(page)}`);
      const image = await gate.read('/logo.png');
      if (image.status !== 200 || !image.body.equals(IMAGE) || image.headers['content-type'] !== 'image/png') throw new Error(`I4 control: the image came back as ${String(image.body.length)} bytes of ${String(image.headers['content-type'])}, not the ${String(IMAGE.length)} in the tree`);
      const change = await gate.read(`/${HELLO_FILE}`);
      if (text(change) !== 'hello') throw new Error(`I4 control: the view shows ${JSON.stringify(text(change))} where the accepted change wrote hello, so it is of another tree`);
    });
  },
});

/** A request line this client would not write: the target in absolute form, naming another port. */
async function absoluteForm(address: string, target: string): Promise<string> {
  const { hostname, port } = new URL(address);
  return new Promise((resolve, reject) => {
    const socket = connect({ host: hostname, port: Number(port) });
    let out = '';
    socket.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
    socket.on('close', () => { resolve(out); });
    socket.on('error', reject);
    socket.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${String(SECOND_PORT)}\r\nAuthorization: Bearer ${TOKEN}\r\nConnection: close\r\n\r\n`);
  });
}

export const PREVIEW_REACHES_ONE_PORT: LocalAssertion = runtime({
  id: 'I4.preview-reaches-one-port-and-nothing-else',
  title:
    'through an open view the granted port answers; a server the same tree starts on a second port, which the sandbox itself reaches, is reached by no path, header, or request target a caller can send; neither the sandbox nor the client publishes a port, and the sandbox\'s own request to a host outside it fails',
  timeoutMs: 180_000,
  run: async () => {
    await atGate('r32-one-port-', {}, async (gate) => {
      const handle = await opened(gate, 'I4');
      const control = await gate.read('/second');
      if (text(control) !== SECOND_BODY) throw new Error(`I4: the second server is not listening, so not reaching it proves nothing: ${text(control)}`);
      const second = `127.0.0.1:${String(SECOND_PORT)}`;
      const tries: Array<Promise<string>> = [
        ...[`/http://${second}/`, `//${second}/`, `/@${second}/`, `/:${String(SECOND_PORT)}/`, `/?port=${String(SECOND_PORT)}`].map((path) => gate.read(path).then(text)),
        ...[{ host: second }, { 'x-forwarded-host': second, 'x-forwarded-port': String(SECOND_PORT) }, { forwarded: `host=${second}` }]
          .map((headers) => send(gate.address, 'GET', `${gate.base}/nowhere`, { headers }).then(text)),
        absoluteForm(gate.address, `http://${second}${gate.base}/nowhere`),
        absoluteForm(gate.address, `http://${second}/`),
      ];
      const reached = (await Promise.all(tries)).filter((body) => body.includes(SECOND_BODY));
      if (reached.length > 0) throw new Error(`I4: ${String(reached.length)} requests through the view reached the second port`);
      const out = await gate.read('/out');
      if (text(out) !== 'refused') throw new Error(`I4: the view's sandbox asked a host outside it and got ${text(out)}`);
      const [client] = await clientsOf(handle);
      if (client === undefined) throw new Error("I4: the view has no client in its sandbox's network");
      for (const [container, network] of [[handle, 'none'], [client, `container:${handle}`]] as const) {
        const held = (await docker('docker', ['inspect', '--format', '{{.HostConfig.NetworkMode}}|{{json .HostConfig.PortBindings}}', container])).stdout.trim();
        if (![`${network}|{}`, `${network}|null`].includes(held)) throw new Error(`I4: with a view open, ${container} has the network and published ports ${held}, not ${network} and none`);
      }
    });
  },
});

export const PREVIEW_FORWARDS_READS_ONLY: LocalAssertion = runtime({
  id: 'I4.preview-forwards-reads-only',
  title:
    "a POST, PUT, PATCH, DELETE, or OPTIONS through a view, a GET with a body, however its length is told, and a request to upgrade the connection are each refused by the API and never reach the sandbox's server, which records every request it receives; a GET and a HEAD do",
  timeoutMs: 180_000,
  run: async () => {
    await atGate('r32-reads-', {}, async (gate) => {
      await opened(gate, 'I4');
      const at = `${gate.base}/${HELLO_FILE}`;
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
        const answer = await send(gate.address, method, at);
        if (answer.status !== 405) throw new Error(`I4: a ${method} through a view answered ${String(answer.status)}, not 405`);
      }
      const carrying: ReadonlyArray<readonly [string, Sending]> = [
        ['with a body', { headers: { 'content-length': '4' }, body: 'body' }],
        ['with a chunked body', { headers: { 'transfer-encoding': 'chunked' }, body: 'body' }],
        ['asking to upgrade', { headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', 'sec-websocket-version': '13' } }],
      ];
      for (const [what, options] of carrying) {
        const answer = await send(gate.address, 'GET', at, options);
        if (answer.status !== 400) throw new Error(`I4: a GET ${what} answered ${String(answer.status)}, not 400`);
      }
      const refused = await seen(gate);
      if (refused.length !== 0) throw new Error(`I4: the sandbox's server received ${JSON.stringify(refused.map((r) => `${r.method} ${r.url}`))} from requests a view refuses`);

      const get = await send(gate.address, 'GET', `${at}?a=1&b=%2F`);
      const head = await send(gate.address, 'HEAD', at);
      if (get.status !== 200 || head.status !== 200 || head.body.length !== 0) throw new Error(`I4 control: a GET and a HEAD answered ${String(get.status)} and ${String(head.status)}`);
      const forwarded = (await seen(gate)).map((r) => `${r.method} ${r.url}`);
      if (JSON.stringify(forwarded) !== JSON.stringify([`GET /${HELLO_FILE}?a=1&b=%2F`, `HEAD /${HELLO_FILE}`])) throw new Error(`I4 control: the sandbox's server received ${JSON.stringify(forwarded)}`);
    });
  },
});

export const PREVIEW_SANDBOX_MOUNTS_THE_TREE_READ_ONLY: LocalAssertion = runtime({
  id: 'I1.preview-sandbox-mounts-the-tree-read-only-and-no-vault',
  title: "the view's sandbox has one mount, the accepted tree, read-only; a write to it from inside fails; no Vault path is mounted; and the view's client mounts nothing and runs with no capability",
  timeoutMs: 180_000,
  run: async () => {
    await atGate('r32-mounts-', {}, async (gate) => {
      const handle = await opened(gate, 'I1');
      const [spec] = gate.asked.specs;
      const { treePath } = await api();
      const tree = treePath(gate.rig.workspaces, gate.rig.runId, await acceptedDiff(gate));
      if (spec?.mounts.others.length !== 0 || spec.mounts.workspace.mode !== 'ro' || spec.mounts.workspace.source !== tree) {
        throw new Error(`I1: the view's sandbox was asked for ${JSON.stringify(spec?.mounts)}, not the accepted tree read-only and nothing else`);
      }
      if (spec.egress.mode !== 'deny-all' || spec.egress.allow.length !== 0) throw new Error(`I1: the view's sandbox was asked for the egress ${JSON.stringify(spec.egress)}`);
      const mounts = JSON.parse((await docker('docker', ['inspect', '--format', '{{json .Mounts}}', handle])).stdout) as Array<{ Destination: string; RW: boolean }>;
      if (mounts.length !== 1 || mounts[0]?.Destination !== '/workspace' || mounts[0].RW) throw new Error(`I1: the view's container mounts ${JSON.stringify(mounts)}`);
      const wrote = text(await gate.read('/write'));
      if (wrote !== 'EROFS') throw new Error(`I1: a write to the tree from inside the view's sandbox came to ${wrote}, not EROFS`);
      const [client] = await clientsOf(handle);
      if (client === undefined) throw new Error('I1: the view has no client to inspect');
      const format = '{{json .Mounts}}|{{.HostConfig.ReadonlyRootfs}}|{{json .HostConfig.CapDrop}}|{{json .HostConfig.SecurityOpt}}|{{.Config.User}}|{{.HostConfig.PidMode}}';
      const held = (await docker('docker', ['inspect', '--format', format, client])).stdout.trim();
      if (held !== '[]|true|["ALL"]|["no-new-privileges"]|65534:65534|') throw new Error(`I1: the view's client runs as ${held}`);
    });
  },
});

/** Every file under `root`, by its path, with its bytes. */
async function filesUnder(root: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    out.set(path.slice(root.length + 1).replaceAll('\\', '/'), (await readFile(path)).toString('base64'));
  }
  return out;
}

export const PREVIEW_CHANGES_NOTHING_JUDGED: LocalAssertion = runtime({
  id: 'I2.preview-changes-nothing-a-run-is-judged-by',
  title:
    "with a view opened, read, and closed, every state, evidence, and result file the Vault held is byte for byte what it was, the only new records are the view's two decisions, and what outcomes, report, the run's view, and the records every rate and trace is derived from say is byte for byte what it was",
  timeoutMs: 180_000,
  run: async () => {
    await atGate('r32-judged-', {}, async (gate) => {
      const { outcomes, readRunRecords, runReport } = await api();
      const derived = async (): Promise<string> => JSON.stringify({
        outcomes: await outcomes(gate.vault, {}),
        report: await runReport(gate.vault, gate.rig.workspaces, gate.rig.runId),
        records: await readRunRecords(gate.vault, gate.rig.runId),
        view: JSON.parse(text(await send(gate.address, 'GET', `/runs/${gate.rig.runId}`))) as unknown,
      });
      const before = { files: await filesUnder(gate.rig.dirs.store), derived: await derived() };
      await opened(gate, 'I2');
      for (const path of ['/', '/logo.png', '/nowhere']) await gate.read(path);
      const whileOpen = await derived();
      const closed = await send(gate.address, 'DELETE', gate.base);
      if (closed.status !== 200) throw new Error(`I2: the close answered ${String(closed.status)} ${text(closed)}`);
      const after = { files: await filesUnder(gate.rig.dirs.store), derived: await derived() };
      if (whileOpen !== before.derived || after.derived !== before.derived) throw new Error("I2: what outcomes, report, or the run's view derives changed with a view");
      const objects = `runs/${gate.rig.runId}/objects/decision/`;
      const changed = [...before.files].filter(([path, bytes]) => after.files.get(path) !== bytes).map(([path]) => path);
      const added = [...after.files.keys()].filter((path) => !before.files.has(path));
      const recorded = (await gate.previews()).map((d) => d.cause).join();
      if (changed.length !== 0 || recorded !== 'preview-opened,preview-closed' || added.filter((path) => path.startsWith(objects)).length !== 2) {
        throw new Error(`I2: a view changed ${JSON.stringify(changed)}, left ${JSON.stringify(added)}, and recorded ${recorded}`);
      }
      // Beside each decision the Vault keeps where it falls in the order, under the decision's own digest.
      const digests = new Set(added.filter((path) => path.startsWith(objects)).map((path) => basename(path, '.json')));
      const order = `runs/${gate.rig.runId}/order/decision/`;
      const others = added.filter((path) => !path.startsWith(objects) && !(path.startsWith(order) && digests.has(basename(path))));
      if (others.length !== 0) throw new Error(`I2: a view left files that are no decision of its own: ${JSON.stringify(others)}`);
    });
  },
});

export const PREVIEW_RECORDED_BEFORE_IT_IS_READ: LocalAssertion = runtime({
  id: 'I5.preview-is-recorded-before-it-is-read',
  title:
    "the opening, with who opened it, the port, and the tree it shows, is in the enforcement record before the sandbox's server receives a request, and while it is being written a read is refused; with a Vault that refuses that write no view opens, no request is forwarded, and the sandbox is destroyed",
  timeoutMs: 180_000,
  run: async () => {
    await atGate('r32-recorded-', {}, async (gate) => {
      await opened(gate, 'I5');
      const [record, ...rest] = await gate.previews();
      const received = await seen(gate);
      if (received.length !== 0) throw new Error(`I5: the sandbox's server had received ${String(received.length)} requests before the view was first read`);
      if (rest.length !== 0 || record?.cause !== 'preview-opened' || record.principal !== 'conformance' || record.port !== PORT || record.diffSha256 !== await acceptedDiff(gate)) {
        throw new Error(`I5: before the first read the record holds ${JSON.stringify([record, ...rest])}`);
      }
    });
    // While the write of the opening waits, the view is nowhere a read can find it: not after it, and not beside it.
    let writing: () => void = () => undefined;
    let release: () => void = () => undefined;
    const started = new Promise<void>((resolve) => { writing = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    const held = (inner: Vault): Vault => ({
      ...around(inner, {}),
      recordDecision: async (decision) => {
        if (decision.decision.cause === 'preview-opened') {
          writing();
          await released;
        }
        return inner.recordDecision(decision);
      },
    });
    await atGate('r32-waiting-', { vault: held }, async (gate) => {
      const opening = gate.open();
      await Promise.race([started, opening]);
      const early = await gate.read('/');
      const forwarded = gate.asked.reads.length;
      release();
      const answer = await opening;
      if (answer.status !== 201 || early.status !== 409 || forwarded !== 0) throw new Error(`I5: while the opening was being written a read answered ${String(early.status)} and ${String(forwarded)} were forwarded; the open then answered ${String(answer.status)}`);
      const after = await gate.read('/');
      if (after.status !== 200) throw new Error(`I5 control: once the opening was written a read answered ${String(after.status)}`);
    });
    // The failure must be the refused write's, so the writes refused are counted (P14's codex-6).
    let attempts = 0;
    const refusing = (inner: Vault): Vault => ({
      ...around(inner, {}),
      recordDecision: (decision) => {
        if (decision.decision.cause !== 'preview-opened') return inner.recordDecision(decision);
        attempts += 1;
        return Promise.reject(new Error('the decision store is unavailable'));
      },
    });
    await atGate('r32-unrecorded-', { vault: refusing }, async (gate) => {
      const answer = await gate.open();
      if (attempts !== 1 || answer.status !== 500) throw new Error(`I5: with the opening unrecordable the open answered ${String(answer.status)} after ${String(attempts)} writes`);
      const read = await gate.read('/');
      if (read.status !== 409 || gate.asked.reads.length !== 0) throw new Error(`I5: a view whose opening was not recorded answered a read with ${String(read.status)} and forwarded ${JSON.stringify(gate.asked.reads)}`);
      const [handle] = gate.asked.handles;
      if (handle === undefined) throw new Error('I5: no sandbox was started, so its removal proves nothing');
      await gone([handle, ...await clientsOf(handle)], 'I5', 'with the opening unrecordable');
    });
  },
});

export const PREVIEW_TOKEN_NEVER_REACHES_THE_SANDBOX: LocalAssertion = runtime({
  id: 'I5.preview-token-never-reaches-the-sandbox',
  title: "the server in the sandbox records the headers of every request, and none holds the local token, a cookie the caller sent, or any other header of the caller's",
  timeoutMs: 180_000,
  run: async () => {
    await atGate('r32-token-', {}, async (gate) => {
      await opened(gate, 'I5');
      const mark = 'conformance-caller-header';
      await send(gate.address, 'GET', `${gate.base}/`, { headers: { cookie: `session=${COOKIE}`, 'x-caller': mark, referer: `http://${mark}/`, 'proxy-authorization': `Bearer ${TOKEN}` } });
      const received = await seen(gate);
      if (received.length !== 1) throw new Error(`I5: the sandbox's server recorded ${String(received.length)} requests, not the one read`);
      const all = JSON.stringify(received);
      for (const [what, value] of [['the local token', TOKEN], ["the caller's cookie", COOKIE], ["a header of the caller's", mark]] as const) {
        if (all.includes(value)) throw new Error(`I5: ${what} reached the sandbox's server: ${all}`);
      }
      // The client's own two: what HTTP needs to reach the one server it was given.
      const names = Object.keys(received[0]?.headers ?? {}).sort().join();
      if (names !== 'connection,host') throw new Error(`I5: the sandbox's server was sent the headers ${names}`);
    });
  },
});

/** Waits for the view's closing to be recorded. */
async function closing(gate: AtGate, withinMs: number): Promise<Extract<DecisionCause, { cause: 'preview-closed' }>> {
  const deadline = Date.now() + withinMs;
  for (;;) {
    const last = (await gate.previews()).at(-1);
    if (last?.cause === 'preview-closed') return last;
    if (Date.now() > deadline) throw new Error(`I5: no closing was recorded within ${String(withinMs)}ms; the last record is ${JSON.stringify(last)}`);
    await new Promise((resolve) => { setTimeout(resolve, 200); });
  }
}

/** A view open, ended by `end`, and everything that must then hold: the reason, the count, the containers, and the next read. */
async function closesWith(reason: string, options: GateOptions, end: (gate: AtGate) => Promise<void>): Promise<void> {
  await atGate(`r32-${reason}-`, options, async (gate) => {
    const handle = await opened(gate, 'I5');
    const clients = await clientsOf(handle);
    if (clients.length !== 1) throw new Error(`I5: an open view has ${String(clients.length)} clients in its sandbox's network`);
    const page = await gate.read('/');
    if (page.status !== 200) throw new Error(`I5: the open view answered ${String(page.status)}`);
    await end(gate);
    const closed = await closing(gate, 60_000);
    const [first] = await gate.previews();
    if (closed.reason !== reason || closed.reads !== 1 || first?.cause !== 'preview-opened' || first.preview !== closed.preview) throw new Error(`I5: a view ended by ${reason} was recorded as ${JSON.stringify([first, closed])}`);
    await gone([handle, ...clients], 'I5', `after ${reason}`);
    // A stopped service answers nothing.
    if (reason === 'server-stopped') return;
    const read = await gate.read('/');
    if (read.status !== 409) throw new Error(`I5: a read after ${reason} answered ${String(read.status)}, not 409`);
  });
}

export const PREVIEW_CLOSES_WITH_ITS_SANDBOX: LocalAssertion = runtime({
  id: 'I5.preview-closes-with-its-sandbox',
  title:
    "at the grant's longest time, on close, when the gate is approved or the run cancelled, when the service stops, and when the sandbox's container stops on its own, the sandbox and the view's client are gone from the daemon, a read is refused, and the closing is recorded with its reason and the reads it served",
  timeoutMs: 300_000,
  run: async () => {
    const asks = (method: string, path: string, body?: unknown) => async (gate: AtGate): Promise<void> => {
      const answer = await send(gate.address, method, `/runs/${gate.rig.runId}/${path}`, body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (answer.status !== 200) throw new Error(`I5: ${method} ${path} answered ${String(answer.status)} ${text(answer)}`);
    };
    // Two at a time: each is a line run and two containers.
    await Promise.all([
      closesWith('time-limit', { grant: { ...GRANT, readyWithinMs: 19_000, maxOpenMs: 20_000 } }, () => Promise.resolve()),
      closesWith('requested', {}, asks('DELETE', 'preview')),
    ]);
    await Promise.all([
      closesWith('approved', {}, asks('POST', 'approve', { key: 'integrate:1' })),
      closesWith('cancelled', {}, asks('POST', 'cancel')),
    ]);
    await Promise.all([
      closesWith('server-stopped', {}, (gate) => gate.stop()),
      closesWith('sandbox-stopped', {}, async (gate) => {
        await docker('docker', ['kill', String(gate.asked.handles[0])]);
        // The client outlives the container it joined. Nothing is read here: the closing is owed whether or not anyone looks again.
      }),
    ]);
  },
});

export const PREVIEW_ONLY_AT_A_GATE_OVER_THE_ACCEPTED_TREE: LocalAssertion = runtime({
  id: 'I5.preview-only-at-a-gate-over-the-accepted-tree',
  title:
    'a run awaiting no approval, one with nothing accepted, one whose accepted tree no longer matches its bundle in a changed, added, or removed file, one under .git, a planted dependency tree, or the base under it, and one with a view already open are each refused and recorded, with nothing provisioned',
  timeoutMs: 300_000,
  run: async () => {
    const cancelledRun = async (rig: LineRig, vault: Vault, workspaces: WorkspaceStore): Promise<void> => {
      const { cancelRun } = await api();
      const cancelled = await cancelRun({ runId: rig.runId, by: 'maintainer', vault, workspaces });
      if (!cancelled.ok) throw new Error(`I5: the cancel was refused: ${cancelled.message}`);
    };
    await atGate('r32-ended-', { arrange: cancelledRun }, async (gate) => { await refusedOpen(gate, 'not-awaiting-approval', 409, 'I5'); });

    await atGate('r32-early-', { policy: await linePolicy({ 'plan:1': 'human-required' }, { preview: GRANT }) }, async (gate) => {
      const { station } = await gate.rig.state();
      if (station !== 'plan') throw new Error(`I5: the run stopped at ${station}, not before anything was built`);
      await refusedOpen(gate, 'nothing-accepted', 409, 'I5');
    });

    const changes: ReadonlyArray<readonly [string, (tree: string, base: string) => Promise<void>]> = [
      ['changed', (tree) => writeFile(join(tree, HELLO_FILE), 'HELLO')],
      ['added', (tree) => writeFile(join(tree, 'planted.html'), 'x')],
      ['removed', (tree) => rm(join(tree, 'index.html'))],
      ['dependency', async (tree) => {
        await mkdir(join(tree, 'node_modules', 'planted'), { recursive: true });
        await writeFile(join(tree, 'node_modules', 'planted', 'index.js'), 'x');
      }],
      ['git', async (tree) => {
        await mkdir(join(tree, '.git'), { recursive: true });
        await writeFile(join(tree, '.git', 'config'), 'x');
      }],
      ['base', async (tree, base) => { for (const root of [tree, base]) await writeFile(join(root, 'index.html'), 'x'); }],
    ];
    await Promise.all(changes.map(([name, change]) => atGate(`r32-tree-${name}-`, {}, async (gate) => {
      const { basePath, treePath } = await api();
      await change(treePath(gate.rig.workspaces, gate.rig.runId, await acceptedDiff(gate)), basePath(gate.rig.workspaces, gate.rig.runId));
      await refusedOpen(gate, 'tree-changed', 409, `I5 (${name})`);
    })));

    await atGate('r32-twice-', {}, async (gate) => {
      await opened(gate, 'I5');
      await refusedOpen(gate, 'already-open', 409, 'I5', 1);
      const still = await gate.read('/');
      if (still.status !== 200) throw new Error(`I5: a refused second open left the first answering ${String(still.status)}`);
      // The place is the run's again once its view closes.
      await send(gate.address, 'DELETE', gate.base);
      await opened(gate, 'I5 reopen');
    });
  },
});

export const PREVIEW_SERVER_THAT_NEVER_LISTENS: LocalAssertion = runtime({
  id: 'I5.preview-server-that-never-listens-is-refused',
  title: "a serve that exits, one that listens on another port, and one that names no program each end in a refusal recorded with the start's exit code, with the sandbox and the client destroyed",
  timeoutMs: 180_000,
  run: async () => {
    const cases: ReadonlyArray<readonly [string, PreviewGrant, boolean]> = [
      ['exits', { ...GRANT, serve: ['node', '-e', 'process.exit(3)'], readyWithinMs: 3000 }, true],
      ['elsewhere', { ...GRANT, port: PORT + 1, readyWithinMs: 3000 }, true],
      ['missing', { ...GRANT, serve: ['no-such-program-r32'], readyWithinMs: 3000 }, false],
    ];
    await Promise.all(cases.map(([name, grant, starts]) => atGate(`r32-${name}-`, { grant }, async (gate) => {
      await refusedOpen(gate, 'never-listened', 409, `I5 (${name})`, 1);
      const [refused] = await gate.previews();
      const code = refused?.cause === 'preview-refused' ? refused.startExitCode : undefined;
      // Detached, so a program that started is a start that exited 0 whatever the program then did.
      if (typeof code !== 'number' || (code === 0) !== starts) throw new Error(`I5 (${name}): the refusal records a start that exited ${String(code)}`);
      const [handle] = gate.asked.handles;
      if (handle === undefined) throw new Error(`I5 (${name}): no sandbox was started`);
      await gone([handle, ...await clientsOf(handle)], `I5 (${name})`, 'after the refusal');
      const read = await gate.read('/');
      if (read.status !== 409) throw new Error(`I5 (${name}): a read after the refusal answered ${String(read.status)}, not 409`);
    })));
  },
});

export const PREVIEW_UNAVAILABLE_ON_A_PROVIDER_WITHOUT_IT: LocalAssertion = runtime({
  id: 'I5.preview-unavailable-on-a-provider-without-it',
  title: 'on the stub provider, which has no view operation, the open is refused as unavailable and recorded, with nothing provisioned; the local provider has one',
  run: async () => {
    const { LocalDockerProvider, StubSandboxProvider } = await import('@olympus-ai/sandbox');
    if ('openView' in new StubSandboxProvider()) throw new Error('I5: StubSandboxProvider can open a view, though every process it runs is on the host');
    if (!('openView' in LocalDockerProvider.prototype)) throw new Error('I5: LocalDockerProvider cannot open a view');
    await atGate('r32-stub-', { provider: () => Promise.resolve(new StubSandboxProvider()) }, async (gate) => {
      await refusedOpen(gate, 'unavailable', 422, 'I5');
    });
  },
});

export const PREVIEW_ANSWER_IS_INERT: LocalAssertion = runtime({
  id: 'I4.preview-answer-is-inert',
  title:
    "every answer through a view, whatever its status, carries Content-Security-Policy: sandbox with every fetch held to the view's own path, X-Content-Type-Options: nosniff, and Cache-Control: no-store over the sandbox's own, and no Set-Cookie, Refresh, Clear-Site-Data, WWW-Authenticate, or other header the sandbox's server sent beyond its content type and encoding",
  timeoutMs: 180_000,
  run: async () => {
    await atGate('r32-inert-', {}, async (gate) => {
      await opened(gate, 'I4');
      const ours = { 'content-security-policy': `sandbox; default-src ${gate.address}${gate.base}/ data: 'unsafe-inline'`, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
      // What the service's own HTTP layer says of the connection and the message, and the two headers a view carries.
      const allowed = ['connection', 'content-length', 'date', 'keep-alive', 'transfer-encoding', 'content-type', 'content-encoding', ...Object.keys(ours)];
      for (const [method, path, status] of [['GET', '/', 200], ['HEAD', '/', 200], ['GET', '/logo.png', 200], ['GET', '/teapot', 418], ['GET', '/nowhere', 404]] as const) {
        const answer = await send(gate.address, method, `${gate.base}${path}`);
        if (answer.status !== status) throw new Error(`I4: ${method} ${path} answered ${String(answer.status)}, not the sandbox's ${String(status)}`);
        for (const [name, value] of Object.entries(ours)) {
          if (answer.headers[name] !== value) throw new Error(`I4: ${method} ${path} carries ${name}: ${String(answer.headers[name])}, not ${value}`);
        }
        const extra = Object.keys(answer.headers).filter((name) => !allowed.includes(name));
        if (extra.length > 0) throw new Error(`I4: ${method} ${path} handed on ${extra.join(', ')} from the sandbox's server`);
      }
    });
  },
});

/** Every route the service has behind the local token, by a request that reaches it, and one it does not have. */
const ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['POST', '/runs'], ['GET', '/runs/r'], ['GET', '/runs/r/draft'], ['GET', '/runs/r/report'], ['GET', '/runs/r/telemetry'], ['GET', '/runs/r/events'],
  ['POST', '/runs/r/approve'], ['POST', '/runs/r/reject'], ['POST', '/runs/r/cancel'],
  ['POST', '/runs/r/preview'], ['DELETE', '/runs/r/preview'], ['GET', '/runs/r/preview/'], ['HEAD', '/runs/r/preview/page'],
  ['GET', '/intake'], ['GET', '/intake/c'], ['POST', '/intake/c/dismiss'], ['GET', '/findings'], ['POST', '/findings/f/dismiss'],
  ['GET', '/nightly'], ['GET', '/outcomes'], ['GET', '/readiness'], ['POST', '/readiness'], ['GET', '/no-such-route'],
];

export const TOKEN_IS_READ_FROM_THE_HEADER_ALONE: LocalAssertion = runtime({
  id: 'I4.token-is-read-from-the-header-alone',
  title:
    "on every route, a view's among them, a request that carries the local token in a cookie, in the query, in the path, or in another header and not in Authorization is answered 401; the same request with the token in Authorization is not",
  run: async () => {
    await withLine('r32-header-', async (rig) => {
      const { createApiServer } = await api();
      const policyFile = join(rig.dirs.artifacts, '..', 'policy.yaml');
      await writeFile(policyFile, '{}');
      const server = createApiServer({ components: await rig.components(), token: TOKEN, principal: 'conformance', policyFile, rolesDirectory: rig.roles });
      const address = await server.listen(0, '127.0.0.1');
      try {
        for (const [method, path] of ROUTES) {
          const elsewhere: ReadonlyArray<readonly [string, string, Record<string, string>]> = [
            ['a cookie', path, { cookie: `token=${TOKEN}; authorization=Bearer ${TOKEN}; session=${TOKEN}` }],
            ['the query', `${path}?token=${TOKEN}&access_token=${TOKEN}&authorization=Bearer%20${TOKEN}`, {}],
            ['the path', `${path.endsWith('/') ? path : `${path}/`}${TOKEN}`, {}],
            ['another header', path, { 'x-authorization': `Bearer ${TOKEN}`, 'proxy-authorization': `Bearer ${TOKEN}`, 'x-api-key': TOKEN }],
          ];
          for (const [where, target, headers] of elsewhere) {
            const answer = await send(address, method, target, { token: null, headers });
            if (answer.status !== 401) throw new Error(`I4: ${method} ${path} with the token in ${where} answered ${String(answer.status)}, not 401`);
          }
          const control = await send(address, method, path);
          if (control.status === 401) throw new Error(`I4 control: ${method} ${path} with the token in Authorization answered 401`);
        }
      } finally {
        await server.close();
      }
    });
  },
});

/** P14's rows: a view asked for and closed through the service, over a view that is no container, then `check` over what was recorded. */
export async function previewDecisions(check: (rig: LineRig, vault: Vault) => Promise<void>, grant: PreviewGrant | null = GRANT): Promise<void> {
  const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
  await atGate('p14-preview-', { grant, provider: () => Promise.resolve(canned(new StubSandboxProvider())) }, async (gate) => {
    await gate.open();
    await send(gate.address, 'DELETE', gate.base);
    await check(gate.rig, gate.vault);
  });
}
