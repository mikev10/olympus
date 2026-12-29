/**
 * Which files a framework would run as test suites, derived the way that
 * framework derives it and without running anything the repository contains.
 *
 * vitest globs `include` under `test.dir` (or the project root) with
 * `exclude` as the ignore list, through tinyglobby, which is what vitest
 * itself calls (`globFiles`, `dot: true`, `expandDirectories: false`). jest
 * crawls each of `roots`, keeps files whose extension is in
 * `moduleFileExtensions` or is `snap`, drops `node_modules` and
 * `modulePathIgnorePatterns`, and then requires a match against `testMatch`
 * (jest-util's `globsToMatcher`) or `testRegex`, and no match against
 * `testPathIgnorePatterns` (@jest/core `SearchSource`).
 *
 * Two deliberate departures, each safer than the framework and recorded in
 * docs/decisions.md: symbolic links are never followed, and every directory
 * a config names must sit inside the repository, because the host is
 * enumerating a tree an agent wrote.
 */
import { extname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import picomatch from 'picomatch';
import { glob } from 'tinyglobby';
import ts from 'typescript';
import { compileLinearPattern, type LinearPattern } from './pattern.js';
import { assertUnlinkedDescent, exists, readRegularFile, SOURCE_FILE_CAP, toPosix, VCS_DIRECTORIES, walkTree } from './files.js';
import { declaredRange, readPackageManifest, type PackageManifest } from './manifest-file.js';
import { refuse } from './refusal.js';
import { JsonSettings, StaticSettings, type Settings } from './settings.js';
import {
  exportedConfig,
  isCallTo,
  parseModule,
  scopeOf,
  syntaxErrors,
  unwrap,
  Unresolvable,
  followBinding,
  type ModuleScope,
} from './static.js';
import { jestRules, VITEST_CONFIG_FILES, VITEST_WORKSPACE_FILES, vitestRules, type JestRules, type VitestRules } from './versions.js';

function resolved<T>(value: T | Unresolvable): T {
  if (value instanceof Unresolvable) refuse('unresolvable-config', value.why);
  return value;
}

/** A path a config names, which must resolve inside the repository it came from. */
function inside(repository: string, candidate: string, label: string): string {
  const path = resolve(candidate);
  const offset = relative(resolve(repository), path);
  if (offset.startsWith('..') || isAbsolute(offset)) {
    refuse('unresolvable-config', `${label} resolves to ${path}, outside the repository at ${repository}; nothing outside it is enumerated`);
  }
  return path;
}

/**
 * A directory a config names: inside the repository lexically, and reached
 * without passing through a link. Containment on the text of a path is not
 * containment on disk, because a link anywhere above the directory leads out
 * of the tree while the text still reads as inside it.
 */
async function insideDirectory(repository: string, candidate: string, label: string): Promise<string> {
  const path = inside(repository, candidate, label);
  await assertUnlinkedDescent(repository, path, label);
  return path;
}

/**
 * A glob a config states, which enumerates inside the repository only. vitest
 * itself globs wherever the pattern reaches; here a pattern that climbs out
 * of the repository, or names an absolute path, is refused instead — the
 * third departure toward the safe side recorded in D-P8-06, for the reason
 * the other two exist: the host is reading a tree an agent wrote.
 */
function assertContainedPattern(pattern: string, label: string): void {
  if (isAbsolute(pattern) || /^[A-Za-z]:[\\/]/.test(pattern)) {
    refuse('unresolvable-config', `${label} names an absolute path (${pattern}); patterns enumerate inside the repository only`);
  }
  if (toPosix(pattern).split('/').includes('..')) {
    refuse('unresolvable-config', `${label} climbs out of the repository (${pattern}); patterns enumerate inside the repository only`);
  }
}

async function requireManifest(root: string): Promise<PackageManifest> {
  const manifest = await readPackageManifest(root);
  if (manifest === null) refuse('unsupported-version', `${root} has no package.json, so no framework version is declared`);
  return manifest;
}

/**
 * A config module is read, never run — but the framework does run it, inside
 * the sandbox, and everything it imports runs with it. A module the
 * repository itself holds is code this package never sees change: it is not
 * a config file by path, so no config change is reported when it is edited,
 * and what it does when the framework loads the config — mutating a default
 * the config spreads, or reaching into the runner — is not in the file being
 * read. So a config that imports repository code is refused.
 *
 * An import of a package is not walked, for the reason `node_modules` is not
 * walked (D-P8-11): what a package contains is decided by the manifests and
 * lockfiles this package does report, and by the install the verification run
 * performs. It runs in the framework's own process, so its name is returned,
 * to be held to the base's lockfile with the framework (external review,
 * gemini-4). A type-only import runs nothing.
 *
 * Only a package's bare name and Node's own modules are read. Anything else
 * names code of the tree, whatever its spelling: a path, `.` or `..`, a
 * `file:` URL, a `#` subpath import the manifest maps to a file, and a
 * package subpath that climbs out of the package with `..`. So is a module
 * loaded through a name this reader cannot follow: `createRequire`, an
 * alias of `require`, `eval`, `Function`, and the modules of Node's that load
 * or run code by a name or text given at run time (external review, codex-2,
 * gemini-4). Each is refused, never guessed at.
 */
function assertImportsNoRepositoryCode(sf: ts.SourceFile, label: string): string[] {
  const packages = new Set<string>();
  const where = (node: ts.Node): string => `${label} line ${String(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1)}`;
  const refuseSpecifier = (specifier: string, node: ts.Node): void => {
    // One of Node's modules by its `node:` name, or a loading one by its bare name; any other bare name is read as a package.
    const builtin = specifier.startsWith('node:') ? specifier.slice('node:'.length) : LOADING_BUILTINS.has(specifier.split('/')[0] ?? specifier) ? specifier : null;
    if (builtin !== null) {
      if (LOADING_BUILTINS.has(builtin.split('/')[0] ?? builtin)) {
        refuse('unresolvable-config', `${where(node)} imports "${specifier}", which loads or runs code by a name or text only running the config gives; what the framework's own process runs is read, never guessed`);
      }
      return;
    }
    if (!BARE_PACKAGE.test(specifier) || specifier.split('/').some((part) => part === '.' || part === '..')) {
      refuse(
        'unsupported-feature',
        `${where(node)} imports "${specifier}" from the repository, which runs when the framework loads this config `
        + 'and can change what it yields; only packages and type-only imports are read',
      );
    }
    packages.add(packageOfSpecifier(specifier));
  };
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      // A loader under another name: `createRequire(import.meta.url)('./x')`, `const load = require`, `module.require` (codex-2, gemini-4).
      const aliased = node.text === 'require' && !(ts.isCallExpression(node.parent) && node.parent.expression === node);
      if (LOADERS.has(node.text) || aliased) {
        refuse('unresolvable-config', `${where(node)} uses ${node.text} other than as a call naming its module, which loads a module or runs text this reader cannot follow; what the framework's own process runs is read, never guessed`);
      }
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
      refuseSpecifier(node.moduleSpecifier.text, node);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      refuseSpecifier(node.moduleSpecifier.text, node);
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
      && ts.isStringLiteral(node.moduleReference.expression)) {
      refuseSpecifier(node.moduleReference.expression.text, node);
    }
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const first = node.arguments[0];
      if (first !== undefined && ts.isStringLiteral(first)) refuseSpecifier(first.text, node);
      // A specifier only running the config gives can name a module of the repository as well as a package (A-R50-01, I5).
      else refuse('unresolvable-config', `${where(node)} loads a module whose name only running the config gives; what the framework's own process runs is read, never guessed`);
    }
    node.forEachChild(visit);
  };
  visit(sf);
  return [...packages];
}

