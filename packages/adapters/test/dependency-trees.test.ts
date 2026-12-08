import { lstat, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { INSTALLERS, removeDependencyTrees } from '../src/index.js';

const dirs: string[] = [];
afterEach(async () => { for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true }); });

async function present(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

// R67 review (codex-3, gemini-3): admission now refuses a base that holds one, so no run hands the install a
// tree with a dependency tree already in it. The removal is still what stands behind that, and is held here.
test('every directory and link named as a dependency tree is removed from a tree, at any depth and in any case, and nothing else is', async () => {
  const tree = await mkdtemp(join(tmpdir(), 'trees-'));
  dirs.push(tree);
  const files = ['kept.txt', 'node_modules/a/index.js', 'src/node_modules/b.js', 'tools/Node_Modules/c.js', 'lib/__pycache__/d.pyc', '.venv/pyvenv.cfg', 'x/site-packages/e.py', 'docs/node_modules', 'src/node_modules_extra/f.js', 'vendor/g.js'];
  for (const path of files) {
    await mkdir(join(tree, ...path.split('/').slice(0, -1)), { recursive: true });
    await writeFile(join(tree, ...path.split('/')), `${path}\n`);
  }
  await mkdir(join(tree, 'sub'), { recursive: true });
  await symlink(join('..', 'vendor'), join(tree, 'sub', 'node_modules'), 'dir');

  const removed = await removeDependencyTrees(tree, INSTALLERS);
  expect([...removed].sort()).toEqual(['.venv', 'lib/__pycache__', 'node_modules', 'src/node_modules', 'sub/node_modules', 'tools/Node_Modules', 'x/site-packages']);
  for (const path of removed) expect(await present(join(tree, ...path.split('/')))).toBe(false);
  // A file of the name, a directory that only starts with it, and what the link pointed at all stay.
  for (const path of ['kept.txt', 'docs/node_modules', 'src/node_modules_extra/f.js', 'vendor/g.js']) expect(await present(join(tree, ...path.split('/')))).toBe(true);
});
