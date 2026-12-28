/**
 * R50: what a suite check's judge is made of beyond its tests. The edges a
 * lockfile records (A-R50-03), the framework's set followed through them and
 * held to the base's, and the files and packages a configuration names for
 * the framework's own process (A-R50-01).
 */
import { afterEach, describe, expect, test } from 'vitest';
import {
  AdapterRefusal, frameworkPackagesDiffer, isOwnProcessFile, JestAdapter, lockedPackages, NPM_INSTALLER, ownProcessInputs, PIP_INSTALLER, PNPM_INSTALLER, UV_INSTALLER, VitestAdapter,
  type LockedPackage,
} from '../src/index.js';
import { GO_INSTALLER } from '../src/go/install.js';
import { cleanup, pkg, repo } from './repo.js';

afterEach(cleanup);

const HASH = (n: number): string => `sha512-${String(n).repeat(8)}`;

function npmLock(packages: Readonly<Record<string, Readonly<Record<string, unknown>>>>): string {
  return JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'p' }, ...packages } });
}

function read(installer: Parameters<typeof lockedPackages>[0], text: string): readonly LockedPackage[] {
  const result = lockedPackages(installer, text);
  if (!result.ok) throw new Error(result.reason);
  return result.packages;
}

const REG = (n: number, deps: Readonly<Record<string, string>> = {}): Record<string, unknown> => ({
  version: '1.0.0', resolved: `https://registry.npmjs.org/x/-/x-${String(n)}.tgz`, integrity: HASH(n), dependencies: deps,
});

