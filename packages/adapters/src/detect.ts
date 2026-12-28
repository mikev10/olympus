/**
 * The `AdapterSet` for one repository. Every slot is either an adapter that
 * works for this stack or `null` with the reason recorded, and
 * `unavailableControls()` names every control the set lacks — the null slots
 * and every behavioral kind it does not carry — so a stack this package
 * cannot serve is loud about it and cannot run at L3 (I5).
 */
import { join } from 'node:path';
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
import { declaresPytest, isPythonProject } from './python/config.js';
import { CoveragePyAdapter } from './python/coverage.js';
import { pytestDiscovery } from './python/discovery.js';
import { PytestAdapter } from './python/framework.js';
import { PYTHON_IMAGE } from './python/install.js';
import { GoCoverageAdapter } from './go/coverage.js';
import { goSuites } from './go/discovery.js';
import { checkPlatform, GoTestAdapter } from './go/framework.js';
import { GO_IMAGE, GO_RELEASE } from './go/install.js';
import { goVersion, readGoMod, type GoModule } from './go/module.js';
import { exists } from './files.js';
import { STATIC_ANALYSIS_SCANNER, type SecurityScanner } from './security.js';
import { DEPENDENCY_TREES, GO_DEPENDENCY_TREES, NODE_DEPENDENCY_TREES, PYTHON_DEPENDENCY_TREES } from './trees.js';
import type { AdapterSet, BehavioralAdapter, CoverageAdapter, ManifestAdapter, MutationAdapter, PropertyAdapter, TestFrameworkAdapter } from './types.js';
import { majorOf } from './versions.js';

/** Every kind `BehavioralAdapter.kind` admits. A set missing one names it. */
export const BEHAVIORAL_KINDS: ReadonlyArray<BehavioralAdapter['kind']> = ['cli', 'http', 'browser'];

export type Control = 'test' | 'coverage' | 'mutation' | 'manifest' | 'static-analysis' | 'property' | 'suite-verdict' | `behavioral:${BehavioralAdapter['kind']}`;

/**
 * Why every set lacks `suite-verdict` (A-R50-01): the runner's report that
 * judges a suite check is written by the process the change's code runs in,
 * the worker in vitest and jest and the one process in pytest and go test,
 * so a change can write a well-formed report and end that process. No set
 * stops naming it until a unit shows the verdict is out of the change's
 * reach (#216).
 */
export const SUITE_VERDICT_REASON = "a suite check's verdict is the runner's report, which the process the change's code runs in writes";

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
  // No slot holds it: no set has a verdict the change cannot write, whatever it carries (I5).
  missing.push('suite-verdict');
  if (set.manifest === null) missing.push('manifest');
  if (set.staticAnalysis === null) missing.push('static-analysis');
  const kinds = new Set(set.behavioral.map((b) => b.kind));
  for (const kind of BEHAVIORAL_KINDS) if (!kinds.has(kind)) missing.push(`behavioral:${kind}`);
  return missing;
}

/** One repository's set: Node.js's (vitest or jest), Python's (pytest), or Go's (go test), or none, each gap named (I5). */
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

/** What the set records where a stack's manifest declares no test framework it reads: absent, not refused. */
const NO_NODE_FRAMEWORK = 'neither vitest nor jest is declared in package.json';
const NO_PYTEST = 'pytest is not declared in pyproject.toml or a requirements file, and no other Python runner is supported';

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
  reasons.set('test', NO_NODE_FRAMEWORK);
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
      reasons.set('test', NO_PYTEST);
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
 * Why `module` at `root` cannot be checked as Go's own build would run it, or
 * null: a `go` line the image's toolchain cannot serve (run 12), a
 * `go.work` or a `vendor/modules.txt`, neither of which a check reads, so
 * its suite would not be the one the repository's build runs (run 13), or a
 * `replace` that builds a module from a directory outside the tree (run 21).
 */
async function goRefusal(root: string, module: GoModule): Promise<string | null> {
  if (module.go !== null) {
    const wanted = goVersion(module.go);
    const have = goVersion(GO_RELEASE);
    if (wanted === null || have === null) return `go.mod's go line '${module.go}' is not a version this package reads`;
    const newer = wanted[1] > have[1] || (wanted[1] === have[1] && wanted[2] > have[2]);
    if (newer) return `go.mod asks for go ${module.go}, and the check image's toolchain is go ${GO_RELEASE}`;
  }
  if (await exists(join(root, 'go.work'))) return 'the repository has a go.work, and a check builds with GOWORK=off, so its suite would not be the one the workspace builds';
  if (await exists(join(root, 'vendor', 'modules.txt'))) return "the repository vendors its dependencies (vendor/modules.txt), and a check builds from the runtime's install, not from code in the tree no hash covers";
  for (const r of module.replaces) {
    if (r.to.kind !== 'directory') continue;
    const target = r.to.dir.replaceAll('\\', '/');
    const outside = target.startsWith('/') || /^[A-Za-z]:\//u.test(target) || target.split('/').reduce((depth, part) => (depth < 0 ? depth : part === '..' ? depth - 1 : part === '.' || part === '' ? depth : depth + 1), 0) < 0;
    if (outside) return `go.mod line ${String(r.line)} replaces ${r.path} with ${r.to.dir}, a directory outside the tree, which no hash covers and no check can read`;
  }
  return null;
}

