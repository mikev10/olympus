/**
 * The tree the one package carries (R126, #475): read from the lockfile,
 * each tarball held to the lockfile's integrity, and every carried copy, at
 * the pack, on the tarball read back and in an install, held to both.
 */
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { assertRootsAgree, ROOT, SCOPE, treeRoots } from '../release-pack.ts';
import { assertCarriedTree, assertInstalledTree, carryTree, fetchTree, lockedTree, readLockfile, run, verifiedEntry, type FetchedEntry, type LockedEntry, type Workspace } from '../release-tree.ts';

const scratch = mkdtempSync(join(tmpdir(), 'release-tree-test-'));
afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });
let made = 0;
function fresh(): string {
  made += 1;
  const dir = join(scratch, String(made));
  mkdirSync(dir, { recursive: true });
  return dir;
}

const LOCK = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8');

describe('lockedTree', () => {
  test('reads the eleven packages the released packages reach, each at the version and integrity the lockfile holds', () => {
    const tree = lockedTree(LOCK, treeRoots());
    expect(tree.map((e) => `${e.name}@${e.version}`)).toEqual([
      '@lezer/common@1.5.5', '@lezer/go@1.0.3', '@lezer/highlight@1.2.5', '@lezer/lr@1.4.12', '@lezer/python@1.1.19',
      'fdir@6.5.0',
      'picomatch@4.0.7', 'smol-toml@1.9.1', 'tinyglobby@0.2.17', 'typescript@6.0.3', 'yaml@2.9.1',
    ]);
    for (const entry of tree) expect(entry.integrity).toMatch(/^sha512-/u);
    expect(tree.find((e) => e.name === 'fdir')?.integrity).toBe('sha512-tIbYtZbucOs0BRGqPJkshJUYdL+SDH7dVM8gjy+ERp3WAUjLEFJE+02kanyHtwjWOnwrKYBiwAmM0p4kLJAnXg==');
  });

  test('a lockfile with one package at another version gives another tree at the next read', () => {
    const integrity = `sha512-${'A'.repeat(86)}==`;
    const changed = LOCK.replaceAll('fdir@6.5.0', 'fdir@6.5.1').replaceAll('fdir: 6.5.0(', 'fdir: 6.5.1(')
      .replace(/(fdir@6\.5\.1:\n {4}resolution: \{integrity: )sha512-[^}]+\}/u, `$1${integrity}}`);
    const fdir = lockedTree(changed, treeRoots()).find((e) => e.name === 'fdir');
    expect(fdir).toEqual({ name: 'fdir', version: '6.5.1', integrity });
  });

  const small = (body: string): string => `---\nlockfileVersion: '9.0'\n\n${body}`;
  const roots = new Map([['packages/x', { a: '1.0.0' }]]);
  const integrity = (c: string): string => `sha512-${c.repeat(86)}==`;

  test('refuses two versions of one name, which a flat tree cannot carry', () => {
    const text = small(`importers:\n\n  packages/x:\n    dependencies:\n      a:\n        specifier: 1.0.0\n        version: 1.0.0\n\npackages:\n\n  a@1.0.0:\n    resolution: {integrity: ${integrity('A')}}\n\n  b@1.0.0:\n    resolution: {integrity: ${integrity('B')}}\n\n  b@2.0.0:\n    resolution: {integrity: ${integrity('C')}}\n\n  c@1.0.0:\n    resolution: {integrity: ${integrity('D')}}\n\nsnapshots:\n\n  a@1.0.0:\n    dependencies:\n      b: 1.0.0\n      c: 1.0.0\n\n  b@1.0.0: {}\n\n  b@2.0.0: {}\n\n  c@1.0.0:\n    dependencies:\n      b: 2.0.0\n`);
    expect(() => lockedTree(text, roots)).toThrow(/holds b at 1\.0\.0 and at 2\.0\.0/u);
  });

  test('refuses a lockfile out of step with a manifest', () => {
    const text = small(`importers:\n\n  packages/x:\n    dependencies:\n      a:\n        specifier: 1.0.1\n        version: 1.0.1\n\npackages:\n\nsnapshots:\n`);
    expect(() => lockedTree(text, roots)).toThrow(/depends on a at 1\.0\.0, and pnpm-lock\.yaml holds 1\.0\.1/u);
  });

  test('refuses an entry with no SHA-512 integrity, naming it', () => {
    const text = small(`importers:\n\n  packages/x:\n    dependencies:\n      a:\n        specifier: 1.0.0\n        version: 1.0.0\n\npackages:\n\n  a@1.0.0:\n    resolution: {integrity: sha1-abc}\n\nsnapshots:\n\n  a@1.0.0: {}\n`);
    expect(() => lockedTree(text, roots)).toThrow(/no SHA-512 integrity alone for a@1\.0\.0/u);
  });

  test('refuses an entry the registry did not resolve, naming it', () => {
    const text = small(`importers:\n\n  packages/x:\n    dependencies:\n      a:\n        specifier: 1.0.0\n        version: 1.0.0\n\npackages:\n\n  a@1.0.0:\n    resolution: {integrity: ${integrity('A')}}\n\nsnapshots:\n\n  a@1.0.0:\n    dependencies:\n      b: link:../b\n`);
    expect(() => lockedTree(text, roots)).toThrow(/reaches b at "link:\.\.\/b", which is not a registry version/u);
  });

  // review: gemini-11. No released package is no tree, and an empty tree passes every check after it.
  test('refuses to read a tree for no released package', () => {
    expect(() => lockedTree(LOCK, new Map())).toThrow(/no released package/u);
  });

  test('refuses YAML the reader does not know, rather than guessing', () => {
    expect(() => readLockfile(`a: |\n  text\n`)).toThrow(/YAML this reader does not know/u);
    expect(() => readLockfile(`a: 1\na: 2\n`)).toThrow(/repeats the key a/u);
  });
});

