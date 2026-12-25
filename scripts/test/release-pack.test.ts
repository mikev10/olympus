/**
 * The one published manifest (R46a, A-R46-02): what it is written from, and
 * what the check on it refuses. The npm scope the workspace packages are
 * named under is a third party's, so a name in it must never be published.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { assertPublishedManifest, assertSamePackage, publishedManifest, readPacked, releaseTag, releasedPackages, SCOPE } from '../release-pack.ts';

const CLI_NAME = 'olympus-ai';

function packed(name: string, extra: { dependencies?: Record<string, string>; bin?: Record<string, string>; raw?: Record<string, unknown> } = {}): Parameters<typeof publishedManifest>[0] {
  return { name, version: '5.0.0', dependencies: extra.dependencies ?? {}, bin: extra.bin ?? {}, raw: { name, version: '5.0.0', type: 'module', devDependencies: { [`${SCOPE}api`]: '5.0.0' }, publishConfig: { access: 'public' }, ...extra.raw } };
}

const cli = packed(CLI_NAME, { bin: { [CLI_NAME]: './dist/main.js' } });
const api = packed(`${SCOPE}api`, { dependencies: { [`${SCOPE}core`]: '5.0.0', yaml: '2.9.1' }, bin: { 'factory-host': './dist/host/main.js' } });
const core = packed(`${SCOPE}core`, { dependencies: { picomatch: '4.0.7' } });

describe('publishedManifest', () => {
  // R126: every third-party package is carried at the lockfile's version, so an install resolves nothing from a range.
  test('names no dependency, third-party or workspace', () => {
    const manifest = publishedManifest(cli, [api, core]);
    expect(manifest.dependencies).toBeUndefined();
    expect(JSON.stringify(manifest)).not.toContain(SCOPE.slice(0, -1) + '/core"');
    expect(manifest.devDependencies).toBeUndefined();
    expect(manifest.publishConfig).toBeUndefined();
  });

  test('exposes every carried command from where the package is carried', () => {
    expect(publishedManifest(cli, [api, core]).bin).toEqual({ [CLI_NAME]: './dist/main.js', 'factory-host': `./dist/node_modules/${SCOPE}api/dist/host/main.js` });
  });

  test('names the source repository only when it is given one', () => {
    expect(publishedManifest(cli, [api, core]).repository).toBeUndefined();
    expect(publishedManifest(cli, [api, core], { repository: 'https://example.invalid/a/b' }).repository).toEqual({ type: 'git', url: 'https://example.invalid/a/b' });
  });

  // review: codex-4. The version that is published is the one the tag was checked against, in every package.
  test('refuses a carried package packed at another version than the one it was asked to publish', () => {
    expect(() => publishedManifest(cli, [api, { ...core, version: '5.0.1' }], { version: '5.0.0' })).toThrow(/core was packed at 5\.0\.1, and 5\.0\.0 was asked for/u);
  });

  test('a pack that is not a release is asked for no version, and holds its packages to none', () => {
    expect(publishedManifest(cli, [api, { ...core, version: '0.0.0' }]).version).toBe('5.0.0');
    expect(publishedManifest(cli, [api, core], { version: '5.0.0' }).version).toBe('5.0.0');
  });

  test('refuses a packed version that is not the one it was asked to publish', () => {
    expect(() => publishedManifest(cli, [api, core], { version: '5.0.1' })).toThrow(/packed at 5\.0\.0, and 5\.0\.1 was asked for/u);
    expect(publishedManifest(cli, [api, core], { version: '5.0.0' }).version).toBe('5.0.0');
  });

  test('refuses a carried package that depends on a workspace package not carried', () => {
    expect(() => publishedManifest(cli, [api])).toThrow(/core, which is not a released package/u);
  });

  test('refuses two versions of one dependency', () => {
    expect(() => publishedManifest(cli, [api, packed(`${SCOPE}core`, { dependencies: { yaml: '2.9.0' } })])).toThrow(/yaml is wanted at 2\.9\.1 and at 2\.9\.0/u);
  });

  test('refuses a range in a carried package', () => {
    expect(() => publishedManifest(cli, [api, packed(`${SCOPE}core`, { dependencies: { picomatch: '^4.0.7' } })])).toThrow(/not one exact version/u);
  });

  test('refuses two packages naming one command', () => {
    expect(() => publishedManifest(cli, [api, packed(`${SCOPE}core`, { bin: { 'factory-host': './dist/x.js' } })])).toThrow(/two packages name the command factory-host/u);
  });

  test('refuses to carry a package from outside the workspace scope', () => {
    expect(() => publishedManifest(cli, [packed('left-pad')])).toThrow(/no place to be carried/u);
  });
});

describe('assertPublishedManifest', () => {
  const good = { name: CLI_NAME, version: '5.0.0-rc.0', main: './dist/cli.js', bin: { [CLI_NAME]: './dist/main.js' }, files: ['dist'], dependencies: { yaml: '2.9.1' } };

  test('passes a manifest with exact third-party dependencies', () => {
    expect(() => { assertPublishedManifest(good); }).not.toThrow();
  });

  test.each([
    ['dependencies', { dependencies: { [`${SCOPE}api`]: '5.0.0' } }, /scope this project does not own/u],
    ['an alias', { dependencies: { api: `npm:${SCOPE}api@5.0.0` } }, /not one exact version/u],
    ['devDependencies', { devDependencies: { [`${SCOPE}api`]: '5.0.0' } }, /devDependencies/u],
    ['peerDependencies', { peerDependencies: { [`${SCOPE}api`]: '5.0.0' } }, /peerDependencies/u],
    ['optionalDependencies', { optionalDependencies: { [`${SCOPE}api`]: '5.0.0' } }, /optionalDependencies/u],
    ['bundleDependencies', { bundleDependencies: [`${SCOPE}api`] }, /bundleDependencies/u],
    ['overrides', { overrides: { yaml: '2.9.0' } }, /overrides/u],
    ['a workspace protocol', { dependencies: { yaml: 'workspace:*' } }, /not one exact version/u],
    ['a scoped name', { name: `${SCOPE}api` }, /only an unscoped name/u],
    ['scripts', { scripts: { install: 'node x.js' } }, /scripts/u],
    ['private', { private: true }, /private/u],
    // review: gemini-2, codex-2. Only what the release writes is passed, and nothing it names is outside dist.
    ['a scope spelled in capitals', { dependencies: { [`${SCOPE.toUpperCase()}api`]: '5.0.0' } }, /scope this project does not own/u],
    ['a field the release does not write: gypfile', { gypfile: true }, /gypfile, which the release does not write/u],
    ['a field the release does not write: publishConfig', { publishConfig: { registry: 'https://example.invalid/' } }, /publishConfig, which the release does not write/u],
    ['a field the release does not write: exports', { exports: './x.js' }, /exports, which the release does not write/u],
    ['a main outside dist', { main: './binding.gyp' }, /main is "\.\/binding\.gyp"/u],
    ['a main that climbs out of dist', { main: './dist/../binding.gyp' }, /main is/u],
    ['a command outside dist', { bin: { [CLI_NAME]: './install.js' } }, /bin\..* is "\.\/install\.js"/u],
    ['files that are not dist alone', { files: ['dist', 'binding.gyp'] }, /files/u],
    ['no files at all', { files: undefined }, /files/u],
  ])('refuses a workspace package put back through %s', (_name, change, message) => {
    expect(() => { assertPublishedManifest({ ...good, ...change }); }).toThrow(message);
  });
});

describe('the workspace as it stands', () => {
  test('exactly one released package is outside the workspace scope, and it is the one published', () => {
    expect(releasedPackages().map((p) => p.name).filter((name) => !name.startsWith(SCOPE))).toEqual([CLI_NAME]);
  });

  // review: codex-5. The packages the release carries, written out: one that stopped being released fails here.
  test('the released packages are these fourteen', () => {
    const carried = ['adapters', 'api', 'compiler', 'core', 'driver-claude-code', 'driver-codex', 'driver-openai-compatible', 'integrity', 'learning', 'readiness', 'sandbox', 'triggers', 'vault'];
    expect(releasedPackages().map((p) => p.name).sort()).toEqual([...carried.map((name) => `${SCOPE}${name}`), CLI_NAME].sort());
  });

  test.each(['5.0.0', 'v5', 'v5.0', 'v5.0.0-rc', 'v5.0.0-RC.0', 'v5.0.0-rc.0 ', 'v5.0.0+build', 'release-5.0.0'])('a tag that is not a version is refused: %s', (tag) => {
    expect(() => releaseTag(tag)).toThrow(/is not v<major>/u);
  });

  test('a tag for a version the manifests do not carry is refused', () => {
    expect(() => releaseTag('v999.0.0')).toThrow(/the version is written by a pull request before it is tagged/u);
    expect(() => releaseTag('v999.0.0-rc.0')).toThrow(/the version is written by a pull request before it is tagged/u);
  });
});

/** A workspace of two released packages at one version, for what a tag releases. */
function workspaceAt(version: string, other: string = version): string {
  const root = mkdtempSync(join(tmpdir(), 'release-tag-'));
  for (const [dir, name, v] of [['cli', CLI_NAME, version], ['api', `${SCOPE}api`, other]] as const) {
    mkdirSync(join(root, 'packages', dir), { recursive: true });
    writeFileSync(join(root, 'packages', dir, 'package.json'), JSON.stringify({ name, version: v, scripts: { build: 'tsc' } }));
  }
  mkdirSync(join(root, 'packages', 'drivers'));
  return root;
}

