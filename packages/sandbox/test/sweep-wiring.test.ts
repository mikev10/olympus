/**
 * The sweep runs before a package's tests only because that package's vitest
 * config names the setup file, and nothing else failed when a config stopped
 * naming it (external review of R77, codex-4). This reads every config in the
 * workspace and fails for one that should name it and does not.
 *
 * It needs no Docker: the one case that calls the setup points it at a daemon
 * that is not there.
 */
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import sweepBeforeTests from './sweep-setup.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGES = resolve(HERE, '..', '..');
const SETUP = resolve(HERE, 'sweep-setup.ts');
const SANDBOX = '@olympus-ai/sandbox';
/**
 * The registry's evaluation (R81): it runs one file that starts no container,
 * and it must load no code outside the conformance package, this setup file
 * included, so it names no setup. The conformance registry holds it to that
 * (I8.registry-evaluation-loads-no-application-code).
 */
const STARTS_NO_CONTAINER = resolve(PACKAGES, 'conformance', 'vitest.config.registry.ts');

interface Config {
  readonly file: string;
  readonly text: string;
  /** Whether this package's tests can start containers: it is the sandbox, or it can reach it. */
  readonly startsContainers: boolean;
}

async function configs(): Promise<Config[]> {
  const found: Config[] = [];
  const visit = async (dir: string): Promise<void> => {
    const names = await readdir(dir);
    if (!names.includes('package.json')) {
      // A directory of packages, as `drivers/` is.
      for (const name of names.filter((n) => !n.startsWith('.') && n !== 'node_modules')) await visit(join(dir, name)).catch(() => undefined);
      return;
    }
    const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as { name?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const reaches = manifest.name === SANDBOX
      // The conformance package reaches every package through its aliases, with no dependency to show for it.
      || manifest.name === '@olympus-ai/conformance'
      || SANDBOX in (manifest.dependencies ?? {})
      || SANDBOX in (manifest.devDependencies ?? {});
    for (const name of names.filter((n) => /^vitest\.config(\.[a-z]+)?\.ts$/.test(n))) {
      found.push({ file: join(dir, name), text: await readFile(join(dir, name), 'utf8'), startsContainers: reaches });
    }
  };
  for (const name of await readdir(PACKAGES)) await visit(join(PACKAGES, name)).catch(() => undefined);
  return found;
}

/** The files a config names as its `globalSetup`, resolved from the config's own directory. */
function setupsOf(config: Config): string[] {
  const list = /^\s*globalSetup:\s*\[([^\]]*)\]/mu.exec(config.text)?.[1] ?? '';
  return [...list.matchAll(/'([^']+)'/gu)].map((match) => resolve(dirname(config.file), match[1] ?? ''));
}

describe('every package whose tests can start containers sweeps first (#260)', () => {
  test('each of its vitest configs names the sweep as a global setup', async () => {
    const all = await configs();
    const owed = all.filter((config) => config.startsContainers && config.file !== STARTS_NO_CONTAINER);
    // The one exemption is a config that exists and names no setup, so it cannot cover a config that does something else.
    const exempt = all.find((config) => config.file === STARTS_NO_CONTAINER);
    expect(exempt === undefined ? undefined : setupsOf(exempt)).toEqual([]);
    // The sandbox, the conformance package, and at least the packages built on the sandbox: a walk that found few found nothing.
    expect(owed.length).toBeGreaterThanOrEqual(12);
    expect(owed.filter((config) => !setupsOf(config).includes(SETUP)).map((config) => config.file)).toEqual([]);
  });

  test('the walk reads this package\'s own config, and a config that names no setup is seen as naming none', async () => {
    const own = (await configs()).find((config) => config.file === resolve(HERE, '..', 'vitest.config.ts'));
    if (own === undefined) throw new Error('the walk did not find the vitest config of this package');
    expect(own.startsContainers).toBe(true);
    expect(setupsOf(own)).toEqual([SETUP]);
    expect(setupsOf({ ...own, text: own.text.replace(/^\s*globalSetup:.*$/mu, '') })).toEqual([]);
  });
});

describe('a sweep that cannot run does not stop the tests, and says so (#260)', () => {
  const daemon = process.env.DOCKER_HOST;
  afterEach(() => {
    if (daemon === undefined) delete process.env.DOCKER_HOST;
    else process.env.DOCKER_HOST = daemon;
    vi.restoreAllMocks();
  });

  test('with no daemon to ask, the setup resolves and writes one line to stderr', async () => {
    process.env.DOCKER_HOST = 'tcp://127.0.0.1:1';
    const lines: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    await expect(sweepBeforeTests()).resolves.toBeUndefined();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^sweep: nothing was swept: /u);
  });
});
