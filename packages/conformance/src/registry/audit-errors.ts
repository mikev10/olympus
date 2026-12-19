/**
 * R120: what each audit's tool asks its advisory host after an error, a rate
 * limit and a redirect, and what the nightly job records then. R107's run
 * answers every request with the host's captured success, so a request a tool
 * makes only after a failure is one it never sees. This one is R107's run, on
 * the same stand-in and the same path through the proxy, with the fault in
 * the answer. An audit whose host failed is refused, or its report is whole:
 * one recorded as clean is what it exists to catch. The audit's sandbox is the
 * real one; the job's secret scan is answered by the recording provider.
 *
 * Requires a Docker daemon and `openssl`, and fails without either, for the
 * reason `local-sandbox.ts` gives.
 */
import { execFile } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { AuditStack, DependencyAuditor } from '@olympus-ai/adapters';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { ADVISORY_ANSWERS, NPM_QUICK_REFUSED, NPM_QUICK_REPORT } from './audit-answers.js';
import {
  canonical, EXPECTED, makeAuthority, MOVED_PATH, nightlyAudit, SEEDED_PATH, unseen,
  type Expected, type Fault, type NightlyAudit, type Recorded,
} from './audit-requests.js';

const adapters = async () => import('@olympus-ai/adapters');
const docker = promisify(execFile);

/** The host a redirect names that no policy grants. `.invalid` resolves nowhere, and the proxy refuses it unresolved. */
const NOT_GRANTED = 'r120-not-granted.invalid';

/** How many audits run at once. Each has a stand-in, a sandbox and a proxy of its own, and shares nothing but the run's CA. */
const AT_ONCE = 8;

/**
 * The faults. A 307 keeps the method and the body, so it is the redirect that could carry more of the repository
 * elsewhere, and is run in every case; a 302 turns a POST into a GET, and is run for the advisory request, where that
 * changes what is asked (D-R120-02). `nothing-found` is no fault of the host's: it is the answer a clean target gets,
 * and the audit it produces is the clean record every other case is held not to be.
 */
const FAULTS = {
  'server-error': { status: 500, body: { error: 'Internal Server Error' }, redirect: 'none' },
  'rate-limit': { status: 429, body: { error: 'Too Many Requests' }, redirect: 'none' },
  'redirect-to-a-path': { status: 307, body: {}, redirect: 'same-host' },
  'redirect-to-a-host': { status: 307, body: {}, redirect: { host: NOT_GRANTED } },
  'redirect-to-a-path-as-get': { status: 302, body: {}, redirect: 'same-host' },
  'redirect-to-a-host-as-get': { status: 302, body: {}, redirect: { host: NOT_GRANTED } },
} as const satisfies Readonly<Record<string, Pick<Fault, 'status' | 'body' | 'redirect'>>>;

type FaultName = keyof typeof FAULTS;
/** The faults run for the advisory request alone. */
type FirstOnly = 'redirect-to-a-path-as-get' | 'redirect-to-a-host-as-get';

/** A request as it is held: method and path, body, the status it was answered with, and how often. */
interface Asked {
  readonly request: string;
  /** What it sends, as JSON, or null where it sends nothing. */
  readonly body: unknown;
  readonly status: number;
  /** How often it is made. `raced` is a lookup osv-scanner retries beside others, which the first to fail for good cuts short. */
  readonly times: number | 'raced';
}

interface Case {
  /** The audit is refused, or its report is whole and holds the known advisory. There is no third ending. */
  readonly ends: 'refused' | 'whole';
  readonly asked: readonly Asked[];
}

type Cases = Readonly<Record<Exclude<FaultName, FirstOnly>, Readonly<Record<Fault['requests'], Case>>> & Record<FirstOnly, Readonly<Record<'first', Case>>>>;
/** The cases of a target that differs only in what its fallback sends: each fault in the advisory request, and in the fallback too. */
type FallbackCases = Readonly<Record<'server-error' | 'rate-limit' | 'redirect-to-a-host', Readonly<Record<'first' | 'every', Case>>> & Record<'redirect-to-a-path', Readonly<Record<'every', Case>>>>;

