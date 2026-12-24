/**
 * Which `_test.go` files `go test ./...` builds, read statically by the go
 * command's own rules (R51, runs 1, 5): the module's packages are its
 * directories below the root, leaving out a directory whose name begins with
 * `_` or `.`, `testdata`, `vendor`, a dependency tree, and one that holds a
 * `go.mod` of its own; a file is built where its name and its constraint
 * hold for the platform a check runs on. Every test file the rules leave out
 * is named, with the reason, so it can be read as a marker on its package.
 */
import { readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { exists, readRegularFile, SOURCE_FILE_CAP, toPosix, VCS_DIRECTORIES } from '../files.js';
import { refuse } from '../refusal.js';
import { isDependencyTree } from '../trees.js';
import { leftOut, type GoPlatform } from './parse.js';

/** A `.go` file found under a module's root, and whether and why the build leaves it out. */
export interface GoSourceFile {
  /** Absolute. */
  readonly path: string;
  /** Relative to the root, `/`-separated. */
  readonly rel: string;
  readonly test: boolean;
  /** Why the build leaves it out, or null where a package builds it. */
  readonly leftOut: string | null;
}

function skippedDirectory(name: string): string | null {
  if (name.startsWith('_') || name.startsWith('.')) return `it is under a directory whose name begins with '${name[0] ?? ''}'`;
  if (name === 'testdata') return 'it is under testdata';
  if (name === 'vendor') return 'it is under vendor';
  return null;
}

/**
 * Every `.go` file under `root`, outside VCS directories and dependency
 * trees, each with whether `go test ./...` builds it from the module at
 * `root`. A file in a directory of its own module is left out, as `./...`
 * leaves it.
 */
export async function goSourceFiles(root: string, platform: GoPlatform): Promise<GoSourceFile[]> {
  const out: GoSourceFile[] = [];
  const walk = async (dir: string, rel: string, outside: string | null): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      refuse('unsafe-path', `${dir} cannot be listed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const ownModule = rel !== '' && entries.some((e) => e.isFile() && e.name === 'go.mod');
    const here = outside ?? (ownModule ? 'it is in a module of its own' : null);
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const path = join(dir, entry.name);
      const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (VCS_DIRECTORIES.has(entry.name) || isDependencyTree(entry.name)) continue;
        await walk(path, childRel, here ?? skippedDirectory(entry.name));
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.go')) continue;
      const test = entry.name.endsWith('_test.go');
      const text = await readRegularFile(path, SOURCE_FILE_CAP);
      out.push({ path, rel: childRel, test, leftOut: here ?? leftOut(entry.name, text, platform, childRel) });
    }
  };
  await walk(root, '', null);
  return out;
}

/** The test files `go test ./...` runs, absolute and sorted. */
export async function goSuites(root: string, platform: GoPlatform): Promise<string[]> {
  return (await goSourceFiles(root, platform)).filter((f) => f.test && f.leftOut === null).map((f) => f.path).sort();
}

/**
 * The suites a check naming `tests` runs, tree-relative and sorted: every
 * built test file of each package a named file is built into, since `go
 * test` compiles a package's test files into one binary and runs their
 * `init` and `TestMain` with the named tests (R51). A named file the build
 * leaves out selects nothing, so the caller reports it as not run.
 */
export async function goSelection(root: string, tests: readonly string[], platform: GoPlatform): Promise<string[]> {
  const built = (await goSourceFiles(root, platform)).filter((f) => f.test && f.leftOut === null);
  const named = new Set(tests.map((t) => t.replace(/^\.\//u, '')));
  const packages = new Set(built.filter((f) => named.has(f.rel)).map((f) => dirname(f.rel)));
  return built.filter((f) => packages.has(dirname(f.rel))).map((f) => f.rel).sort();
}

/** The module root of a file: the nearest directory above it holding a `go.mod`, or null. */
export async function moduleRootOf(file: string): Promise<string | null> {
  let dir = dirname(file);
  for (;;) {
    if (await exists(join(dir, 'go.mod'))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/**
 * Why the build leaves `file` out, read from the module that holds it, or
 * null where its package builds it. A file under no module, or in a module
 * nested inside another, is left out.
 */
export async function whyLeftOut(file: string, platform: GoPlatform): Promise<string | null> {
  const root = await moduleRootOf(file);
  if (root === null) return 'it is in no module';
  // `moduleRootOf(root)` starts at the directory above the root: a module found there holds this one (R51 review, codex-9, gemini-6).
  if ((await moduleRootOf(root)) !== null) return 'it is in a module of its own';
  const rel = toPosix(file).slice(toPosix(root).replace(/\/+$/u, '').length + 1);
  const parts = rel.split('/').slice(0, -1);
  for (const part of parts) {
    const why = skippedDirectory(part);
    if (why !== null) return why;
  }
  return leftOut(basename(file), await readRegularFile(file, SOURCE_FILE_CAP), platform, rel);
}
