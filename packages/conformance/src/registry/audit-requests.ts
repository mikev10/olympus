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
import type { ExecOptions, LocalDockerProvider, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { ADVISORY_ANSWERS } from './audit-answers.js';
import { fixtureLabel } from './local-sandbox.js';
import { PNPM_TREE, recordOn, SECURITY, withNightly, type RigOptions } from './nightly.js';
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
const SEEDED_PATH = '/r107-seeded';

interface Expected {
  /** The advisory request: the only request a tool makes before the host has answered. */
  readonly ask: string;
  /** What the tool asks once it has the answer, in any order. */
  readonly then: readonly string[];
  /** The advisory the whole report names, and where. */
  readonly finding: { readonly rule: string; readonly path: string; readonly line: string };
  /** A request for `SEEDED_PATH` from the client the audit's image holds, through the sandbox's proxy. */
  readonly seed: readonly [string, ...string[]];
  readonly rig: RigOptions;
}

const NPM_BULK = 'POST /-/npm/v1/security/advisories/bulk';
const OSV_BATCH = 'POST /v1/querybatch';
const OSV_THEN = ['GET /v1/vulns/GHSA-x84v-xcm2-53pg', 'GET /v1/vulns/PYSEC-2018-28'];
/** osv-scanner's image holds git, whose client tunnels through the proxy; busybox `wget` sends the proxy an https URL it refuses unread. */
const GIT_SEED = ['git', '-c', `http.sslCAInfo=${TRUST_FILE}`, 'ls-remote', `https://api.osv.dev${SEEDED_PATH}`] as const;

/**
 * What each pinned audit asks when its host answers, as captured from the real hosts (D-R107-01, assumption 5).
 * npm and pnpm ask for the vulnerable package's document once they hold the advisory; osv-scanner asks for each
 * advisory its batch answer names. A row moves only with the image, the arguments or the answers, by a run.
 */
const EXPECTED: Readonly<Record<AuditStack, Expected>> = {
  npm: {
    ask: NPM_BULK, then: ['GET /minimist'],
    finding: { rule: 'GHSA-xvch-5gv4-984h', path: 'package-lock.json', line: '6' },
    seed: ['npm', 'view', SEEDED_PATH.slice(1), 'version', '--fetch-retries=0', '--no-update-notifier'],
    rig: {},
  },
  pnpm: {
    ask: NPM_BULK, then: ['GET /minimist'],
    finding: { rule: 'GHSA-xvch-5gv4-984h', path: 'pnpm-lock.yaml', line: '17' },
    seed: ['pnpm', 'view', SEEDED_PATH.slice(1), 'version'],
    rig: { tree: PNPM_TREE },
  },
  uv: {
    ask: OSV_BATCH, then: OSV_THEN,
    finding: { rule: 'GHSA-x84v-xcm2-53pg', path: 'uv.lock', line: '5' },
    seed: GIT_SEED,
    rig: { tree: UV_TREE, nightly: OSV },
  },
  pip: {
    ask: OSV_BATCH, then: OSV_THEN,
    finding: { rule: 'GHSA-x84v-xcm2-53pg', path: 'requirements.txt', line: '2' },
    seed: GIT_SEED,
    rig: { tree: PIP_TREE, nightly: OSV },
  },
};

/** One request as the stand-in recorded it: how many answers it had given when the request arrived. */
interface Recorded {
  readonly host: string;
  readonly request: string;
  readonly afterAnswers: number;
}

/**
 * The stand-in: answers each request from the captured answers by host, method and path, and records every
 * request, answered or not, with the number of answers it had given before it. A request it holds no answer for is
 * a 404 and is not an answer.
 */
const STAND_IN_SOURCE = `'use strict';
const answers = JSON.parse(process.env.STAND_IN_ANSWERS);
let answered = 0;
require('node:https').createServer({ key: process.env.STAND_IN_KEY, cert: process.env.STAND_IN_CERT }, function (q, s) {
  const before = answered;
  q.resume();
  q.on('end', function () {
    const host = String(q.headers.host || '').split(':')[0];
    const request = q.method + ' ' + q.url;
    const body = Object.prototype.hasOwnProperty.call(answers[host] || {}, request) ? answers[host][request] : undefined;
    console.log('STAND-IN ' + JSON.stringify({ host: host, request: request, afterAnswers: before }));
    const text = body === undefined ? '{"error":"Not found"}' : JSON.stringify(body);
    s.writeHead(body === undefined ? 404 : 200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
    s.end(text);
    if (body !== undefined) answered += 1;
  });
}).listen(443, '0.0.0.0');
`;

interface Authority {
  /** A directory holding the CA's certificate alone, mounted into the audit's sandbox. */
  readonly dir: string;
  readonly cert: string;
  readonly key: string;
}

/** A CA made for the run and a certificate it signs for every advisory host, valid for a day. */
async function makeAuthority(hosts: readonly string[]): Promise<Authority> {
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

/** Starts the stand-in, on no network yet, and waits until it answers on its port. */
async function startStandIn(name: string, authority: Authority): Promise<void> {
  const { EGRESS_PROXY_IMAGE } = await import('@olympus-ai/sandbox');
  await run('docker', [
    'run', '--detach', '--init', '--name', name, ...(await fixtureLabel()),
    '--env', 'STAND_IN_ANSWERS', '--env', 'STAND_IN_KEY', '--env', 'STAND_IN_CERT',
    EGRESS_PROXY_IMAGE, 'node', '--eval', STAND_IN_SOURCE,
  ], { env: { ...process.env, STAND_IN_ANSWERS: JSON.stringify(ADVISORY_ANSWERS), STAND_IN_KEY: authority.key, STAND_IN_CERT: authority.cert } });
  const probe = "require('node:net').connect(443, '127.0.0.1').on('connect', function () { process.exit(0); }).on('error', function () { process.exit(1); });";
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await run('docker', ['exec', name, 'node', '--eval', probe]);
      return;
    } catch {
      await new Promise((done) => {
        setTimeout(done, 250).unref();
      });
    }
  }
  throw new Error(`R107: the stand-in ${name} never listened on port 443`);
}