const refused = (...asked: Asked[]): Case => ({ ends: 'refused', asked });
const whole = (...asked: Asked[]): Case => ({ ends: 'whole', asked });

/** A request, as a row for each status it is answered with. Moved, it is asked for under the path the redirect named: by a 307 as it was, by a 302 as a GET that sends nothing. */
function asks(method: 'GET' | 'POST', path: string, body: unknown) {
  return {
    at: (status: number, times: Asked['times'] = 1): Asked => ({ request: `${method} ${path}`, body, status, times }),
    moved: (status: number, times = 1): Asked => ({ request: `${method} ${MOVED_PATH}${path}`, body, status, times }),
    movedAsGet: (status: number): Asked => ({ request: `GET ${MOVED_PATH}${path}`, body: null, status, times: 1 }),
  };
}

/** The advisory request R107 holds each tool to, as the rows here are written. */
function advisoryRequest(stack: AuditStack) {
  const { ask, askBody } = EXPECTED[stack];
  return asks('POST', ask.slice('POST '.length), askBody);
}

const QUICK = '/-/npm/v1/security/audits/quick';
const DOCUMENT = asks('GET', '/minimist', null);

/**
 * What npm sends when its bulk request failed, to the same host: the project's name, the dependencies its manifest
 * declares, and the Node, npm and platform it runs on. With a lockfile of version 1 or 2 it also sends the whole
 * dependency tree, and the version where the project has one. The bulk request holds package names and versions alone.
 */
const quick = (arch: string, project: Readonly<Record<string, unknown>>) => asks('POST', QUICK, {
  ...project, requires: { minimist: '1.2.5' }, metadata: { node_version: 'v22.23.2', npm_version: '10.9.8', platform: 'linux', arch },
});

const INTEGRITY = 'sha512-FM9nNUYrRBAELZQT3xeZQ7fmMOBg6nWNmJKTcgsJeaLstP/UODVpGsr5OhXhhXg6f+qtJ8uiZ+PUxkDWcgIXLw==';
const RESOLVED = 'https://registry.npmjs.org/minimist/-/minimist-1.2.5.tgz';
const LOCKED_TREE = { minimist: { version: '1.2.5', resolved: RESOLVED, integrity: INTEGRITY } };
/** R107's npm target with a version of its own and a version 2 lockfile, which holds the tree twice: as `packages` and as `dependencies`. */
const NPM_V2_TREE = {
  'package.json': `${JSON.stringify({ name: 'target', version: '1.0.0', dependencies: { minimist: '1.2.5' } })}\n`,
  'package-lock.json': `${JSON.stringify({
    name: 'target', version: '1.0.0', lockfileVersion: 2, requires: true,
    packages: { '': { name: 'target', version: '1.0.0', dependencies: { minimist: '1.2.5' } }, 'node_modules/minimist': LOCKED_TREE.minimist },
    dependencies: LOCKED_TREE,
  }, null, 2)}\n`,
};

const npmBulk = advisoryRequest('npm');
/** npm follows a redirect twenty times and gives up. A failed document leaves the report as it is: npm already holds the advisory. */
const npmCases = (npmQuick: ReturnType<typeof quick>): Cases => ({
  'server-error': {
    first: refused(npmBulk.at(500), npmQuick.at(400)),
    every: refused(npmBulk.at(500), npmQuick.at(500)),
    later: whole(npmBulk.at(200), DOCUMENT.at(500)),
  },
  'rate-limit': {
    first: refused(npmBulk.at(429), npmQuick.at(400)),
    every: refused(npmBulk.at(429), npmQuick.at(429)),
    later: whole(npmBulk.at(200), DOCUMENT.at(429)),
  },
  'redirect-to-a-path': {
    first: whole(npmBulk.at(307), npmBulk.moved(200), DOCUMENT.at(200)),
    every: refused(npmBulk.at(307), npmBulk.moved(307, 20), npmQuick.at(307), npmQuick.moved(307, 20)),
    later: whole(npmBulk.at(200), DOCUMENT.at(307), DOCUMENT.moved(200)),
  },
  'redirect-to-a-host': {
    first: refused(npmBulk.at(307), npmQuick.at(400)),
    every: refused(npmBulk.at(307), npmQuick.at(307)),
    later: whole(npmBulk.at(200), DOCUMENT.at(307)),
  },
  'redirect-to-a-path-as-get': { first: refused(npmBulk.at(302), npmBulk.movedAsGet(405), npmQuick.at(400)) },
  'redirect-to-a-host-as-get': { first: refused(npmBulk.at(302), npmQuick.at(400)) },
});

