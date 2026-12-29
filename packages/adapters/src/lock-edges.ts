/**
 * The edges between a lockfile's entries (A-R50-03), and the entries a test
 * framework installs from, followed through them (R50). A framework's own
 * packages decide what a suite check's runner does, so at `verify` they are
 * held to the base's: a change that pins one differently, or adds an entry
 * where the framework would resolve one first, is judged by packages it
 * chose (I3).
 */
import type { LockedPackage } from './types.js';

/** A lockfile entry before its edges are attached. */
export type Unlinked = Omit<LockedPackage, 'dependencies'>;

/** `packages` with each one's edges from `edges`, sorted and without itself. */
export function withEdges(packages: readonly Unlinked[], edges: ReadonlyMap<string, ReadonlySet<string>>): LockedPackage[] {
  return packages.map((p) => ({ ...p, dependencies: [...(edges.get(p.key) ?? [])].filter((k) => k !== p.key).sort() }));
}

/** Adds `to` to `from`'s edges. */
export function addEdge(edges: Map<string, Set<string>>, from: string, to: string): void {
  const set = edges.get(from) ?? new Set<string>();
  set.add(to);
  edges.set(from, set);
}

/**
 * A package's name from its lockfile key: the last `node_modules/` segment
 * of npm's install path, the name an importer depends on in pnpm's
 * `<importer> > <name>`, or what precedes the version in `name@version`,
 * as pnpm, uv and pip key theirs.
 */
export function packageName(key: string): string {
  const arrow = key.lastIndexOf(' > ');
  if (arrow >= 0) return key.slice(arrow + ' > '.length);
  const at = key.lastIndexOf('node_modules/');
  if (at >= 0) return key.slice(at + 'node_modules/'.length);
  const version = key.indexOf('@', 1);
  return version < 0 ? key : key.slice(0, version);
}

/** Python's normalised project name (PEP 503), which uv and pip compare names by. */
export function normalisedName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/gu, '-');
}

/** How one installer's lockfile says what is the framework's (R50, decided at start). */
export type FrameworkSetRule =
  /** Follow edges from every entry whose package is one of the roots. */
  | 'edges'
  /** No edges are recorded: every entry the base pinned must be unchanged, and the change may add (a hashed `requirements.txt`). */
  | 'base-pins'
  /** The framework is not installed from the lockfile at all (Go: the toolchain is the check image's). */
  | 'none';

/**
 * The entries `roots` install from in `packages`, and every entry those
 * depend on, by key and hash. A root matches by package name, normalised
 * where `python` is set, so every copy of the framework a lockfile holds is
 * in the set.
 */
export function frameworkSet(packages: readonly LockedPackage[], roots: readonly string[], python: boolean): Map<string, string | null> {
  const name = (key: string): string => (python ? normalisedName(packageName(key)) : packageName(key));
  const wanted = new Set(roots.map((r) => (python ? normalisedName(r) : r)));
  const byKey = new Map(packages.map((p) => [p.key, p]));
  const set = new Map<string, string | null>();
  const queue = packages.filter((p) => wanted.has(name(p.key)));
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (set.has(next.key)) continue;
    set.set(next.key, next.integrity);
    for (const dep of next.dependencies) {
      const found = byKey.get(dep);
      if (found !== undefined && !set.has(dep)) queue.push(found);
    }
  }
  return set;
}

/**
 * The first entry, by key, where the framework's set in the change's
 * lockfile differs from the base's, or null where they are the same. Each
 * set is read from its own lockfile, so an entry the change adds where the
 * framework resolves it is a difference, as is a changed hash or one the
 * change removed. Under `base-pins` only the base's entries are held:
 * each must be in the change's lockfile with the same hash.
 */
export function frameworkDifference(rule: FrameworkSetRule, head: ReadonlyMap<string, string | null>, base: ReadonlyMap<string, string | null>): string | null {
  if (rule === 'none') return null;
  const keys = rule === 'base-pins' ? [...base.keys()] : [...new Set([...head.keys(), ...base.keys()])];
  // A package entry is named before an importer's binding of a name to one, which says less of what changed.
  const binding = (key: string): number => (key.includes(' > ') ? 1 : 0);
  for (const key of keys.sort((a, b) => binding(a) - binding(b) || (a < b ? -1 : a > b ? 1 : 0))) {
    if (!head.has(key)) return `${key} is the base's and not the change's`;
    if (!base.has(key)) return `${key} is the change's and not the base's`;
    if (head.get(key) !== base.get(key)) return `${key} is pinned at another hash than the base's`;
  }
  return null;
}
