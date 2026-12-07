/**
 * The `AdapterSet` for one repository. Every slot is either an adapter that
 * works for this stack or `null` with the reason recorded, and
 * `unavailableControls()` names every control the set lacks — the null slots
 * and every behavioral kind it does not carry — so a stack this package
 * cannot serve is loud about it and cannot run at L3 (I5).
 */
import { readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { SandboxProvider } from '@olympus-ai/sandbox';
import { CliBehavioralAdapter } from './behavioral.js';
import { BrowserBehavioralAdapter, canBrowse } from './browser.js';
import { canProbe, HttpBehavioralAdapter } from './http.js';
import { IstanbulCoverageAdapter } from './coverage.js';
import { jestDiscovery, vitestDiscovery } from './discovery.js';
import { JestAdapter, VitestAdapter } from './framework.js';
import { ConfigManifestAdapter } from './manifest.js';
import { FastCheckAdapter } from './property.js';
import { declaredRange, readPackageManifest, type PackageManifest } from './manifest-file.js';
import { AdapterRefusal } from './refusal.js';
import { declaresPytest, isPythonManifestName, isPythonProject } from './python/config.js';
import { CoveragePyAdapter } from './python/coverage.js';
import { pytestDiscovery } from './python/discovery.js';
import { PytestAdapter } from './python/framework.js';
import { PYTHON_IMAGE } from './python/install.js';
import { NODE_SOURCE, PYTHON_SOURCE, STATIC_ANALYSIS_SCANNER, type SecurityScanner } from './security.js';
import { DEPENDENCY_TREES, NODE_DEPENDENCY_TREES, PYTHON_DEPENDENCY_TREES } from './trees.js';
import type { AdapterSet, BehavioralAdapter, CoverageAdapter, ManifestAdapter, MutationAdapter, PropertyAdapter, TestFrameworkAdapter } from './types.js';
import { majorOf } from './versions.js';

/** Every kind `BehavioralAdapter.kind` admits. A set missing one names it. */
export const BEHAVIORAL_KINDS: ReadonlyArray<BehavioralAdapter['kind']> = ['cli', 'http', 'browser'];

export type Control = 'test' | 'coverage' | 'mutation' | 'manifest' | 'static-analysis' | 'property' | `behavioral:${BehavioralAdapter['kind']}`;

export interface AdapterSetOptions {
  /** The provider behavioral scenarios run through, or null to build a set with no behavioral adapter. HTTP needs one with a probe, and browser one with a browse. */
  readonly provider: SandboxProvider | null;
  /** Where the coverage check's report is, or null when no coverage check has run. */
  readonly coverage: { readonly report: string; readonly sourceRoot: string } | null;
  /** The static-analysis scanner a Node.js or Python repository is given; `STATIC_ANALYSIS_SCANNER` when omitted. A test rig names a stand-in. */
  readonly staticAnalysis?: SecurityScanner;
}

/**
 * The controls a set lacks, derived from its slots rather than taken from
 * its own `unavailableControls()`: a set that under-reports is still caught.
 */
export function missingControls(set: AdapterSet): Control[] {
  const missing: Control[] = [];
  if (set.test === null) missing.push('test');
  if (set.coverage === null) missing.push('coverage');
  if (set.mutation === null) missing.push('mutation');
  if (set.manifest === null) missing.push('manifest');
  if (set.staticAnalysis === null) missing.push('static-analysis');
  const kinds = new Set(set.behavioral.map((b) => b.kind));
  for (const kind of BEHAVIORAL_KINDS) if (!kinds.has(kind)) missing.push(`behavioral:${kind}`);
  return missing;
}

/** One repository's set: Node.js's (vitest or jest) or Python's (pytest), or neither, each gap named (I5). */
export class StackAdapterSet implements AdapterSet {
  readonly stack: string;
  readonly test: TestFrameworkAdapter | null;
  readonly coverage: CoverageAdapter | null;
  /** Mutation testing is M3. */
  readonly mutation: MutationAdapter | null = null;
  readonly behavioral: BehavioralAdapter[];
  readonly manifest: ManifestAdapter | null;
  readonly staticAnalysis: SecurityScanner | null;
  readonly property: PropertyAdapter | null;
  readonly dependencyTrees: readonly string[];
  readonly checkImage: string | null;
  /** Why each unavailable control is unavailable, in words a maintainer can act on. */
  readonly reasons: ReadonlyMap<Control, string>;

  constructor(parts: {
    test: TestFrameworkAdapter | null;
    coverage: CoverageAdapter | null;
    behavioral: BehavioralAdapter[];
    manifest: ManifestAdapter | null;
    staticAnalysis: SecurityScanner | null;
    property: PropertyAdapter | null;
    dependencyTrees: readonly string[];
    checkImage: string | null;
    reasons: ReadonlyMap<Control, string>;
  }) {
    this.staticAnalysis = parts.staticAnalysis;
    this.property = parts.property;
    this.stack = parts.test?.stack ?? 'unsupported';
    this.test = parts.test;
    this.coverage = parts.coverage;
    this.behavioral = parts.behavioral;
    this.manifest = parts.manifest;
    this.dependencyTrees = parts.dependencyTrees;
    this.checkImage = parts.checkImage;
    this.reasons = parts.reasons;
  }

  unavailableControls(): string[] {
    return missingControls(this);
  }
}

/**
 * The test adapter, or null with the reason recorded. Every refusal on the
 * way — an unreadable package.json, a framework declared twice, a config that
 * cannot be read statically — becomes a named gap in the set rather than a
 * throw, so the set always says what it lacks; discovery runs now for the
 * same reason, rather than surprising the first caller to enumerate.
 */
async function testAdapter(root: string, manifest: PackageManifest, reasons: Map<Control, string>): Promise<TestFrameworkAdapter | null> {
  try {
    const vitest = declaredRange(manifest, 'vitest');
    const jest = declaredRange(manifest, 'jest');
    if (vitest !== undefined && jest !== undefined) {
      reasons.set('test', 'both vitest and jest are declared, and which suite is authoritative is not something to guess');
      return null;
    }
    if (vitest !== undefined) return new VitestAdapter((await vitestDiscovery(root)).rules.major);
    if (jest !== undefined) return new JestAdapter((await jestDiscovery(root)).rules.major);
  } catch (error) {
    if (!(error instanceof AdapterRefusal)) throw error;
    reasons.set('test', error.message);
    return null;
  }
  reasons.set('test', 'neither vitest nor jest is declared in package.json');
  return null;
}

/**
 * The property framework, or null with the reason recorded: fast-check 4,
 * declared beside vitest 4, which is the pairing whose preload was run
 * (D-R25-03). Its absence is a reason, not a missing control.
 */
function propertyAdapter(manifest: PackageManifest | null, test: TestFrameworkAdapter | null, reasons: Map<Control, string>): PropertyAdapter | null {
  const range = manifest === null ? undefined : declaredRange(manifest, 'fast-check');
  if (range === undefined) {
    reasons.set('property', 'fast-check is not declared in package.json');
    return null;
  }
  if (test?.stack !== 'vitest@4') {
    reasons.set('property', `fast-check runs under vitest 4 only, and the test framework is ${test?.stack ?? 'none'}`);
    return null;
  }
  const major = majorOf(range);
  if (major !== 4) {
    reasons.set('property', `fast-check is declared as '${range}', and only fast-check 4 is supported`);
    return null;
  }
  return new FastCheckAdapter(major);
}

/** The manifest, or null with every manifest-dependent control's reason recorded. */
async function manifestOf(root: string, reasons: Map<Control, string>): Promise<PackageManifest | null> {
  let manifest: PackageManifest | null;
  let why = 'the repository has no package.json';
  try {
    manifest = await readPackageManifest(root);
  } catch (error) {
    if (!(error instanceof AdapterRefusal)) throw error;
    manifest = null;
    why = error.message;
  }
  if (manifest === null) {
    reasons.set('test', `${why}, so no test framework is declared`);
    reasons.set('manifest', `${why}, and the config files this package knows are Node.js files`);
  }
  return manifest;
}

/** pytest, or null with the reason recorded: not declared, not pinned, an unsupported major, or a config this package refuses (D-R29-04). */
async function pythonTest(root: string, reasons: Map<Control, string>): Promise<TestFrameworkAdapter | null> {
  try {
    if (!(await declaresPytest(root))) {
      reasons.set('test', 'pytest is not declared in pyproject.toml or a requirements file, and no other Python runner is supported');
      return null;
    }
    return new PytestAdapter((await pytestDiscovery(root)).rules);
  } catch (error) {
    if (!(error instanceof AdapterRefusal)) throw error;
    reasons.set('test', error.message);
    return null;
  }
}

/**
 * The file extensions that are source of the stacks `roots` declare, in
 * lower case: a `package.json` names Node.js's, a `pyproject.toml` or a
 * requirements file names Python's, and trees with both name both. Empty
 * where they declare neither. It is what a static-analysis scan is held to
 * having read (R80, D-R80-01).
 *
 * A manifest counts at any depth and in any of the trees (R83): a service
 * with a manifest of its own under a subdirectory has source, and so does
 * one a change wrote. Passing the base beside the tree a change wrote lets
 * the change add a stack and never remove one (D-R80-09). A manifest is
 * known by its file's name and is not parsed, so one that does not parse
 * still names its stack (D-R83-03). `skip` names directories, as
 * `/`-separated paths from each root, that are not walked: the dependency
 * trees the runtime's install made, whose manifests are no part of the
 * tree's own stack. A link is never followed.
 */
export async function stackSource(roots: readonly string[], skip: readonly string[] = []): Promise<readonly string[]> {
  const skipped = new Set(skip);
  // Held in an object: the walk sets them from inside a closure.
  const found = { node: false, python: false };
  const visit = async (root: string, dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (found.node && found.python) return;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!skipped.has(relative(root, path).split(sep).join('/'))) await visit(root, path);
      } else if (entry.name === 'package.json') found.node = true;
      else if (isPythonManifestName(entry.name)) found.python = true;
    }
  };
  for (const root of roots) await visit(root, root);
  return [...(found.node ? NODE_SOURCE : []), ...(found.python ? PYTHON_SOURCE : [])];
}