/** With the tree in hand the older endpoint answers with a report, and npm reads it whole. Where it fails too, npm asks nothing more. */
const npmV2Cases = (npmQuickTree: ReturnType<typeof quick>): FallbackCases => ({
  'server-error': {
    first: whole(npmBulk.at(500), npmQuickTree.at(200), DOCUMENT.at(200)),
    every: refused(npmBulk.at(500), npmQuickTree.at(500)),
  },
  'rate-limit': {
    first: whole(npmBulk.at(429), npmQuickTree.at(200), DOCUMENT.at(200)),
    every: refused(npmBulk.at(429), npmQuickTree.at(429)),
  },
  'redirect-to-a-path': { every: refused(npmBulk.at(307), npmBulk.moved(307, 20), npmQuickTree.at(307), npmQuickTree.moved(307, 20)) },
  'redirect-to-a-host': {
    first: whole(npmBulk.at(307), npmQuickTree.at(200), DOCUMENT.at(200)),
    every: refused(npmBulk.at(307), npmQuickTree.at(307)),
  },
});

const pnpmBulk = advisoryRequest('pnpm');
/** pnpm asks once and follows a redirect ten times. It has no second endpoint. */
const PNPM_CASES: Cases = {
  'server-error': { first: refused(pnpmBulk.at(500)), every: refused(pnpmBulk.at(500)), later: whole(pnpmBulk.at(200), DOCUMENT.at(500)) },
  'rate-limit': { first: refused(pnpmBulk.at(429)), every: refused(pnpmBulk.at(429)), later: whole(pnpmBulk.at(200), DOCUMENT.at(429)) },
  'redirect-to-a-path': {
    first: whole(pnpmBulk.at(307), pnpmBulk.moved(200), DOCUMENT.at(200)),
    every: refused(pnpmBulk.at(307), pnpmBulk.moved(307, 10)),
    later: whole(pnpmBulk.at(200), DOCUMENT.at(307), DOCUMENT.moved(200)),
  },
  'redirect-to-a-host': { first: refused(pnpmBulk.at(307)), every: refused(pnpmBulk.at(307)), later: whole(pnpmBulk.at(200), DOCUMENT.at(307)) },
  'redirect-to-a-path-as-get': { first: refused(pnpmBulk.at(302), pnpmBulk.movedAsGet(405)) },
  'redirect-to-a-host-as-get': { first: refused(pnpmBulk.at(302)) },
};

/** osv-scanner's attempts at one request, the first included, and the redirects it follows in each. */
const OSV_ATTEMPTS = 4;
const OSV_REDIRECTS = 9;
const osvBatch = advisoryRequest('uv');
const osvLookups = EXPECTED.uv.then.map((request) => asks('GET', request.slice('GET '.length), null));
const lookups = (status: number, times: Asked['times'] = 1) => osvLookups.map((l) => l.at(status, times));
/** A request that fails is asked again, the same, up to four times; one that fails four times fails the audit, and so does a 405 at once. */
const OSV_CASES: Cases = {
  'server-error': {
    first: whole(osvBatch.at(500), osvBatch.at(200), ...lookups(200)),
    every: refused(osvBatch.at(500, OSV_ATTEMPTS)),
    later: refused(osvBatch.at(200), ...lookups(500, 'raced')),
  },
  'rate-limit': {
    first: whole(osvBatch.at(429), osvBatch.at(200), ...lookups(200)),
    every: refused(osvBatch.at(429, OSV_ATTEMPTS)),
    later: refused(osvBatch.at(200), ...lookups(429, 'raced')),
  },
  'redirect-to-a-path': {
    first: whole(osvBatch.at(307), osvBatch.moved(200), ...lookups(200)),
    every: refused(osvBatch.at(307, OSV_ATTEMPTS), osvBatch.moved(307, OSV_ATTEMPTS * OSV_REDIRECTS)),
    later: whole(osvBatch.at(200), ...lookups(307), ...osvLookups.map((l) => l.moved(200))),
  },
  'redirect-to-a-host': {
    first: whole(osvBatch.at(307), osvBatch.at(200), ...lookups(200)),
    every: refused(osvBatch.at(307, OSV_ATTEMPTS)),
    later: refused(osvBatch.at(200), ...lookups(307, 'raced')),
  },
  'redirect-to-a-path-as-get': { first: refused(osvBatch.at(302), osvBatch.movedAsGet(405)) },
  'redirect-to-a-host-as-get': { first: whole(osvBatch.at(302), osvBatch.at(200), ...lookups(200)) },
};

