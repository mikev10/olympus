/**
 * The rule that turns one check's result into a gate outcome, in the
 * runtime's terms (I2). The verify station applies it to every pinned check;
 * it is exported so the rule itself is assertable without a run.
 */
import type { FailedCheck } from '@olympus-ai/core';
import type { CheckResult, CheckSpec } from '@olympus-ai/integrity';

/**
 * Why a required check fails the gate, or undefined when it does not.
 *
 * A result that carries an expectation is judged by it and not by its exit
 * code: that exit code is the product's, a scenario may expect it to be
 * non-zero, and 0 says nothing about whether the output was right
 * (A-P8-01). A result without one is judged by its exit code, as every check
 * was before behavioral checks existed.
 */
export function requiredShortfall(check: CheckSpec, result: CheckResult | undefined): FailedCheck | undefined {
  if (!check.required) return undefined;
  if (result === undefined) return { checkId: check.id, exitCode: null, cause: 'no-result' };
  if (result.expectation !== null) {
    if (!result.expectation.held) return { checkId: check.id, exitCode: result.exitCode, cause: 'expectation' };
  } else if (result.exitCode !== 0) {
    return { checkId: check.id, exitCode: result.exitCode, cause: 'exit-code' };
  }
  // A suite check whose suites could not be counted has not shown that any ran, pinned count or
  // not: an unsupported stack or an enumeration that threw is a refusal, never a pass (I5, codex-4).
  const counted = result.suiteCount;
  const required = requiredSuites(check);
  const unknown = counted === null && (SUITE_KINDS.has(check.kind) || required !== undefined);
  if (unknown || (counted !== null && required !== undefined && counted < required)) {
    return { checkId: check.id, exitCode: result.exitCode, cause: 'suite-count' };
  }
  // An exit of 0, or an expectation met, with nothing run leaves no report: a suite check passes on what its
  // runner reported of each suite it was made to run, never on how its process ended (A-R50-02, I2, I5).
  if (SUITE_KINDS.has(check.kind) && !reportedPassing(check, result)) {
    return { checkId: check.id, exitCode: result.exitCode, cause: 'not-reported' };
  }
  return undefined;
}

/**
 * Whether the runner's report shows every suite the check was made to run
 * as passed, and nothing else (A-R50-02): each test an acceptance or a
 * property check names, in its order, or for a unit check at least one
 * suite and exactly as many as the adapter enumerated in the tree it ran
 * over. A report that could not be read is none.
 */
export function reportedPassing(check: CheckSpec, result: CheckResult): boolean {
  const tests = result.tests;
  if (tests === null || tests.length === 0) return false;
  if (!tests.every((t) => t.outcome === 'passed')) return false;
  if (check.kind === 'acceptance' || check.kind === 'property') {
    return tests.length === check.tests.length && tests.every((t, i) => t.path === check.tests[i]);
  }
  return new Set(tests.map((t) => t.path)).size === tests.length && tests.length === result.suiteCount;
}

/** The kinds whose result is a suite run, and so the ones a suite count is recorded for and required of. */
export const SUITE_KINDS: ReadonlySet<CheckSpec['kind']> = new Set(['unit', 'acceptance', 'property']);

/** How many suites a check's result must show ran: every test an acceptance check names, or the count a check pins. */
export function requiredSuites(check: CheckSpec): number | undefined {
  return check.kind === 'acceptance' || check.kind === 'property' ? check.tests.length : check.expectedSuiteCount;
}
