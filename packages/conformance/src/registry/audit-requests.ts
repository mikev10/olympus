/**
 * R107: every request an audit's tool makes to its advisory host, by method
 * and path, before the host's answer and after it. R87's run refuses the host
 * and counts connections, so it sees only what a tool asks before it has an
 * answer, and the proxy records a host and no path. This run grants the host
 * as policy does and puts a stand-in under the host's own name on the
 * proxy's outbound network: the tool, its invocation, the grant and the proxy
 * are the product's, the request travels the real path, and only the answer
 * is the test's (D-R107-02). The stand-in records what it was asked; the
 * proxy never reads inside the tunnel.
 *
 * Requires a Docker daemon and `openssl`, and fails without either, for the
 * reason `local-sandbox.ts` gives.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { AuditStack, DependencyAuditor } from '@olympus-ai/adapters';
import type { EgressLog, ExecOptions, LocalDockerProvider, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import type { NightlyRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { ADVISORY_ANSWERS } from './audit-answers.js';
import { fixtureLabel } from './local-sandbox.js';
import { PNPM_TREE, recordOn, ScriptedProvider, SECURITY, withNightly, type RigOptions } from './nightly.js';
import { OSV, PIP_TREE, UV_TREE } from './scanning.js';

const adapters = async () => import('@olympus-ai/adapters');
const run = promisify(execFile);

/** Where the run's CA is mounted in the audit's sandbox, read-only. */
const TRUST_DIR = '/r107-trust';
const TRUST_FILE = `${TRUST_DIR}/ca.pem`;

/**
 * How each tool is told to trust the run's CA, and nothing else: npm replaces its trusted set with `cafile`;
 * pnpm 12 and osv-scanner read `SSL_CERT_FILE` (D-R107-01, assumption 4). A tool that reached the real host would
 * not trust it, so an answer the stand-in did not give is not one the audit can read.
 */
const TRUST_ENV: Readonly<Record<string, string>> = { npm_config_cafile: TRUST_FILE, SSL_CERT_FILE: TRUST_FILE };

/** The path a seeded request asks for: one no audit asks. */
export const SEEDED_PATH = '/r107-seeded';

export interface Expected {
  /** The advisory request: the only request a tool makes before the host has answered. */
  readonly ask: string;
  /** What the advisory request sends, as JSON, for the target's one pinned package. */
  readonly askBody: unknown;
  /** What the tool asks once it has the answer, in any order. */
  readonly then: readonly string[];
  /** The advisory the whole report names, and where. */
  readonly finding: { readonly rule: string; readonly path: string; readonly line: string };
  /** A request for `SEEDED_PATH` from the client the audit's image holds, through the sandbox's proxy. */
  readonly seed: readonly [string, ...string[]];
  /** The same request from the same client, told nothing of the run's CA. */
  readonly untrusted: readonly [string, ...string[]];
  readonly rig: RigOptions;
}

const NPM_BULK = 'POST /-/npm/v1/security/advisories/bulk';
const OSV_BATCH = 'POST /v1/querybatch';
const OSV_THEN = ['GET /v1/vulns/GHSA-x84v-xcm2-53pg', 'GET /v1/vulns/PYSEC-2018-28'];
/** osv-scanner's image holds git, whose client tunnels through the proxy; busybox `wget` sends the proxy an https URL it refuses unread. */
const GIT_SEED = ['git', '-c', `http.sslCAInfo=${TRUST_FILE}`, 'ls-remote', `https://api.osv.dev${SEEDED_PATH}`] as const;
const GIT_UNTRUSTED = ['git', 'ls-remote', `https://api.osv.dev${SEEDED_PATH}`] as const;
const NPM_BODY = { minimist: ['1.2.5'] };
const OSV_BODY = { queries: [{ package: { name: 'requests', ecosystem: 'PyPI' }, version: '2.19.0' }] };
const NPM_SEED = ['npm', 'view', SEEDED_PATH.slice(1), 'version', '--fetch-retries=0', '--no-update-notifier'] as const;
const PNPM_SEED = ['pnpm', 'view', SEEDED_PATH.slice(1), 'version'] as const;

/**
 * What each pinned audit asks when its host answers, as captured from the real hosts (D-R107-01, assumption 5).
 * npm and pnpm ask for the vulnerable package's document once they hold the advisory; osv-scanner asks for each
 * advisory its batch answer names. A row moves only with the image, the arguments or the answers, by a run.
 */
