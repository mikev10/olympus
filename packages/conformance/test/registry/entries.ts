/**
 * The registry's own entries, as tests (R78). Each file beside this one runs
 * one group of them: an invariant's local assertions, or every capability
 * claim's. They are several files so several runners can share them, and
 * which runner takes which file is the workflow's choice, not this package's.
 *
 * Nothing here judges the registry. A run of these files writes a shard report
 * (`src/kit/shard-reporter.ts`), and `test/registry.test.ts` evaluates the
 * registry once against every report: an entry no shard ran, or ran against
 * other bytes, is refused there. So a group with no file, or a file no runner
 * was given, fails the gate without anything having to notice it is absent.
 *
 * An external entry is not run here or anywhere in this package; its owning
 * package's suite runs it, and the evaluation reads that suite's report.
 */
import { describe, test } from 'vitest';
import type { Assertion, InvariantId } from '../../src/kit/types.js';
import { REGISTRY } from '../../src/registry/index.js';

function group(heading: string, assertions: readonly Assertion[]): boolean {
  const local = assertions.filter((a) => a.kind === 'local');
  if (local.length === 0) return false;
  describe(heading, () => {
    for (const assertion of local) {
      test(`[${assertion.id}] ${assertion.title}`, async () => {
        await assertion.run();
      }, assertion.timeoutMs);
    }
  });
  return true;
}

/** A file with no test is an error to vitest, and a group whose entries are all external is not one. */
function nothingLocal(what: string): void {
  test(`${what}: no local entry; its external entries run in their own packages`, () => undefined);
}

/** One invariant's local entries, under the heading the registry report gives it. */
export function invariantEntries(id: InvariantId): void {
  const entry = REGISTRY.invariants[id];
  if (!group(`${id} ${entry.title}`, entry.assertions)) nothingLocal(id);
}

/** Every capability claim's local entries, one group per claim. */
export function claimEntries(): void {
  let any = false;
  for (const [id, entry] of Object.entries(REGISTRY.claims)) any = group(id, entry.assertions) || any;
  if (!any) nothingLocal('capability claims');
}