/** A registry tarball of `name@version` holding these files beside its manifest, and its SHA-512 integrity. */
function tarball(name: string, version: string, files: Record<string, string> = {}): { file: string; entry: LockedEntry } {
  const dir = fresh();
  mkdirSync(join(dir, 'src', 'package'), { recursive: true });
  writeFileSync(join(dir, 'src', 'package', 'package.json'), JSON.stringify({ name, version, main: 'index.js', ...(files['deps.json'] === undefined ? {} : { dependencies: JSON.parse(files['deps.json']) as unknown }) }));
  writeFileSync(join(dir, 'src', 'package', 'index.js'), `module.exports = ${JSON.stringify(name)};\n`);
  for (const [file, body] of Object.entries(files)) if (file !== 'deps.json') writeFileSync(join(dir, 'src', 'package', file), body);
  if (files['bin.js'] !== undefined) chmodSync(join(dir, 'src', 'package', 'bin.js'), 0o755);
  run('tar', ['-czf', 'made.tgz', '-C', 'src', 'package'], dir);
  const file = join(dir, 'made.tgz');
  return { file, entry: { name, version, integrity: `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}` } };
}

describe('verifiedEntry', () => {
  test('unpacks a tarball whose SHA-512 is the lockfile\'s integrity', () => {
    const { file, entry } = tarball('a', '1.0.0');
    const fetched = verifiedEntry(entry, file, join(fresh(), 'unpacked'));
    expect([...fetched.files.keys()].sort()).toEqual(['index.js', 'package.json']);
  });

  test('refuses a tarball whose SHA-512 is not the lockfile\'s integrity, naming the package', () => {
    const { file, entry } = tarball('a', '1.0.0');
    const other = tarball('a', '1.0.0', { 'extra.js': 'x' });
    expect(() => verifiedEntry({ ...entry, integrity: other.entry.integrity }, file, join(fresh(), 'unpacked'))).toThrow(/fetched for a@1\.0\.0 has the integrity sha512-.*, and pnpm-lock\.yaml holds sha512-/u);
  });

  test('refuses a tarball that names another package than the entry', () => {
    const { file, entry } = tarball('a', '1.0.1');
    expect(() => verifiedEntry({ ...entry, version: '1.0.0' }, file, join(fresh(), 'unpacked'))).toThrow(/for a@1\.0\.0 names a@1\.0\.1/u);
  });
});

/** The fetched tree of `a`, `@s/b` (which depends on `a`), staged into a one package that also carries a workspace package. */
function staged(api: Record<string, unknown> = { dependencies: { a: '1.0.0', '@s/b': '2.0.0' } }): { packageDir: string; tree: Map<string, FetchedEntry> } {
  const a = tarball('a', '1.0.0', { 'bin.js': '#!/usr/bin/env node\n' });
  const b = tarball('@s/b', '2.0.0', { 'deps.json': '{"a":"^1.0.0"}' });
  const files = new Map([['a', a.file], ['@s/b', b.file]]);
  const tree = fetchTree([a.entry, b.entry], fresh(), (name, _version, dir) => {
    const from = files.get(name);
    if (from === undefined) throw new Error(`no tarball for ${name}`);
    cpSync(from, join(dir, 'x.tgz'));
    return join(dir, 'x.tgz');
  });
  const packageDir = join(fresh(), 'package');
  mkdirSync(join(packageDir, 'dist', 'node_modules', `${SCOPE}api`), { recursive: true });
  writeFileSync(join(packageDir, 'dist', 'node_modules', `${SCOPE}api`, 'package.json'), JSON.stringify({ name: `${SCOPE}api`, version: '5.0.0', ...api }));
  carryTree(packageDir, tree);
  return { packageDir, tree };
}