/** `go test`, or null with the reason recorded: a go.mod this package refuses, or a suite it cannot read (R51). */
async function goTest(root: string, reasons: Map<Control, string>): Promise<TestFrameworkAdapter | null> {
  try {
    const module = await readGoMod(root);
    if (module === null) return null;
    const refused = await goRefusal(root, module);
    if (refused !== null) {
      reasons.set('test', refused);
      return null;
    }
    const platform = checkPlatform();
    // Discovery runs now, so a constraint it cannot read is a named gap and not a surprise to the first caller.
    await goSuites(root, platform);
    return new GoTestAdapter(platform);
  } catch (error) {
    if (!(error instanceof AdapterRefusal)) throw error;
    reasons.set('test', error.message);
    return null;
  }
}

type StackName = 'node' | 'python' | 'go';

export async function buildAdapterSet(root: string, options: AdapterSetOptions): Promise<StackAdapterSet> {
  const reasons = new Map<Control, string>();
  const nodeReasons = new Map<Control, string>();
  const pythonReasons = new Map<Control, string>();
  const goReasons = new Map<Control, string>();
  const manifest = await manifestOf(root, nodeReasons);
  const nodeTest = manifest === null ? null : await testAdapter(root, manifest, nodeReasons);
  const python = await isPythonProject(root);
  const pythonTestAdapter = python ? await pythonTest(root, pythonReasons) : null;
  const go = await exists(join(root, 'go.mod'));
  const goTestAdapter = go ? await goTest(root, goReasons) : null;
  const hasManifest = manifest !== null || python || go;

  const declared = ([['node', nodeTest], ['python', pythonTestAdapter], ['go', goTestAdapter]] as const).filter((c): c is readonly [StackName, TestFrameworkAdapter] => c[1] !== null);
  const projects: Array<readonly [StackName, Map<Control, string>]> = [];
  if (manifest !== null) projects.push(['node', nodeReasons]);
  if (python) projects.push(['python', pythonReasons]);
  if (go) projects.push(['go', goReasons]);
  let test: TestFrameworkAdapter | null = null;
  let stack: StackName | null = null;
  // A stack whose manifest declares a framework the set then refuses is still declared: it is not left out
  // so that another stack is read as the repository's (R51 review, codex-8).
  const refused: Array<readonly [StackName, string]> = [];
  if (manifest !== null && nodeTest === null && nodeReasons.get('test') !== NO_NODE_FRAMEWORK) refused.push(['node', nodeReasons.get('test') ?? '']);
  if (python && pythonTestAdapter === null && pythonReasons.get('test') !== NO_PYTEST) refused.push(['python', pythonReasons.get('test') ?? '']);
  if (go && goTestAdapter === null) refused.push(['go', goReasons.get('test') ?? '']);
  const [first, second, third] = declared;
  if (first !== undefined && second === undefined && refused.length > 0) {
    const others = refused.map(([name, why]) => `a ${name} stack the set refuses (${why})`).join(' and ');
    reasons.set('test', `${first[1].stack} is declared beside ${others}, and which suite is authoritative is not something to guess`);
  } else if (first !== undefined && second !== undefined) {
    const named = third === undefined ? `both ${first[1].stack} and ${second[1].stack}` : `${first[1].stack}, ${second[1].stack} and ${third[1].stack}`;
    reasons.set('test', `${named} are declared, and which suite is authoritative is not something to guess`);
  } else if (first !== undefined) {
    [stack, test] = first;
  } else if (projects.length > 1) {
    reasons.set('test', projects.map(([, r]) => r.get('test') ?? '').join('; and '));
  } else if (projects.length === 1 && projects[0]?.[0] !== 'node') {
    reasons.set('test', projects[0]?.[1].get('test') ?? 'no test framework is declared');
  } else {
    for (const [control, why] of nodeReasons) reasons.set(control, why);
  }
  if (hasManifest) reasons.delete('manifest');

  let coverage: CoverageAdapter | null = null;
  if (test === null) reasons.set('coverage', 'coverage is read against the test framework, and there is none for this stack');
  else if (options.coverage === null) reasons.set('coverage', 'no coverage report location was given');
  else if (stack === 'go') coverage = new GoCoverageAdapter({ report: options.coverage.report });
  else coverage = stack === 'python' ? new CoveragePyAdapter({ ...options.coverage, tests: test }) : new IstanbulCoverageAdapter({ ...options.coverage, tests: test });

  reasons.set('mutation', 'mutation testing is M3');
  reasons.set('suite-verdict', SUITE_VERDICT_REASON);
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
  // The scanner reads TypeScript, JavaScript, Python, and Go, and a repository is one of those only with its manifest.
  if (!hasManifest) {
    reasons.set('static-analysis', 'the repository has no package.json, no pyproject.toml or requirements file, and no go.mod, and the static-analysis scanner this package carries reads TypeScript, JavaScript, Python, and Go');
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
    dependencyTrees: stack === 'python' ? PYTHON_DEPENDENCY_TREES : stack === 'node' ? NODE_DEPENDENCY_TREES : stack === 'go' ? GO_DEPENDENCY_TREES : DEPENDENCY_TREES,
    checkImage: stack === 'python' ? PYTHON_IMAGE : stack === 'go' ? GO_IMAGE : null,
    reasons,
  });
}