/** A package's bare name, with any subpath: `name`, `@scope/name`, `name/sub`. Never a path, a URL, or a `#` import. */
const BARE_PACKAGE = /^(?:@[A-Za-z0-9][\w.~-]*\/)?[A-Za-z0-9][\w.~-]*(?:\/[^\\]*)?$/u;

/** Node's modules that load or run code by a name or text given at run time. */
const LOADING_BUILTINS: ReadonlySet<string> = new Set(['module', 'vm', 'worker_threads', 'child_process', 'cluster']);

/** Names through which code loads a module, or runs text, past an import this reader sees. */
const LOADERS: ReadonlySet<string> = new Set(['createRequire', 'getBuiltinModule', 'eval', 'Function', 'dlopen']);

async function readConfigModule(path: string, known: ModuleScope['known']): Promise<ModuleScope> {
  const sf = parseModule(await readRegularFile(path, SOURCE_FILE_CAP), path);
  const errors = syntaxErrors(sf);
  if (errors.length > 0) refuse('unparseable', `${path} does not parse: ${errors.join('; ')}`);
  assertImportsNoRepositoryCode(sf, path);
  return scopeOf(sf, known);
}

/** The packages a config module imports, each of which runs in the framework's own process when it loads the config (gemini-4). */
async function configModulePackages(path: string): Promise<string[]> {
  return assertImportsNoRepositoryCode(parseModule(await readRegularFile(path, SOURCE_FILE_CAP), path), path);
}

// ---------------------------------------------------------------------------
// vitest

const VITE_MODULES: readonly string[] = ['vitest/config', 'vitest/node', 'vitest', 'vite'];

function vitestKnown(rules: VitestRules): ModuleScope['known'] {
  return (module, imported) => {
    if (!VITE_MODULES.includes(module)) return undefined;
    const pick = (path: readonly string[], name: string, value: readonly string[]): readonly string[] | undefined =>
      path.length === 1 && path[0] === name ? value : undefined;
    switch (imported) {
      case 'configDefaults':
        return (path) => pick(path, 'include', rules.include) ?? pick(path, 'exclude', rules.exclude);
      case 'defaultInclude':
        return (path) => (path.length === 0 ? rules.include : undefined);
      case 'defaultExclude':
        return (path) => (path.length === 0 ? rules.exclude : undefined);
      default:
        return undefined;
    }
  };
}

