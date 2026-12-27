import { UNIT_ENTRIES } from './units.js';
import { join, resolve } from 'node:path';
import { compileError, keysEqual, pending, runtime } from '../kit/assert.js';
import { PENDING_BASELINE_FILE, readPendingBaseline } from '../kit/baseline.js';
import { conformancePathsMap } from '../kit/paths.js';
import { EXTERNAL_RECONCILIATION_ID, evaluateRegistry, formatReport } from '../kit/registry.js';
import { INVARIANTS, type InvariantEntry, type Registry } from '../kit/types.js';
import { conformanceRoot, entryDivergence, toPosix, walkFiles, workspacePackages, workspaceRelative } from '../kit/workspace.js';
import { claimKeys } from './claims.js';
import { assertEvaluationLoadsNoApplicationCode } from './evaluation.js';
import { assertReconciliationRefuses } from './reconciliation.js';
import { CEILING_BEARING_PROBE_CHECK_IS_EXERCISED, CEILING_BEARING_PROBE_HAS_AN_ASSERTION } from './readiness.js';
import { R28_ASSERTIONS } from './findings.js';
import { R3_ASSERTIONS } from './browser.js';
import { R47_I8 } from './scanning.js';
import { R87_I8 } from './audit-egress.js';
import { R108_I8 } from './report-binding.js';

const CONFORMANCE = '@olympus-ai/conformance';