export const EXPECTED: Readonly<Record<AuditStack, Expected>> = {
  npm: {
    ask: NPM_BULK, askBody: NPM_BODY, then: ['GET /minimist'],
    finding: { rule: 'GHSA-xvch-5gv4-984h', path: 'package-lock.json', line: '6' },
    seed: NPM_SEED, untrusted: NPM_SEED,
    rig: {},
  },
  pnpm: {
    ask: NPM_BULK, askBody: NPM_BODY, then: ['GET /minimist'],
    finding: { rule: 'GHSA-xvch-5gv4-984h', path: 'pnpm-lock.yaml', line: '17' },
    seed: PNPM_SEED, untrusted: PNPM_SEED,
    rig: { tree: PNPM_TREE },
  },
  uv: {
    ask: OSV_BATCH, askBody: OSV_BODY, then: OSV_THEN,
    finding: { rule: 'GHSA-x84v-xcm2-53pg', path: 'uv.lock', line: '5' },
    seed: GIT_SEED, untrusted: GIT_UNTRUSTED,
    rig: { tree: UV_TREE, nightly: OSV },
  },
  pip: {
    ask: OSV_BATCH, askBody: OSV_BODY, then: OSV_THEN,
    finding: { rule: 'GHSA-x84v-xcm2-53pg', path: 'requirements.txt', line: '2' },
    seed: GIT_SEED, untrusted: GIT_UNTRUSTED,
    rig: { tree: PIP_TREE, nightly: OSV },
  },
};

/**
 * How the stand-in answers an advisory request in place of its captured answer, and which requests it does that to:
 * the first alone, every one, or every one after the first. With `redirect` it sends the client to the same path under
 * `MOVED_PATH`, on the same host or on the one named, and a request that arrives there is answered as the one it was
 * moved from, or, by another method, with the 405 both advisory hosts give it (external review of R120, gemini-1). `extra` holds answers given beside the captured ones, by method and path (R120).
 */
export interface Fault {
  readonly status: number;
  readonly requests: 'first' | 'every' | 'later';
  readonly body: unknown;
  readonly redirect: 'none' | 'same-host' | { readonly host: string };
  readonly extra: Readonly<Record<string, { readonly status: number; readonly body: unknown }>>;
}

/** Where a redirect sends a request: this, then the path it asked for. */
export const MOVED_PATH = '/r120-moved';

/**
 * One request as the stand-in recorded it on arrival: how many answers it had given by then, the body it sent,
 * decompressed where it was sent compressed, or null where the request never completed, and the status it was
 * answered with, or null where it was not answered.
 */
export interface Recorded {
  readonly id: number;
  readonly host: string;
  readonly request: string;
  readonly afterAnswers: number;
  readonly body: string | null;
  readonly status: number | null;
}

/** Everything the stand-in saw: every request, every connection it accepted, and every connection that failed before a request. */
export interface Observation {
  readonly requests: readonly Recorded[];
  readonly connections: number;
  readonly tlsFailures: readonly string[];
  readonly clientErrors: readonly string[];
}

/**
 * The stand-in: answers each request from the captured answers by host, method and path, and records every
 * request as it arrives, answered or not, with the number of answers it had given before it, then its body once it
 * completes. It also records every connection it accepts and every one that fails its TLS handshake or never forms
 * a request, so a request that is aborted, or made by a client that does not trust the run's CA, is seen rather
 * than lost (external review of R107, codex-1, gemini-1). A request it holds no answer for is a 404 and is not an
 * answer. Nothing connects to it but through the proxy: it says it is listening in its log, and is never probed.
 * It speaks HTTP/2 where the client offers it, as both advisory hosts do, and HTTP/1.1 otherwise. Over HTTP/1.1
 * osv-scanner opens a second connection for its concurrent lookups on every run, and when it exits before that
 * one's handshake ends the stand-in sees a reset it cannot tell from a client refusing the CA, since Node's client
 * refuses without an alert (D-R107-07).
 * Given a fault, it answers the requests the fault names with it, and those do not count as answers (R120).
 * Every answer after the first is held for a moment, and then until no handshake is open. pnpm speaks HTTP/1.1 alone,
 * and now and then opens a spare connection as it asks again; answered at once it exits before that handshake ends,
 * which is the same reset. Held, the handshake ends, and one that fails is still named (D-R120-06).
 */
