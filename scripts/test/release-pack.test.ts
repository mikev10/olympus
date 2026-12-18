/**
 * The one published manifest (R46a, A-R46-02): what it is written from, and
 * what the check on it refuses. The npm scope the workspace packages are
 * named under is a third party's, so a name in it must never be published.
 */
import { describe, expect, test } from 'vitest';
import { assertPublishedManifest, publishedManifest, releaseTag, releasedPackages, SCOPE } from '../release-pack.ts';

const CLI_NAME = 'olympus-ai';

function packed(name: string, extra: { dependencies?: Record<string, string>; bin?: Record<string, string>; raw?: Record<string, unknown> } = {}): Parameters<typeof publishedManifest>[0] {
  return { name, version: '5.0.0', dependencies: extra.dependencies ?? {}, bin: extra.bin ?? {}, raw: { name, version: '5.0.0', type: 'module', devDependencies: { [`${SCOPE}api`]: '5.0.0' }, publishConfig: { access: 'public' }, ...extra.raw } };
}

const cli = packed(CLI_NAME, { bin: { [CLI_NAME]: './dist/main.js' } });
const api = packed(`${SCOPE}api`, { dependencies: { [`${SCOPE}core`]: '5.0.0', yaml: '2.9.1' }, bin: { 'factory-host': './dist/host/main.js' } });
const core = packed(`${SCOPE}core`, { dependencies: { picomatch: '4.0.7' } });

describe('publishedManifest', () => {
  test('names the third-party dependencies of every carried package, and no workspace package', () => {
    const manifest = publishedManifest(cli, [api, core]);
    expect(manifest.dependencies).toEqual({ picomatch: '4.0.7', yaml: '2.9.1' });
    expect(JSON.stringify(manifest)).not.toContain(SCOPE.slice(0, -1) + '/core"');
    expect(manifest.devDependencies).toBeUndefined();
    expect(manifest.publishConfig).toBeUndefined();
  });

  test('exposes every carried command from where the package is carried', () => {
    expect(publishedManifest(cli, [api, core]).bin).toEqual({ [CLI_NAME]: './dist/main.js', 'factory-host': `./dist/node_modules/${SCOPE}api/dist/host/main.js` });
  });

  test('names the source repository only when it is given one', () => {
    expect(publishedManifest(cli, [api, core]).repository).toBeUndefined();
    expect(publishedManifest(cli, [api, core], 'https://example.invalid/a/b').repository).toEqual({ type: 'git', url: 'https://example.invalid/a/b' });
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
  const good = { name: CLI_NAME, version: '5.0.0-rc.0', dependencies: { yaml: '2.9.1' } };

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
  ])('refuses a workspace package put back through %s', (_name, change, message) => {
    expect(() => { assertPublishedManifest({ ...good, ...change }); }).toThrow(message);
  });
});

describe('the workspace as it stands', () => {
  test('exactly one released package is outside the workspace scope, and it is the one published', () => {
    expect(releasedPackages().map((p) => p.name).filter((name) => !name.startsWith(SCOPE))).toEqual([CLI_NAME]);
  });

  test.each(['5.0.0', 'v5', 'v5.0', 'v5.0.0-rc', 'v5.0.0-RC.0', 'v5.0.0-latest.0 ', 'v5.0.0+build', 'release-5.0.0'])('a tag that is not a version is refused: %s', (tag) => {
    expect(() => releaseTag(tag)).toThrow(/is not v<major>/u);
  });

  test('a tag for a version the manifests do not carry is refused', () => {
    expect(() => releaseTag('v999.0.0')).toThrow(/the version is written by a pull request before it is tagged/u);
    expect(() => releaseTag('v999.0.0-rc.0')).toThrow(/the version is written by a pull request before it is tagged/u);
  });
});