/** The staged package's workspace: one released package in it, `api`. */
const WORKSPACE: Workspace = { scope: SCOPE, released: [`${SCOPE}api`] };

describe('assertCarriedTree', () => {
  test('passes the tree as carried, and reports it', () => {
    const { packageDir, tree } = staged();
    expect(assertCarriedTree(packageDir, tree, WORKSPACE).map((e) => `${e.name}@${e.version}`)).toEqual(['@s/b@2.0.0', 'a@1.0.0']);
  });

  test('refuses a package of the workspace\'s scope that was not released, and a released one left out, naming each (R126 review: gemini-2)', () => {
    const { packageDir, tree } = staged();
    const stray = join(packageDir, 'dist', 'node_modules', `${SCOPE}stray`);
    mkdirSync(stray, { recursive: true });
    writeFileSync(join(stray, 'package.json'), JSON.stringify({ name: `${SCOPE}stray`, version: '5.0.0' }));
    expect(() => assertCarriedTree(packageDir, tree, WORKSPACE)).toThrow(new RegExp(`carries ${SCOPE}stray, in the workspace's scope but not a released package`, 'u'));
    const { packageDir: other, tree: otherTree } = staged();
    expect(() => assertCarriedTree(other, otherTree, { scope: SCOPE, released: [`${SCOPE}api`, `${SCOPE}core`] })).toThrow(new RegExp(`leaves out ${SCOPE}core, which the release carries`, 'u'));
  });

  test('refuses an entry at another version, naming it', () => {
    const { packageDir, tree } = staged();
    writeFileSync(join(packageDir, 'dist', 'node_modules', 'a', 'package.json'), JSON.stringify({ name: 'a', version: '1.0.1', main: 'index.js' }));
    expect(() => assertCarriedTree(packageDir, tree, WORKSPACE)).toThrow(/carries a at "1\.0\.1", and pnpm-lock\.yaml holds 1\.0\.0/u);
  });

  test('refuses an entry whose files are not the tarball the integrity names, naming it', () => {
    const { packageDir, tree } = staged();
    writeFileSync(join(packageDir, 'dist', 'node_modules', '@s', 'b', 'index.js'), 'module.exports = "changed";\n');
    expect(() => assertCarriedTree(packageDir, tree, WORKSPACE)).toThrow(/carries @s\/b@2\.0\.0 with files other than the tarball .* 1 changed \(index\.js\)/u);
  });

  test('refuses a tree that leaves out an entry the lockfile reaches, naming it', () => {
    const { packageDir, tree } = staged();
    rmSync(join(packageDir, 'dist', 'node_modules', 'a'), { recursive: true });
    expect(() => assertCarriedTree(packageDir, tree, WORKSPACE)).toThrow(/leaves out a@1\.0\.0/u);
  });

  test('refuses a package the lockfile does not reach, naming it', () => {
    const { packageDir, tree } = staged();
    mkdirSync(join(packageDir, 'dist', 'node_modules', 'left-pad'));
    expect(() => assertCarriedTree(packageDir, tree, WORKSPACE)).toThrow(/carries left-pad, which pnpm-lock\.yaml does not reach/u);
  });

  // review: gemini-2, codex-1. A node_modules inside a carried package holds code the tree does not list, and Node finds it first.
  test('refuses a node_modules directory inside a carried workspace package, naming it', () => {
    const { packageDir, tree } = staged();
    const carried = join(packageDir, 'dist', 'node_modules');
    cpSync(join(carried, 'a'), join(carried, `${SCOPE}api`, 'dist', 'node_modules', 'a'), { recursive: true });
    expect(() => assertCarriedTree(packageDir, tree, WORKSPACE)).toThrow(new RegExp(`${SCOPE}api, carried in the one package, holds a node_modules directory`, 'u'));
  });

  // review: gemini-10. A carried file keeps the mode the tarball gave it.
  test.skipIf(process.platform === 'win32')('carries each file with its mode', () => {
    const { packageDir } = staged();
    expect(statSync(join(packageDir, 'dist', 'node_modules', 'a', 'bin.js')).mode & 0o111).not.toBe(0);
  });

  test('refuses to carry onto a package already there', () => {
    const { packageDir, tree } = staged();
    expect(() => { carryTree(packageDir, tree); }).toThrow(/dist\/node_modules\/(a|@s\/b) is already in the one package/u);
  });
});