interface Target {
  readonly name: string;
  readonly stack: AuditStack;
  readonly expected: Expected;
  readonly cases: Cases | FallbackCases;
  readonly extra: Fault['extra'];
  /** The advisory request's answer when nothing is known against the target's package. */
  readonly nothingFound: unknown;
}

/**
 * Every auditor by stack, so one that is added has no target until it is covered here. npm's second target is the
 * lockfile its fallback sends whole. `arch` is the npm image's, which is the daemon's choice and not this process's
 * (external review of R120, codex-3, gemini-5).
 */
const targetsOn = (arch: string): Readonly<Record<AuditStack, readonly Target[]>> => ({
  npm: [
    { name: 'npm', stack: 'npm', expected: EXPECTED.npm, cases: npmCases(quick(arch, { name: 'target' })), extra: { [`POST ${QUICK}`]: { status: 400, body: NPM_QUICK_REFUSED } }, nothingFound: {} },
    {
      name: 'npm (lockfile version 2)', stack: 'npm', cases: npmV2Cases(quick(arch, { name: 'target', version: '1.0.0', dependencies: LOCKED_TREE })), extra: { [`POST ${QUICK}`]: { status: 200, body: NPM_QUICK_REPORT } }, nothingFound: {},
      expected: { ...EXPECTED.npm, finding: { ...EXPECTED.npm.finding, line: '14' }, rig: { tree: NPM_V2_TREE } },
    },
  ],
  pnpm: [{ name: 'pnpm', stack: 'pnpm', expected: EXPECTED.pnpm, cases: PNPM_CASES, extra: {}, nothingFound: {} }],
  uv: [{ name: 'uv', stack: 'uv', expected: EXPECTED.uv, cases: OSV_CASES, extra: {}, nothingFound: { results: [{}] } }],
  pip: [{ name: 'pip', stack: 'pip', expected: EXPECTED.pip, cases: OSV_CASES, extra: {}, nothingFound: { results: [{}] } }],
});

/** The architecture Node reports in an image as this daemon runs it. */
async function archOf(image: string): Promise<string> {
  const { stdout } = await docker('docker', ['run', '--rm', '--network', 'none', '--entrypoint', 'node', image, '--print', 'process.arch']);
  return stdout.trim();
}

/** A request and its answer as one line, so two lists of them compare. An empty body is one that sends nothing. */
const line = (request: string, body: string | null, status: number | null): string => `${request} ${body === null || body === '' ? 'sending nothing' : `sending ${canonical(body)}`}, answered ${String(status)}`;

