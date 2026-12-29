/**
 * R34: what a tree declares to install, read from its root, and what each
 * declared installer reads of its lockfile. Each refusal names its cause.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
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
    expect(plan).toMatchObject({ kind: 'install', installer: NPM_INSTALLER, packages: [{ key: 'node_modules/a', integrity: HASH, unverifiable: null, link: null, dependencies: [] }] });
  });
});

describe('a file where a dependency tree belongs (R89, #365)', () => {
  const LOCKED = { 'package.json': '{}', 'package-lock.json': hashedLockfile('x', []) };

  test('is refused where the plan installs, at any depth, in any case, naming each path', async () => {
    await files({ ...LOCKED, node_modules: 'a file', 'src/Node_Modules': 'a file', 'a/b/node_modules': 'a file', 'docs/readme.md': '' });
    const reason = await refusal();
    expect(reason).toMatch(/the tree holds a\/b\/node_modules; node_modules; src\/Node_Modules under/u);
    expect(reason).toMatch(/not a directory or a link/u);
  });

  test("for the installer that installs it: each of pip's tree names, and none of npm's (gemini-1, codex-2)", async () => {
    await files({ 'requirements.txt': `pytest==9.0.1 \\\n    --hash=sha256:${'a'.repeat(64)}\n`, '.venv': 'a file', 'lib/__pycache__': 'a file', 'x/Site-Packages': 'a file', 'web/node_modules': 'a file' });
    expect(await refusal()).toMatch(/the tree holds \.venv; lib\/__pycache__; x\/Site-Packages under/u);
  });

  test("a file under another stack's tree name is not in the way: npm places no .venv (gemini-1)", async () => {
    await files({ ...LOCKED, '.venv': 'a file', 'docs/__pycache__': 'a file', 'site-packages': 'a file' });
    expect((await planInstall(root, INSTALLERS, GRANTED)).kind).toBe('install');
  });

  test('names five paths and counts the rest (codex-3, gemini-6)', async () => {
    await files({ ...LOCKED, ...Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((d) => [`${d}/node_modules`, 'a file'])) });
    expect(await refusal()).toMatch(/the tree holds a\/node_modules; b\/node_modules; c\/node_modules; d\/node_modules; e\/node_modules; and 2 more under/u);
  });

  test('a directory or a link of that name is the removal’s, and not refused here (gemini-2)', async () => {
    await files({ ...LOCKED, 'node_modules/a/index.js': '', 'vendor/x/index.js': '' });
    await mkdir(join(root, 'src'), { recursive: true });
    // A junction where the platform has one: a directory link needs no privilege on Windows.
    await symlink(join(root, 'vendor'), join(root, 'src', 'node_modules'), 'junction');
    expect((await planInstall(root, INSTALLERS, GRANTED)).kind).toBe('install');
  });

  test('a tree that installs nothing is not refused for one: nothing is placed over it', async () => {
    await files({ 'hello.txt': 'x', node_modules: 'a file' });
    expect(await planInstall(root, INSTALLERS, GRANTED)).toEqual({ kind: 'none' });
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
        { key: 'node_modules/a', integrity: HASH, unverifiable: null, link: null, dependencies: [] },
        { key: 'node_modules/git', integrity: null, unverifiable: 'it records no integrity hash', link: null, dependencies: [] },
        { key: 'node_modules/local', integrity: HASH, unverifiable: 'it resolves from file:local-1.0.0.tgz, not from a registry', link: null, dependencies: [] },
        { key: 'node_modules/ws', integrity: null, unverifiable: 'it links to packages/ws in the tree, which the lockfile does not declare as a workspace member', link: null, dependencies: [] },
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
        { key: 'a@1.0.0', integrity: HASH, unverifiable: null, link: null, dependencies: [] },
        { key: 'evil@file:evil-1.0.0.tgz', integrity: HASH, unverifiable: 'it resolves from file:evil-1.0.0.tgz, not from a registry', link: null, dependencies: [] },
        { key: 'g@https://codeload.github.com/x/y/tar.gz/abc', integrity: null, unverifiable: 'it records no integrity hash', link: null, dependencies: [] },
        { key: 'r@git+https://example.com/r.git#abc', integrity: null, unverifiable: 'it is a git dependency, not a registry download', link: null, dependencies: [] },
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
        { key: 'node_modules/@w/a', integrity: null, unverifiable: null, link: { path: 'node_modules/@w/a', target: 'packages/a' }, dependencies: [] },
        { key: 'packages/a/node_modules/dep', integrity: HASH, unverifiable: null, link: null, dependencies: [] },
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
      // A registry dependency is bound to the package it installs (R50 external review, gemini-1).
      ['. > reg', null, null],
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
    // pnpm 12 ignores the two settings as arguments and reads them from its environment (A-R84-01).
    expect(PNPM_INSTALLER.env).toMatchObject({ PNPM_CONFIG_HOIST_WORKSPACE_PACKAGES: 'false', PNPM_CONFIG_FETCH_RETRIES: '0', NODE_USE_ENV_PROXY: '1' });
    expect(PNPM_INSTALLER.steps[0].filter((argument) => argument.startsWith('--config.'))).toEqual([]);
    expect(PNPM_INSTALLER.steps[0][1]).toMatch(/^pnpm@12\.3\.4\+sha512\.[0-9a-f]{128}$/u);
    expect([NPM_INSTALLER.stripped, PNPM_INSTALLER.stripped]).toEqual([['scripts'], ['scripts', 'packageManager', 'devEngines']]);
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

  test('A-R84-01: a manifest pnpm reads pins no package manager', () => {
    const manifest = Buffer.from(JSON.stringify({ name: 'm', packageManager: 'pnpm@10.18.3', devEngines: { packageManager: { name: 'pnpm', version: '9' } }, scripts: { prepare: 'x' }, dependencies: { a: '1.0.0' } }));
    const copy = installInput(PNPM_INSTALLER, 'package.json', manifest);
    expect(copy.ok && JSON.parse(copy.bytes.toString('utf8'))).toEqual({ name: 'm', dependencies: { a: '1.0.0' } });
    const npm = installInput(NPM_INSTALLER, 'package.json', manifest);
    expect(npm.ok && Object.keys(JSON.parse(npm.bytes.toString('utf8')) as object)).toEqual(['name', 'packageManager', 'devEngines', 'dependencies']);
  });

  test('pnpm: a lockfile that patches a package is refused, naming it', () => {
    const read = lockedPackages(PNPM_INSTALLER, `lockfileVersion: '9.0'\npatchedDependencies:\n  is-number@7.0.0:\n    hash: ${'a'.repeat(64)}\n    path: patches/package.json\n`);
    expect(read).toMatchObject({ ok: false, reason: expect.stringMatching(/patchedDependencies \(is-number@7\.0\.0\)/) as unknown });
  });
});

describe('pnpm 12: two documents, and the workspace file (R84, A-R84-01)', () => {
  const MANAGER = [
    '---', "lockfileVersion: '9.0'", 'importers:', '  .:', '    configDependencies: {}', '    packageManagerDependencies:', '      pnpm:', '        specifier: 12.3.4', '        version: 12.3.4',
    'packages:', "  '@pnpm/exe.linux-x64@12.3.4':", `    resolution: {integrity: ${HASH}}`, '  pnpm@12.3.4:', `    resolution: {integrity: ${HASH}}`,
    'snapshots:', "  '@pnpm/exe.linux-x64@12.3.4': {}", '  pnpm@12.3.4:', '    optionalDependencies:', "      '@pnpm/exe.linux-x64': 12.3.4", '',
  ].join('\n');
  const PROJECT = ['---', "lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:', '      a:', '        specifier: 1.0.0', '        version: 1.0.0', 'packages:', '  a@1.0.0:', `    resolution: {integrity: ${HASH}}`, 'snapshots:', '  a@1.0.0: {}', ''].join('\n');
  const read = (text: string): ReturnType<typeof lockedPackages> => lockedPackages(PNPM_INSTALLER, text);
  const refused = (text: string): string => {
    const result = read(text);
    return result.ok ? '' : result.reason;
  };

  test('two documents are read as the package manager\'s record and the project, and only the project\'s packages are pinned', () => {
    expect(read(`${MANAGER}${PROJECT}`)).toEqual({ ok: true, packages: [
      // The importer's dependency, bound to the package it installs (R50 external review, gemini-1).
      { key: '. > a', integrity: HASH, unverifiable: null, link: null, dependencies: ['a@1.0.0'] },
      { key: 'a@1.0.0', integrity: HASH, unverifiable: null, link: null, dependencies: [] },
    ] });
    // One document with no marker is the project's. Behind a marker pnpm reads it as its own record and finds no lockfile (run in the pinned image, codex-7).
    expect(read(PROJECT.replace('---\n', ''))).toMatchObject({ ok: true, packages: [{ key: '. > a' }, { key: 'a@1.0.0' }] });
    expect(refused(PROJECT)).toMatch(/opens with a document marker and holds no second document/);
    // pnpm reads a lockfile checked out with CRLF line endings, or behind a byte-order mark, as the same two documents.
    expect(read(`\uFEFF${MANAGER}${PROJECT}`.replaceAll('\n', '\r\n'))).toEqual(read(`${MANAGER}${PROJECT}`));
  });

  test('this repository\'s own lockfile is read, every package hashed and every link to a member', async () => {
    const { readFile } = await import('node:fs/promises');
    const own = read(await readFile(join(import.meta.dirname, '..', '..', '..', 'pnpm-lock.yaml'), 'utf8'));
    expect(own.ok && own.packages.filter((p) => p.unverifiable !== null)).toEqual([]);
    expect(own.ok && own.packages.some((p) => p.link !== null)).toBe(true);
    expect(own.ok && own.packages.some((p) => p.key.startsWith('pnpm@'))).toBe(false);
  });

  test('three documents, none, and a document that does not parse are refused', () => {
    expect(refused(`${MANAGER}${PROJECT}${PROJECT}`)).toMatch(/holds 3 YAML documents/);
    expect(refused('')).toMatch(/holds 0 YAML documents/);
    expect(refused(`${MANAGER}---\nlockfileVersion: [\n`)).toMatch(/is not YAML/);
    expect(refused(`---\n: [\n${PROJECT}`)).toMatch(/is not YAML/);
  });

  test('a first document of another shape is refused, naming what it holds', () => {
    // Two projects: the first would otherwise be read as nothing and its packages installed unseen.
    expect(refused(`${PROJECT}${PROJECT}`)).toMatch(/first document's root declares dependencies/);
    expect(refused(`${MANAGER.replace("lockfileVersion: '9.0'", "lockfileVersion: '10.0'")}${PROJECT}`)).toMatch(/first document is lockfile version "10\.0"/);
    expect(refused(`${MANAGER.replace('importers:', 'patchedDependencies: {}\nimporters:')}${PROJECT}`)).toMatch(/first document holds patchedDependencies/);
    expect(refused(`${MANAGER.replace('  .:', '  packages/a: {}\n  .:')}${PROJECT}`)).toMatch(/importers are packages\/a, \./);
    expect(refused(`${MANAGER.replace('      pnpm:', '      yarn:')}${PROJECT}`)).toMatch(/pins yarn as a package manager/);
    expect(refused(`${MANAGER.replace('  pnpm@12.3.4:\n    resolution', '  evil@1.0.0:\n    resolution')}${PROJECT}`)).toMatch(/packages hold evil@1\.0\.0, which is not pnpm/);
    expect(refused(`---\n- a\n${PROJECT}`)).toMatch(/first document is not a mapping/);
  });

  test('a config dependency is refused, naming it', () => {
    const configured = MANAGER.replace('    configDependencies: {}', '    configDependencies:\n      pnpm-plugin-x:\n        specifier: 1.0.0\n        version: 1.0.0');
    expect(refused(`${configured}${PROJECT}`)).toMatch(/config dependencies \(pnpm-plugin-x\), packages that configure the install itself/);
  });

  test('every refusal the project document met as the only one, it meets as the second', () => {
    const patched = PROJECT.replace('importers:', `patchedDependencies:\n  a@1.0.0:\n    hash: ${'a'.repeat(64)}\n    path: patches/a.patch\nimporters:`);
    expect(refused(`${MANAGER}${patched}`)).toMatch(/patchedDependencies \(a@1\.0\.0\)/);
    expect(refused(`${MANAGER}${PROJECT.replace("lockfileVersion: '9.0'", "lockfileVersion: '6.0'")}`)).toMatch(/6\.0/);
    const filed = read(`${MANAGER}${PROJECT.replace('version: 1.0.0\npackages', 'version: file:vendor/a\npackages')}`);
    expect(filed.ok && filed.packages.find((p) => p.key === '. > a')?.unverifiable).toMatch(/file:vendor\/a/);
  });

  test('the workspace file reaches the install as the keys pnpm\'s installer keeps, and nothing else', async () => {
    const { parse } = await import('yaml');
    const written = [
      'packages:', '  - packages/*', 'catalog:', '  a: 1.0.0', 'catalogs:', '  old:', '    a: 0.9.0', 'overrides:', '  b: 2.0.0', 'packageExtensions:', '  c:', '    dependencies:', '      d: 1.0.0',
      'ignoredOptionalDependencies:', '  - fsevents', 'autoInstallPeers: false', 'peersSuffixMaxLength: 40',
      // What a change could write there and no lockfile hash covers.
      'nodeLinker: hoisted', 'modulesDir: mods', 'virtualStoreDir: store', 'hoistWorkspacePackages: true', 'publicHoistPattern:', "  - '*'", 'pnpmfile: tools/hook.cjs', 'ignorePnpmfile: false', 'ignoreScripts: false',
      'dangerouslyAllowAllBuilds: true', 'allowBuilds:', '  a: true', 'onlyBuiltDependencies:', '  - a', 'configDependencies:', '  plugin: 1.0.0+sha512-x', 'registry: https://example.invalid/', 'fetchRetries: 9',
      'excludeLinksFromLockfile: true', 'injectWorkspacePackages: true', 'frozenLockfile: false', 'pmOnFail: ignore', '',
    ].join('\n');
    const copy = installInput(PNPM_INSTALLER, 'pnpm-workspace.yaml', Buffer.from(written));
    expect(copy.ok && parse(copy.bytes.toString('utf8'))).toEqual({
      packages: ['packages/*'], catalog: { a: '1.0.0' }, catalogs: { old: { a: '0.9.0' } }, overrides: { b: '2.0.0' }, packageExtensions: { c: { dependencies: { d: '1.0.0' } } },
      ignoredOptionalDependencies: ['fsevents'], autoInstallPeers: false, peersSuffixMaxLength: 40,
    });
    expect(PNPM_INSTALLER.kept?.keys).toEqual(['packages', 'catalog', 'catalogs', 'overrides', 'packageExtensions', 'ignoredOptionalDependencies', 'autoInstallPeers', 'peersSuffixMaxLength']);
  });

  test('a workspace file that does not parse, or is not a mapping, is refused; a file of that name below the root is no settings file', () => {
    expect(installInput(PNPM_INSTALLER, 'pnpm-workspace.yaml', Buffer.from('packages: [\n'))).toMatchObject({ ok: false, reason: expect.stringMatching(/pnpm-workspace\.yaml is not YAML/) as unknown });
    expect(installInput(PNPM_INSTALLER, 'pnpm-workspace.yaml', Buffer.from('- packages/*\n'))).toMatchObject({ ok: false, reason: expect.stringMatching(/not a YAML mapping/) as unknown });
    expect(installInput(PNPM_INSTALLER, 'pnpm-workspace.yaml', Buffer.from(''))).toMatchObject({ ok: false, reason: expect.stringMatching(/holds 0 YAML documents/) as unknown });
    expect(installInput(PNPM_INSTALLER, 'pnpm-workspace.yaml', Buffer.from('packages:\n  - a\n---\nmodulesDir: mods\n'))).toMatchObject({ ok: false, reason: expect.stringMatching(/holds 2 YAML documents/) as unknown });
    // npm keeps no settings file: one of that name is no input of its install, and nothing rewrites it.
    expect(NPM_INSTALLER.kept).toBeNull();
    expect(NPM_INSTALLER.files).not.toContain('pnpm-workspace.yaml');
  });

  test('pnpm 12\'s failures are named: an outdated lockfile, a failed hash, an unreachable registry', () => {
    expect(PNPM_INSTALLER.failure('Error: ERR_PNPM_OUTDATED_LOCKFILE')).toMatch(/does not match the manifest/);
    expect(PNPM_INSTALLER.failure('Error: ERR_PNPM_FROZEN_LOCKFILE_WITH_OUTDATED_LOCKFILE')).toMatch(/does not match the manifest/);
    expect(PNPM_INSTALLER.failure('Error: ERR_PNPM_LOCKFILE_CONFIG_MISMATCH')).toMatch(/does not match the manifest/);
    expect(PNPM_INSTALLER.failure('Error: ERR_PNPM_TARBALL_INTEGRITY')).toMatch(/integrity hash/);
    expect(PNPM_INSTALLER.failure('Error: ERR_PNPM_TARBALL_FETCH_TARBALL\n  ├─▶ client error (Connect)')).toMatch(/could not be reached/);
    expect(PNPM_INSTALLER.failure('Error: ERR_PNPM_META_FETCH_FAIL')).toMatch(/could not be reached/);
  });
});

describe('what the runtime reads of a pnpm file is what pnpm reads of it (R84 external review)', () => {
  const PACKAGES = ['packages:', '  a@1.0.0:', `    resolution: {integrity: ${HASH}}`, 'snapshots:', '  a@1.0.0: {}', ''].join('\n');
  const HEAD = ["lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:', '      a:', '        specifier: 1.0.0', '        version: 1.0.0', ''].join('\n');
  const indented = PACKAGES.split('\n').map((line) => (line === '' ? line : `  ${line}`)).join('\n');
  const refused = (text: string): string => {
    const result = lockedPackages(PNPM_INSTALLER, text);
    return result.ok ? `read ${JSON.stringify(result.packages.map((p) => p.key))}` : result.reason;
  };

  test('codex-1, gemini-5: a lockfile whose packages sit under a merge key, which pnpm expands and this parser does not, is refused', () => {
    expect(refused(`${HEAD}${PACKAGES}`)).toBe('read [". > a","a@1.0.0"]');
    expect(refused(`${HEAD}<<:\n${indented}`)).toMatch(/uses a merge key/);
    expect(refused(`${HEAD}x: &hidden\n${indented}<<: *hidden\n`)).toMatch(/uses an anchor/);
    expect(refused(`${HEAD}x:\n${indented}y: *nowhere\n`)).toMatch(/is not YAML|uses an alias/);
    expect(refused(`${HEAD}${PACKAGES.replace('a@1.0.0: {}', 'a@1.0.0: !!map {}')}`)).toMatch(/uses an explicit tag/);
    // In the package manager's document too.
    expect(refused(`---\nlockfileVersion: '9.0'\n<<:\n  importers: {}\n---\n${HEAD}${PACKAGES}`)).toMatch(/uses a merge key/);
  });

  test('codex-1: the workspace file is refused the same way', () => {
    expect(installInput(PNPM_INSTALLER, 'pnpm-workspace.yaml', Buffer.from('packages:\n  - a\noverrides:\n  <<:\n    b: 2.0.0\n'))).toMatchObject({ ok: false, reason: expect.stringMatching(/uses a merge key/) as unknown });
    expect(installInput(PNPM_INSTALLER, 'pnpm-workspace.yaml', Buffer.from('packages: &p\n  - a\ncatalog: *p\n'))).toMatchObject({ ok: false, reason: expect.stringMatching(/uses an anchor/) as unknown });
  });

  test('codex-7: documents are split where pnpm splits them, so no marker pnpm does not know makes a document', () => {
    // A marker pnpm's splitter does not match (a trailing space, a comment) leaves pnpm one part holding two documents, which it refuses; so does the runtime.
    expect(refused(`--- \n${HEAD}---\n${HEAD}${PACKAGES}`)).toMatch(/holds 2 YAML documents/);
    expect(refused(`${HEAD}---\n${HEAD}${PACKAGES}`)).toMatch(/holds 2 YAML documents/);
    expect(refused(`---\n${HEAD}--- # not pnpm's separator\n${HEAD}${PACKAGES}`)).toMatch(/opens with a document marker and holds no second document/);
    expect(refused(`---\n${HEAD}---\n${HEAD}${PACKAGES}...\n---\n${HEAD}`)).toMatch(/holds 3 YAML documents/);
  });

  test('gemini-4: a config dependency named in the project document is refused, as one in the package manager\'s is', () => {
    expect(refused(`${HEAD.replace('  .:\n', '  .:\n    configDependencies:\n      plug:\n        specifier: 1.0.0\n        version: 1.0.0\n')}${PACKAGES}`)).toMatch(/config dependencies \(plug\)/);
    expect(refused(`configDependencies:\n  plug: 1.0.0\n${HEAD}${PACKAGES}`)).toMatch(/config dependencies \(plug\)/);
    expect(refused(`${HEAD.replace('  .:\n', '  .:\n    configDependencies: {}\n')}${PACKAGES}`)).toBe('read [". > a","a@1.0.0"]');
  });
});