describe('assertInstalledTree', () => {
  function installed(api?: Record<string, unknown>): { install: string; tree: Map<string, FetchedEntry> } {
    const { packageDir, tree } = staged(api);
    const install = fresh();
    mkdirSync(join(install, 'node_modules', '.bin'), { recursive: true });
    writeFileSync(join(install, 'node_modules', '.package-lock.json'), '{}');
    cpSync(packageDir, join(install, 'node_modules', 'one'), { recursive: true });
    return { install, tree };
  }

  const installedArgs = (api: Record<string, unknown>): [string, string, Map<string, FetchedEntry>, Workspace] => {
    const { install, tree } = installed(api);
    return [install, 'one', tree, WORKSPACE];
  };

  test('passes an install that holds the one package and its tree, each dependency resolving to the carried copy', () => {
    const { install, tree } = installed();
    expect(assertInstalledTree(install, 'one', tree, WORKSPACE)).toHaveLength(2);
  });

  test('refuses a package installed beside the one package, naming it', () => {
    const { install, tree } = installed();
    mkdirSync(join(install, 'node_modules', 'a'));
    expect(() => assertInstalledTree(install, 'one', tree, WORKSPACE)).toThrow(/holds a beside one/u);
  });

  test('refuses a carried package whose dependency resolves past the copy carried beside it', () => {
    const { install, tree } = installed({ dependencies: { a: '1.0.0', zzz: '1.0.0' } });
    expect(() => assertInstalledTree(install, 'one', tree, WORKSPACE)).toThrow(new RegExp(`${SCOPE}api, carried in the one package, resolves zzz to undefined, not to the copy carried beside it`, 'u'));
  });

  test('refuses a carried package whose own copy of a dependency shadows the tree\'s', () => {
    const { install, tree } = installed();
    const carried = join(install, 'node_modules', 'one', 'dist', 'node_modules');
    cpSync(join(carried, 'a'), join(carried, `${SCOPE}api`, 'node_modules', 'a'), { recursive: true });
    expect(() => assertInstalledTree(install, 'one', tree, WORKSPACE)).toThrow(/node_modules directory/u);
  });

  // review: codex-1, gemini-11. A peer the package requires is part of what it runs.
  test('refuses a required peer that is not carried, and passes an optional one that is not', () => {
    expect(() => assertInstalledTree(...installedArgs({ dependencies: { a: '1.0.0' }, peerDependencies: { zzz: '1' } }))).toThrow(new RegExp(`${SCOPE}api requires the peer zzz, which the one package does not carry`, 'u'));
    expect(assertInstalledTree(...installedArgs({ dependencies: { a: '1.0.0' }, peerDependencies: { zzz: '1' }, peerDependenciesMeta: { zzz: { optional: true } } }))).toHaveLength(2);
  });

  // review: codex-1. An optional dependency that is carried resolves to the carried copy like any other.
  test('resolves a carried optional dependency, and passes an optional one that is not carried', () => {
    expect(assertInstalledTree(...installedArgs({ optionalDependencies: { '@s/b': '2.0.0', zzz: '1.0.0' } }))).toHaveLength(2);
  });

  // review: gemini-1. Beside dist, the one package holds what the release put there and nothing an install added.
  test('refuses anything at the one package\'s root beyond its manifest, its notices and its build', () => {
    const { install, tree } = installed();
    mkdirSync(join(install, 'node_modules', 'one', 'node_modules', 'x'), { recursive: true });
    expect(() => assertInstalledTree(install, 'one', tree, WORKSPACE)).toThrow(/one holds node_modules at its root/u);
  });
});

// review: gemini-9. The tree is read for the dependencies the packed manifests name, not only the source ones.
describe('assertRootsAgree', () => {
  test('refuses a packed manifest whose third-party dependencies are not the source manifest\'s, naming the package', () => {
    const source = new Map([['packages/x', { a: '1.0.0' }]]);
    expect(() => { assertRootsAgree(source, new Map([['packages/x', { a: '1.0.0' }]])); }).not.toThrow();
    expect(() => { assertRootsAgree(source, new Map([['packages/x', { a: '1.0.1' }]])); }).toThrow(/packages\/x was packed depending on \{"a":"1\.0\.1"\}/u);
  });
});
