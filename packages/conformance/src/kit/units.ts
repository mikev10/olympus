/**
 * A unit's registry entries, in a file of the unit's own (R121).
 *
 * A unit puts the entries it adds in `src/registry/units/<unit id>.ts`, which
 * exports one thing, `ENTRIES`: its assertions, by the invariant each asserts.
 * Every invariant's file gathers its share of every such file through
 * `src/registry/units.ts`, which names no unit, so no unit's pull request
 * changes a line another unit's also changes, and two units open at once
 * merge in either order.
 *
 * What is gathered is held here, and a file that is not what the gather
 * expects is refused rather than skipped (I5): a file whose entries were left
 * out would leave the gate passing without them.
 */
import { INVARIANT_IDS, type Assertion, type InvariantId } from './types.js';

/** What a unit's file exports as `ENTRIES`. */
export type UnitEntries = Readonly<Partial<Record<InvariantId, readonly Assertion[]>>>;

/** Every unit file's entries, by invariant, in the files' name order. */
export type GatheredEntries = Readonly<Record<InvariantId, readonly Assertion[]>>;

/** Typed in the unit's own file, so a wrong key or a wrong entry fails to compile there. */
export function defineUnitEntries(entries: UnitEntries): UnitEntries {
  return entries;
}


const UNIT_FILE = /^\.\/units\/([A-Z]\d+[ab]?)\.ts$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Every field the gate reads, for the kind given: an entry missing one would
 * be refused only later, when it is run or reconciled, so it is refused here
 * by the file that holds it (codex-3, gemini-6).
 */
function isAssertion(value: unknown): value is Assertion {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string' || typeof value.level !== 'string') return false;
  if (value.kind === 'local') return typeof value.run === 'function';
  return value.kind === 'external' && typeof value.package === 'string' && typeof value.file === 'string';
}

/**
 * The entries of every module the glob loaded, keyed by its path as the glob
 * gives it (`./units/R121.ts`). Throws with every problem: a file not named
 * for a unit, a module that exports anything but `ENTRIES`, a key that is not
 * an invariant, a list that is empty or holds something that is not an
 * assertion, and an entry asserted under an invariant its id does not name.
 */
export function gatherUnitEntries(modules: Readonly<Record<string, unknown>>): GatheredEntries {
  const problems: string[] = [];
  const gathered = Object.fromEntries(INVARIANT_IDS.map((id) => [id, [] as Assertion[]])) as Record<InvariantId, Assertion[]>;
  for (const path of Object.keys(modules).sort()) {
    const where = `src/registry/units/${path.replace(/^\.\/units\//u, '')}`;
    if (!UNIT_FILE.test(path)) {
      problems.push(`${where}: a file here is named for the unit that adds it, <unit id>.ts`);
      continue;
    }
    const module = modules[path];
    const exported = isRecord(module) ? Object.keys(module) : [];
    if (!isRecord(module) || exported.length !== 1 || exported[0] !== 'ENTRIES') {
      problems.push(`${where}: exports ${exported.length === 0 ? 'nothing' : exported.join(', ')}, and a unit's file exports ENTRIES and nothing else`);
      continue;
    }
    const entries = module.ENTRIES;
    if (!isRecord(entries)) {
      problems.push(`${where}: ENTRIES is not an object of assertions by invariant`);
      continue;
    }
    const keys = Object.keys(entries);
    if (keys.length === 0) problems.push(`${where}: ENTRIES names no invariant`);
    for (const key of keys) {
      const invariant = INVARIANT_IDS.find((id) => id === key);
      const list = entries[key];
      if (invariant === undefined) {
        problems.push(`${where}: ENTRIES names ${key}, which is not an invariant`);
        continue;
      }
      if (!Array.isArray(list) || list.length === 0) {
        problems.push(`${where}: ENTRIES.${key} is not a list of one or more assertions`);
        continue;
      }
      for (const item of list as readonly unknown[]) {
        if (!isAssertion(item)) problems.push(`${where}: ENTRIES.${key} holds something that is not an assertion`);
        else if (!item.id.startsWith(`${invariant}.`)) problems.push(`${where}: ${item.id} is listed under ${invariant}, and its id names another`);
        else gathered[invariant].push(item);
      }
    }
  }
  if (problems.length > 0) throw new Error(`the registry's unit files cannot be gathered\n  ${problems.join('\n  ')}`);
  return gathered;
}