/**
 * The object a vitest config module exports: a literal, a `const` bound to
 * one, or `defineConfig`/`defineProject` from vitest or vite called with
 * either, or with a synchronous arrow whose body is one. `mergeConfig`, an
 * async factory, or a block-bodied function returns a value only running it
 * can produce, and is refused.
 */
function vitestConfigObject(scope: ModuleScope, label: string): ts.Expression | Unresolvable {
  let expression = exportedConfig(scope, label);
  if (expression instanceof Unresolvable) return expression;
  if (ts.isIdentifier(expression)) {
    const followed = followBinding(expression, scope);
    if (followed instanceof Unresolvable) return followed;
    expression = followed;
  }
  if (isCallTo(expression, scope, 'defineConfig', VITE_MODULES) || isCallTo(expression, scope, 'defineProject', VITE_MODULES)) {
    const [argument, ...extra] = expression.arguments;
    if (argument === undefined || extra.length > 0) return new Unresolvable(`${label} calls defineConfig with other than one argument`);
    const inner = unwrap(argument);
    if (ts.isArrowFunction(inner)) {
      const isAsync = inner.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) === true;
      if (isAsync || ts.isBlock(inner.body)) {
        return new Unresolvable(`${label} exports a config factory whose result only running it can produce`);
      }
      return unwrap(inner.body);
    }
    return inner;
  }
  return expression;
}

export interface VitestDiscovery {
  readonly rules: VitestRules;
  /** The directory `include` and `exclude` are relative to. */
  readonly cwd: string;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  /** Relative to the repository, or null when no config file exists and the defaults apply. */
  readonly configFile: string | null;
}

export async function vitestDiscovery(root: string): Promise<VitestDiscovery> {
  const manifest = await requireManifest(root);
  const range = declaredRange(manifest, 'vitest');
  if (range === undefined) refuse('unsupported-version', `${manifest.path} does not declare vitest`);
  const rules = vitestRules(range);

  for (const name of VITEST_WORKSPACE_FILES) {
    if (await exists(join(root, name))) {
      refuse('unsupported-feature', `${name} declares several vitest projects, and this package enumerates one project only`);
    }
  }
  let configFile: string | null = null;
  for (const name of VITEST_CONFIG_FILES) {
    if (await exists(join(root, name))) {
      configFile = name;
      break;
    }
  }
  if (configFile === null) return { rules, cwd: resolve(root), include: rules.include, exclude: rules.exclude, configFile };

  const scope = await readConfigModule(join(root, configFile), vitestKnown(rules));
  const config = resolved(StaticSettings.of(resolved(vitestConfigObject(scope, configFile)), scope, configFile));
  const test: Settings | undefined = resolved(config.object('test'));

  for (const key of ['projects', 'workspace']) {
    if (test?.keys().includes(key) === true) {
      refuse('unsupported-feature', `${configFile} sets test.${key}, which declares several vitest projects, and this package enumerates one project only`);
    }
  }
  const includeSource = resolved(test?.strings('includeSource'));
  if (includeSource !== undefined && includeSource.length > 0) {
    refuse('unsupported-feature', `${configFile} sets test.includeSource, and in-source tests are not enumerated by this package`);
  }
  const typecheck = resolved(test?.object('typecheck'));
  if (resolved(typecheck?.boolean('enabled')) === true) {
    refuse('unsupported-feature', `${configFile} enables test.typecheck, and type-level test files are not enumerated by this package`);
  }

  const viteRoot = resolved(config.string('root'));
  const testRoot = resolved(test?.string('root'));
  if (viteRoot !== undefined && testRoot !== undefined && resolve(root, viteRoot) !== resolve(root, testRoot)) {
    refuse('unresolvable-config', `${configFile} sets both root and test.root, to different directories`);
  }
  const projectRoot = await insideDirectory(root, resolve(root, testRoot ?? viteRoot ?? '.'), `${configFile} root`);
  const dir = resolved(test?.string('dir'));
  const cwd = dir === undefined ? projectRoot : await insideDirectory(root, resolve(projectRoot, dir), `${configFile} test.dir`);
  const include = resolved(test?.strings('include')) ?? rules.include;
  include.forEach((pattern, i) => {
    assertContainedPattern(pattern, `${configFile} test.include[${String(i)}]`);
  });
  return {
    rules,
    cwd,
    include,
    exclude: resolved(test?.strings('exclude')) ?? rules.exclude,
    configFile,
  };
}

