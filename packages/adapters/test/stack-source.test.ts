/**
 * What a static-analysis scan must have read (R80, R83): the source of every
 * stack a manifest names, at any depth, in any of the trees given.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { NODE_SOURCE, PYTHON_SOURCE, SCAN_PROOF_DIR, SCAN_PROOF_FILE, SCAN_PROOF_FILES, stackSource } from '../src/index.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'stack-source-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function tree(name: string, files: readonly string[]): Promise<string> {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  for (const file of files) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), 'not a manifest that parses');
  }
  return dir;
}

test('a manifest names its stack at the root and at any depth, and a tree with neither names none', async () => {
  expect(await stackSource([await tree('none', ['README.md', 'src/app.ts'])])).toEqual([]);
  expect(await stackSource([await tree('node', ['package.json'])])).toEqual(NODE_SOURCE);
  expect(await stackSource([await tree('python', ['requirements-dev.txt'])])).toEqual(PYTHON_SOURCE);
  expect(await stackSource([await tree('deep', ['package.json', 'services/api/pyproject.toml'])])).toEqual([...NODE_SOURCE, ...PYTHON_SOURCE]);
  expect(await stackSource([await tree('deep-node', ['web/app/package.json'])])).toEqual(NODE_SOURCE);
});

test('the stacks of every tree given are named, so a second tree adds one and removes none', async () => {
  const base = await tree('base', ['package.json']);
  const change = await tree('change', ['svc/pyproject.toml']);
  expect(await stackSource([base, change])).toEqual([...NODE_SOURCE, ...PYTHON_SOURCE]);
  expect(await stackSource([base, await tree('emptied', ['README.md'])])).toEqual(NODE_SOURCE);
});

test('a directory the install made is not walked, and one of the same name elsewhere is', async () => {
  const installed = await tree('installed', ['node_modules/left-pad/package.json', 'src/app.py']);
  expect(await stackSource([installed], ['node_modules'])).toEqual([]);
  expect(await stackSource([installed])).toEqual(NODE_SOURCE);
  const nested = await tree('nested', ['src/node_modules/x/package.json']);
  expect(await stackSource([nested], ['node_modules'])).toEqual(NODE_SOURCE);
});

// Written out, never built from the constants under test: an extension deleted from one fails here (R83 review, codex-3).
test('the source extensions of each stack are the ones written here', () => {
  expect(NODE_SOURCE).toEqual(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
  expect(PYTHON_SOURCE).toEqual(['.py']);
});

test('the proof is seeded at the root and once for every source extension under one directory', () => {
  expect(SCAN_PROOF_FILE).toBe('runtime-scan-proof.txt');
  expect(SCAN_PROOF_DIR).toBe('runtime-scan-proof');
  expect(SCAN_PROOF_FILES).toEqual([
    'runtime-scan-proof.txt',
    ...['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py'].map((extension) => `runtime-scan-proof/proof${extension}`),
  ]);
});