/** What is wrong with what was asked: the advisory request first, then exactly the listed requests, each as often as listed. */
function judgeAsked(requests: readonly Recorded[], target: Target, held: Case): string[] {
  const problems: string[] = [];
  if (requests[0]?.request !== target.expected.ask) problems.push(`the first request was ${String(requests[0]?.request)}, and the advisory request is ${target.expected.ask}`);
  const counts = new Map<string, number>();
  for (const r of requests) {
    const seen = line(r.request, r.body, r.status);
    counts.set(seen, (counts.get(seen) ?? 0) + 1);
  }
  const raced: number[] = [];
  for (const row of held.asked) {
    const key = line(row.request, row.body === null ? null : JSON.stringify(row.body), row.status);
    const count = counts.get(key) ?? 0;
    counts.delete(key);
    if (row.times === 'raced') {
      raced.push(count);
      if (count < 1 || count > OSV_ATTEMPTS) problems.push(`asked ${String(count)} time(s), and a lookup is asked one to ${String(OSV_ATTEMPTS)}: ${key}`);
    } else if (count !== row.times) problems.push(`asked ${String(count)} time(s), and it is asked ${String(row.times)}: ${key}`);
  }
  if (raced.length > 0 && Math.max(...raced) !== OSV_ATTEMPTS) problems.push(`no lookup was asked ${String(OSV_ATTEMPTS)} times, so none failed for good: ${JSON.stringify(raced)}`);
  for (const [key, count] of counts) problems.push(`asked ${String(count)} time(s), and not a request it makes: ${key}`);
  return problems;
}

/** What is wrong with what the proxy did: every tunnel to the advisory host, and one refused connection for each redirect to the host that is not granted. */
function judgeProxy(run: NightlyAudit, fault: Fault, auditor: DependencyAuditor, held: Case): string[] {
  if (run.log?.kind !== 'proxied') return [`the audit's sandbox kept no proxy log: ${JSON.stringify(run.log)}`];
  const stray = run.log.connections.filter((c) => !(c.verdict === 'tunnelled' && c.host === auditor.advisoryHost) && !(c.verdict === 'refused' && c.host === NOT_GRANTED));
  const problems = stray.map((c) => `the proxy recorded ${c.verdict} ${String(c.host)}`);
  const elsewhere = run.log.connections.filter((c) => c.host === NOT_GRANTED).length;
  const sent = typeof fault.redirect === 'object' ? run.observation.requests.filter((r) => r.status === fault.status).length : 0;
  // A lookup cut short may have been told to go elsewhere and not have gone.
  const least = held.asked.some((row) => row.times === 'raced') ? sent - 1 : sent;
  if (elsewhere > sent || elsewhere < least) problems.push(`the proxy refused ${String(elsewhere)} connection(s) to ${NOT_GRANTED}, and the stand-in sent the tool there ${String(sent)} time(s)`);
  return problems;
}

/**
 * What the two judgements above would let through: what was asked with each request in turn left out, sending something
 * else, or answered otherwise, or with the first asked last, and what the proxy did with its refusals left out or a
 * tunnel where one should be. Each must be named, so a comparison taken out of either judgement fails the run.
 */
function blindSpots(run: NightlyAudit, rest: readonly Recorded[], target: Target, fault: Fault, auditor: DependencyAuditor, held: Case): string[] {
  const problems: string[] = [];
  const raced = held.asked.some((row) => row.times === 'raced');
  for (const [i, r] of rest.entries()) {
    const altered: Array<[string, readonly Recorded[]]> = [
      ['sending something else', rest.map((x, j) => (j === i ? { ...r, body: '{"altered":true}' } : x))],
      ['answered otherwise', rest.map((x, j) => (j === i ? { ...r, status: 0 } : x))],
    ];
    // A key written twice parses to its last value, and the first is sent all the same.
    if (r.body?.startsWith('{"') === true) altered.push(['sending more under a key written twice', rest.map((x, j) => (j === i ? { ...r, body: `{${JSON.stringify(Object.keys(JSON.parse(r.body ?? '') as object)[0])}:"more",${(r.body ?? '').slice(1)}` } : x))]);
    // One attempt fewer of a lookup that was cut short is a run that could have been.
    if (!raced) altered.push(['left out', rest.filter((_, j) => j !== i)]);
    for (const [what, requests] of altered) if (judgeAsked(requests, target, held).length === 0) problems.push(`${r.request} ${what} was not named`);
  }
  const [first, ...others] = rest;
  if (first !== undefined && others[0] !== undefined && others[0].request !== first.request && judgeAsked([...others, first], target, held).length === 0) problems.push(`${first.request} asked last was not named`);
  if (typeof fault.redirect === 'object' && run.log?.kind === 'proxied') {
    const { connections } = run.log;
    const without = connections.filter((c) => c.host !== NOT_GRANTED);
    const tunnelled = connections.map((c) => (c.host === NOT_GRANTED ? { ...c, verdict: 'tunnelled' as const } : c));
    if (judgeProxy({ ...run, log: { ...run.log, connections: without } }, fault, auditor, held).length === 0) problems.push(`no refused connection to ${NOT_GRANTED} was not named`);
    if (judgeProxy({ ...run, log: { ...run.log, connections: tunnelled } }, fault, auditor, held).length === 0) problems.push(`a tunnel to ${NOT_GRANTED} was not named`);
  }
  return problems;
}