/** Every request the stand-in recorded, in the order it received them. */
async function recorded(name: string): Promise<Recorded[]> {
  const { stdout } = await run('docker', ['logs', name]);
  return stdout.split('\n').filter((line) => line.startsWith('STAND-IN ')).map((line) => JSON.parse(line.slice('STAND-IN '.length)) as Recorded);
}

type Seed = 'none' | 'before' | 'after';

/**
 * The daemon's provider, with three things added to the audit's sandbox and nothing taken away: the stand-in joins
 * its proxy's outbound network under every advisory host's name, the CA is mounted read-only and named by the
 * variables each tool reads, and a seeded request is made from inside it before the audit's command or after it.
 * The stand-in leaves the network before the sandbox is destroyed, so the proxy's network goes with it.
 */
function standingIn(daemon: LocalDockerProvider, standIn: string, hosts: readonly string[], authority: Authority, auditor: DependencyAuditor, seed: Seed, seedCommand: readonly string[]): SandboxProvider {
  const attached = new Map<SandboxHandle, string>();
  return new Proxy(daemon, {
    get(target, key) {
      if (key === 'provision') {
        return async (spec: SandboxSpec) => {
          if (spec.egress.mode !== 'allowlist') return target.provision(spec);
          const handle = await target.provision({ ...spec, mounts: { ...spec.mounts, others: [...spec.mounts.others, { source: authority.dir, target: TRUST_DIR, mode: 'ro' }] } });
          const egress = target.appliedControls(handle).egress;
          if (egress.mode !== 'allowlist') throw new Error(`R107: the audit's sandbox was provisioned ${egress.mode}, with no proxy to stand in behind`);
          await run('docker', ['network', 'connect', ...hosts.flatMap((h) => ['--alias', h]), egress.proxy.outboundNetwork, standIn]);
          attached.set(handle, egress.proxy.outboundNetwork);
          return handle;
        };
      }
      if (key === 'exec') {
        return async (handle: SandboxHandle, cmd: string[], options?: ExecOptions) => {
          if (!attached.has(handle)) return target.exec(handle, cmd, options);
          const trusted: ExecOptions = { ...options, env: { ...options?.env, ...TRUST_ENV } };
          const audit = JSON.stringify(cmd) === JSON.stringify(auditor.invocation);
          if (audit && seed === 'before') await target.exec(handle, [...seedCommand], trusted);
          const result = await target.exec(handle, cmd, trusted);
          if (audit && seed === 'after') await target.exec(handle, [...seedCommand], trusted);
          return result;
        };
      }
      if (key === 'destroy') {
        return async (handle: SandboxHandle) => {
          const network = attached.get(handle);
          if (network !== undefined) await run('docker', ['network', 'disconnect', '--force', network, standIn]);
          return target.destroy(handle);
        };
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/**
 * What is wrong with what an audit asked, against what its advisory requests are: empty where the recorded
 * requests are exactly the advisory request before the answer and the expected requests after it.
 */
function judge(requests: readonly Recorded[], expected: Expected, host: string): string[] {
  const problems: string[] = [];
  const elsewhere = requests.filter((r) => r.host !== host).map((r) => `${r.host} ${r.request}`);
  if (elsewhere.length > 0) problems.push(`asked a host other than ${host}: ${JSON.stringify(elsewhere)}`);
  const before = requests.filter((r) => r.afterAnswers === 0).map((r) => r.request);
  if (JSON.stringify(before) !== JSON.stringify([expected.ask])) problems.push(`before the answer asked ${JSON.stringify(before)}, and its advisory request is ${JSON.stringify([expected.ask])}`);
  const after = requests.filter((r) => r.afterAnswers > 0).map((r) => r.request).sort();
  if (JSON.stringify(after) !== JSON.stringify([...expected.then].sort())) problems.push(`after the answer asked ${JSON.stringify(after)}, and its advisory requests are ${JSON.stringify([...expected.then].sort())}`);
  return problems;
}

/** One audit, through the nightly job on the real daemon, behind a fresh stand-in: what it recorded, and the record. */
async function audited(auditor: DependencyAuditor, expected: Expected, hosts: readonly string[], authority: Authority, seed: Seed): Promise<{ requests: Recorded[]; problems: string[] }> {
  const standIn = `r107-stand-in-${randomUUID()}`;
  await startStandIn(standIn, authority);
  try {
    return await withNightly(`r107-${auditor.stack}-${seed}-`, { stdout: '', exitCode: 0 }, async ({ vault, intake, policy }) => {
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const problems: string[] = [];
      // The report is read whole: the audit ran to its end and its advisory is a finding at its line.
      if (record.security?.ran.includes('dependency-audit') !== true) problems.push(`the audit did not run to its end: ${JSON.stringify(record.outcome)}`);
      const candidates = (await vault.readTriggerDecisions()).flatMap((e) => (e.decision.source === 'nightly:security' && e.candidate !== null ? [e.candidate.extracted] : []));
      const named = candidates.find((c) => c.scanner === 'dependency-audit' && c.rule === expected.finding.rule);
      if (named?.path !== expected.finding.path || named.line !== expected.finding.line) {
        problems.push(`the report was not read whole: ${expected.finding.rule} is not a finding at ${expected.finding.path}:${expected.finding.line}; found ${JSON.stringify(candidates)}`);
      }
      const log = record.security?.egress.find((e) => e.part === 'dependency-audit')?.log;
      const reached = log?.kind === 'proxied' ? [...new Set(log.connections.map((c) => `${c.verdict} ${String(c.host)}`))] : null;
      if (JSON.stringify(reached) !== JSON.stringify([`tunnelled ${auditor.advisoryHost}`])) problems.push(`the proxy recorded ${JSON.stringify(reached ?? log)}, not tunnels to ${auditor.advisoryHost} alone`);
      const requests = await recorded(standIn);
      if (requests.length === 0) problems.push('the stand-in was asked nothing, so the audit was answered by something else');
      return { requests, problems: [...problems, ...judge(requests, expected, auditor.advisoryHost)] };
    }, { ...expected.rig, real: true, provider: (daemon) => standingIn(daemon, standIn, hosts, authority, auditor, seed, expected.seed) });
  } finally {
    try {
      await run('docker', ['rm', '--force', '--volumes', standIn]);
    } catch {
      // Already gone; nothing else holds it.
    }
  }
}

const AUDIT_ASKS_ONLY_ITS_ADVISORY_REQUESTS = runtime({
  id: 'I5.nightly-audit-asks-only-its-advisory-requests-by-path',
  title:
    "every auditor's audit, run for real through the nightly job in the Docker sandbox with its advisory host granted and answered by a stand-in under the host's own name, asks that host exactly its advisory requests by method and path: the advisory request alone before the answer, and after it only what the tool asks of that answer, and its report is read whole. A request for anything else made in the audit's sandbox, before the answer or after it, is named by the same judgement on the side it came. Every auditor is covered; none is named as not covered (R107, #412)",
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
      for (const auditor of AUDITORS) {
        const expected = EXPECTED[auditor.stack];
        const clean = await audited(auditor, expected, hosts, authority, 'none');
        if (clean.problems.length > 0) throw new Error(`I5: the ${auditor.stack} audit: ${clean.problems.join('; ')}. The stand-in recorded ${JSON.stringify(clean.requests)}`);
        // The seeded runs: the judgement that passed the audit names a request for anything else on each side of the answer.
        for (const seed of ['before', 'after'] as const) {
          const seeded = await audited(auditor, expected, hosts, authority, seed);
          const side = seed === 'before' ? 'before the answer asked' : 'after the answer asked';
          const named = seeded.problems.filter((p) => p.startsWith(side) && p.includes(`GET ${SEEDED_PATH}`));
          const other = seeded.problems.filter((p) => !named.includes(p));
          if (named.length !== 1 || other.length > 0) {
            throw new Error(`I5: the ${auditor.stack} audit with a request seeded ${seed} its answer was judged ${JSON.stringify(seeded.problems)}, where the seeded request alone should be named, ${side.replace(' asked', '')}. The stand-in recorded ${JSON.stringify(seeded.requests)}`);
          }
        }
      }
    } finally {
      await rm(authority.dir, { recursive: true, force: true });
    }
  },
});

export const R107_I5: readonly LocalAssertion[] = [AUDIT_ASKS_ONLY_ITS_ADVISORY_REQUESTS];
