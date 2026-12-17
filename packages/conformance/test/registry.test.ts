/**
 * The meta-test. It evaluates the registry once: it reconciles every local
 * assertion against the report of the shard that ran it (the entry files
 * under `test/registry/`, R78), reconciles every external assertion against
 * the owning package's own run report, fails the ones that did not run and
 * pass, and fails when any
 * invariant or capability claim is `missing`, any record is malformed, or any
 * entry's pending count exceeds the committed baseline
 * (pending-baseline.json). The report it prints is the CI artifact: every
 * pending entry with the unit that owes it and the delta against the
 * baseline, so owed work is visible and cannot quietly grow.
 *
 * No assertion runs here. This file's test for one says where it ran and that
 * it passed. A local assertion runs in an entry file, on whichever runner was
 * given that file, so this file must run after every one of them and with
 * their reports in place. An external assertion belongs to the suite that
 * owns it, and running it twice would be a second bill for P5's model calls
 * and a second daemon for P2's containers.
 */
import { afterAll, describe, expect, test } from 'vitest';
import { readPendingBaseline } from '../src/kit/baseline.js';
import { ciEvidence, readJobRecordsFile, readWorkflow } from '../src/kit/provenance.js';
import { localReconciler, reconcileExternalAssertion } from '../src/kit/reconcile.js';
import { EXTERNAL_RECONCILIATION_ID, LOCAL_RECONCILIATION_LABEL, evaluateRegistry, formatReport } from '../src/kit/registry.js';
import { INVARIANT_IDS, INVARIANTS, type ExternalAssertion } from '../src/kit/types.js';
import { REGISTRY } from '../src/registry/index.js';
import { conformanceRoot, workspaceRoot } from '../src/kit/workspace.js';

// In CI every report is held to GitHub's records of the jobs that handed it
// over and produced it, and every shard to the files the workflow gives it
// (R108). GitHub sets GITHUB_ACTIONS on every step of a job; a contributor's
// machine does not, and there a report is what this machine wrote.
const ci = process.env.GITHUB_ACTIONS === 'true' ? ciEvidence(readJobRecordsFile(conformanceRoot()), readWorkflow(workspaceRoot())) : undefined;

const evaluation = evaluateRegistry(REGISTRY, {
  baseline: readPendingBaseline(),
  reconcileLocal: localReconciler(ci?.local ?? {}),
  ...(ci === undefined ? {} : { reconcile: (assertion: ExternalAssertion) => reconcileExternalAssertion(assertion, ci.external) }),
});

describe('registry', () => {
  test('every invariant I1-I10 is registered under its spine title', () => {
    for (const id of INVARIANT_IDS) {
      expect(REGISTRY.invariants[id].title).toBe(INVARIANTS[id]);
    }
  });

  test('in CI, the workflow\'s shard assignment reads whole', () => {
    expect(ci?.problems ?? []).toEqual([]);
  });

  test('no entry is missing, no record is malformed, and no pending count exceeds its baseline', () => {
    expect(evaluation.problems).toEqual([]);
    expect(evaluation.counts.missing).toBe(0);
  });

  test('the I6 seat obligation is conjunctive: reduced independence is reportable at L0-L2 only, and L3 refuses a same-family reviewer', () => {
    // An obligation phrased as "refuse OR record reduced independence" is met
    // by the weaker branch while a same-family reviewer is seated, which is
    // the violation I6 exists to prevent.
    // P4 paid the entry, so the wording is pinned on the live assertion's
    // title: both halves stated, and no "or" that lets the weaker one stand in.
    const entry = REGISTRY.invariants.I6.assertions.find((a) => a.id === 'I6.review-seat-family-check');
    expect(entry).toBeDefined();
    expect(REGISTRY.invariants.I6.pending.some((p) => p.id === 'I6.review-seat-family-check')).toBe(false);
    const title = entry?.title ?? '';
    expect(title).toMatch(/L0-L2[^;]*reduced/);
    expect(title).toMatch(/L3[^;]*refus/);
    expect(title).not.toMatch(/,? or record reduced/);
  });
});

for (const report of [...evaluation.invariants, ...evaluation.claims]) {
  const heading = 'title' in report ? `${report.id} ${report.title}` : report.id;
  describe(heading, () => {
    if (report.assertions.length === 0) {
      const owners = [...new Set(report.pending.map((p) => p.owner))].join(', ');
      test(`no live assertion yet; pending -> ${owners}`, () => {
        expect(report.state).toBe('pending');
      });
      return;
    }
    for (const assertion of report.assertions) {
      if (assertion.kind === 'local') {
        test(`[${assertion.id}] ${assertion.title}`, () => {
          const verdict = evaluation.local.get(assertion.id);
          if (verdict === undefined) {
            throw new Error(`${assertion.id}: the evaluation recorded no verdict from a shard report (${LOCAL_RECONCILIATION_LABEL})`);
          }
          if (!verdict.ok) throw new Error(`${verdict.detail} (${LOCAL_RECONCILIATION_LABEL}: ${verdict.refusal})`);
        });
      } else {
        test(`[${assertion.id}] ${assertion.title} (external: ${assertion.package} ${assertion.file})`, () => {
          const verdict = evaluation.external.get(assertion.id);
          if (verdict === undefined) {
            throw new Error(`${assertion.id}: the evaluation recorded no reconciliation verdict (${EXTERNAL_RECONCILIATION_ID})`);
          }
          if (!verdict.ok) throw new Error(`${verdict.detail} (${EXTERNAL_RECONCILIATION_ID}: ${verdict.refusal})`);
          expect(verdict.ranIn).toBe(`${assertion.package} ${assertion.file}`);
        });
      }
    }
  });
}

afterAll(() => {
  // Straight to stdout: vitest's default reporter drops console output from
  // a file whose tests all pass, and the report must print either way.
  const fork = ci?.records?.fork === true
    ? "\nThis run is a fork's pull request: its workflow is the fork's own file, so these records say what that file ran (R108, D-R108-06).\n"
    : '';
  process.stdout.write(`\n${formatReport(evaluation)}\n${fork}\n`);
});