export async function vitestSuites(root: string): Promise<string[]> {
  const discovery = await vitestDiscovery(root);
  const found = await glob([...discovery.include], {
    cwd: discovery.cwd,
    ignore: [...discovery.exclude],
    dot: true,
    expandDirectories: false,
    followSymbolicLinks: false,
    absolute: true,
  });
  // Containment is asserted again on what came back: the patterns were checked, and this is the
  // answer, which is what the rest of the runtime acts on.
  const label = `${discovery.configFile ?? 'the vitest defaults'} test.include`;
  return found.map((file) => inside(root, resolve(file), label)).sort();
}

/**
 * The suites `vitest run <filters…>` runs from the repository root, by the
 * rule both supported majors apply (`filterFiles`, vitest 3.2.4 and 4.1.11
 * `dist/chunks/cli-api.*.js`): a suite is kept when its path relative to
 * `test.dir`, lower-cased, contains a filter as given or the filter's own
 * path relative to `test.dir`, lower-cased. A substring, not a path, so
 * `a.test.ts` also selects `data.test.ts`; the caller compares what is
 * selected with what it named. Paths are modelled under a fixed root, as
 * the runner sees them under the sandbox's: posix, whatever the host.
 */
export async function vitestSelection(root: string, filters: readonly string[]): Promise<string[]> {
  const { cwd } = await vitestDiscovery(root);
  const base = '/workspace';
  const dir = posix.join(base, toPosix(relative(resolve(root), cwd)));
  const wanted = filters.map((f) => {
    const own = f.endsWith('/') ? `${posix.relative(dir, posix.resolve(base, f))}/` : posix.relative(dir, posix.resolve(base, f));
    return [f.toLocaleLowerCase(), own.toLocaleLowerCase()] as const;
  });
  return treeRelative(root, await vitestSuites(root)).filter((suite) => {
    const testFile = posix.relative(dir, posix.join(base, suite)).toLocaleLowerCase();
    return wanted.some(([given, own]) => testFile.includes(given) || testFile.includes(own));
  });
}

/** Enumerated suites, which are absolute, as tree-relative posix paths: the form a manifest names a test in. */
export function treeRelative(root: string, suites: readonly string[]): string[] {
  return suites.map((suite) => toPosix(relative(resolve(root), suite)));
}

// ---------------------------------------------------------------------------
// jest

/**
 * The ts-jest presets, each of which sets `transform` and at most
 * `extensionsToTreatAsEsm` and nothing that decides discovery (ts-jest 29,
 * dist/presets/all-presets.js and create-jest-preset.js). Any other preset
 * is a module that can set `testMatch` or `roots`, and is refused.
 */
const DISCOVERY_NEUTRAL_PRESETS: ReadonlySet<string> = new Set(
  ['default', 'js-with-ts', 'js-with-babel'].flatMap((name) =>
    ['', '-legacy', '-esm', '-esm-legacy'].map((suffix) => `ts-jest/presets/${name}${suffix}`),
  ).concat('ts-jest'),
);

const JEST_DEFAULT_IGNORE = ['/node_modules/'];