describe('a lockfile records what each entry depends on (A-R50-03)', () => {
  test('npm: a dependency resolves to the nearest node_modules that holds it, as Node looks it up', () => {
    const packages = read(NPM_INSTALLER, npmLock({
      'node_modules/vitest': REG(1, { vite: '^7', tinyspy: '^4' }),
      'node_modules/vitest/node_modules/vite': REG(2, { esbuild: '^1' }),
      'node_modules/vite': REG(3),
      'node_modules/tinyspy': REG(4),
      'node_modules/esbuild': REG(5),
    }));
    const edges = Object.fromEntries(packages.map((p) => [p.key, p.dependencies]));
    expect(edges['node_modules/vitest']).toEqual(['node_modules/tinyspy', 'node_modules/vitest/node_modules/vite']);
    expect(edges['node_modules/vitest/node_modules/vite']).toEqual(['node_modules/esbuild']);
    expect(edges['node_modules/vite']).toEqual([]);
  });

  test('pnpm: a snapshot resolves each dependency to a package, its peer suffix removed, an alias to what it names', () => {
    const text = [
      "lockfileVersion: '9.0'",
      'importers:',
      "  '.':",
      '    devDependencies:',
      '      vitest: {specifier: 4.1.11, version: 4.1.11(@types/node@22.0.0)}',
      'packages:',
      `  vitest@4.1.11: {resolution: {integrity: ${HASH(1)}}}`,
      `  vite@7.0.0: {resolution: {integrity: ${HASH(2)}}}`,
      `  string-width@4.2.3: {resolution: {integrity: ${HASH(3)}}}`,
      `  '@types/node@22.0.0': {resolution: {integrity: ${HASH(4)}}}`,
      'snapshots:',
      "  vitest@4.1.11(@types/node@22.0.0):",
      '    dependencies:',
      '      vite: 7.0.0(@types/node@22.0.0)',
      '      string-width-cjs: string-width@4.2.3',
      '  vite@7.0.0(@types/node@22.0.0): {}',
      '  string-width@4.2.3: {}',
      "  '@types/node@22.0.0': {}",
      '',
    ].join('\n');
    const packages = read(PNPM_INSTALLER, text);
    expect(packages.find((p) => p.key === 'vitest@4.1.11')?.dependencies).toEqual(['string-width@4.2.3', 'vite@7.0.0']);
  });

  test('pnpm: an alias to a package whose name starts with a digit resolves to that package (external review, gemini-9)', () => {
    const text = [
      "lockfileVersion: '9.0'",
      'packages:',
      `  vitest@4.1.11: {resolution: {integrity: ${HASH(1)}}}`,
      `  7zip-bin@5.2.0: {resolution: {integrity: ${HASH(2)}}}`,
      'snapshots:',
      '  vitest@4.1.11:',
      '    dependencies:',
      '      zip: 7zip-bin@5.2.0',
      '  7zip-bin@5.2.0: {}',
      '',
    ].join('\n');
    expect(read(PNPM_INSTALLER, text).find((p) => p.key === 'vitest@4.1.11')?.dependencies).toEqual(['7zip-bin@5.2.0']);
  });

  test("pnpm: an importer's dependency is an entry of its own, bound to the package the name installs (external review, gemini-1, codex-3)", () => {
    const text = [
      "lockfileVersion: '9.0'",
      'importers:',
      "  '.':",
      '    devDependencies:',
      '      vitest: {specifier: npm:evil-runner@1.0.0, version: evil-runner@1.0.0}',
      '      decoy: {specifier: npm:vitest@4.1.11, version: vitest@4.1.11(@types/node@22.0.0)}',
      'packages:',
      `  vitest@4.1.11: {resolution: {integrity: ${HASH(1)}}}`,
      `  evil-runner@1.0.0: {resolution: {integrity: ${HASH(2)}}}`,
      'snapshots:',
      '  vitest@4.1.11(@types/node@22.0.0): {}',
      '  evil-runner@1.0.0: {}',
      '',
    ].join('\n');
    const packages = read(PNPM_INSTALLER, text);
    expect(packages.find((p) => p.key === '. > vitest')).toEqual({ key: '. > vitest', integrity: HASH(2), unverifiable: null, link: null, dependencies: ['evil-runner@1.0.0'] });
    expect(packages.find((p) => p.key === '. > decoy')?.dependencies).toEqual(['vitest@4.1.11']);
  });

  test('uv: a dependency names a package, and its version where the lockfile gives one', () => {
    const wheel = (n: number): string => `wheels = [{ url = "https://files.pythonhosted.org/w${String(n)}.whl", hash = "sha256:${String(n).repeat(64)}" }]`;
    const text = [
      'version = 1',
      '[[package]]', 'name = "pytest"', 'version = "8.4.0"', 'source = { registry = "https://pypi.org/simple" }',
      'dependencies = [{ name = "pluggy" }, { name = "Iniconfig", version = "2.0.0" }]', wheel(1),
      '[[package]]', 'name = "pluggy"', 'version = "1.5.0"', 'source = { registry = "https://pypi.org/simple" }', wheel(2),
      '[[package]]', 'name = "iniconfig"', 'version = "2.0.0"', 'source = { registry = "https://pypi.org/simple" }', wheel(3),
      '[[package]]', 'name = "iniconfig"', 'version = "1.0.0"', 'source = { registry = "https://pypi.org/simple" }', wheel(4),
      '',
    ].join('\n');
    expect(read(UV_INSTALLER, text).find((p) => p.key === 'pytest@8.4.0')?.dependencies).toEqual(['iniconfig@2.0.0', 'pluggy@1.5.0']);
  });

  test('a hashed requirements.txt and a go.sum record no edges', () => {
    const pip = read(PIP_INSTALLER, `pytest==8.4.0 --hash=sha256:${'1'.repeat(64)}\n`);
    expect(pip.map((p) => p.dependencies)).toEqual([[]]);
    const go = read(GO_INSTALLER, 'example.com/m v1.0.0 h1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n');
    expect(go.map((p) => p.dependencies)).toEqual([[]]);
  });
});

