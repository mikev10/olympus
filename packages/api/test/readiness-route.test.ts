/**
 * Readiness reachable (R35, #125): `GET /readiness` runs the scanner it is
 * given over one revision and streams its report; a bad revision is refused
 * before the stream opens, and a server with no scanner refuses the route.
 * The scanner itself is R1's `scan`, tested in its own package; here it is a
 * stand-in, so this suite proves the route and nothing about the probes.
 */
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { ReadinessReport } from '@olympus-ai/readiness';
import { createApiServer, GitHubBranchProtection, type ApiServer, type ReadinessScanner, type SecurityPrecheck } from '../src/index.js';
import { makeWorkspace, policyDocument, removeWorkspace, ROLES, stubComponents } from './harness.js';
import { writeFile } from 'node:fs/promises';

const TOKEN = 't'.repeat(40);
const COMMIT = 'a'.repeat(40);
// Typed, never cast, so a change to the report's contract breaks this fixture (review: gemini-5).
const REPORT: ReadinessReport = {
  commit: COMMIT, ceiling: { kind: 'scanned', level: 1, heldBy: { kind: 'scan-limit' }, commit: COMMIT }, probes: [], skipped: [], collectedBy: 'runtime',
};

let workspace: string;
let server: ApiServer | undefined;
let url: string;

beforeEach(async () => {
  workspace = await makeWorkspace('r35-readiness-');
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await removeWorkspace(workspace);
});

/** A scanner whose pre-check is not asked for unless the test supplies one. */
type Scanner = Omit<ReadinessScanner, 'securityChecks'> & Partial<Pick<ReadinessScanner, 'securityChecks'>>;

async function serve(given: Scanner | null): Promise<void> {
  const readiness: ReadinessScanner | null = given === null ? null : { securityChecks: () => Promise.reject(new Error('the route asked for the security checks')), ...given };
  const policyFile = `${workspace}.policy.yaml`;
  await writeFile(policyFile, JSON.stringify(policyDocument()));
  server = createApiServer({ components: stubComponents(workspace), token: TOKEN, principal: 'local', policyFile, rolesDirectory: ROLES, readiness });
  url = await server.listen(0, '127.0.0.1');
}

/** The route never asks for a ceiling; admission does (R40). */
const unusedCeiling = (): never => { throw new Error("the route asked for a ceiling"); };

async function get(path: string): Promise<{ status: number; type: string | null; text: string }> {
  const res = await fetch(`${url}${path}`, { headers: { authorization: `Bearer ${TOKEN}` } });
  return { status: res.status, type: res.headers.get('content-type'), text: await res.text() };
}

