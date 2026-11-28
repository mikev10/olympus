/**
 * The facts about a repository that a run-requirements part states, read
 * from the base by code (R60, A-R60-01): the test framework, the command
 * that runs it, and the directory its tests live in. A spec drafter used to
 * write them from what it read of the config files, and a wrong one sent
 * the test drafter's files where the framework never looks (#195, #210).
 *
 * Each fact is the runtime's where the base gives one and the drafter's
 * where it does not (D-R60-01): a base with no supported framework gives
 * none, and one with a framework and no test yet gives no directory. The
 * drafter is told which it owes, and what the runtime derived is written
 * over whatever the drafter put in its place.
 */
import { isAbsolute, posix, relative, sep } from 'node:path';
import { isDraftableDirectory } from './spec-parts.js';
import { suiteRunner } from './verification.js';

export interface StackFacts {
  /** The base's framework as its adapter names it, `vitest@4`; null where the base declares none the runtime supports. */
  readonly framework: string | null;
  /** The adapter's invocation over every configured suite; null with the framework. */
  readonly testCommand: readonly [string, ...string[]] | null;
  /** The deepest directory holding every suite the base's runner enumerates; null where there is none, or it is the tree's root. */
  readonly testDirectory: string | null;
}

export const NO_STACK_FACTS: StackFacts = Object.freeze({ framework: null, testCommand: null, testDirectory: null });

/** The deepest directory every path is under, or null where there is no path, or no directory a draft may be written under holds them all. */
export function commonDirectory(paths: readonly string[]): string | null {
  const [first, ...rest] = paths.map((path) => posix.dirname(path).split('/'));
  if (first === undefined) return null;
  let shared = first;
  for (const segments of rest) {
    let i = 0;
    while (i < shared.length && i < segments.length && shared[i] === segments[i]) i += 1;
    shared = shared.slice(0, i);
  }
  const directory = shared.join('/');
  return isDraftableDirectory(directory) ? directory : null;
}

/** The stack facts of the tree at `base`. Read from the base, which no task wrote. */
export async function stackFacts(base: string): Promise<StackFacts> {
  const runner = await suiteRunner(base);
  if (runner === null) return NO_STACK_FACTS;
  let suites: string[];
  try {
    suites = await runner.enumerateSuites(base);
  } catch {
    // Suites the runner cannot enumerate give no directory; the framework is still the base's.
    suites = [];
  }
  const inTree = suites.map((suite) => (isAbsolute(suite) ? relative(base, suite) : suite).split(sep).join('/'));
  return { framework: runner.stack, testCommand: runner.invocation(null), testDirectory: commonDirectory(inTree) };
}

const FACTS = ['testCommand', 'framework', 'testDirectory'] as const;

/**
 * The run-requirements part as the draft records it: the drafter's object
 * with each fact the runtime derived written over it, in a fixed order. A
 * field the drafter owed and left out stays out, and a field of no part
 * stays in, so the part's own parser reports both. Anything but an object
 * is returned as it is, for the parser to refuse.
 */
export function composeRunRequirements(drafted: unknown, facts: StackFacts): unknown {
  if (typeof drafted !== 'object' || drafted === null || Array.isArray(drafted)) return drafted;
  const own = drafted as Readonly<Record<string, unknown>>;
  const composed: Record<string, unknown> = {};
  for (const fact of FACTS) {
    const value = facts[fact] ?? own[fact];
    if (value !== undefined) composed[fact] = value;
  }
  for (const [key, value] of Object.entries(own)) if (!(FACTS as readonly string[]).includes(key)) composed[key] = value;
  return composed;
}

/** What a spec drafter is told of the run-requirements part: which fields are the runtime's, and which it writes. Runtime text only. */
export function runRequirementsNote(facts: StackFacts): string {
  const derived = FACTS.filter((fact) => facts[fact] !== null);
  const owed = FACTS.filter((fact) => facts[fact] === null);
  if (derived.length === 0) {
    return '[run-requirements] the repository declares no test framework the runtime supports, so write testCommand, framework, testDirectory and publicInterface in run-requirements.json';
  }
  const mine = `[run-requirements] the runtime writes ${derived.join(', ')} from the repository`;
  if (owed.length === 0) return `${mine}; in run-requirements.json write publicInterface alone`;
  return `${mine}; in run-requirements.json write publicInterface and ${owed.join(', ')}, which the repository gives the runtime nothing to derive`;
}
