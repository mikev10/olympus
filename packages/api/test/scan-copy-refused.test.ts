/**
 * A scan's copy of the tree that the file system will not let the runtime
 * change is a refusal naming the path, and the scratch directory is still
 * removed (R95, #376). A directory whose mode the runtime cannot set needs a
 * second user to make; here `chmod` and `rm` are refused for the paths a test
 * names, in a file of its own so no other test's file calls are touched.
 */
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import type * as FsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { STAND_IN_SECRET_SCANNER } from '@olympus-ai/adapters';
import type { SecurityCheckSpec } from '@olympus-ai/integrity';
import { StubSandboxProvider } from '@olympus-ai/sandbox';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { scanTree } from '../src/index.js';

/** What the mocked calls refuse: each a predicate over the path, refused while it holds. */
const refuse: { chmod: ((path: string) => boolean) | null; rm: ((path: string) => boolean) | null } = { chmod: null, rm: null };

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  const refused = (call: string, path: string): Error => Object.assign(new Error(`EPERM: operation not permitted, ${call} '${path}'`), { code: 'EPERM' });
  return {
    ...real,
    chmod: async (path: string, mode: number) => {
      if (refuse.chmod?.(path) === true) throw refused('chmod', path);
      return real.chmod(path, mode);
    },
    rm: async (path: string, options?: Parameters<typeof real.rm>[1]) => {
      if (refuse.rm?.(path) === true) throw refused('rm', path);
      return real.rm(path, options);
    },
  };
});

const MODES_GOVERN = process.platform !== 'win32' && process.getuid?.() !== 0;

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'scan-refused-'));
});
afterEach(async () => {
  refuse.chmod = null;
  refuse.rm = null;
  await chmod(join(root, 'tree', 'locked'), 0o755).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

async function scanLocked(): Promise<Awaited<ReturnType<typeof scanTree>>> {
  const tree = join(root, 'tree');
  await mkdir(join(tree, 'locked'), { recursive: true });
  await writeFile(join(tree, 'locked', '.gitleaksignore'), 'nothing\n');
  await writeFile(join(tree, 'a.txt'), 'x\n');
  await chmod(join(tree, 'locked'), 0o555);
  const scanner = STAND_IN_SECRET_SCANNER;
  const check: SecurityCheckSpec = { id: scanner.kind, kind: scanner.kind, image: scanner.image, config: null, required: true, timeoutMs: 60_000 };
  const scratch = join(root, 'scratch');
  return scanTree({
    sandbox: new StubSandboxProvider(), tree, scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
    check, scanner, limits: null, user: { uid: 1000, gid: 1000 }, installed: [],
  });
}

const inCopy = (path: string): boolean => path.endsWith(`${sep}scratch${sep}tree${sep}locked`);

test.skipIf(!MODES_GOVERN)('a directory of the copy whose mode the runtime cannot set is a refusal naming it, before any sandbox, and the scratch directory is removed', async () => {
  let refusals = 0;
  // Refused once: what removes the scratch directory makes it its own again.
  refuse.chmod = (path) => inCopy(path) && (refusals += 1) === 1;
  const outcome = await scanLocked();
  expect(outcome).toMatchObject({ ok: false, at: 'provision' });
  if (!outcome.ok) {
    expect(outcome.reason).toBe('its copy of the tree could not be changed at locked: EPERM');
    expect(outcome.reason).not.toContain(root);
  }
  expect(await readdir(root)).toEqual(['tree']);
});

test.skipIf(!MODES_GOVERN)('a scratch directory that cannot be removed is an error naming it, never silent', async () => {
  const scratch = join(root, 'scratch');
  // Once the copy is made: the removal in the scan's `finally` is the one refused.
  refuse.rm = (path) => path === scratch && existsSync(join(scratch, 'tree'));
  await expect(scanLocked()).rejects.toThrow(`scan: the scratch directory ${scratch} could not be removed: EPERM`);
});