describe('GET /readiness', () => {
  test('streams the commit, then the report for the revision asked for', async () => {
    const asked: string[] = [];
    await serve({ ceilingAt: unusedCeiling, resolve: (rev) => { asked.push(rev); return Promise.resolve(COMMIT); }, scan: (commit) => Promise.resolve({ ...REPORT, commit }) });
    const res = await get('/readiness?revision=main');
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/^text\/event-stream/u);
    expect(asked).toEqual(['main']);
    expect(res.text).toContain(`event: started\ndata: ${JSON.stringify({ revision: 'main', commit: COMMIT })}`);
    expect(res.text).toContain(`event: report\ndata: ${JSON.stringify(REPORT)}`);
  });

  test('sends what to fix before the report it was derived from (R42)', async () => {
    const probe = { probe: 'build.install', pillar: 'build-system', ceilingBearing: true, outcome: 'absent', detail: 'no lockfile', evidence: { via: 'static', read: 'package.json' }, collectedBy: 'runtime' } as const;
    const held: ReadinessReport = { ...REPORT, ceiling: { kind: 'scanned', level: 0, heldBy: { kind: 'probe', probe: 'build.install' }, commit: COMMIT }, probes: [probe] };
    await serve({ ceilingAt: unusedCeiling, resolve: () => Promise.resolve(COMMIT), scan: () => Promise.resolve(held) });
    const { text } = await get('/readiness');
    const summary = /event: summary\ndata: (.+)\n/u.exec(text)?.[1];
    expect(summary).toBeDefined();
    expect(JSON.parse(summary ?? 'null')).toMatchObject({ commit: COMMIT, level: 0, heldBy: { kind: 'probe', probe: 'build.install' }, collectedBy: 'runtime' });
    expect((JSON.parse(summary ?? 'null') as { gaps: Array<{ probe: string }> }).gaps.find((g) => g.probe === 'build.install')).toEqual({ probe: 'build.install', outcome: 'absent', detail: 'no lockfile', holdsBelow: 1 });
    expect(text.indexOf('event: summary')).toBeLessThan(text.indexOf('event: report'));
    expect(text).toContain(`event: report\ndata: ${JSON.stringify(held)}`);
  });

  test('scans HEAD when no revision is named', async () => {
    const asked: string[] = [];
    await serve({ ceilingAt: unusedCeiling, resolve: (rev) => { asked.push(rev); return Promise.resolve(COMMIT); }, scan: () => Promise.resolve(REPORT) });
    expect((await get('/readiness')).status).toBe(200);
    expect(asked).toEqual(['HEAD']);
  });

  test('a revision that names no commit is refused before anything is scanned', async () => {
    let scanned = false;
    await serve({ ceilingAt: unusedCeiling, resolve: () => Promise.reject(new Error("readiness: /repo has no commit 'nope'")), scan: () => { scanned = true; return Promise.resolve(REPORT); } });
    const res = await get('/readiness?revision=nope');
    expect(res.status).toBe(400);
    expect(JSON.parse(res.text)).toMatchObject({ error: 'bad-request', message: expect.stringContaining('no commit') as unknown });
    expect(scanned).toBe(false);
  });

  test('a scan that fails ends the stream with failed, never a report', async () => {
    await serve({ ceilingAt: unusedCeiling, resolve: () => Promise.resolve(COMMIT), scan: () => Promise.reject(new Error('the policy file is refused')) });
    const res = await get('/readiness');
    expect(res.text).toContain('event: failed');
    expect(res.text).not.toContain('event: report');
  });

  test('a server with no scanner refuses the route', async () => {
    await serve(null);
    const res = await get('/readiness');
    expect(res.status).toBe(409);
    expect(JSON.parse(res.text)).toMatchObject({ error: 'refused' });
  });

  test('the route needs the token, and takes GET and POST alone', async () => {
    await serve({ ceilingAt: unusedCeiling, resolve: () => Promise.resolve(COMMIT), scan: () => Promise.resolve(REPORT) });
    expect((await fetch(`${url}/readiness`)).status).toBe(401);
    expect((await fetch(`${url}/readiness`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"manifest":"verify.json"}' })).status).toBe(401);
    expect((await fetch(`${url}/readiness`, { method: 'DELETE', headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(405);
  });
});

describe('POST /readiness (R64)', () => {
  const PRECHECK: Extract<SecurityPrecheck, { ok: true }> = {
    ok: true, commit: COMMIT, manifest: '.factory/verify.json', removed: [], collectedBy: 'runtime',
    checks: [{ checkId: 'secret-scan', kind: 'secret-scan', timeoutMs: 120000, collectedBy: 'runtime', outcome: 'finished', durationMs: 900, findings: 0 }],
  };

  async function post(body: unknown): Promise<{ status: number; text: string }> {
    const res = await fetch(`${url}/readiness`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  }

  test('runs the security checks of the manifest over the commit, then the scan, and streams both', async () => {
    const asked: string[] = [];
    await serve({
      ceilingAt: unusedCeiling, resolve: (rev) => { asked.push(rev); return Promise.resolve(COMMIT); },
      securityChecks: (commit, manifest) => { asked.push(`${commit} ${manifest}`); return Promise.resolve(PRECHECK); },
      scan: () => { asked.push('scan'); return Promise.resolve(REPORT); },
    });
    const res = await post({ manifest: '.factory/verify.json', revision: 'main' });
    expect(res.status).toBe(200);
    expect(asked).toEqual(['main', `${COMMIT} .factory/verify.json`, 'scan']);
    const security = res.text.indexOf(`event: security\ndata: ${JSON.stringify(PRECHECK)}`);
    const report = res.text.indexOf(`event: report\ndata: ${JSON.stringify(REPORT)}`);
    expect(security).toBeGreaterThan(-1);
    expect(report).toBeGreaterThan(security);
  });

  test('a manifest admission would refuse ends the stream with every problem, and nothing is scanned', async () => {
    let scanned = false;
    const problems = [{ path: 'manifest.checks', code: 'missing' as const, message: 'manifest.checks pins no secret-scan check; every run is scanned for it' }];
    await serve({
      ceilingAt: unusedCeiling, resolve: () => Promise.resolve(COMMIT),
      securityChecks: () => Promise.resolve({ ok: false, problems }),
      scan: () => { scanned = true; return Promise.resolve(REPORT); },
    });
    const res = await post({ manifest: 'verify.json' });
    expect(res.text).toContain(`event: refused\ndata: ${JSON.stringify({ problems })}`);
    expect(res.text).not.toContain('event: report');
    expect(res.text).not.toContain('event: security');
    expect(scanned).toBe(false);
  });

  test('a pre-check that throws ends the stream with failed, never a result', async () => {
    await serve({ ceilingAt: unusedCeiling, resolve: () => Promise.resolve(COMMIT), securityChecks: () => Promise.reject(new Error('the tree could not be written')), scan: () => Promise.resolve(REPORT) });
    const res = await post({ manifest: 'verify.json' });
    expect(res.text).toContain('event: failed');
    expect(res.text).not.toContain('event: security');
    expect(res.text).not.toContain('event: report');
  });

  test('a body that names no manifest, or a key the route does not define, is refused before anything runs', async () => {
    await serve({ ceilingAt: unusedCeiling, resolve: () => Promise.reject(new Error('the route resolved a revision')), scan: () => Promise.resolve(REPORT) });
    expect((await post({})).status).toBe(400);
    expect((await post({ manifest: 7 })).status).toBe(400);
    expect((await post({ manifest: 'verify.json', image: 'evil@sha256:0' })).status).toBe(400);
    expect((await post({ manifest: 'verify.json', revision: '' })).status).toBe(400);
  });
});

describe('the GitHub branch-protection checker', () => {
  test('reads the branch\'s protected field, and throws on any other answer', async () => {
    const answers: Array<{ status: number; body: unknown }> = [{ status: 200, body: { protected: true } }, { status: 200, body: { protected: false } }, { status: 404, body: {} }, { status: 200, body: {} }];
    const { createServer } = await import('node:http');
    const seen: string[] = [];
    const api = createServer((req, res) => {
      seen.push(`${req.url ?? ''} ${req.headers.authorization ?? ''}`);
      const next = answers.shift() ?? { status: 500, body: {} };
      res.writeHead(next.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(next.body));
    });
    await new Promise<void>((done) => { api.listen(0, '127.0.0.1', done); });
    const address = api.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    try {
      const checker = new GitHubBranchProtection({ repository: 'o/r', branch: 'main', token: 'tok', apiBase: `http://127.0.0.1:${String(port)}` });
      expect(checker.name).toBe('github:o/r@main');
      expect((await checker.check()).protected).toBe(true);
      expect((await checker.check()).protected).toBe(false);
      await expect(checker.check()).rejects.toThrow(/404/u);
      await expect(checker.check()).rejects.toThrow(/no protected field/u);
      expect(seen[0]).toBe('/repos/o/r/branches/main Bearer tok');
    } finally {
      await new Promise((done) => { api.close(done); });
    }
  });
});
