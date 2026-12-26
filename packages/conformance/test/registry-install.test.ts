/**
 * The drive over a published version retries its install while the registry
 * catches up. Driven here with npm against a stand-in registry that serves
 * the version list as npmjs.org does, with `max-age=300` (R126 review:
 * codex-4, gemini-3). Without `--prefer-online` the second try reads npm's
 * cached list, which lacks the version, and the first test fails
 * (5.0.0-rc.0's first drive failed this way).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { installFromRegistry, isolatedNpm, REGISTRY_TRIES, REGISTRY_WAIT_MS } from '../src/registry/release.js';

const NAME = 'probe-pkg';
const dirs: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise((r) => server.close(r));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tarball(dir: string, version: string): Buffer {
  const source = join(dir, `src-${version}`, 'package');
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, 'package.json'), JSON.stringify({ name: NAME, version }));
  execFileSync('tar', ['-czf', `${version}.tgz`, '-C', `src-${version}`, 'package'], { cwd: dir });
  return readFileSync(join(dir, `${version}.tgz`));
}

const integrity = (bytes: Buffer): string => `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

/** Serves NAME's version list, which `versions()` gives at each ask, and the tarballs; counts the asks for the list. */
async function standIn(versions: () => Record<string, Buffer>, served: ReadonlyMap<string, Buffer>): Promise<{ readonly url: string; readonly asks: () => number }> {
  let asks = 0;
  let base = '';
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0] ?? '/';
    if (path === `/${NAME}`) {
      asks += 1;
      const list = versions();
      const entries = Object.entries(list).map(([version, bytes]): [string, unknown] => [version, { name: NAME, version, dist: { tarball: `${base}/${NAME}/-/${version}.tgz`, integrity: integrity(bytes) } }]);
      response.setHeader('content-type', 'application/json');
      response.setHeader('cache-control', 'public, max-age=300');
      response.end(JSON.stringify({ name: NAME, 'dist-tags': { latest: Object.keys(list).at(-1) }, versions: Object.fromEntries(entries) }));
      return;
    }
    const bytes = served.get(path);
    if (bytes === undefined) {
      response.statusCode = 404;
      response.end('{"error":"not found"}');
      return;
    }
    response.setHeader('content-type', 'application/octet-stream');
    response.end(bytes);
  });
  servers.push(server);
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('the stand-in has no port');
  base = `http://127.0.0.1:${String(address.port)}`;
  return { url: `${base}/`, asks: () => asks };
}

function project(dir: string, version: string): string {
  const install = join(dir, 'install');
  mkdirSync(install);
  writeFileSync(join(install, 'package.json'), JSON.stringify({ name: 'factory-published-release', private: true, dependencies: { [NAME]: version } }));
  return install;
}

test('a version the registry starts serving between tries is installed on the next try, though the list it served first may be cached for five minutes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-install-'));
  dirs.push(dir);
  const old = tarball(dir, '1.0.0');
  const fresh = tarball(dir, '1.0.1');
  let published = false;
  const registry = await standIn(() => {
    const list: Record<string, Buffer> = published ? { '1.0.0': old, '1.0.1': fresh } : { '1.0.0': old };
    published = true;
    return list;
  }, new Map([[`/${NAME}/-/1.0.0.tgz`, old], [`/${NAME}/-/1.0.1.tgz`, fresh]]));
  const install = project(dir, '1.0.1');
  const tries = await installFromRegistry(install, await isolatedNpm(join(dir, 'npm'), registry.url), 3, 100);
  expect(tries).toBe(2);
  expect((JSON.parse(readFileSync(join(install, 'node_modules', NAME, 'package.json'), 'utf8')) as { version: string }).version).toBe('1.0.1');
}, 180_000);

test('a failure no later try can mend, a tarball whose bytes are not its integrity, stops the install at the first try', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-install-'));
  dirs.push(dir);
  const listed = tarball(dir, '1.0.0');
  const other = tarball(dir, '1.0.1');
  const registry = await standIn(() => ({ '1.0.0': listed }), new Map([[`/${NAME}/-/1.0.0.tgz`, other]]));
  const install = project(dir, '1.0.0');
  // npm's own fetch retries, which back off for minutes on a bad tarball, are off: the loop's answer is what is asked.
  const config = { ...(await isolatedNpm(join(dir, 'npm'), registry.url)), npm_config_fetch_retries: '0' };
  await expect(installFromRegistry(install, config, 3, 100)).rejects.toThrow(/failed on try 1 with an error no later try can mend/u);
  expect(registry.asks()).toBe(1);
}, 180_000);

test('on the schedule the published drive runs, the install keeps trying past the five minutes the registry edge may cache a version list, then refuses', async () => {
  // The edge serves `max-age=300` and no client flag reaches past it (D-R46b-06):
  // the pauses must add up to more than that, with at least two tries to spare.
  // No schedule is passed, as the published drive passes none (R46b review: codex-3, gemini-3).
  const dir = mkdtempSync(join(tmpdir(), 'registry-install-'));
  dirs.push(dir);
  const old = tarball(dir, '1.0.0');
  const registry = await standIn(() => ({ '1.0.0': old }), new Map([[`/${NAME}/-/1.0.0.tgz`, old]]));
  const install = project(dir, '1.0.1');
  const config = { ...(await isolatedNpm(join(dir, 'npm'), registry.url)), npm_config_fetch_retries: '0' };
  const pauses: number[] = [];
  await expect(installFromRegistry(install, config, undefined, undefined, (ms) => { pauses.push(ms); return Promise.resolve(); }))
    .rejects.toThrow(new RegExp(`did not serve the version in ${String(REGISTRY_TRIES)} tries`, 'u'));
  expect(registry.asks()).toBe(REGISTRY_TRIES);
  expect(pauses).toEqual(Array.from({ length: REGISTRY_TRIES - 1 }, () => REGISTRY_WAIT_MS));
  expect(pauses.reduce((a, b) => a + b, 0)).toBeGreaterThan(300_000 + 2 * REGISTRY_WAIT_MS);
}, 300_000);