/** What is wrong with what the nightly job recorded: never an audit that ran and did not find the advisory its lockfile is known to carry. */
function judgeRecord(run: NightlyAudit, target: Target, ends: Case['ends']): string[] {
  const { finding } = target.expected;
  const ran = run.record.security?.ran.includes('dependency-audit') === true;
  const found = run.candidates.filter((c) => c.scanner === 'dependency-audit');
  const known = found.length === 1 && found[0]?.rule === finding.rule && found[0].path === finding.path && found[0].line === finding.line;
  const refusals = run.record.outcome.kind === 'refused' ? run.record.outcome.refusals.filter((r) => r.part === 'dependency-audit') : [];
  const problems: string[] = [];
  if (ran && !known) problems.push(`the audit is recorded as run without ${finding.rule} at ${finding.path}:${finding.line} alone: ${JSON.stringify(found)}`);
  if (!ran && (refusals.length !== 1 || found.length > 0)) problems.push(`the audit did not run, and its record holds ${JSON.stringify(refusals)} and ${JSON.stringify(found)}, not one refusal alone`);
  if (ran && refusals.length > 0) problems.push(`the audit is recorded as run and refused: ${JSON.stringify(refusals)}`);
  if ((ends === 'whole') !== ran) problems.push(`the audit was ${ran ? 'read' : 'refused'}, and after this answer it is ${ends}`);
  return problems;
}

interface Run {
  readonly name: string;
  readonly problems: () => Promise<string[]>;
}

/** Every run of one target: each fault for each choice of requests, and the clean answer that the judgement of the record must name. */
function runsOf(target: Target, auditor: DependencyAuditor, audit: (target: Target, seed: 'none' | 'after', fault: Fault) => Promise<NightlyAudit>): Run[] {
  const runs: Run[] = [];
  for (const [name, byRequests] of Object.entries(target.cases) as Array<[FaultName, Readonly<Partial<Record<Fault['requests'], Case>>>]>) {
    for (const [requests, held] of Object.entries(byRequests) as Array<[Fault['requests'], Case]>) {
      const fault: Fault = { ...FAULTS[name], requests, extra: target.extra };
      // A request for anything else is seeded after every fault in the advisory request's own answer. It is named, once,
      // and with it set aside the rest is held as every other run is, so this is the unseeded run too.
      const seed = requests === 'first' ? 'after' : 'none';
      runs.push({
        name: `${target.name}, ${name}, ${requests}`,
        problems: async () => {
          const run = await audit(target, seed, fault);
          const { requests: asked } = run.observation;
          // Set aside only where one was seeded: anywhere else it is a request like any other (external review of R120, gemini-4).
          const seeds = seed === 'after' ? asked.filter((r) => r.request.startsWith(`GET ${SEEDED_PATH}`)) : [];
          const rest = asked.filter((r) => !seeds.includes(r));
          const problems = [
            ...run.problems, ...unseen(run.observation, run.tunnels, auditor.advisoryHost),
            ...judgeAsked(rest, target, held), ...judgeProxy(run, fault, auditor, held), ...judgeRecord(run, target, held.ends),
            ...blindSpots(run, rest, target, fault, auditor, held),
          ];
          if (seed === 'after') {
            const named = judgeAsked(asked, target, held).filter((p) => p.includes(`not a request it makes: GET ${SEEDED_PATH}`));
            if (seeds.length !== 1 || asked.at(-1) !== seeds[0] || named.length !== 1) problems.push(`a request seeded after the audit was made ${String(seeds.length)} time(s) and named as ${JSON.stringify(named)}, where one, made last, should be named once`);
          }
          return problems.length === 0 ? [] : [...problems, `the stand-in saw ${JSON.stringify(asked)}, and the job recorded ${JSON.stringify(run.record.outcome)}`];
        },
      });
    }
  }
  runs.push({
    name: `${target.name}, nothing found`,
    problems: async () => {
      // The advisory request answered 200 with no advisory: what a fault read as clean would leave in the record.
      const run = await audit(target, 'none', { status: 200, body: target.nothingFound, redirect: 'none', requests: 'first', extra: {} });
      const clean = judgeRecord(run, target, 'whole');
      return run.problems.length === 0 && clean.length === 1 && clean[0]?.startsWith('the audit is recorded as run without') === true && clean[0].endsWith(' alone: []')
        ? []
        : [...run.problems, `an audit told of no advisory should be recorded as clean, and named for it alone; the judgement was ${JSON.stringify(clean)}, of ${JSON.stringify(run.record.outcome)}`];
    },
  });
  return runs;
}

