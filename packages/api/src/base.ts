/**
 * The rule that turns the base record into a refusal or none (D-A-BF-01).
 * The line runs the declared checks over the base at the `test-design`
 * exit and records what they did; this reads that record against what each
 * check declared, in the runtime's terms alone (I2). It is exported so the
 * rule is assertable without a run.
 */
import { propertyBaseCause } from './property.js';
import type { BaseMismatch, StationRefusal, VaultRef } from '@olympus-ai/core';
import type { CheckSpec, DeclaredCheckSpec, TestOutcome } from '@olympus-ai/integrity';
import type { BaseRunRecord } from '@olympus-ai/vault';
import { requiredSuites, SUITE_KINDS } from './gate.js';

/** The checks the base run runs: every check that declares what it does there, in the manifest's order (D-R15-02). */
export function declaredChecks(checks: readonly CheckSpec[]): DeclaredCheckSpec[] {
  return checks.filter((check): check is DeclaredCheckSpec => check.onBase !== undefined);
}

/**
 * Each declared check that did not do on the base what it declared. A check
 * with no result is `no-result`, never a failure: a test that never ran did
 * not fail (I5). One that ran and did the opposite of its declaration is
 * `contrary`. A suite check, or one that pins `expectedSuiteCount`, that did
 * what it declared over suites that could not be counted, or counted below
 * what it requires, is `suite-count`. An acceptance check's count is how many
 * of its named tests the runner it was run with selects, so one below the
 * number named is a test the runner never loaded, and its failure
 * reproduces nothing (D-R15-04). This is `verify`'s gate rule. A
 * behavioral check that pins no count runs the product rather than a runner,
 * so there is no report to read. One that carries `failsWith` and is
 * declared to fail is held to that exit: any other non-zero code is what a
 * file that never loaded gives too, so it is `did-not-load` and never a
 * failure (R44a, I5). One that carries none is judged on its exit code
 * alone, as a manifest written before the field was.
 *
 * An acceptance check, and a property check declared to pass (A-R50-02), is
 * held to more than its exit code (A-R60-01): by the
 * runner's own report, every test it names must have loaded, and failed a
 * case where the check is declared to fail or passed where it is declared
 * to pass. One that did not load is `did-not-load`: declared to fail, it
 * fails on the base and after any build alike, so it reproduces nothing;
 * declared to pass, it guards nothing. A report the runtime could not read
 * is `suite-count`, never a failure and never a pass (I5): an exit code of
 * 0 with no readable report is what a guard that ended its process early,
 * or skipped every case, also gives.
 * The rule is this function's, so it holds for a manifest a run was
 * admitted with as for a drafted one.
 */
