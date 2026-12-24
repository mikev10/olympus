/**
 * `TestFrameworkAdapter` for `go test` and the standard `testing` package
 * (R51). The runner is the check image's toolchain, started under variables
 * that keep what a check builds from to what the runtime installed: the
 * module cache the install wrote, no workspace file, no vendor directory, no
 * toolchain the tree asks for, no proxy and no checksum host, and cgo off
 * (runs 9, 10, 12, 13; A-R51-03). Every test runs every time (`-count=1`,
 * run 14), and a vet finding is not a failed build (`-vet=off`, run 16).
 *
 * A package is the unit `go test` builds: its test files are one binary,
 * whose `init` and `TestMain` run with any test of it. So a check that names
 * a test file runs its whole package, and is bound only where it names
 * every test file of that package (D-R51, `goSelection`).
 */
import { stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { pairAssertions } from '../assertions.js';
import type { Assertion, AssertionDelta, TestFrameworkAdapter } from '../types.js';
import { goSelection, goSourceFiles, goSuites, whyLeftOut } from './discovery.js';
import { GO_MOD_CACHE } from '../trees.js';
import { GO_RELEASE } from './install.js';
import { hostArch, readGo, type GoPlatform } from './parse.js';
import { FAILS, readGoFile } from './tests.js';

/** The platform a check builds for: Linux, the architecture the host's daemon runs an image as, and the image's release. */
export function checkPlatform(arch: string | undefined = hostArch()): GoPlatform {
  // An architecture Go does not run on cannot run the image either; amd64 names it, and the check then fails to start.
  return { os: 'linux', arch: arch ?? 'amd64', minor: Number(GO_RELEASE.split('.')[1]) };
}

/** Where a check's tree is mounted: every check and every install runs at the same path (line.ts, dependency-install.ts). */
const WORKSPACE = '/workspace';

/** A package directory as a `go test` argument: `./`-led, so a directory named `-x` is never a flag. */
function asPackage(dir: string): string {
  return dir === '.' || dir === '' ? '.' : `./${dir}`;
}

export class GoTestAdapter implements TestFrameworkAdapter {
  readonly stack: string;
  readonly runner = 'go';
  readonly environment: Readonly<Record<string, string>>;
  readonly #platform: GoPlatform;

  constructor(platform: GoPlatform = checkPlatform()) {
    this.#platform = platform;
    this.stack = `gotest@1.${String(platform.minor)}`;
    this.environment = Object.freeze({
      HOME: '/tmp',
      GOFLAGS: '-mod=readonly',
      GOWORK: 'off',
      GOTOOLCHAIN: 'local',
      GOENV: 'off',
      GOPROXY: 'off',
      GOSUMDB: 'off',
      CGO_ENABLED: '0',
      GOOS: platform.os,
      GOARCH: platform.arch,
      GOMODCACHE: `${WORKSPACE}/${GO_MOD_CACHE}`,
      GOCACHE: '/tmp/go-build',
      GOTMPDIR: '/tmp',
    });
  }

  /** Every package with `./...`, else the packages that hold the named files, each once, in order. */
  invocation(tests: readonly string[] | null): readonly [string, ...string[]] {
    const flags = ['test', '-json', '-count=1', '-vet=off'];
    if (tests === null) return [this.runner, ...flags, './...'];
    const packages = [...new Set(tests.map((t) => asPackage(dirname(t.replace(/^\.\//u, '')).replaceAll('\\', '/'))))];
    return [this.runner, ...flags, ...packages];
  }

  selectSuites(dir: string, tests: readonly string[]): Promise<string[]> {
    return goSelection(dir, tests, this.#platform);
  }

  enumerateSuites(dir: string): Promise<string[]> {
    return goSuites(dir, this.#platform);
  }

  async parseAssertions(file: string): Promise<Assertion[]> {
    return (await this.#read(file)).assertions.map((a) => ({ file, line: a.line, operator: a.operator, args: [...a.args] }));
  }

  /** Two assertions are the same check only where they are spelled the same: no Go form is provably stronger than another. */
  compareAssertions(before: Assertion[], after: Assertion[]): AssertionDelta {
    return pairAssertions(before, after, { atLeastAsStrong: () => false, negated: () => false });
  }

  /**
   * A file's markers: its skips, `TestMain`, `os.Exit` and `runtime.Goexit`;
   * and, for a test file the build leaves out, that it is left out and why,
   * since none of its tests runs and the report says nothing of it (run 5).
   */
  async detectSkipMarkers(file: string): Promise<string[]> {
    const name = basename(file);
    const test = name.endsWith('_test.go');
    const out: string[] = [];
    if (test) {
      const why = await whyLeftOut(file, this.#platform);
      if (why !== null) out.push(`left out of the build: ${why}`);
    }
    out.push(...(await this.#read(file)).skips);
    return out;
  }

  /** Every `.go` file under the tree: a test value handed to any function can skip, and a left-out test file is a marker of its own. */
  async skipSources(dir: string): Promise<string[]> {
    return (await goSourceFiles(dir, this.#platform)).map((f) => f.path).sort();
  }

  async enumerateCases(file: string): Promise<string[]> {
    return [...(await this.#read(file)).cases];
  }

  /** The top-level tests, fuzz tests and examples a test file declares, which a report names. */
  async topLevel(file: string): Promise<string[]> {
    return [...(await this.#read(file)).topLevel];
  }

  /** The module cache the install writes: without it a check builds from nothing and fails for a reason that is not the test's. */
  async missingRunner(tree: string): Promise<string | null> {
    const cache = await stat(join(tree, GO_MOD_CACHE)).catch(() => null);
    if (cache?.isDirectory() !== true) return `${this.stack}'s module cache is not installed at ${GO_MOD_CACHE}, so the check cannot start`;
    return null;
  }

  spell(a: Assertion): string {
    const at = `line ${String(a.line)}: `;
    // The first argument is the subject the pairing reads (see the reader); the spelling is the guard and the call.
    const [, guard, ...rest] = a.args;
    const call = FAILS.has(a.operator) ? `t.${a.operator}(${rest.join(', ')})` : `${a.operator}(t${rest.length > 0 ? `, ${rest.join(', ')}` : ''})`;
    return guard === undefined || guard === 'true' ? `${at}${call}` : `${at}if ${guard} { ${call} }`;
  }

  async #read(file: string): Promise<ReturnType<typeof readGoFile>> {
    return readGoFile(await readGo(file), basename(file).endsWith('_test.go'));
  }
}