// review: gemini-4. The tag a version is published under is decided before the publish, so it is tested before it.
describe('what a tag releases', () => {
  test('a version with no prerelease part is published as latest, and a prerelease under its own name', () => {
    const stable = workspaceAt('5.0.0');
    const rc = workspaceAt('5.0.0-rc.0');
    try {
      expect(releaseTag('v5.0.0', stable)).toEqual({ version: '5.0.0', distTag: 'latest' });
      expect(releaseTag('v5.0.0-rc.0', rc)).toEqual({ version: '5.0.0-rc.0', distTag: 'rc' });
    } finally {
      rmSync(stable, { recursive: true, force: true });
      rmSync(rc, { recursive: true, force: true });
    }
  });

  test('a prerelease named latest is refused, whatever the manifests carry', () => {
    const root = workspaceAt('5.0.0-latest.0');
    try {
      expect(() => releaseTag('v5.0.0-latest.0', root)).toThrow(/cannot be named latest/u);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('one released package at another version refuses the tag', () => {
    const root = workspaceAt('5.0.0', '5.0.1');
    try {
      expect(() => releaseTag('v5.0.0', root)).toThrow(/api is at "5\.0\.1"/u);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('a packed manifest the one package cannot carry', () => {
  test.each(['peerDependencies', 'optionalDependencies', 'bundleDependencies', 'bundledDependencies'])('%s is refused', (field) => {
    const dir = mkdtempSync(join(tmpdir(), 'release-packed-'));
    try {
      const file = join(dir, 'package.json');
      writeFileSync(file, JSON.stringify({ name: `${SCOPE}core`, version: '5.0.0', [field]: field.startsWith('bundle') ? ['yaml'] : { yaml: '2.9.1' } }));
      expect(() => readPacked(file)).toThrow(new RegExp(`declares ${field}`, 'u'));
      writeFileSync(file, JSON.stringify({ name: `${SCOPE}core`, version: '5.0.0', dependencies: { yaml: '2.9.1' } }));
      expect(readPacked(file).dependencies).toEqual({ yaml: '2.9.1' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// review: codex-6, codex-2. The tarball is what was staged, byte for byte, and holds nothing at its root but what the release put there.
describe('the tarball against what was staged', () => {
  const staged = new Map([['package.json', 'a'], ['README.md', 'b'], ['LICENSE', 'c'], ['dist/main.js', 'd']]);

  test('the same files with the same contents pass', () => {
    expect(() => { assertSamePackage(staged, new Map(staged)); }).not.toThrow();
  });

  test('a file whose contents changed under the same name is refused', () => {
    expect(() => { assertSamePackage(staged, new Map([...staged, ['dist/main.js', 'x']])); }).toThrow(/1 changed \(dist\/main\.js\)/u);
  });

  test('a file missing from the tarball, and one added to it, are refused', () => {
    expect(() => { assertSamePackage(staged, new Map([...staged].filter(([file]) => file !== 'dist/main.js'))); }).toThrow(/1 missing \(dist\/main\.js\)/u);
    expect(() => { assertSamePackage(staged, new Map([...staged, ['dist/extra.js', 'e']])); }).toThrow(/1 unexpected \(dist\/extra\.js\)/u);
  });

  test('a file at the root that the release did not put there is refused, staged or not', () => {
    const withGyp = new Map([...staged, ['binding.gyp', 'g']]);
    expect(() => { assertSamePackage(withGyp, new Map(withGyp)); }).toThrow(/binding\.gyp at its root/u);
  });
});