function jestKnown(rules: JestRules): ModuleScope['known'] {
  return (module, imported) => {
    if (module !== 'jest-config' || imported !== 'defaults') return undefined;
    return (path) => {
      if (path.length !== 1) return undefined;
      if (path[0] === 'testMatch') return rules.testMatch;
      if (path[0] === 'moduleFileExtensions') return rules.moduleFileExtensions;
      if (path[0] === 'testPathIgnorePatterns') return JEST_DEFAULT_IGNORE;
      return undefined;
    };
  };
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A jest pattern, compiled so that matching it costs the pattern's size times
 * the path's length and never more, and refused where it states syntax that
 * cannot be matched that way.
 *
 * The runtime evaluates these patterns on its own host, against paths the
 * same repository chose, so a pattern that can hang the matcher hangs the
 * service (I9). Refusing the shapes that backtrack exponentially is not
 * enough — `a*a*a*a*a*a*a*a*b$` has no nested quantifier and still costs a
 * high power of the path's length — so the pattern is not handed to a
 * backtracking engine at all. See `pattern.ts`.
 */
export function assertLinearPattern(pattern: string, label: string): LinearPattern {
  return compileLinearPattern(pattern, label);
}

/** jest-util `globsToMatcher`, with the same picomatch options and the same ordering rule for negations. */
export function globsToMatcher(globs: readonly string[]): (path: string) => boolean {
  if (globs.length === 0) return () => false;
  const matchers = globs.map((pattern) => {
    const isMatch = picomatch(pattern, { dot: true }, true);
    return { isMatch, negated: isMatch.state.negated || isMatch.state.negatedExtglob === true };
  });
  return (path) => {
    let kept: boolean | undefined;
    let negatives = 0;
    for (const { isMatch, negated } of matchers) {
      if (negated) negatives++;
      const matched = isMatch(path);
      if (!matched && negated) kept = false;
      else if (matched && !negated) kept = true;
    }
    return negatives === matchers.length ? kept !== false : kept === true;
  };
}

async function jestSettings(root: string, manifest: PackageManifest, rules: JestRules): Promise<{ settings: Settings; source: string }> {
  const sources: string[] = [];
  for (const ext of rules.configExtensions) if (await exists(join(root, `jest.config${ext}`))) sources.push(`jest.config${ext}`);
  const fromManifest = 'jest' in manifest.value;
  if (fromManifest) sources.push('package.json#jest');
  if (sources.length > 1) {
    refuse('unsupported-feature', `jest finds more than one config (${sources.join(', ')}) and refuses to choose; so does this package`);
  }
  const [source] = sources;
  if (source === undefined) return { settings: new JsonSettings('defaults', {}), source: 'defaults' };
  if (fromManifest) {
    const value = manifest.value.jest;
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      refuse('unresolvable-config', `package.json#jest is not an object`);
    }
    return { settings: new JsonSettings(source, value as Record<string, unknown>), source };
  }
  const path = join(root, source);
  if (source.endsWith('.json')) {
    let value: unknown;
    try {
      value = JSON.parse(await readRegularFile(path, SOURCE_FILE_CAP));
    } catch (error) {
      refuse('unparseable', `${source} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) refuse('unresolvable-config', `${source} is not an object`);
    return { settings: new JsonSettings(source, value as Record<string, unknown>), source };
  }
  const scope = await readConfigModule(path, jestKnown(rules));
  return { settings: resolved(StaticSettings.of(resolved(exportedConfig(scope, source)), scope, source)), source };
}

export interface JestDiscovery {
  readonly rules: JestRules;
  readonly roots: readonly string[];
  readonly accept: (absolutePosixPath: string) => boolean;
}

export async function jestDiscovery(root: string): Promise<JestDiscovery> {
  const manifest = await requireManifest(root);
  const range = declaredRange(manifest, 'jest');
  if (range === undefined) refuse('unsupported-version', `${manifest.path} does not declare jest`);
  const rules = jestRules(range);
  const { settings, source } = await jestSettings(root, manifest, rules);

  if (settings.keys().includes('projects')) {
    refuse('unsupported-feature', `${source} sets projects, which declares several jest projects, and this package enumerates one project only`);
  }
  const preset = resolved(settings.string('preset'));
  if (preset !== undefined && !DISCOVERY_NEUTRAL_PRESETS.has(preset)) {
    refuse('unsupported-feature', `${source} uses the preset "${preset}", which is a module that can change which files are tests`);
  }
  const haste = resolved(settings.object('haste'));
  for (const key of ['enableSymlinks', 'retainAllFiles']) {
    if (resolved(haste?.boolean(key)) === true) refuse('unsupported-feature', `${source} sets haste.${key}, which changes which files jest crawls`);
  }

  const rootDir = await insideDirectory(root, resolve(root, resolved(settings.string('rootDir')) ?? '.'), `${source} rootDir`);
  const rootDirPosix = toPosix(rootDir);
  const withRootDir = (value: string): string => value.replaceAll('<rootDir>', rootDirPosix);
  const withRootDirPattern = (value: string): string => value.replaceAll('<rootDir>', escapeRegex(rootDirPosix));

  const roots = await Promise.all(
    (resolved(settings.strings('roots')) ?? ['<rootDir>']).map(async (r) =>
      insideDirectory(root, resolve(rootDir, withRootDir(r)), `${source} roots`),
    ),
  );
  const testRegex = resolved(settings.strings('testRegex', true)) ?? [];
  const explicitMatch = resolved(settings.strings('testMatch', true));
  if (testRegex.length > 0 && explicitMatch !== undefined && explicitMatch.length > 0) {
    refuse('unresolvable-config', `${source} sets both testMatch and testRegex, which jest refuses`);
  }
  const testMatch = (explicitMatch ?? (testRegex.length > 0 ? [] : rules.testMatch)).map(withRootDir);
  const ignore = (resolved(settings.strings('testPathIgnorePatterns')) ?? JEST_DEFAULT_IGNORE).map(withRootDirPattern);
  const moduleIgnore = (resolved(settings.strings('modulePathIgnorePatterns')) ?? []).map(withRootDirPattern);
  const cacheDirectory = resolved(settings.string('cacheDirectory'));
  if (cacheDirectory !== undefined) {
    const cache = toPosix(resolve(rootDir, withRootDir(cacheDirectory)));
    if (cache.startsWith(`${rootDirPosix}/`)) moduleIgnore.push(escapeRegex(cache));
  }
  const extensions = new Set(['snap', ...(resolved(settings.strings('moduleFileExtensions')) ?? rules.moduleFileExtensions)]);

  const matchesGlob = globsToMatcher(testMatch);
  const regexes = testRegex.map((pattern) => assertLinearPattern(pattern, `${source} testRegex`));
  const ignored = ignore.length === 0 ? undefined : assertLinearPattern(ignore.join('|'), `${source} testPathIgnorePatterns`);
  const hidden = moduleIgnore.length === 0 ? undefined : assertLinearPattern(moduleIgnore.join('|'), `${source} modulePathIgnorePatterns`);

  const accept = (path: string): boolean => {
    if (!extensions.has(extname(path).slice(1))) return false;
    if (hidden?.test(path) === true) return false;
    if (testMatch.length > 0 && !matchesGlob(path)) return false;
    if (ignored?.test(path) === true) return false;
    if (regexes.length > 0 && !regexes.some((regex) => regex.test(path))) return false;
    return true;
  };
  return { rules, roots, accept };
}

export async function jestSuites(root: string): Promise<string[]> {
  const discovery = await jestDiscovery(root);
  const found = new Set<string>();
  for (const dir of discovery.roots) {
    if (!(await exists(dir))) continue;
    const entries = await walkTree(dir, { skipDirectory: (name) => name === 'node_modules' || VCS_DIRECTORIES.has(name) });
    for (const [relativePath, entry] of entries) {
      // jest's crawler ignores symbolic links unless haste.enableSymlinks is set, which is refused above.
      if (entry.kind !== 'file') continue;
      const absolute = resolve(dir, relativePath);
      if (discovery.accept(toPosix(absolute))) found.add(absolute);
    }
  }
  return [...found].sort();
}

// ---------------------------------------------------------------------------
// What the framework's own process runs (R50)

/**
 * What a framework's own process runs that its configuration names: files
 * of the tree, repository-relative with `/` separators, and packages, by
 * name (A-R50-01). A file is a protected path at `verify`; a package is held
 * to the base's lockfile with the framework's own. Each is read from the
 * configuration as discovery reads it, never by running it, and a value that
 * cannot be read, or names a file outside the repository, refuses with
 * `unresolvable-config` naming the setting.
 */
export interface OwnProcessInputs {
  readonly files: readonly string[];
  readonly packages: readonly string[];
}

/**
 * vitest's reporters by name, from `ReportersMap` and `BenchmarkReportsMap`:
 * vitest 3.2.4 dist/chunks/index.VByaPkjc.js:2169 and index.BCWujgDG.js:226;
 * vitest 4.1.11 dist/chunks/index.UpGiHP7g.js:4234 and :4239.
 */
const VITEST_REPORTERS: Readonly<Record<VitestRules['major'], ReadonlySet<string>>> = {
  3: new Set(['default', 'basic', 'blob', 'verbose', 'dot', 'json', 'tap', 'tap-flat', 'junit', 'hanging-process', 'github-actions']),
  4: new Set(['default', 'agent', 'minimal', 'blob', 'verbose', 'dot', 'json', 'tap', 'tap-flat', 'junit', 'tree', 'hanging-process', 'github-actions']),
};
const VITEST_BENCHMARK_REPORTERS: ReadonlySet<string> = new Set(['default', 'verbose']);

/** vitest 3.2.4's own pools, `builtinPools` in dist/chunks/coverage.DL5VHqXY.js:3290. */
const VITEST_3_POOLS: ReadonlySet<string> = new Set(['forks', 'threads', 'browser', 'vmThreads', 'vmForks', 'typescript']);

/** istanbul-reports 3.2.0's reports by name, which vitest's and jest's coverage reporters load from it. */
const ISTANBUL_REPORTS: ReadonlySet<string> = new Set([
  'clover', 'cobertura', 'html', 'html-spa', 'json', 'json-summary', 'lcov', 'lcovonly', 'none', 'teamcity', 'text', 'text-lcov', 'text-summary',
]);

/** jest's reporters by name: `TestScheduler` in @jest/core 29.7.0 build/TestScheduler.js:344-363, and its 30.2.0 build/index.js:1195-1206. */
const JEST_REPORTERS: ReadonlySet<string> = new Set(['default', 'github-actions', 'summary']);

/** The package a bare specifier names: `@scope/name/sub` is `@scope/name`, `name/sub` is `name`. */
function packageOfSpecifier(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0] ?? specifier;
}

/** The extensions vite's resolver and jest's try after a name, so a module named without one is any of these files. */
const RESOLVED_EXTENSIONS: readonly string[] = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx', '.json', '.node'];

function withoutExtension(path: string): string {
  const ext = RESOLVED_EXTENSIONS.find((e) => path.endsWith(e));
  return ext === undefined ? path : path.slice(0, -ext.length);
}

/**
 * Whether `path`, a file of the tree, is one a resolver could load for a
 * file the configuration names in `files`: the name itself, the name with an
 * extension, another extension in place of the one it was named with, or the
 * name as a directory's `index` (external review, gemini-3). More than the
 * framework loads may be matched; a match only escalates.
 */
export function isOwnProcessFile(files: readonly string[], path: string): boolean {
  const stem = withoutExtension(path);
  return files.some((file) => path === file || stem === file || stem === withoutExtension(file) || stem === `${file}/index` || stem === `${withoutExtension(file)}/index`);
}

/** Collects what one setting names: a file it resolves to inside the repository, or a package. */
class OwnProcess {
  readonly files = new Set<string>();
  readonly packages = new Set<string>();
  constructor(private readonly repository: string) {}

  /**
   * One value of `label`, resolved against `base` where it is a path. A
   * value the framework reads as one of its own names is nothing; one that
   * starts with `.` or `/` is a path; any other is a package, and where a
   * file of that name sits under `base` it is protected too, since which of
   * the two a resolver picks is not this package's to decide.
   */
  async add(value: string, base: string, label: string, builtins: ReadonlySet<string> = new Set()): Promise<void> {
    if (builtins.has(value)) return;
    if (value === '' || /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(value) && !/^[A-Za-z]:[\\/]/u.test(value)) {
      refuse('unresolvable-config', `${label} is '${value}', which names no file of the repository and no package`);
    }
    if (value.startsWith('.') || value.startsWith('/') || isAbsolute(value)) {
      this.files.add(this.relative(inside(this.repository, resolve(base, value), label)));
      return;
    }
    this.packages.add(packageOfSpecifier(value));
    const local = resolve(base, value);
    const offset = relative(resolve(this.repository), local);
    if (offset.startsWith('..') || isAbsolute(offset)) return;
    // As written, with an extension, or as a directory's index: whichever a resolver finds (external review, gemini-3).
    for (const candidate of [local, ...RESOLVED_EXTENSIONS.flatMap((ext) => [`${local}${ext}`, join(local, `index${ext}`)])]) {
      if (await exists(candidate)) {
        this.files.add(this.relative(local));
        return;
      }
    }
  }

  async addAll(values: readonly string[] | undefined, base: string, label: string, builtins?: ReadonlySet<string>): Promise<void> {
    for (const [i, value] of (values ?? []).entries()) await this.add(value, base, `${label}[${String(i)}]`, builtins);
  }

  private relative(path: string): string {
    return toPosix(relative(resolve(this.repository), path));
  }

  result(): OwnProcessInputs {
    return { files: [...this.files].sort(), packages: [...this.packages].sort() };
  }
}

/**
 * What vitest's own process runs that its configuration names (A-R50-01),
 * read for each major from its published source: `globalSetup`
 * (3.2.4 cli-api.BkDphVBG.js:5795; 4.1.11 cli-api.CnMVyzaz.js:9347), a
 * reporter or a benchmark reporter named by path or package (3.2.4 :7703,
 * :7731; 4.1.11 :11427, :11451), and with coverage enabled its provider
 * and a coverage reporter it names (3.2.4 coverage.DVF1vEu8.js:17; 4.1.11
 * coverage.CTzCuANN.js:20). vitest 3 also runs a pool named by path in its
 * own process (coverage.DL5VHqXY.js:3356); vitest 4 a VCS provider
 * (cli-api.CnMVyzaz.js:12851). `setupFiles`, `environment`, `runner` and
 * `snapshotSerializers` run in the workers that run the tests. A module the
 * configuration imports from the repository is refused by discovery before
 * any of this is read, so none is named here.
 */
export async function vitestOwnProcess(root: string): Promise<OwnProcessInputs> {
  const discovery = await vitestDiscovery(root);
  const found = new OwnProcess(root);
  if (discovery.configFile === null) return found.result();
  const configFile = discovery.configFile;
  const scope = await readConfigModule(join(root, configFile), vitestKnown(discovery.rules));
  for (const name of await configModulePackages(join(root, configFile))) found.packages.add(name);
  const config = resolved(StaticSettings.of(resolved(vitestConfigObject(scope, configFile)), scope, configFile));
  const test = resolved(config.object('test'));
  if (test === undefined) return found.result();
  const projectRoot = resolve(root, resolved(test.string('root')) ?? resolved(config.string('root')) ?? '.');
  const major = discovery.rules.major;
  await found.addAll(resolved(test.specifiers('globalSetup')), projectRoot, `${configFile} test.globalSetup`);
  await found.addAll(resolved(test.specifiers('reporters')), projectRoot, `${configFile} test.reporters`, VITEST_REPORTERS[major]);
  const benchmark = resolved(test.object('benchmark'));
  await found.addAll(resolved(benchmark?.specifiers('reporters')), projectRoot, `${configFile} test.benchmark.reporters`, VITEST_BENCHMARK_REPORTERS);
  const coverage = resolved(test.object('coverage'));
  if (resolved(coverage?.boolean('enabled')) === true && coverage !== undefined) {
    const provider = resolved(coverage.string('provider')) ?? 'v8';
    if (provider === 'custom') {
      const module = resolved(coverage.specifier('customProviderModule'));
      if (module === undefined) refuse('unresolvable-config', `${configFile} test.coverage.provider is custom and names no customProviderModule`);
      await found.add(module, projectRoot, `${configFile} test.coverage.customProviderModule`);
    } else if (provider === 'v8' || provider === 'istanbul') {
      found.packages.add(`@vitest/coverage-${provider}`);
    } else {
      refuse('unresolvable-config', `${configFile} test.coverage.provider is '${provider}', which vitest ${String(major)} does not name`);
    }
    await found.addAll(resolved(coverage.specifiers('reporter')), projectRoot, `${configFile} test.coverage.reporter`, ISTANBUL_REPORTS);
  }
  if (major === 3) {
    const pool = resolved(test.string('pool'));
    if (pool !== undefined) await found.add(pool, projectRoot, `${configFile} test.pool`, VITEST_3_POOLS);
    if (test.keys().includes('poolMatchGlobs')) {
      refuse('unresolvable-config', `${configFile} sets test.poolMatchGlobs, whose pools run in vitest's own process and are not read by this package`);
    }
  } else {
    const experimental = resolved(test.object('experimental'));
    const vcs = resolved(experimental?.specifier('vcsProvider'));
    if (vcs !== undefined && vcs !== 'git') await found.add(vcs, projectRoot, `${configFile} test.experimental.vcsProvider`);
  }
  return found.result();
}

/** jest's settings whose module its own process loads, each a single module (A-R50-01). */
const JEST_OWN_PROCESS: readonly string[] = [
  'globalSetup', 'globalTeardown', 'testSequencer', 'testResultsProcessor', 'runner', 'filter', 'snapshotResolver', 'resolver', 'dependencyExtractor',
];

/**
 * What jest's own process runs that its configuration names (A-R50-01),
 * read for each major from its published source: `globalSetup` and
 * `globalTeardown` (29.7.0 @jest/core runGlobalHook.js:97-101; 30.2.0
 * build/index.js:3160), `reporters` (TestScheduler.js:388; :1222),
 * `testSequencer` (runJest.js:226; :3344), `testResultsProcessor`
 * (runJest.js:183; :3309), `runner` (TestScheduler.js:221; :1105),
 * `filter`, `snapshotResolver`, `resolver`, `dependencyExtractor`, the
 * `haste` modules (jest-haste-map 29.7.0 index.js:250, 321; 30.2.0
 * :2390, 2447), a coverage reporter named by path or package, and each
 * `transform`, which compiles the others in that process. `testEnvironment`,
 * `testRunner`, `setupFiles`, `setupFilesAfterEnv` and
 * `snapshotSerializers` run where the tests run: in a worker, or in jest's
 * own process when it runs in band, where the tests and the product run too.
 */
export async function jestOwnProcess(root: string): Promise<OwnProcessInputs> {
  await jestDiscovery(root);
  const manifest = await requireManifest(root);
  const range = declaredRange(manifest, 'jest');
  if (range === undefined) refuse('unsupported-version', `${manifest.path} does not declare jest`);
  const { settings, source } = await jestSettings(root, manifest, jestRules(range));
  const rootDir = resolve(root, resolved(settings.string('rootDir')) ?? '.');
  const withRootDir = (value: string): string => value.replaceAll('<rootDir>', toPosix(rootDir));
  const found = new OwnProcess(root);
  // A config module's imports, and a preset, which jest's own process loads from its package (gemini-4).
  if (source !== 'defaults' && source !== 'package.json#jest' && !source.endsWith('.json')) {
    for (const name of await configModulePackages(join(root, source))) found.packages.add(name);
  }
  const preset = resolved(settings.string('preset'));
  if (preset !== undefined) found.packages.add(packageOfSpecifier(preset));
  for (const key of JEST_OWN_PROCESS) {
    const value = resolved(settings.specifier(key));
    if (value === undefined) continue;
    await found.add(withRootDir(value), rootDir, `${source} ${key}`);
    // jest tries `jest-runner-<name>` before `<name>` (jest-config `getRunner`), so either package may be the one run.
    if (key === 'runner' && !value.startsWith('.') && !value.startsWith('/') && !value.startsWith('<rootDir>') && !value.startsWith('jest-runner-')) {
      found.packages.add(packageOfSpecifier(`jest-runner-${value}`));
    }
  }
  const haste = resolved(settings.object('haste'));
  for (const key of ['hasteImplModulePath', 'hasteMapModulePath']) {
    const value = resolved(haste?.specifier(key));
    if (value !== undefined) await found.add(withRootDir(value), rootDir, `${source} haste.${key}`);
  }
  await found.addAll(resolved(settings.specifiers('reporters'))?.map(withRootDir), rootDir, `${source} reporters`, JEST_REPORTERS);
  await found.addAll(resolved(settings.specifiers('coverageReporters'))?.map(withRootDir), rootDir, `${source} coverageReporters`, ISTANBUL_REPORTS);
  const transform = resolved(settings.object('transform'));
  for (const pattern of transform?.keys() ?? []) {
    const value = resolved(transform?.specifier(pattern));
    if (value !== undefined) await found.add(withRootDir(value), rootDir, `${source} transform['${pattern}']`);
  }
  return found.result();
}