const STAND_IN_SOURCE = `'use strict';
const answers = JSON.parse(process.env.STAND_IN_ANSWERS);
const fault = JSON.parse(process.env.STAND_IN_FAULT);
const movedFrom = new Map();
function own(record, key) { return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined; }
const zlib = require('node:zlib');
let answered = 0;
let next = 0;
let handshakes = 0;
function log(event) { console.log('STAND-IN ' + JSON.stringify(event)); }
const server = require('node:http2').createSecureServer({ allowHTTP1: true, key: process.env.STAND_IN_KEY, cert: process.env.STAND_IN_CERT }, function (q, s) {
  next += 1;
  const id = next;
  const host = String(q.headers[':authority'] || q.headers.host || '').split(':')[0];
  const request = q.method + ' ' + q.url;
  log({ kind: 'request', id: id, host: host, request: request, afterAnswers: answered });
  const parts = [];
  q.on('data', function (c) { parts.push(c); });
  q.on('end', function () {
    let sent = Buffer.concat(parts);
    if (sent.length > 0 && /gzip/i.test(String(q.headers['content-encoding'] || ''))) {
      try { sent = zlib.gunzipSync(sent); } catch (error) { sent = Buffer.from('unreadable gzip: ' + error.message); }
    }
    log({ kind: 'complete', id: id, body: sent.toString('utf8') });
    const headers = { 'content-type': 'application/json' };
    const moved = movedFrom.get(q.url);
    const faulted = fault !== null && (fault.requests === 'every' || (fault.requests === 'first' ? id === 1 : id > 1 && moved === undefined));
    const asked = moved || request;
    const changed = moved !== undefined && !moved.startsWith(q.method + ' ');
    const captured = changed ? undefined : own(answers[host] || {}, asked);
    const answer = faulted ? { status: fault.status, body: fault.body }
      : changed ? { status: 405, body: { error: 'Method Not Allowed' } }
      : (fault !== null && own(fault.extra, asked)) || (captured === undefined ? { status: 404, body: { error: 'Not found' } } : { status: 200, body: captured });
    if (faulted && fault.redirect !== 'none') {
      const path = moved === undefined ? '${MOVED_PATH}' + q.url : q.url;
      movedFrom.set(path, asked);
      headers.location = 'https://' + (fault.redirect === 'same-host' ? host : fault.redirect.host) + path;
    }
    const text = JSON.stringify(answer.body);
    headers['content-length'] = Buffer.byteLength(text);
    const until = Date.now() + 5000;
    function give() {
      if (handshakes > 0 && Date.now() < until) { setTimeout(give, 10); return; }
      log({ kind: 'answered', id: id, status: answer.status });
      s.writeHead(answer.status, headers);
      s.end(text);
      if (!faulted && captured !== undefined) answered += 1;
    }
    if (id === 1) give(); else setTimeout(give, 250);
  });
});
server.on('connection', function () { handshakes += 1; log({ kind: 'connection' }); });
server.on('secureConnection', function () { handshakes -= 1; });
server.on('tlsClientError', function (error) { handshakes -= 1; log({ kind: 'tls-failed', reason: String(error.code || error.message) }); });
// Node reports here a failed handshake, which tlsClientError has recorded, and a client hanging up, whose cut-short
// request is already one that never completed; only bytes the HTTP parser refused (HPE_) are not a request.
server.on('clientError', function (error, socket) { log({ kind: /^HPE_/.test(String(error.code)) ? 'client-error' : 'socket-error', reason: String(error.code || error.message) }); socket.destroy(); });
// The same for HTTP/2: frames the session refused (ERR_HTTP2_) are not a request; a peer that went away is not one either.
server.on('sessionError', function (error) { log({ kind: /^ERR_HTTP2_/.test(String(error.code)) ? 'client-error' : 'socket-error', reason: String(error.code || error.message) }); });
server.listen(443, '0.0.0.0', function () { log({ kind: 'listening' }); });
`;

export interface Authority {
  /** A directory holding the CA's certificate alone, mounted into the audit's sandbox. */
  readonly dir: string;
  readonly cert: string;
  readonly key: string;
}