export async function buildAdapterSet(root: string, options: AdapterSetOptions): Promise<StackAdapterSet> {
  const reasons = new Map<Control, string>();
  const nodeReasons = new Map<Control, string>();
  const pythonReasons = new Map<Control, string>();
  const manifest = await manifestOf(root, nodeReasons);
  const nodeTest = manifest === null ? null : await testAdapter(root, manifest, nodeReasons);
  const python = await isPythonProject(root);
  const pythonTestAdapter = python ? await pythonTest(root, pythonReasons) : null;
  const hasManifest = manifest !== null || python;

  let test: TestFrameworkAdapter | null = null;
  let stack: 'node' | 'python' | null = null;
  if (nodeTest !== null && pythonTestAdapter !== null) {
    reasons.set('test', `both ${nodeTest.stack} and ${pythonTestAdapter.stack} are declared, and which suite is authoritative is not something to guess`);
  } else if (pythonTestAdapter !== null) {
    test = pythonTestAdapter;
    stack = 'python';
  } else if (nodeTest !== null) {
    test = nodeTest;
    stack = 'node';
  } else if (python && manifest !== null) {
    reasons.set('test', `${nodeReasons.get('test') ?? ''}; and ${pythonReasons.get('test') ?? ''}`);
  } else if (python) {
    reasons.set('test', pythonReasons.get('test') ?? 'no Python test framework is declared');
  } else {
    for (const [control, why] of nodeReasons) reasons.set(control, why);
  }
  if (hasManifest) reasons.delete('manifest');

  let coverage: CoverageAdapter | null = null;
  if (test === null) reasons.set('coverage', 'coverage is read against the test framework, and there is none for this stack');
  else if (options.coverage === null) reasons.set('coverage', 'no coverage report location was given');
  else coverage = stack === 'python' ? new CoveragePyAdapter({ ...options.coverage, tests: test }) : new IstanbulCoverageAdapter({ ...options.coverage, tests: test });

  reasons.set('mutation', 'mutation testing is M3');
  const behavioral: BehavioralAdapter[] = [];
  if (options.provider === null) reasons.set('behavioral:cli', 'no sandbox provider was given to run CLI scenarios through');
  else behavioral.push(new CliBehavioralAdapter(options.provider));
  if (options.provider === null) reasons.set('behavioral:http', 'no sandbox provider was given to run HTTP scenarios through');
  else if (!canProbe(options.provider)) {
    reasons.set('behavioral:http', `sandbox provider ${options.provider.id} has no probe, so an HTTP client would run where the product can replace it`);
  } else behavioral.push(new HttpBehavioralAdapter(options.provider));
  if (options.provider === null) reasons.set('behavioral:browser', 'no sandbox provider was given to run browser scenarios through');
  else if (!canBrowse(options.provider)) {
    reasons.set('behavioral:browser', `sandbox provider ${options.provider.id} has no browse, so a browser would run where the product can replace it`);
  } else behavioral.push(new BrowserBehavioralAdapter(options.provider));
  // The scanner reads TypeScript, JavaScript, and Python, and a repository is one of those only with its manifest.
  if (!hasManifest) {
    reasons.set('static-analysis', 'the repository has neither a package.json nor a pyproject.toml or requirements file, and the static-analysis scanner this package carries reads TypeScript, JavaScript, and Python');
  }

  const property = stack === 'node' ? propertyAdapter(manifest, test, reasons) : null;
  if (stack !== 'node') reasons.set('property', 'property checks are supported on Node.js with fast-check only');

  return new StackAdapterSet({
    test,
    property,
    coverage,
    behavioral,
    manifest: hasManifest ? new ConfigManifestAdapter() : null,
    staticAnalysis: hasManifest ? (options.staticAnalysis ?? STATIC_ANALYSIS_SCANNER) : null,
    dependencyTrees: stack === 'python' ? PYTHON_DEPENDENCY_TREES : stack === 'node' ? NODE_DEPENDENCY_TREES : DEPENDENCY_TREES,
    checkImage: stack === 'python' ? PYTHON_IMAGE : null,
    reasons,
  });
}