export function baseMismatches(checks: readonly CheckSpec[], record: BaseRunRecord): BaseMismatch[] {
  const mismatched: BaseMismatch[] = [];
  for (const check of declaredChecks(checks)) {
    const result = record.checks.find((r) => r.checkId === check.id);
    if (result === undefined) {
      mismatched.push({ checkId: check.id, declared: check.onBase, exitCode: null, cause: 'no-result' });
      continue;
    }
    // A property check's base is judged by its runs, never by an exit code that a check running no case also gives (R25).
    const property = check.kind === 'property' ? propertyBaseCause(check, result) : undefined;
    if (property !== undefined) {
      mismatched.push({ checkId: check.id, declared: check.onBase, exitCode: result.exitCode, cause: property });
      continue;
    }
    // A crash and a load failure exit non-zero too; only the code the check carries is a failure it chose to report (R44a).
    if (check.kind === 'behavioral' && check.onBase === 'fails' && check.failsWith !== undefined && result.exitCode !== 0 && result.exitCode !== check.failsWith) {
      mismatched.push({ checkId: check.id, declared: check.onBase, exitCode: result.exitCode, cause: 'did-not-load' });
      continue;
    }
    const failed = check.kind === 'property' ? check.onBase === 'fails' : result.exitCode !== 0;
    if (failed !== (check.onBase === 'fails')) {
      mismatched.push({ checkId: check.id, declared: check.onBase, exitCode: result.exitCode, cause: 'contrary' });
      continue;
    }
    const counted = result.suiteCount;
    const required = requiredSuites(check);
    const unknown = counted === null && (SUITE_KINDS.has(check.kind) || required !== undefined);
    if (unknown || (counted !== null && required !== undefined && counted < required)) {
      mismatched.push({ checkId: check.id, declared: check.onBase, exitCode: result.exitCode, cause: 'suite-count' });
      continue;
    }
    // A property check declared to pass is held to the same report at the base as at the gate (A-R50-02); one declared
    // to fail is judged by its runs above, since a failed run ends the suite whatever the report says of it (R25).
    const reported = check.kind === 'acceptance' || (check.kind === 'property' && check.onBase === 'passes');
    const unloaded = reported ? loadCause(check.tests, (result as Partial<typeof result>).tests, check.onBase) : undefined;
    if (unloaded !== undefined) mismatched.push({ checkId: check.id, declared: check.onBase, exitCode: result.exitCode, cause: unloaded });
  }
  // A security check declares nothing; it runs over the base for its findings, and one with none
  // readable there leaves no base set to judge a finding by, so the exit is refused (D-R17-01).
  for (const check of checks) {
    if (check.kind !== 'secret-scan' && check.kind !== 'static-analysis') continue;
    const result = record.checks.find((r) => r.checkId === check.id);
    if ((result?.findings ?? null) === null) {
      mismatched.push({ checkId: check.id, declared: null, exitCode: result?.exitCode ?? null, cause: 'no-result' });
    }
  }
  return mismatched;
}

/**
 * Why an acceptance check whose exit code agreed with its declaration still
 * did not do on the base what it declared, or undefined when every test it
 * names loaded and did (A-R60-01). A test that loaded and did the opposite
 * beside ones that did not is `contrary`: the check names it and it did
 * otherwise.
 */
function loadCause(tests: readonly string[], outcomes: readonly TestOutcome[] | null | undefined, declared: 'fails' | 'passes'): BaseMismatch['cause'] | undefined {
  // No list: null, or a record written before the outcome was read, which shows nothing either way (I5).
  if (outcomes === null || outcomes === undefined) return 'suite-count';
  const byPath = new Map(outcomes.map((o) => [o.path, o.outcome]));
  const each = tests.map((test) => byPath.get(test) ?? 'did-not-load');
  if (each.includes('did-not-load')) return 'did-not-load';
  const wanted = declared === 'fails' ? 'assertion-failed' : 'passed';
  return each.every((outcome) => outcome === wanted) ? undefined : 'contrary';
}

/** The refusal of the `test-design` exit for a base record, or undefined when every declared check did what it declared. */
export function baseRefusal(checks: readonly CheckSpec[], record: BaseRunRecord, ref: VaultRef): StationRefusal | undefined {
  const [first, ...rest] = baseMismatches(checks, record);
  if (first === undefined) return undefined;
  const mismatched: [BaseMismatch, ...BaseMismatch[]] = [first, ...rest];
  const named = mismatched.map((m) => `${m.checkId} (${m.declared === null ? 'a security check' : `declared ${m.declared}`}, ${describe(m)})`).join(', ');
  return {
    ok: false,
    reason: 'base-mismatch',
    mismatched,
    baseRun: ref,
    message: `checks did not do on the base what they declared: ${named}`,
  };
}

function describe(m: BaseMismatch): string {
  switch (m.cause) {
    case 'contrary':
      return `exited ${String(m.exitCode)}`;
    case 'no-result':
      return m.declared === null ? 'wrote no readable report' : 'did not start';
    case 'suite-count':
      return `exited ${String(m.exitCode)} over suites that could not be counted or counted short`;
    case 'did-not-load':
      return `exited ${String(m.exitCode)} because what it names did not load and fail there, which no change could make pass`;
  }
}
