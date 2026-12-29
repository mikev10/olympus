/**
 * What a suite check's judge is made of, beyond the tests it runs (R50): the
 * files of the tree the framework's own process runs because the base's
 * configuration names them, and the lockfile entries the framework and what
 * that configuration names install from. Both are read from the base, which
 * no task wrote. Declared here beside `testReporter`, and not on
 * `TestFrameworkAdapter`, which A-R50-01 leaves as it is.
 */
import { jestOwnProcess, vitestOwnProcess, type OwnProcessInputs } from './discovery.js';
import { JestAdapter, VitestAdapter } from './framework.js';
import { frameworkDifference, frameworkSet, type FrameworkSetRule } from './lock-edges.js';
import { PytestAdapter } from './python/framework.js';
import type { DependencyInstaller, LockedPackage, TestFrameworkAdapter } from './types.js';

export { isOwnProcessFile, type OwnProcessInputs } from './discovery.js';

/**
 * What `adapter`'s own process runs that the configuration in `root` names.
 * pytest runs every test in its one process, and what loads there that the
 * tree supplies is a config file already (`conftest.py`), since a plugin
 * named in `addopts` is refused (D-R29-06); go test reads no configuration.
 * Both name nothing. Throws the discovery adapter's `unresolvable-config`
 * for a setting it cannot read (I5).
 */
export async function ownProcessInputs(root: string, adapter: TestFrameworkAdapter): Promise<OwnProcessInputs> {
  if (adapter instanceof VitestAdapter) return vitestOwnProcess(root);
  if (adapter instanceof JestAdapter) return jestOwnProcess(root);
  return { files: [], packages: [] };
}

/** The package a framework is installed as, or null where the lockfile does not install it (Go's toolchain is the image's). */
export function frameworkPackage(adapter: TestFrameworkAdapter): string | null {
  if (adapter instanceof VitestAdapter) return 'vitest';
  if (adapter instanceof JestAdapter) return 'jest';
  if (adapter instanceof PytestAdapter) return 'pytest';
  return null;
}

/** How each installer's lockfile gives a framework's set (R50, decided at start; `docs/decisions/R50.md`). */
export function frameworkSetRule(installer: DependencyInstaller): FrameworkSetRule {
  switch (installer.stack) {
    case 'npm':
    case 'pnpm':
    case 'uv':
      return 'edges';
    case 'pip':
      return 'base-pins';
    case 'go':
      return 'none';
  }
}

/**
 * Why the framework's packages in the change's lockfile are not the base's,
 * or null where they are (A-R50-01): the first entry, by key, that one set
 * holds and the other does not, or holds at another hash. `roots` are the
 * framework's package and every package its own process is configured to
 * load.
 */
export function frameworkPackagesDiffer(
  installer: DependencyInstaller, head: readonly LockedPackage[], base: readonly LockedPackage[], roots: readonly string[],
): string | null {
  const rule = frameworkSetRule(installer);
  if (rule === 'none' || roots.length === 0) return null;
  const python = installer.stack === 'uv' || installer.stack === 'pip';
  const all = (packages: readonly LockedPackage[]): Map<string, string | null> => new Map(packages.map((p) => [p.key, p.integrity]));
  const differs = rule === 'base-pins'
    ? frameworkDifference(rule, all(head), all(base))
    : frameworkDifference(rule, frameworkSet(head, roots, python), frameworkSet(base, roots, python));
  return differs === null ? null : `${installer.lockfile}: ${differs}`;
}