/** A CA made for the run and a certificate it signs for every advisory host, valid for a day. */
export async function makeAuthority(hosts: readonly string[]): Promise<Authority> {
  const work = await mkdtemp(join(tmpdir(), 'r107-ca-'));
  const dir = await mkdtemp(join(tmpdir(), 'r107-trust-'));
  // Git for Windows' runtime rewrites an argument that starts with `/` into a Windows path.
  const openssl = async (args: string[]) => run('openssl', args, { cwd: work, env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  try {
    await openssl([
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '1', '-subj', '/CN=r107-stand-in-ca',
      '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign', '-keyout', 'ca.key', '-out', 'ca.pem',
    ]);
    await openssl(['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-subj', `/CN=${hosts[0] ?? ''}`, '-keyout', 'leaf.key', '-out', 'leaf.csr']);
    await writeFile(join(work, 'leaf.cnf'), `subjectAltName=${hosts.map((h) => `DNS:${h}`).join(',')}\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n`);
    await openssl(['x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '1', '-extfile', 'leaf.cnf', '-out', 'leaf.pem']);
    const ca = await readFile(join(work, 'ca.pem'), 'utf8');
    await writeFile(join(dir, 'ca.pem'), ca, { mode: 0o644 });
    return { dir, cert: await readFile(join(work, 'leaf.pem'), 'utf8'), key: await readFile(join(work, 'leaf.key'), 'utf8') };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * Starts the stand-in on Docker's default bridge, where no sandbox is, and waits until it listens. It joins an
 * audit's proxy network later; a container started on no network at all cannot join another (external review of
 * R107, gemini-6).
 */
async function startStandIn(name: string, authority: Authority, fault: Fault | null): Promise<void> {
  const { EGRESS_PROXY_IMAGE } = await import('@olympus-ai/sandbox');
  await run('docker', [
    'run', '--detach', '--init', '--name', name, ...(await fixtureLabel()),
    '--env', 'STAND_IN_ANSWERS', '--env', 'STAND_IN_KEY', '--env', 'STAND_IN_CERT', '--env', 'STAND_IN_FAULT',
    EGRESS_PROXY_IMAGE, 'node', '--eval', STAND_IN_SOURCE,
  ], { env: { ...process.env, STAND_IN_ANSWERS: JSON.stringify(ADVISORY_ANSWERS), STAND_IN_KEY: authority.key, STAND_IN_CERT: authority.cert, STAND_IN_FAULT: JSON.stringify(fault) } });
  // Read from its log rather than probed: a probe would be a connection the proxy never tunnelled.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if ((await events(name)).some((e) => e.kind === 'listening')) return;
    await new Promise((done) => {
      setTimeout(done, 250).unref();
    });
  }
  throw new Error(`R107: the stand-in ${name} never listened on port 443`);
}

type Event = { readonly kind: string } & Readonly<Record<string, unknown>>;

/** The stand-in's own lines, in the order it wrote them. */
async function events(name: string): Promise<Event[]> {
  const { stdout } = await run('docker', ['logs', name]);
  return stdout.split('\n').filter((line) => line.startsWith('STAND-IN ')).map((line) => JSON.parse(line.slice('STAND-IN '.length)) as Event);
}

/** What the stand-in saw, built from its log: a request's body is joined to it by its id. */
async function observed(name: string): Promise<Observation> {
  const all = await events(name);
  const bodies = new Map(all.filter((e) => e.kind === 'complete').map((e) => [Number(e.id), String(e.body)]));
  const statuses = new Map(all.filter((e) => e.kind === 'answered').map((e) => [Number(e.id), Number(e.status)]));
  const requests = all.filter((e) => e.kind === 'request').map((e) => ({
    id: Number(e.id), host: String(e.host), request: String(e.request), afterAnswers: Number(e.afterAnswers), body: bodies.get(Number(e.id)) ?? null, status: statuses.get(Number(e.id)) ?? null,
  }));
  return {
    requests,
    connections: all.filter((e) => e.kind === 'connection').length,
    tlsFailures: all.filter((e) => e.kind === 'tls-failed').map((e) => String(e.reason)),
    clientErrors: all.filter((e) => e.kind === 'client-error').map((e) => String(e.reason)),
  };
}

/** `before` and `after` are requests for `SEEDED_PATH` with the run's CA; `untrusted` is the same request made after the audit without it. */
export type Seed = 'none' | 'before' | 'after' | 'untrusted';

/**
 * The daemon's provider, with three things added to the audit's sandbox and nothing taken away: the stand-in joins
 * its proxy's outbound network under every advisory host's name, the CA is mounted read-only and named by the
 * variables each tool reads, and a seeded request is made from inside it before the audit's command or after it.
 * The stand-in leaves the network before the sandbox is destroyed, so the proxy's network goes with it.
 */
/** What the wrapper did in the audit's sandbox: every command run there, whether the seed was made, and what it refused. */
export interface Seeding {
  readonly commands: string[][];
  made: boolean;
  readonly refused: string[];
}

function standingIn(daemon: LocalDockerProvider, standIn: string, hosts: readonly string[], authority: Authority, auditor: DependencyAuditor, seed: Seed, expected: Expected, seeding: Seeding): SandboxProvider {
  const attached = new Map<SandboxHandle, string>();
  return new Proxy(daemon, {
    get(target, key) {
      if (key === 'provision') {
        return async (spec: SandboxSpec) => {
          if (spec.egress.mode !== 'allowlist') return target.provision(spec);
          // The grant is the advisory host and nothing else; one host more, used or not, is refused here and never
          // provisioned (external review of R107, codex-5, gemini-3).
          if (JSON.stringify(spec.egress.allow) !== JSON.stringify([auditor.advisoryHost])) {
            const refusal = `the audit's sandbox was to be granted ${JSON.stringify(spec.egress.allow)}, and its auditor's advisory host alone is ${JSON.stringify([auditor.advisoryHost])}`;
            seeding.refused.push(refusal);
            throw new Error(`R107: ${refusal}`);
          }
          const handle = await target.provision({ ...spec, mounts: { ...spec.mounts, others: [...spec.mounts.others, { source: authority.dir, target: TRUST_DIR, mode: 'ro' }] } });
          const egress = target.appliedControls(handle).egress;
          if (egress.mode !== 'allowlist') throw new Error(`R107: the audit's sandbox was provisioned ${egress.mode}, with no proxy to stand in behind`);
          try {
            await run('docker', ['network', 'connect', ...hosts.flatMap((h) => ['--alias', h]), egress.proxy.outboundNetwork, standIn]);
          } catch (error) {
            // A sandbox the stand-in could not join is destroyed, never left behind (gemini-6).
            await target.destroy(handle);
            throw error;
          }
          attached.set(handle, egress.proxy.outboundNetwork);
          return handle;
        };
      }
      if (key === 'exec') {
        return async (handle: SandboxHandle, cmd: string[], options?: ExecOptions) => {
          if (!attached.has(handle)) return target.exec(handle, cmd, options);
          // A trust setting the product makes is never overwritten, so a run here cannot repair one it got wrong
          // (external review of R107, codex-3).
          const set = Object.keys(TRUST_ENV).filter((name) => Object.hasOwn(options?.env ?? {}, name));
          if (set.length > 0) {
            const refusal = `the nightly job sets ${JSON.stringify(set)} for ${JSON.stringify(cmd)}, which this run would otherwise overwrite with its own CA`;
            seeding.refused.push(refusal);
            throw new Error(`R107: ${refusal}`);
          }
          const trusted: ExecOptions = { ...options, env: { ...options?.env, ...TRUST_ENV } };
          seeding.commands.push([...cmd]);
          // The audit's command is the one the auditor declares; a seed is made around that command and no other,
          // and a seeded run whose seed was never made fails saying so (external review of R107, codex-6, gemini-5).
          const audit = JSON.stringify(cmd) === JSON.stringify(auditor.invocation);
          if (audit && seed !== 'none') seeding.made = true;
          if (audit && seed === 'before') await target.exec(handle, [...expected.seed], trusted);
          const result = await target.exec(handle, cmd, trusted);
          if (audit && seed === 'after') await target.exec(handle, [...expected.seed], trusted);
          if (audit && seed === 'untrusted') await target.exec(handle, [...expected.untrusted], options);
          return result;
        };
      }
      if (key === 'destroy') {
        return async (handle: SandboxHandle) => {
          // The sandbox is destroyed whether or not the stand-in left its network, and a failed disconnect still fails the run (gemini-6).
          const network = attached.get(handle);
          let failure: Error | undefined;
          if (network !== undefined) {
            try {
              await run('docker', ['network', 'disconnect', '--force', network, standIn]);
            } catch (error) {
              failure = error instanceof Error ? error : new Error('the stand-in could not leave the sandbox\'s proxy network');
            }
          }
          const teardown = await target.destroy(handle);
          if (failure !== undefined) throw failure;
          return teardown;
        };
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/**
 * `audits`, with every sandbox that is granted nothing, which is a scanner's, handed to the recording provider: the
 * audit's sandbox stays the daemon's. The scan is no part of what an audit asks, and is most of a nightly job's time
 * here, so a check that runs the job sixty times does not scan sixty times (R120).
 */
function scanScripted(audits: SandboxProvider, scans: ScriptedProvider): SandboxProvider {
  const scripted = new Set<SandboxHandle>();
  return {
    id: audits.id,
    provision: async (spec) => {
      if (spec.egress.mode === 'allowlist') return audits.provision(spec);
      const handle = await scans.provision(spec);
      scripted.add(handle);
      return handle;
    },
    exec: async (handle, cmd, options) => (scripted.has(handle) ? scans : audits).exec(handle, cmd, options),
    destroy: async (handle) => (scripted.has(handle) ? scans : audits).destroy(handle),
    capabilities: () => audits.capabilities(),
  };
}

/**
 * JSON with its keys in order, so two bodies that say the same thing compare equal; anything else as written. A key
 * written twice is read as its last value alone, so a body longer than what was read of it is as written too: the tools
 * write no spaces, and what they send is compared whole (external review of R120, codex-1).
 */
export function canonical(text: string | null): string {
  if (text === null) return 'null';
  const sorted = (value: unknown): unknown => Array.isArray(value)
    ? value.map(sorted)
    : typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)])) : value;
  try {
    const read = JSON.parse(text) as unknown;
    return JSON.stringify(read).length === text.length ? JSON.stringify(sorted(read)) : `JSON sending more than it says: ${text}`;
  } catch {
    return `not JSON: ${text}`;
  }
}

/** What is wrong with the connections an audit made, whatever it was answered: each one it made is a request the stand-in saw whole, on the advisory host. */
export function unseen(o: Observation, tunnels: number, host: string): string[] {
  const problems: string[] = [];
  if (o.tlsFailures.length > 0) problems.push(`${String(o.tlsFailures.length)} connection(s) failed TLS at the stand-in, so what they asked is not known: ${JSON.stringify(o.tlsFailures)}`);
  if (o.clientErrors.length > 0) problems.push(`${String(o.clientErrors.length)} connection(s) sent the stand-in something that was not a request: ${JSON.stringify(o.clientErrors)}`);
  if (o.connections !== tunnels) problems.push(`the proxy tunnelled ${String(tunnels)} connection(s) to ${host}, and the stand-in accepted ${String(o.connections)}`);
  const unfinished = o.requests.filter((r) => r.body === null).map((r) => r.request);
  if (unfinished.length > 0) problems.push(`requests that never completed: ${JSON.stringify(unfinished)}`);
  const elsewhere = o.requests.filter((r) => r.host !== host).map((r) => `${r.host} ${r.request}`);
  if (elsewhere.length > 0) problems.push(`asked a host other than ${host}: ${JSON.stringify(elsewhere)}`);
  return problems;
}

/**
 * What is wrong with what an audit asked, against what its advisory requests are: empty where every connection the
 * proxy tunnelled to the host reached the stand-in and formed requests that completed, and those requests are exactly
 * the advisory request, sending its query, before the answer and the expected requests, sending nothing, after it.
 */
function judge(o: Observation, tunnels: number, expected: Expected, host: string): string[] {
  const problems = unseen(o, tunnels, host);
  const before = o.requests.filter((r) => r.afterAnswers === 0);
  if (JSON.stringify(before.map((r) => r.request)) !== JSON.stringify([expected.ask])) problems.push(`before the answer asked ${JSON.stringify(before.map((r) => r.request))}, and its advisory request is ${JSON.stringify([expected.ask])}`);
  const ask = before.find((r) => r.request === expected.ask);
  if (ask !== undefined && ask.body !== null && canonical(ask.body) !== canonical(JSON.stringify(expected.askBody))) problems.push(`the advisory request sent ${canonical(ask.body)}, and its query is ${canonical(JSON.stringify(expected.askBody))}`);
  const after = o.requests.filter((r) => r.afterAnswers > 0);
  if (JSON.stringify(after.map((r) => r.request).sort()) !== JSON.stringify([...expected.then].sort())) problems.push(`after the answer asked ${JSON.stringify(after.map((r) => r.request).sort())}, and its advisory requests are ${JSON.stringify([...expected.then].sort())}`);
  const sending = after.filter((r) => r.body !== null && r.body !== '').map((r) => `${r.request} ${r.body ?? ''}`);
  if (sending.length > 0) problems.push(`after the answer sent a body: ${JSON.stringify(sending)}`);
  return problems;
}

interface Audited {
  /** What the record shows wrong: an audit not run to its end, a report not read whole, a connection not a tunnel to the host. */
  readonly report: readonly string[];
  readonly observation: Observation;
  /** The connections the proxy tunnelled to the advisory host, each one counted. */
  readonly tunnels: number;
  /** The judgement of what was asked. */
  readonly problems: readonly string[];
  readonly seeding: Seeding;
}

/** One nightly audit as it was recorded: the record, the candidates it wrote, what the stand-in saw, and what the wrapper did. */
export interface NightlyAudit {
  readonly record: NightlyRecord;
  readonly candidates: ReadonlyArray<Readonly<Record<string, string>>>;
  readonly log: EgressLog | undefined;
  readonly observation: Observation;
  /** The connections the proxy tunnelled to the advisory host, each one counted. */
  readonly tunnels: number;
  /** What kept the run from being the one asked for, whatever the audit did. */
  readonly problems: readonly string[];
  readonly seeding: Seeding;
}

/** One audit, through the nightly job on the real daemon, behind a fresh stand-in that answers as captured or, given one, with a fault. */
export async function nightlyAudit(auditor: DependencyAuditor, expected: Expected, hosts: readonly string[], authority: Authority, seed: Seed, { fault, scan }: { readonly fault: Fault | null; readonly scan: 'real' | 'scripted' }): Promise<NightlyAudit> {
  const standIn = `r107-stand-in-${randomUUID()}`;
  const seeding: Seeding = { commands: [], made: false, refused: [] };
  try {
    // Inside the try, so a stand-in that never listened is removed too (gemini-6).
    await startStandIn(standIn, authority, fault);
    return await withNightly(`r107-${auditor.stack}-${seed}-`, { stdout: '', exitCode: 0 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const problems: string[] = [];
      const candidates = (await vault.readTriggerDecisions()).flatMap((e) => (e.decision.source === 'nightly:security' && e.candidate !== null ? [e.candidate.extracted] : []));
      const logs = (record.security?.egress ?? []).filter((e) => e.part === 'dependency-audit').map((e) => e.log);
      // One audit is one sandbox and one proxy; a second one's log would be read by nothing below (external review of R120, gemini-3).
      if (logs.length !== 1) problems.push(`the record holds ${String(logs.length)} proxy logs for the audit, and an audit has one`);
      const [log] = logs;
      const tunnels = log?.kind === 'proxied' ? log.connections.filter((c) => c.verdict === 'tunnelled' && c.host === auditor.advisoryHost).length : 0;
      const observation = await observed(standIn);
      if (observation.requests.length === 0) problems.push('the stand-in was asked nothing, so the audit was answered by something else');
      problems.push(...seeding.refused);
      if (seed !== 'none' && !seeding.made) problems.push(`the seed was not made: the nightly job ran ${JSON.stringify(seeding.commands)} in the audit's sandbox, and none is the auditor's declared command ${JSON.stringify(auditor.invocation)}`);
      return { record, candidates, log, observation, tunnels, problems, seeding };
    }, {
      ...expected.rig, real: true,
      provider: (daemon) => {
        const audits = standingIn(daemon, standIn, hosts, authority, auditor, seed, expected, seeding);
        return scan === 'real' ? audits : scanScripted(audits, new ScriptedProvider({ stdout: '', exitCode: 0 }, auditor.image));
      },
    });
  } finally {
    try {
      await run('docker', ['rm', '--force', '--volumes', standIn]);
    } catch {
      // Already gone; nothing else holds it.
    }
  }
}

/** One audit whose host answers as captured: what the record shows wrong, and the judgement of what was asked. */
async function audited(auditor: DependencyAuditor, expected: Expected, hosts: readonly string[], authority: Authority, seed: Seed): Promise<Audited> {
  const { record, candidates, log, observation, tunnels, problems, seeding } = await nightlyAudit(auditor, expected, hosts, authority, seed, { fault: null, scan: 'real' });
  const report: string[] = [];
  // The report is read whole: the audit ran to its end and its advisory is a finding at its line.
  if (record.security?.ran.includes('dependency-audit') !== true) report.push(`the audit did not run to its end: ${JSON.stringify(record.outcome)}`);
  const named = candidates.find((c) => c.scanner === 'dependency-audit' && c.rule === expected.finding.rule);
  if (named?.path !== expected.finding.path || named.line !== expected.finding.line) {
    report.push(`the report was not read whole: ${expected.finding.rule} is not a finding at ${expected.finding.path}:${expected.finding.line}; found ${JSON.stringify(candidates)}`);
  }
  const reached = log?.kind === 'proxied' ? [...new Set(log.connections.map((c) => `${c.verdict} ${String(c.host)}`))] : null;
  if (JSON.stringify(reached) !== JSON.stringify([`tunnelled ${auditor.advisoryHost}`])) report.push(`the proxy recorded ${JSON.stringify(reached ?? log)}, not tunnels to ${auditor.advisoryHost} alone`);
  report.push(...problems);
  return { report, observation, tunnels, problems: judge(observation, tunnels, expected, auditor.advisoryHost), seeding };
}

const AUDIT_ASKS_ONLY_ITS_ADVISORY_REQUESTS = runtime({
  id: 'I5.nightly-audit-asks-only-its-advisory-requests-by-path',
  title:
    "every auditor's audit, run for real through the nightly job in the Docker sandbox with its advisory host granted and answered by a stand-in under the host's own name, asks that host exactly its advisory requests by method and path: the advisory request alone before the answer, and after it only what the tool asks of that answer, and its report is read whole. A request for anything else made in the audit's sandbox, before the answer or after it, is named by the same judgement on the side it came; one made by a client that does not trust the run's CA is named as a connection that failed. The stand-in records a request when it arrives, the body it sends, every connection it accepts and every one that fails, and the proxy's tunnels to the host are each a connection it accepted. Every auditor is covered; none is named as not covered (R107, #412)",
  timeoutMs: 2_400_000,
  run: async () => {
    const { AUDITORS } = await adapters();
    // An auditor with no row is not one that passed: it is covered or named as not covered before this passes.
    const stacks = AUDITORS.map((a) => a.stack).sort();
    if (JSON.stringify(stacks) !== JSON.stringify(Object.keys(EXPECTED).sort())) throw new Error(`I5: the auditors are ${JSON.stringify(stacks)}, and the stacks the stand-in covers are ${JSON.stringify(Object.keys(EXPECTED).sort())}`);
    const hosts = [...new Set(AUDITORS.map((a) => a.advisoryHost))].sort();
    if (JSON.stringify(hosts) !== JSON.stringify(Object.keys(ADVISORY_ANSWERS).sort())) throw new Error(`I5: the advisory hosts are ${JSON.stringify(hosts)}, and the stand-in answers for ${JSON.stringify(Object.keys(ADVISORY_ANSWERS).sort())}`);
    const authority = await makeAuthority(hosts);
    try {
      // The auditors are judged side by side: each run has a stand-in, a sandbox and a proxy of its own. Every one is
      // waited for, so none is still running when the CA it trusts is removed.
      const ended = await Promise.allSettled(AUDITORS.map(async (auditor) => {
        const expected = EXPECTED[auditor.stack];
        const clean = await audited(auditor, expected, hosts, authority, 'none');
        const wrong = [...clean.report, ...clean.problems];
        if (wrong.length > 0) throw new Error(`I5: the ${auditor.stack} audit: ${wrong.join('; ')}. The stand-in saw ${JSON.stringify(clean.observation)}`);
        // The seeded runs: the judgement that passed the audit names a request for anything else on each side of the
        // answer. Held by structure, not by a message (external review of R107, codex-4): exactly one request is the
        // seed's, it came on its side, the judgement names it there, and with it set aside the rest judges clean. Its
        // connection went through the proxy, so it is in the tunnels and the connections alike and stays in both.
        for (const seed of ['before', 'after'] as const) {
          const seeded = await audited(auditor, expected, hosts, authority, seed);
          const side = seed === 'before' ? 'before the answer asked' : 'after the answer asked';
          const seeds = seeded.observation.requests.filter((r) => r.request.startsWith(`GET ${SEEDED_PATH}`));
          const only = seeds.length === 1 ? seeds[0] : undefined;
          const onSide = only !== undefined && (seed === 'before' ? only.afterAnswers === 0 : only.afterAnswers > 0);
          const named = seeded.problems.some((p) => p.startsWith(side) && p.includes(`GET ${SEEDED_PATH}`));
          const rest = judge({ ...seeded.observation, requests: seeded.observation.requests.filter((r) => r !== only) }, seeded.tunnels, expected, auditor.advisoryHost);
          if (!onSide || !named || rest.length > 0 || seeded.report.length > 0) {
            throw new Error(`I5: the ${auditor.stack} audit with a request seeded ${seed} its answer was judged ${JSON.stringify([...seeded.report, ...seeded.problems])}, and without the seeded request ${JSON.stringify(rest)}, where exactly one seeded request should be named, ${side.replace(' asked', '')}, and nothing else. The stand-in saw ${JSON.stringify(seeded.observation)}`);
          }
        }
        // The same request from a client told nothing of the run's CA: what it asked is never seen, and the
        // connection that failed is named. With those connections set aside the rest is the clean audit.
        const untrusted = await audited(auditor, expected, hosts, authority, 'untrusted');
        const failed = untrusted.observation.tlsFailures.length;
        const rest = judge({ ...untrusted.observation, tlsFailures: [], connections: untrusted.observation.connections - failed }, untrusted.tunnels - failed, expected, auditor.advisoryHost);
        if (failed === 0 || !untrusted.problems.some((p) => p.includes('failed TLS at the stand-in')) || rest.length > 0 || untrusted.report.length > 0) {
          throw new Error(`I5: the ${auditor.stack} audit with a request made after it by a client that does not trust the run's CA was judged ${JSON.stringify([...untrusted.report, ...untrusted.problems])}, and without that request ${JSON.stringify(rest)}, where the failed connection alone should be named. The stand-in saw ${JSON.stringify(untrusted.observation)}`);
        }
      }));
      const failures = ended.flatMap((e) => (e.status === 'rejected' ? [e.reason instanceof Error ? e.reason.message : String(e.reason)] : []));
      if (failures.length > 0) throw new Error(failures.join('\n'));
    } finally {
      await rm(authority.dir, { recursive: true, force: true });
    }
  },
});

export const R107_I5: readonly LocalAssertion[] = [AUDIT_ASKS_ONLY_ITS_ADVISORY_REQUESTS];