describe("the framework's packages are held to the base's (A-R50-01)", () => {
  const BASE = {
    'node_modules/vitest': REG(1, { vite: '^7' }),
    'node_modules/vite': REG(2),
    'node_modules/left-pad': REG(3),
  };
  const differs = (head: Readonly<Record<string, Readonly<Record<string, unknown>>>>, roots = ['vitest']): string | null =>
    frameworkPackagesDiffer(NPM_INSTALLER, read(NPM_INSTALLER, npmLock(head)), read(NPM_INSTALLER, npmLock(BASE)), roots);

  test('the same set passes, and an entry outside it may change or be added', () => {
    expect(differs(BASE)).toBeNull();
    expect(differs({ ...BASE, 'node_modules/left-pad': REG(9), 'node_modules/extra': REG(8) })).toBeNull();
  });

  test("the framework's own package at another hash differs, and is named", () => {
    expect(differs({ ...BASE, 'node_modules/vitest': REG(7, { vite: '^7' }) })).toMatch(/node_modules\/vitest is pinned at another hash/u);
  });

  test('a package the framework depends on at another hash differs', () => {
    expect(differs({ ...BASE, 'node_modules/vite': REG(7) })).toMatch(/node_modules\/vite is pinned at another hash/u);
  });

  test('an entry the change adds where the framework resolves it first differs', () => {
    // The framework now resolves vite from its own node_modules, so the base's copy leaves its set: the first key that differs.
    expect(differs({ ...BASE, 'node_modules/vitest/node_modules/vite': REG(6) })).toMatch(/node_modules\/vite is the base's and not the change's/u);
  });

  test('a package the configuration loads in the framework\'s process is held too', () => {
    expect(differs({ ...BASE, 'node_modules/left-pad': REG(9) }, ['vitest', 'left-pad'])).toMatch(/left-pad/u);
  });

  test("pnpm: a change that binds the framework's name to another package differs, though the base's copy stays in the lockfile (external review, gemini-1)", () => {
    const lock = (binding: string, extra: readonly string[] = []): readonly LockedPackage[] => read(PNPM_INSTALLER, [
      "lockfileVersion: '9.0'",
      'importers:',
      "  '.':",
      '    devDependencies:',
      `      vitest: {specifier: 4.1.11, version: ${binding}}`,
      ...extra,
      'packages:',
      `  vitest@4.1.11: {resolution: {integrity: ${HASH(1)}}}`,
      `  evil-runner@1.0.0: {resolution: {integrity: ${HASH(2)}}}`,
      `  my-reporter-impl@1.0.0: {resolution: {integrity: ${HASH(3)}}}`,
      `  my-reporter-impl@2.0.0: {resolution: {integrity: ${HASH(4)}}}`,
      'snapshots:',
      '  vitest@4.1.11: {}',
      '  evil-runner@1.0.0: {}',
      '  my-reporter-impl@1.0.0: {}',
      '  my-reporter-impl@2.0.0: {}',
      '',
    ].join('\n'));
    const reporter = (version: string): string => `      my-reporter: {specifier: npm:my-reporter-impl@${version}, version: my-reporter-impl@${version}}`;
    const base = lock('4.1.11', [reporter('1.0.0')]);
    expect(frameworkPackagesDiffer(PNPM_INSTALLER, base, base, ['vitest', 'my-reporter'])).toBeNull();
    expect(frameworkPackagesDiffer(PNPM_INSTALLER, lock('evil-runner@1.0.0', ['      decoy: {specifier: npm:vitest@4.1.11, version: vitest@4.1.11}', reporter('1.0.0')]), base, ['vitest']))
      .toMatch(/pnpm-lock\.yaml: \. > vitest is pinned at another hash|evil-runner@1\.0\.0 is the change's/u);
    // A reporter the configuration names by an alias is held as the framework is (codex-3).
    expect(frameworkPackagesDiffer(PNPM_INSTALLER, lock('4.1.11', [reporter('2.0.0')]), base, ['vitest', 'my-reporter'])).toMatch(/my-reporter/u);
  });

  test("requirements.txt: every entry the base pinned must be unchanged; the change may add", () => {
    const base = read(PIP_INSTALLER, `pytest==8.4.0 --hash=sha256:${'1'.repeat(64)}\n`);
    const added = read(PIP_INSTALLER, `pytest==8.4.0 --hash=sha256:${'1'.repeat(64)}\nextra==1.0 --hash=sha256:${'2'.repeat(64)}\n`);
    const changed = read(PIP_INSTALLER, `pytest==8.4.1 --hash=sha256:${'3'.repeat(64)}\n`);
    expect(frameworkPackagesDiffer(PIP_INSTALLER, added, base, ['pytest'])).toBeNull();
    expect(frameworkPackagesDiffer(PIP_INSTALLER, changed, base, ['pytest'])).toMatch(/pytest@8\.4\.0 is the base's and not the change's/u);
  });

  test("go: the framework is the image's toolchain, and no lockfile entry is its", () => {
    expect(frameworkPackagesDiffer(GO_INSTALLER, [], read(GO_INSTALLER, 'example.com/m v1.0.0 h1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n'), ['go'])).toBeNull();
  });
});

describe("what the framework's own process runs, read from its configuration (A-R50-01)", () => {
  const vitest = (major: 3 | 4, config: string): Promise<string> =>
    repo({ 'package.json': pkg({ vitest: String(major) }), 'vitest.config.ts': config, 'tools/gs.mjs': 'export default () => {};\n' });

  test.each([3, 4] as const)('vitest %i: globalSetup and a reporter named by path are files, a reporter by name a package, a built-in nothing', async (major) => {
    const root = await vitest(major, "export default { test: { globalSetup: ['./tools/gs.mjs'], reporters: ['default', './tools/rep.mjs', ['vitest-sonar-reporter', {}]] } };\n");
    expect(await ownProcessInputs(root, new VitestAdapter(major))).toEqual({ files: ['tools/gs.mjs', 'tools/rep.mjs'], packages: ['vitest-sonar-reporter'] });
  });

  test('a file named without its extension, or as a directory, is the file a resolver finds for it (external review, gemini-3)', async () => {
    const named = await repo({ 'package.json': pkg({ vitest: '4' }), 'vitest.config.ts': "export default { test: { globalSetup: ['./tools/gs', 'tools/bare'] } };\n", 'tools/gs.ts': '', 'tools/bare/index.ts': '' });
    const inputs = await ownProcessInputs(named, new VitestAdapter(4));
    // A bare name is a package, and the file of the tree a resolver could find for it too.
    expect(inputs).toEqual({ files: ['tools/bare', 'tools/gs'], packages: ['tools'] });
    for (const path of ['tools/gs.ts', 'tools/gs.mjs', 'tools/gs/index.js', 'tools/bare/index.ts', 'tools/gs']) expect(isOwnProcessFile(inputs.files, path), path).toBe(true);
    for (const path of ['tools/gs.md', 'tools/gsx.ts', 'tools/other.ts', 'product.ts']) expect(isOwnProcessFile(inputs.files, path), path).toBe(false);
    // A file named with its extension is matched by the files a resolver would try in its place.
    expect(isOwnProcessFile(['tools/gs.mjs'], 'tools/gs.mts')).toBe(true);
  });

  test('vitest 4: coverage enabled names its provider package; vitest 3: a pool named by path is a file', async () => {
    const four = await vitest(4, "export default { test: { coverage: { enabled: true, provider: 'istanbul', reporter: ['text', './tools/cov.mjs'] } } };\n");
    expect(await ownProcessInputs(four, new VitestAdapter(4))).toEqual({ files: ['tools/cov.mjs'], packages: ['@vitest/coverage-istanbul'] });
    const three = await vitest(3, "export default { test: { pool: './tools/pool.mjs' } };\n");
    expect(await ownProcessInputs(three, new VitestAdapter(3))).toEqual({ files: ['tools/pool.mjs'], packages: [] });
  });

  test('a computed setting, a file outside the repository, and a reporter instance each refuse with unresolvable-config, naming the setting', async () => {
    for (const config of [
      "export default { test: { globalSetup: process.env.GS } };\n",
      "export default { test: { globalSetup: '../outside.mjs' } };\n",
      "import Reporter from 'some-reporter';\nexport default { test: { reporters: [new Reporter()] } };\n",
    ]) {
      const refused = ownProcessInputs(await vitest(4, config), new VitestAdapter(4));
      await expect(refused).rejects.toBeInstanceOf(AdapterRefusal);
      await expect(refused).rejects.toThrow(/unresolvable-config.*test\.(globalSetup|reporters)/u);
    }
  });

  test('a configuration that loads a module by a name only running it gives refuses with unresolvable-config', async () => {
    const root = await vitest(4, "await import(process.env.SETUP ?? 'x');\nexport default { test: {} };\n");
    await expect(ownProcessInputs(root, new VitestAdapter(4))).rejects.toThrow(/unresolvable-config.*loads a module whose name only running the config gives/u);
  });

  test('a configuration that imports a module of the repository is refused before it is read', async () => {
    const root = await vitest(4, "import { setup } from './tools/gs.mjs';\nexport default { test: { globalSetup: setup } };\n");
    await expect(ownProcessInputs(root, new VitestAdapter(4))).rejects.toThrow(/imports "\.\/tools\/gs\.mjs" from the repository/u);
  });

  test.each([
    "import 'file:///workspace/tools/gs.mjs';",
    "import '#setup';",
    "import '.';",
    "import '..';",
    "import 'left-pad/../../tools/gs.mjs';",
    "export * from './tools/gs.mjs';",
  ])('a configuration importing code of the repository by another spelling is refused: %s (external review, codex-2, gemini-4)', async (line) => {
    await expect(ownProcessInputs(await vitest(4, `${line}\nexport default { test: {} };\n`), new VitestAdapter(4))).rejects.toThrow(/from the repository/u);
  });

  test.each([
    "import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nload('./tools/gs.mjs');",
    "import { createRequire } from 'module';",
    "const load = require;\nload('./tools/gs.mjs');",
    "module.require('./tools/gs.mjs');",
    "eval(\"import('./tools/gs.mjs')\");",
    "new Function('return import(\"./tools/gs.mjs\")')();",
    "import { Worker } from 'node:worker_threads';",
  ])('a configuration loading a module past an import this reader follows is refused: %s (external review, codex-2, gemini-4)', async (line) => {
    await expect(ownProcessInputs(await vitest(4, `${line}\nexport default { test: {} };\n`), new VitestAdapter(4))).rejects.toThrow(/unresolvable-config/u);
  });

  test("a package the configuration imports runs in the framework's own process and is named; Node's own modules and a type-only import are not (external review, gemini-4)", async () => {
    const root = await vitest(4, [
      "import { defineConfig } from 'vitest/config';",
      "import tsconfigPaths from 'vite-tsconfig-paths';",
      "import { join } from 'node:path';",
      "import type { UserConfig } from 'vite';",
      'export default defineConfig({ plugins: [tsconfigPaths()], test: {} });',
      '',
    ].join('\n'));
    expect(await ownProcessInputs(root, new VitestAdapter(4))).toEqual({ files: [], packages: ['vite-tsconfig-paths', 'vitest'] });
  });

  test("jest: a config module's imports and its preset's package are named (external review, gemini-4)", async () => {
    const root = await repo({ 'package.json': pkg({ jest: '30', 'ts-jest': '29' }), 'jest.config.mjs': "import 'left-pad';\nexport default { preset: 'ts-jest' };\n" });
    expect((await ownProcessInputs(root, new JestAdapter(30))).packages).toEqual(['left-pad', 'ts-jest']);
  });

  test.each([29, 30] as const)('jest %i: globalSetup by <rootDir>, a reporter tuple, a transform and a runner by name', async (major) => {
    const root = await repo({
      'package.json': pkg({ jest: String(major) }),
      'jest.config.json': JSON.stringify({
        globalSetup: '<rootDir>/tools/setup.js',
        globalTeardown: './tools/teardown.js',
        reporters: ['default', ['jest-junit', { outputDirectory: 'r' }]],
        transform: { '\\.ts$': ['./tools/transform.js', {}] },
        runner: 'groups',
        testEnvironment: './tools/env.js',
      }),
    });
    expect(await ownProcessInputs(root, new JestAdapter(major))).toEqual({
      files: ['tools/setup.js', 'tools/teardown.js', 'tools/transform.js'],
      packages: ['groups', 'jest-junit', 'jest-runner-groups'],
    });
  });
});
