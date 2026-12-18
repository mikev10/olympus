/**
 * A scan's copy of the tree that the file system will not let the runtime
 * change is a refusal naming the path, and the scratch directory is still
 * removed (R95, #376). A directory whose mode the runtime cannot set, or a
 * rename it cannot make once the copy is its own, needs a second user to
 * make; here `chmod`, `rename` and `rm` are refused for the paths a test
 * names, in a file of its own so no other test's file calls are touched.
 */
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import type * as FsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { STAND_IN_SECRET_SCANNER } from '@olympus-ai/adapters';
import type { SecurityCheckSpec } from '@olympus-ai/integrity';
import { StubSandboxProvider, type SandboxHandle, type SandboxSpec } from '@olympus-ai/sandbox';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { scanTree } from '../src/index.js';

type Refuse = ((path: string) => boolean) | null;
/** What the mocked calls refuse: each a predicate over the path, refused while it holds. */
const refuse: { chmod: Refuse; rename: Refuse; rm: Refuse } = { chmod: null, rename: null, rm: null };

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  const refused = (call: string, path: string): Error => Object.assign(new Error(`EPERM: operation not permitted, ${call} '${path}'`), { code: 'EPERM' });
  return {
    ...real,
    chmod: async (path: string, mode: number) => {
      if (refuse.chmod?.(path) === true) throw refused('chmod', path);
      return real.chmod(path, mode);
    },
    rename: async (from: string, to: string) => {
      if (refuse.rename?.(from) === true) throw refused('rename', from);
      return real.rename(from, to);
    },
    rm: async (path: string, options?: Parameters<typeof real.rm>[1]) => {
      if (refuse.rm?.(path) === true) throw refused('rm', path);
      return real.rm(path, options);
    },
  };
});

/** Counts the sandboxes a scan provisioned. */
class CountingSandbox extends StubSandboxProvider {
  provisioned = 0;
  override async provision(spec: SandboxSpec): Promise<SandboxHandle> {
    this.provisioned += 1;
    return super.provision(spec);
  }
}

// The calls are refused by the mock, so these hold as root too; a directory's mode is not read as one on Windows.
const POSIX = process.platform !== 'win32';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'scan-refused-'));
});
afterEach(async () => {
  refuse.chmod = null;
  refuse.rename = null;
  refuse.rm = null;
  await chmod(join(root, 'tree', 'locked'), 0o755).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

/** Scans a tree that holds `locked/`, mode 0555, with the scanner's in-tree file in it, and `files` beside it. */
async function scanLocked(files: Readonly<Record<string, string>> = {}): Promise<{ readonly outcome: Awaited<ReturnType<typeof scanTree>>; readonly provisioned: number }> {
  const tree = join(root, 'tree');
  await mkdir(join(tree, 'locked'), { recursive: true });
  await writeFile(join(tree, 'locked', '.gitleaksignore'), 'nothing\n');
  await writeFile(join(tree, 'a.txt'), 'x\n');
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(tree, ...name.split('/').slice(0, -1)), { recursive: true });
    await writeFile(join(tree, ...name.split('/')), text);
  }
  await chmod(join(tree, 'locked'), 0o555);
  const scanner = STAND_IN_SECRET_SCANNER;
  const check: SecurityCheckSpec = { id: scanner.kind, kind: scanner.kind, image: scanner.image, config: null, required: true, timeoutMs: 60_000 };
  const scratch = join(root, 'scratch');
  const sandbox = new CountingSandbox();
  const outcome = await scanTree({
    sandbox, tree, scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
    check, scanner, limits: null, user: { uid: 1000, gid: 1000 }, installed: [],
  });
  return { outcome, provisioned: sandbox.provisioned };
}

const inCopy = (path: string): boolean => path.endsWith(`${sep}scratch${sep}tree${sep}locked`);

test.skipIf(!POSIX)('a directory of the copy whose mode the runtime cannot set is a refusal naming it, before any sandbox, and the scratch directory is removed', async () => {
  let refusals = 0;
  // Refused once: what removes the scratch directory makes it its own again.
  refuse.chmod = (path) => inCopy(path) && (refusals += 1) === 1;
  const { outcome, provisioned } = await scanLocked();
  expect(outcome).toEqual({ ok: false, at: 'provision', reason: 'its copy of the tree could not be changed at locked: EPERM' });
  expect(provisioned).toBe(0);
  expect(await readdir(root)).toEqual(['tree']);
});

// R95 review, codex-2, gemini-4: each change after the walk is held to the same refusal.
test.skipIf(!POSIX)('a set-aside rename the file system refuses is a refusal naming the file, before any sandbox', async () => {
  refuse.rename = (path) => path.endsWith(`${sep}locked${sep}.gitleaksignore`);
  const { outcome, provisioned } = await scanLocked();
  expect(outcome).toEqual({ ok: false, at: 'provision', reason: 'its copy of the tree could not be changed at locked/.gitleaksignore: EPERM' });
  expect(provisioned).toBe(0);
  expect(await readdir(root)).toEqual(['tree']);
});

test.skipIf(!POSIX)('a move of a file the default rules hide that the file system refuses is a refusal naming the file, after the proof\'s sandbox', async () => {
  refuse.rename = (path) => path.endsWith(`${sep}node_modules${sep}pkg${sep}index.js`);
  const { outcome, provisioned } = await scanLocked({ 'node_modules/pkg/index.js': 'x\n' });
  expect(outcome).toMatchObject({ ok: false, at: 'exec', reason: 'its copy of the tree could not be changed at node_modules/pkg/index.js: EPERM' });
  expect(provisioned).toBe(1);
  expect(await readdir(root)).toEqual(['tree']);
});

test.skipIf(!POSIX)('a scratch directory that cannot be removed is an error naming it, never silent', async () => {
  const scratch = join(root, 'scratch');
  // Once the copy is made: the removal in the scan's `finally` is the one refused.
  refuse.rm = (path) => path === scratch && existsSync(join(scratch, 'tree'));
  await expect(scanLocked()).rejects.toThrow(`scan: the scratch directory ${scratch} could not be removed: EPERM`);
});