/** I8: Every capability claim maps to an executable assertion. */
export const I8: InvariantEntry = {
  title: INVARIANTS.I8,
  assertions: [
    // R121: the entries of every unit file under units/, gathered without naming one.
    ...UNIT_ENTRIES.I8,
    // R28: each stack names the changed lines a finding's resolution reads.
    ...R28_ASSERTIONS.I8,
    // R3: the browser that ran is named in the evidence.
    ...R3_ASSERTIONS.I8,
    // R47: the Python audit and the empty-rules check, each against the pinned image.
    ...R47_I8,
    // R87: the image the pnpm audit runs holds the pnpm the install is pinned to.
    ...R87_I8,
    // R108: a report is bound to the job that handed it over and produced it, and a shard to its files.
    ...R108_I8,
    CEILING_BEARING_PROBE_HAS_AN_ASSERTION,
    CEILING_BEARING_PROBE_CHECK_IS_EXERCISED,
    runtime({
      id: 'I8.registry-complete',
      title: 'every invariant and capability claim is asserted, or pending with a named owner and reason; no record is malformed',
      run: async () => {
        const { REGISTRY } = await import('./index.js');
        const evaluation = evaluateRegistry(REGISTRY, { baseline: readPendingBaseline() });
        if (evaluation.problems.length > 0 || evaluation.counts.missing > 0) {
          throw new Error(`I8: the registry is incomplete\n${formatReport(evaluation)}`);
        }
      },
    }),
    runtime({
      id: 'I8.registry-evaluation-loads-no-application-code',
      title:
        'the registry is evaluated by a process that loads no code a change to an application package could write, in a CI job that runs nothing of the change before it, so no report is rewritten between its hand-over and its reading',
      run: () => {
        assertEvaluationLoadsNoApplicationCode();
      },
    }),
    runtime({
      id: 'I8.pending-count-never-exceeds-baseline',
      title: 'every entry has a committed pending baseline, none owes more than it allows, and one pending entry added without a baseline edit is refused',
      run: async () => {
        const { REGISTRY } = await import('./index.js');
        const baseline = readPendingBaseline();
        const real = evaluateRegistry(REGISTRY, { baseline });
        const violations = real.problems.filter((p) => p.includes(PENDING_BASELINE_FILE));
        if (violations.length > 0) throw new Error(`I8: the pending ratchet is violated\n  ${violations.join('\n  ')}`);
        // The ratchet must fire, not merely exist: raise I1 to one entry above
        // its baseline, keep the baseline, and require the refusal.
        const current = REGISTRY.invariants.I1;
        const allowed = baseline.invariants.I1 ?? 0;
        const extra = Array.from({ length: allowed + 1 - current.pending.length }, (_, i) =>
          pending({ id: `I1.ratchet-self-test-${String(i)}`, owner: 'S1', reason: 'must be refused by the ratchet' }),
        );
        const raised: Registry = {
          ...REGISTRY,
          invariants: { ...REGISTRY.invariants, I1: { ...current, pending: [...current.pending, ...extra] } },
        };
        const expected = `I1: pending count ${String(allowed + 1)} exceeds baseline ${String(allowed)}`;
        if (!evaluateRegistry(raised, { baseline }).problems.some((p) => p.startsWith(expected))) {
          throw new Error(`I8: the pending ratchet did not refuse a count one above its baseline (expected "${expected}")`);
        }
      },
    }),
    compileError({
      id: 'I8.registry-type-is-total',
      title: 'the registry type rejects a missing invariant, an invented one, an unknown owner, and a stray claim family at compile time',
      fixture: 'kit/registry-total-over-invariants.ts',
    }),
    keysEqual({
      id: 'I8.driver-capability-keys-registered',
      title:
        'the registry lists exactly the keys of DriverCapabilities as driver.* claims, in both directions, and the interface has a finite non-empty key set',
      name: 'generated/driver-capability-keys.ts',
      typeName: 'DriverCapabilities',
      declare: `import type { DriverCapabilities } from '@olympus-ai/core';`,
      keys: () => claimKeys('driver'),
    }),
    keysEqual({
      id: 'I8.sandbox-capability-keys-registered',
      title:
        'the registry lists exactly the keys of SandboxCapabilities as sandbox.* claims, in both directions, and the interface has a finite non-empty key set',
      name: 'generated/sandbox-capability-keys.ts',
      typeName: 'SandboxCapabilities',
      declare: `import type { SandboxCapabilities } from '@olympus-ai/sandbox';`,
      keys: () => claimKeys('sandbox'),
    }),
    runtime({
      id: 'I8.every-fixture-is-registered',
      title: 'every file under fixtures/ is read by a registered assertion; a fixture nothing runs is not evidence',
      run: async () => {
        const { REGISTRY } = await import('./index.js');
        const referenced = new Set<string>();
        for (const entry of [...Object.values(REGISTRY.invariants), ...Object.values(REGISTRY.claims)]) {
          for (const a of entry.assertions) if (a.kind === 'local' && a.fixture !== undefined) referenced.add(a.fixture);
        }
        const prefix = 'packages/conformance/';
        const onDisk = walkFiles(join(conformanceRoot(), 'fixtures')).map((f) => workspaceRelative(f).slice(prefix.length));
        if (onDisk.length === 0) throw new Error('I8: no fixtures found');
        const orphans = onDisk.filter((f) => !referenced.has(f));
        if (orphans.length > 0) {
          throw new Error(`I8: fixtures exist that no registered assertion reads\n  ${orphans.join('\n  ')}`);
        }
      },
    }),
    runtime({
      id: 'I8.fixture-paths-match-published-entries',
      title:
        'the conformance tsconfig maps every sibling package to its published entry, whose main and types name the same file, so fixtures assert against the real contracts',
      run: () => {
        const paths = conformancePathsMap();
        const packages = workspacePackages().filter((p) => p.name !== CONFORMANCE);
        if (packages.length === 0) throw new Error('I8: no sibling packages found');
        const problems: string[] = [];
        for (const pkg of packages) {
          const divergence = entryDivergence(pkg);
          if (divergence !== undefined) problems.push(divergence);
          const mapped = paths[pkg.name];
          const target = mapped?.length === 1 ? mapped[0] : undefined;
          if (target === undefined) {
            problems.push(`${pkg.name}: not mapped to exactly one target in packages/conformance/tsconfig.json`);
            continue;
          }
          if (pkg.entry === undefined) {
            problems.push(`${pkg.name}: package.json declares no types or main entry`);
            continue;
          }
          const expected = toPosix(resolve(pkg.dir, pkg.entry));
          const actual = toPosix(resolve(conformanceRoot(), target));
          if (expected !== actual) problems.push(`${pkg.name}: mapped to ${target} but its published entry is ${pkg.entry}`);
        }
        for (const key of Object.keys(paths)) {
          if (!packages.some((p) => p.name === key)) problems.push(`${key}: mapped but not a workspace package`);
        }
        if (problems.length > 0) throw new Error(`I8: fixture resolution does not follow the published entries\n  ${problems.join('\n  ')}`);
      },
    }),
    runtime({
      id: EXTERNAL_RECONCILIATION_ID,
      title:
        'an external assertion counts only when the owning package reported that exact test passing in that exact file, against the tree being evaluated; a missing report, a changed tree, an id nothing ran, a skipped test, and a failed test are five distinct refusals',
      run: async () => {
        await assertReconciliationRefuses();
      },
    }),
  ],
  pending: [],
};
