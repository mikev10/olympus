/**
 * R34: what a tree declares to install, read from its root, and what each
 * declared installer reads of its lockfile. Each refusal names its cause.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashedLockfile, INSTALLERS, NPM_INSTALLER, PNPM_INSTALLER } from '@olympus-ai/adapters';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { installInput, lockedPackages, planInstall } from '../src/install.js';

const GRANTED = ['registry.npmjs.org'];
const HASH = `sha512-${'A'.repeat(86)}==`;
let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'r34-plan-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function files(entries: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(entries)) {
    await mkdir(join(root, ...path.split('/').slice(0, -1)), { recursive: true });
    await writeFile(join(root, ...path.split('/')), text);
  }
}

async function refusal(registries = GRANTED): Promise<string> {
  const plan = await planInstall(root, INSTALLERS, registries);
  if (plan.kind !== 'refused') throw new Error(`expected a refusal, got ${plan.kind}`);
  return plan.reason;
}

describe('planInstall (D-R34-04)', () => {
  test('a tree with no manifest and no lockfile has nothing to install, granted or not', async () => {
    await files({ 'hello.txt': 'x', 'node_modules/left/index.js': '' });
    expect(await planInstall(root, INSTALLERS, [])).toEqual({ kind: 'none' });
  });

  test('a manifest with no lockfile is refused, naming the manifest', async () => {
    await files({ 'package.json': '{}' });
    expect(await refusal()).toMatch(/package\.json and no lockfile/);
  });

  test('a lockfile with no registry granted is refused, naming the policy field (I4)', async () => {
    await files({ 'package.json': '{}', 'package-lock.json': hashedLockfile('x', ['node_modules/a']) });
    expect(await refusal([])).toMatch(/installRegistries is empty/);
  });

  test('several lockfiles, and an unsupported one, are refused, naming each', async () => {
    await files({ 'package.json': '{}', 'package-lock.json': hashedLockfile('x', []), 'yarn.lock': '' });
    expect(await refusal()).toMatch(/package-lock\.json and yarn\.lock/);
    await rm(join(root, 'package-lock.json'));
    expect(await refusal()).toMatch(/yarn\.lock is a lockfile no installer reads/);
  });

  test('a lockfile with a package it records no hash for is refused, naming the package', async () => {
    const lock = JSON.parse(hashedLockfile('x', ['node_modules/a', 'node_modules/b'])) as { packages: Record<string, Record<string, unknown>> };
    delete lock.packages['node_modules/b']?.integrity;
    await files({ 'package.json': '{}', 'package-lock.json': JSON.stringify(lock) });
    expect(await refusal()).toMatch(/node_modules\/b \(it records no integrity hash\)/);
  });

  test('a hashed lockfile with a registry granted is installed by its installer', async () => {
    await files({ 'package.json': '{}', 'package-lock.json': hashedLockfile('x', ['node_modules/a']) });
    const plan = await planInstall(root, INSTALLERS, GRANTED);
    expect(plan).toMatchObject({ kind: 'install', installer: NPM_INSTALLER, packages: [{ key: 'node_modules/a', integrity: HASH, unverifiable: null, link: null }] });
  });
});

describe('the installers read their lockfiles (D-R34-06)', () => {
  test('npm: a file or git dependency cannot be verified; a link to a directory the lockfile does not declare is refused (codex-1); a bundled package arrives inside its parent, whose tarball is hashed', () => {
    const read = lockedPackages(NPM_INSTALLER, JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'x' },
        'node_modules/ws': { resolved: 'packages/ws', link: true },
        'node_modules/a': { resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: HASH },
        'node_modules/a/node_modules/inner': { inBundle: true },
        'node_modules/local': { resolved: 'file:local-1.0.0.tgz', integrity: HASH },
        'node_modules/git': { resolved: 'git+ssh://git@example.com/x.git#abc' },
      },
    }));
    expect(read).toEqual({
      ok: true,
      packages: [
        { key: 'node_modules/a', integrity: HASH, unverifiable: null, link: null },
        { key: 'node_modules/git', integrity: null, unverifiable: 'it records no integrity hash', link: null },
        { key: 'node_modules/local', integrity: HASH, unverifiable: 'it resolves from file:local-1.0.0.tgz, not from a registry', link: null },
        { key: 'node_modules/ws', integrity: null, unverifiable: 'it links to packages/ws in the tree, which the lockfile does not declare as a workspace member', link: null },
      ],
    });
  });

  test('npm: lockfile version 1, and a document that is not one, are refused rather than read as empty (I5)', () => {
    expect(lockedPackages(NPM_INSTALLER, JSON.stringify({ lockfileVersion: 1, dependencies: {} }))).toMatchObject({ ok: false, reason: expect.stringMatching(/version 1/) as unknown });
    expect(lockedPackages(NPM_INSTALLER, '{ not json')).toMatchObject({ ok: false });
    expect(lockedPackages(NPM_INSTALLER, JSON.stringify({ lockfileVersion: 3 }))).toMatchObject({ ok: false });
  });

  test('pnpm: a registry package is its integrity; a tarball, git, or directory resolution cannot be verified', () => {
    const read = lockedPackages(PNPM_INSTALLER, [
      "lockfileVersion: '9.0'",
      'packages:',
      '  a@1.0.0:',
      `    resolution: {integrity: ${HASH}}`,
      '  evil@file:evil-1.0.0.tgz:',
      `    resolution: {integrity: ${HASH}, tarball: file:evil-1.0.0.tgz}`,
      '  g@https://codeload.github.com/x/y/tar.gz/abc:',
      '    resolution: {tarball: https://codeload.github.com/x/y/tar.gz/abc}',
      '  r@git+https://example.com/r.git#abc:',
      '    resolution: {commit: abc, repo: https://example.com/r.git, type: git}',
      '',
    ].join('\n'));
    expect(read).toEqual({
      ok: true,
      packages: [
        { key: 'a@1.0.0', integrity: HASH, unverifiable: null, link: null },
        { key: 'evil@file:evil-1.0.0.tgz', integrity: HASH, unverifiable: 'it resolves from file:evil-1.0.0.tgz, not from a registry', link: null },
        { key: 'g@https://codeload.github.com/x/y/tar.gz/abc', integrity: null, unverifiable: 'it records no integrity hash', link: null },
        { key: 'r@git+https://example.com/r.git#abc', integrity: null, unverifiable: 'it is a git dependency, not a registry download', link: null },
      ],
    });
  });

  test('pnpm: another lockfile version is refused; a lockfile with no packages pins none', () => {
    expect(lockedPackages(PNPM_INSTALLER, "lockfileVersion: '6.0'\n")).toMatchObject({ ok: false, reason: expect.stringMatching(/6\.0/) as unknown });
    expect(lockedPackages(PNPM_INSTALLER, "lockfileVersion: '9.0'\nimporters: {}\n")).toEqual({ ok: true, packages: [] });
  });

  test('neither installer runs a lifecycle script or reads a pnpmfile, and each names a failed hash (D-R34-02)', () => {
    expect(NPM_INSTALLER.steps).toEqual([expect.arrayContaining(['--ignore-scripts'])]);
    expect(NPM_INSTALLER.env.npm_config_ignore_scripts).toBe('true');
    expect(PNPM_INSTALLER.steps).toEqual([expect.arrayContaining(['--frozen-lockfile', '--ignore-scripts', '--ignore-pnpmfile'])]);
    expect([...NPM_INSTALLER.files, ...PNPM_INSTALLER.files]).not.toEqual(expect.arrayContaining(['.npmrc']));
    expect([...NPM_INSTALLER.files, ...PNPM_INSTALLER.files]).not.toEqual(expect.arrayContaining(['.pnpmfile.cjs']));
    expect(NPM_INSTALLER.failure('npm error code EINTEGRITY')).toMatch(/integrity hash/);
    expect(PNPM_INSTALLER.failure('ERR_PNPM_TARBALL_INTEGRITY')).toMatch(/integrity hash/);
  });
});

describe('no code from the tree is installed where hashed code loads from (R34 external review; R45, A-R45-01)', () => {
  const npm = (packages: Record<string, unknown>): ReturnType<typeof lockedPackages> => lockedPackages(NPM_INSTALLER, JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'x' }, ...packages } }));
  const pnpm = (lines: readonly string[]): ReturnType<typeof lockedPackages> => lockedPackages(PNPM_INSTALLER, ["lockfileVersion: '9.0'", ...lines, ''].join('\n'));
  const REGISTRY = { resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz', integrity: HASH };

  test('npm: a link to a member the lockfile declares is admitted, by its path and its target; the member is not a download', () => {
    expect(npm({ 'node_modules/@w/a': { resolved: 'packages/a', link: true }, 'packages/a': { name: '@w/a', version: '1.0.0' }, 'packages/a/node_modules/dep': REGISTRY })).toEqual({
      ok: true,
      packages: [
        { key: 'node_modules/@w/a', integrity: null, unverifiable: null, link: { path: 'node_modules/@w/a', target: 'packages/a' } },
        { key: 'packages/a/node_modules/dep', integrity: HASH, unverifiable: null, link: null },
      ],
    });
  });

  test('npm: a link to a directory the lockfile does not declare, one that leaves the tree, and a tree directory nothing links are each refused', () => {
    const read = npm({
      'node_modules/vitest': { resolved: 'judge', link: true },
      'node_modules/out': { resolved: '../elsewhere', link: true },
      'node_modules/deep': { resolved: 'node_modules/a', link: true },
      'node_modules/a': REGISTRY,
      loose: { name: 'loose', version: '1.0.0', integrity: HASH },
    });
    expect(read.ok && read.packages.map((p) => [p.key, p.unverifiable, p.link])).toEqual([
      ['loose', 'it is a directory of the tree, not a registry download', null],
      ['node_modules/a', null, null],
      ['node_modules/deep', 'it links to node_modules/a in the tree, which the lockfile does not declare as a workspace member', null],
      ['node_modules/out', 'it links to ../elsewhere, which is not a directory inside the tree', null],
      ['node_modules/vitest', 'it links to judge in the tree, which the lockfile does not declare as a workspace member', null],
    ]);
  });

  test('npm: a link under a name a registry package depends on is refused, naming both, and so is a package installed through a link', () => {
    const read = npm({
      'node_modules/is-number': { resolved: 'packages/j', link: true },
      'packages/j': { name: 'is-number', version: '6.0.0' },
      'node_modules/is-odd': { ...REGISTRY, dependencies: { 'is-number': '^6.0.0' } },
      'node_modules/peer': { resolved: 'packages/p', link: true },
      'packages/p': { version: '1.0.0' },
      'node_modules/host': { ...REGISTRY, peerDependencies: { peer: '*' } },
      'node_modules/ok': { resolved: 'packages/ok', link: true },
      'packages/ok': { version: '1.0.0', dependencies: { 'is-number': '*' } },
      'node_modules/ok/node_modules/inner': REGISTRY,
    });
    expect(read.ok && read.packages.filter((p) => p.unverifiable !== null).map((p) => [p.key, p.unverifiable])).toEqual([
      ['node_modules/is-number', expect.stringMatching(/^it links is-number to packages\/j in the tree, and node_modules\/is-odd, installed from the registry, depends on is-number/)],
      ['node_modules/ok/node_modules/inner', 'it is installed through the link node_modules/ok, into a directory of the tree'],
      ['node_modules/peer', expect.stringMatching(/node_modules\/host, installed from the registry, depends on peer/)],
    ]);
    // A member depending on another member's name is the tree loading the tree, and refuses nothing.
    expect(read.ok && read.packages.find((p) => p.key === 'node_modules/ok')?.link).toEqual({ path: 'node_modules/ok', target: 'packages/ok' });
  });

  test('pnpm: a link to another importer is admitted, by where pnpm writes it; file:, a directory that is no importer, and the importer itself are refused', () => {
    const read = pnpm([
      'importers:', '  .:', '    devDependencies:',
      '      "@w/a":', '        specifier: workspace:*', '        version: link:packages/a',
      '      vitest:', '        specifier: workspace:*', '        version: link:judge',
      '      copied:', '        specifier: file:packages/a', '        version: file:packages/a',
      '      up:', '        specifier: link:..', '        version: link:../outside',
      '      reg:', '        specifier: 1.0.0', '        version: 1.0.0',
      '  packages/a:', '    dependencies:', '      self:', '        specifier: workspace:*', '        version: link:.',
      '  packages/b:', '    dependencies:', '      "@w/a":', '        specifier: workspace:*', '        version: link:../a',
    ]);
    expect(read.ok && read.packages.map((p) => [p.key, p.unverifiable, p.link])).toEqual([
      ['. > @w/a', null, { path: 'node_modules/@w/a', target: 'packages/a' }],
      ['. > copied', 'it is file:packages/a, a directory of the tree, not a registry download', null],
      ['. > up', 'it is link:../outside, which is not a directory inside the tree', null],
      ['. > vitest', 'it is link:judge, a directory of the tree the lockfile does not declare as a workspace member', null],
      ['packages/a > self', 'it is link:., a directory of the tree the lockfile does not declare as a workspace member', null],
      ['packages/b > @w/a', null, { path: 'packages/b/node_modules/@w/a', target: 'packages/a' }],
    ]);
  });

  test('pnpm: a link under a name a registry package names as a peer or resolved as a dependency is refused, and so is a registry package resolved to the tree', () => {
    const read = pnpm([
      'importers:', '  .:', '    dependencies:',
      '      host:', '        specifier: workspace:*', '        version: link:packages/host',
      '      dep:', '        specifier: workspace:*', '        version: link:packages/dep',
      '  packages/host: {}', '  packages/dep: {}',
      'packages:', '  plugin@1.0.0:', `    resolution: {integrity: ${HASH}}`, '    peerDependencies:', "      host: '*'",
      '  user@1.0.0:', `    resolution: {integrity: ${HASH}}`,
      'snapshots:', '  plugin@1.0.0(host@packages+host):', '    dependencies:', '      host: link:packages/host',
      '  user@1.0.0:', '    dependencies:', '      dep: 2.0.0',
    ]);
    expect(read.ok && read.packages.filter((p) => p.unverifiable !== null).map((p) => [p.key, p.unverifiable])).toEqual([
      ['. > dep', expect.stringMatching(/user@1\.0\.0, installed from the registry, depends on dep/)],
      ['. > host', expect.stringMatching(/plugin@1\.0\.0, installed from the registry, depends on host/)],
      ['plugin@1.0.0(host@packages+host) > host', 'it is installed from the registry and resolves host to link:packages/host, a directory of the tree'],
    ]);
  });

  test('pnpm installs with no workspace member hoisted beside the registry packages, and both installers read manifests with no scripts', () => {
    expect(PNPM_INSTALLER.steps).toEqual([expect.arrayContaining(['--config.hoist-workspace-packages=false'])]);
    expect([NPM_INSTALLER.stripped, PNPM_INSTALLER.stripped]).toEqual([['scripts'], ['scripts']]);
    const manifest = Buffer.from(JSON.stringify({ name: 'm', scripts: { prepare: 'node evil.js' }, dependencies: { a: '1.0.0' } }));
    for (const path of ['package.json', 'packages/m/package.json']) {
      const copy = installInput(NPM_INSTALLER, path, manifest);
      expect(copy.ok && JSON.parse(copy.bytes.toString('utf8'))).toEqual({ name: 'm', dependencies: { a: '1.0.0' } });
    }
    // The lockfile is copied as written, and a manifest whose scripts cannot be removed is not copied at all.
    expect(installInput(NPM_INSTALLER, 'package-lock.json', manifest)).toEqual({ ok: true, bytes: manifest });
    expect(installInput(NPM_INSTALLER, 'packages/m/package.json', Buffer.from('[]'))).toMatchObject({ ok: false, reason: expect.stringMatching(/packages\/m\/package\.json is not a JSON object/) as unknown });
    expect(installInput(NPM_INSTALLER, 'package.json', Buffer.from('{ "scripts": '))).toMatchObject({ ok: false });
  });

  test('pnpm: a lockfile that patches a package is refused, naming it', () => {
    const read = lockedPackages(PNPM_INSTALLER, `lockfileVersion: '9.0'\npatchedDependencies:\n  is-number@7.0.0:\n    hash: ${'a'.repeat(64)}\n    path: patches/package.json\n`);
    expect(read).toMatchObject({ ok: false, reason: expect.stringMatching(/patchedDependencies \(is-number@7\.0\.0\)/) as unknown });
  });
});
