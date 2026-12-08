import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { commitFixture, committedFiles } from '../../src/kit/git.js';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

test('a commit of named paths holds those paths alone, whatever an earlier commit of the same directory added (codex-4)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-git-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'extra.txt'), 'extra\n');
  writeFileSync(join(dir, 'wanted.txt'), 'wanted\n');
  commitFixture(dir);
  const narrowed = commitFixture(dir, { paths: ['wanted.txt'] });
  expect(committedFiles(dir, narrowed).map((f) => f.path)).toEqual(['wanted.txt']);
});

test('a commit made without named directories holds none of them, at any depth or in any case, and keeps a file of the same name (R67)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-git-'));
  dirs.push(dir);
  const files = ['kept.txt', 'node_modules/a/index.js', 'src/node_modules/b.js', 'tools/Node_Modules/c.js', 'lib/__pycache__/d.pyc', 'docs/node_modules', 'src/node_modules_extra/e.js'];
  for (const path of files) {
    mkdirSync(join(dir, ...path.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(dir, ...path.split('/')), `${path}\n`);
  }
  expect(committedFiles(dir, commitFixture(dir)).map((f) => f.path).sort()).toEqual([...files].sort());
  const without = commitFixture(dir, { without: ['node_modules', '__pycache__'] });
  expect(committedFiles(dir, without).map((f) => f.path).sort()).toEqual(['docs/node_modules', 'kept.txt', 'src/node_modules_extra/e.js']);
});