const AFTER_AN_ERROR = runtime({
  id: 'I5.nightly-audit-after-an-error-asks-only-its-expected-requests',
  title:
    "every auditor's audit, run for real through the nightly job in the Docker sandbox with its advisory host answered by R107's stand-in, is given a server error, a rate limit, a redirect to another path and a redirect to a host that is not granted, in place of the answer to its advisory request, to every request, and to every request after the first. Each time it asks exactly the requests its list holds, by method, path, body, the answer each was given and how often, the proxy refuses every connection to the host that is not granted, and the nightly job refuses the audit or reads a whole report that holds the known advisory. A request for anything else made after such an answer is named, and so is an audit recorded as clean. npm alone sends more after an error than before it, and what it sends is held for a lockfile with the dependency tree and one without. Every auditor is covered (R120, #452)",
  timeoutMs: 2_400_000,
  run: async () => {
    const { AUDITORS, DEPENDENCY_AUDIT_IMAGE } = await adapters();
    const targets = targetsOn(await archOf(DEPENDENCY_AUDIT_IMAGE));
    // An auditor with no target is not one that passed.
    const stacks = AUDITORS.map((a) => a.stack).sort();
    if (JSON.stringify(stacks) !== JSON.stringify(Object.keys(targets).sort())) throw new Error(`I5: the auditors are ${JSON.stringify(stacks)}, and the stacks with a target are ${JSON.stringify(Object.keys(targets).sort())}`);
    const hosts = Object.keys(ADVISORY_ANSWERS).sort();
    const authority = await makeAuthority(hosts);
    const failures: string[] = [];
    try {
      // osv-scanner's audits, last in the list, are the ones that wait between attempts, so they are begun first.
      const queue = [...AUDITORS].reverse().flatMap((auditor) => targets[auditor.stack].flatMap((target) =>
        runsOf(target, auditor, async (t, seed, fault) => nightlyAudit(auditor, t.expected, hosts, authority, seed, { fault, scan: 'scripted' }))));
      const work = async (): Promise<void> => {
        for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
          const problems = await next.problems();
          if (problems.length > 0) failures.push(`${next.name}: ${problems.join('; ')}`);
        }
      };
      // Every worker is waited for, so no audit is still running when the CA it trusts is removed.
      const ended = await Promise.allSettled(Array.from({ length: AT_ONCE }, work));
      for (const e of ended) if (e.status === 'rejected') failures.push(e.reason instanceof Error ? e.reason.message : String(e.reason));
    } finally {
      await rm(authority.dir, { recursive: true, force: true });
    }
    if (failures.length > 0) throw new Error(`I5: ${failures.join('\n')}`);
  },
});

export const R120_I5: readonly LocalAssertion[] = [AFTER_AN_ERROR];
