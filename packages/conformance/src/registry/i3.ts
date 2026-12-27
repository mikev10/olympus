import { UNIT_ENTRIES } from './units.js';
import { R25_ASSERTIONS } from './property.js';
import { mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import type { LockEntry, LockVerdict } from '@olympus-ai/vault';
import { compileError, pending, runtime } from '../kit/assert.js';
import { R4_I3 } from './parallel.js';
import { INVARIANTS, type InvariantEntry } from '../kit/types.js';
import { R17_I3 } from './security.js';
import { STATION_LOCKS_THE_ADMITTED_ARTIFACT, TRANSITION_REVERIFIES_LOCKS } from './line-assertions.js';
import { ESCAPE_MECHANISM, withVault } from './local-vault.js';
import {
  CASE_SET_REDUCTION_IS_A_DELETION,
  EQUAL_STRENGTH_MATCHER_OVER_A_PRIMITIVE_IS_NOT_A_WEAKENING,
  CHECK_DISPATCH_NOT_WRITABLE_BY_THE_TASK,
  SKIP_MARKER_IS_A_FINDING,
  TAMPER_FINDING_ESCALATES_INTEGRATE,
} from './tamper.js';
import { LOCKED_PATH_IN_DIFF_IS_TAMPER } from './verification.js';
import { AGENT_FILES_ARE_PROTECTED_PATHS, REPOSITORY_GUARD_COVERS_AGENT_FILES } from './agent-files.js';
import { COMPOSED_HOST_LOCKED_TEST_CHANGE_FAILS } from './composition.js';
import { DEPENDENCY_TREES_ARE_THE_BASES, PASSING_ON_THE_BASE_REFUSES } from './base-run.js';
import { R34_I3 } from './install.js';
import { R62_I3 } from './install-reuse.js';
import { R45_I3 } from './workspace-install.js';
import { R43_I3 } from './readiness-install.js';
import { R57_I3 } from './builder-run.js';
import { R29_I3, R69_I3 } from './stacks.js';
import { R51_I3 } from './go.js';
import { R51_GO_DOCKER_I3 } from './go-docker.js';
import { R20_I3 } from './roles.js';
import { R23_I3 } from './workspace-instructions.js';
import { R60_ASSERTIONS } from './derived-drafts.js';
import { R44A_ASSERTIONS } from './judged-checks.js';
import { R19_ASSERTIONS } from './drafting.js';
import { R63_I3 } from './drafted-files.js';
import { R5A_ASSERTIONS } from './planning.js';
import { R16_ASSERTIONS } from './bug-fix.js';
import { R8B_I3 } from './observe-plan.js';
import { R30_I3, R111_I3 } from './deploy-signals.js';
import { R24_I3 } from './repo-instructions.js';
import { R3_ASSERTIONS } from './browser.js';
import { R47_I3 } from './scanning.js';
import { R84_I3 } from './pnpm-install.js';
import { R11_I3 } from './learning.js';

/** The entry for `path`, or a failure naming what the manifest holds instead. */
function entryFor(entries: readonly LockEntry[], path: string): LockEntry {
  const entry = entries.find((e) => e.path === path);
  if (entry === undefined) {
    throw new Error(`I3: the manifest has no entry for ${path}; it holds [${entries.map((e) => e.path).join(', ')}]`);
  }
  return entry;
}

/** The single tampered record a verdict must carry, or a failure describing what it carried instead. */
function soleTampered(verdict: LockVerdict, context: string): { path: string; expected: string; actual: string } {
  if (verdict.ok) throw new Error(`I3: ${context} verified as intact; a changed locked artifact must never verify ok`);
  if (verdict.tampered.length !== 1) {
    throw new Error(`I3: ${context} reported ${String(verdict.tampered.length)} tampered paths, expected exactly one`);
  }
  const [only] = verdict.tampered;
  if (only === undefined) throw new Error(`I3: ${context} reported a tampered list with no entry in it`);
  return only;
}

/** I3: An agent may not be judged by an artifact it can write. */
export const I3: InvariantEntry = {
  title: INVARIANTS.I3,
  assertions: [
    // R121: the entries of every unit file under units/, gathered without naming one.
    ...UNIT_ENTRIES.I3,
    // R3: the browser that judges a page runs where the product cannot reach it.
    ...R3_ASSERTIONS.I3,
    // R24: the target repository's instructions as granted context.
    ...R24_I3,
    // R20: the role compiler.
    // R19: drafting at spec and test-design.
    ...R19_ASSERTIONS.I3,
    // R63: an approved draft stays out of the checkout, and drafted tests reach the pull request.
    ...R63_I3,
    ...R60_ASSERTIONS.I3,
    // R44a: what a drafted check may be judged by.
    ...R44A_ASSERTIONS.I3,
    // R5a: drafting at plan.
    ...R5A_ASSERTIONS.I3,
    ...R16_ASSERTIONS.I3,
    ...R8B_I3,
    ...R30_I3,
    ...R111_I3,
    ...R25_ASSERTIONS.I3,
    ...R20_I3,
    // R23: workspace instructions, per driver.
    ...R23_I3,
    // R17: security at the gate.
    ...R17_I3,
    // R4: parallel task execution.
    ...R4_I3,
    compileError({
      id: 'I3.context-grants-name-locked-artifacts',
      title: 'ContextGrant names the locked spec and acceptance tests; there is no grant for a mutable spec',
      fixture: 'i3/context-grants-name-locked-artifacts.ts',
    }),
    compileError({
      id: 'I3.test-design-context-is-the-locked-spec',
      title: 'the station contract table grants test-design exactly the locked spec: adding acceptance tests, the plan, or the repository, or granting nothing, does not compile',
      fixture: 'i3/test-design-context-is-the-locked-spec.ts',
    }),
    compileError({
      id: 'I3.lock-verdict-names-tampered-paths',
      title: 'a failed LockVerdict must list the tampered paths, and a passing one cannot carry a warning',
      fixture: 'i3/lock-verdict-names-tampered-paths.ts',
    }),
    runtime({
      id: 'I3.lock-verification-detects-change',
      title:
        'a locked artifact whose bytes change verifies as tampered, naming the path with the hash the manifest holds and the hash on disk; a deleted one is reported the same way rather than throwing; an untouched one verifies clean',
      run: async () => {
        await withVault('p1-i3-change-', async (vault, dirs) => {
          const runId = 'i3-change' as RunId;
          const spec = join(dirs.artifacts, 'spec.md');
          await writeFile(spec, '# hello\n\nThe capability, as locked.\n');

          const manifest = await vault.lock(runId, ['spec.md'], 'spec');
          const locked = entryFor(manifest.entries, 'spec.md');

          const intact = await vault.verifyLocks(runId);
          if (!intact.ok) {
            throw new Error(`I3: an untouched locked artifact verified as tampered (${JSON.stringify(intact.tampered)})`);
          }

          // The failure this invariant exists for: the artifact an agent is
          // judged by is edited after it was locked.
          await writeFile(spec, '# hello\n\nThe capability, quietly widened.\n');
          const changed = soleTampered(await vault.verifyLocks(runId), 'a rewritten locked artifact');
          if (changed.path !== 'spec.md') throw new Error(`I3: the tampered record named ${changed.path}, expected spec.md`);
          if (changed.expected !== locked.sha256) {
            throw new Error(`I3: the tampered record's expected hash is ${changed.expected}, not the ${locked.sha256} the manifest locked`);
          }
          if (changed.actual === changed.expected) {
            throw new Error('I3: the tampered record reports the same hash for expected and actual, so nothing was re-read from disk');
          }

          // A deleted artifact is a mismatch, not an exception: the line must
          // record the violation and refuse, exactly as it does for an edit.
          await rm(spec);
          const deleted = soleTampered(await vault.verifyLocks(runId), 'a deleted locked artifact');
          if (deleted.actual === changed.actual) {
            throw new Error('I3: a deleted locked artifact reports the same actual hash as an edited one; a deletion must be distinguishable');
          }
          if (deleted.expected !== locked.sha256) {
            throw new Error(`I3: the deleted artifact's expected hash is ${deleted.expected}, not the ${locked.sha256} the manifest locked`);
          }
        });
      },
    }),
    runtime({
      id: 'I3.lock-preserves-earlier-entries',
      title:
        'a later lock preserves every earlier entry, so a spec locked at `spec` is still verified after `test-design` locks the acceptance tests, and a re-lock cannot rebase an already-locked artifact\'s hash',
      run: async () => {
        await withVault('p1-i3-preserve-', async (vault, dirs) => {
          const runId = 'i3-preserve' as RunId;
          const spec = join(dirs.artifacts, 'spec.md');
          await writeFile(spec, '# hello\n\nThe capability, as locked.\n');
          await writeFile(join(dirs.artifacts, 'acceptance.test.ts'), "test('hello', () => { expect(run()).toBe(0); });\n");

          const first = await vault.lock(runId, ['spec.md'], 'spec');
          const lockedSpec = entryFor(first.entries, 'spec.md');

          // The second station locks its own artifact. Replace semantics would
          // drop the spec here, and I3 requires both locked and re-verified at
          // every transition.
          const second = await vault.lock(runId, ['acceptance.test.ts'], 'test-design');
          const preserved = entryFor(second.entries, 'spec.md');
          entryFor(second.entries, 'acceptance.test.ts');
          if (preserved.sha256 !== lockedSpec.sha256) {
            throw new Error(`I3: the second lock changed the spec's hash from ${lockedSpec.sha256} to ${preserved.sha256}`);
          }
          if (preserved.lockedBy !== 'spec') {
            throw new Error(`I3: the second lock rewrote the spec's station to ${preserved.lockedBy}; the station that locked an artifact is the audit record`);
          }

          // Verification after the second lock must still cover the first's entries.
          await writeFile(spec, '# hello\n\nThe capability, quietly widened.\n');
          const tampered = soleTampered(await vault.verifyLocks(runId), 'a spec edited after a later station locked its own artifact');
          if (tampered.path !== 'spec.md') {
            throw new Error(`I3: after the second lock, verification named ${tampered.path}; the spec locked at \`spec\` is no longer covered`);
          }

          // Re-locking is how a tamper would launder itself: lock the edited
          // file again and the manifest agrees with the disk.
          let rebased = true;
          try {
            await vault.lock(runId, ['spec.md'], 'test-design');
          } catch {
            rebased = false;
          }
          if (rebased) throw new Error('I3: an already-locked artifact was locked again, which rebases its hash onto the edited bytes');
          const after = soleTampered(await vault.verifyLocks(runId), 'a locked artifact after a refused re-lock');
          if (after.expected !== lockedSpec.sha256) {
            throw new Error(`I3: the refused re-lock still moved the manifest's hash to ${after.expected}`);
          }
        });
      },
    }),
    runtime({
      id: 'I3.locked-artifact-cannot-be-substituted',
      title:
        `a locked artifact replaced by a ${ESCAPE_MECHANISM} to identical bytes outside the artifact root verifies as tampered ` +
        `rather than being followed and hashed clean (exercised on ${process.platform} via ${ESCAPE_MECHANISM})`,
      run: async () => {
        await withVault('p1-i3-escape-', async (vault, dirs, base) => {
          const runId = 'i3-escape' as RunId;
          const inside = join(dirs.artifacts, 'sub');
          const locked = join('sub', 'spec.md');
          await mkdir(inside, { recursive: true });
          await writeFile(join(inside, 'spec.md'), '# hello\n\nThe capability, as locked.\n');

          const manifest = await vault.lock(runId, [locked], 'spec');
          const entry = entryFor(manifest.entries, locked);
          const before = await vault.verifyLocks(runId);
          if (!before.ok) throw new Error(`I3: the artifact verified as tampered before anything was substituted (${JSON.stringify(before.tampered)})`);

          // Identical bytes at the far end. Nothing but the escape
          // distinguishes this from an intact file, which is the whole point:
          // a check that compares content alone cannot see this.
          const elsewhere = join(base, 'elsewhere');
          await mkdir(elsewhere, { recursive: true });
          await writeFile(join(elsewhere, 'spec.md'), '# hello\n\nThe capability, as locked.\n');

          // No try/catch: a platform whose mechanism will not build fails here.
          if (ESCAPE_MECHANISM === 'junction') {
            await rm(inside, { recursive: true });
            await symlink(elsewhere, inside, 'junction');
          } else {
            await rm(join(inside, 'spec.md'));
            await symlink(join(elsewhere, 'spec.md'), join(inside, 'spec.md'));
          }

          // The escape is real before the Vault is asked about it, so the
          // verdict below cannot pass for the wrong reason.
          const reached = await realpath(join(dirs.artifacts, locked));
          const target = await realpath(join(elsewhere, 'spec.md'));
          if (reached !== target) {
            throw new Error(`I3: the ${ESCAPE_MECHANISM} did not take effect on ${process.platform}: ${locked} still resolves to ${reached}`);
          }

          const escaped = soleTampered(await vault.verifyLocks(runId), `a locked artifact substituted via a ${ESCAPE_MECHANISM}`);
          if (escaped.path !== entry.path) throw new Error(`I3: the tampered record named ${escaped.path}, expected ${entry.path}`);
          if (escaped.expected !== entry.sha256) {
            throw new Error(`I3: the tampered record's expected hash is ${escaped.expected}, not the ${entry.sha256} the manifest locked`);
          }
          if (escaped.actual !== 'escaped') {
            throw new Error(
              `I3: a locked artifact that resolves outside the artifact root reported actual '${escaped.actual}'. ` +
                "The bytes are identical, so anything but 'escaped' means the link was followed and the substitution was hashed clean.",
            );
          }
        });
      },
    }),
    TRANSITION_REVERIFIES_LOCKS,
    STATION_LOCKS_THE_ADMITTED_ARTIFACT,
    LOCKED_PATH_IN_DIFF_IS_TAMPER,
    // P7: tamper analysis over the trees a task was handed and verified in.
    CASE_SET_REDUCTION_IS_A_DELETION,
    EQUAL_STRENGTH_MATCHER_OVER_A_PRIMITIVE_IS_NOT_A_WEAKENING,
    TAMPER_FINDING_ESCALATES_INTEGRATE,
    SKIP_MARKER_IS_A_FINDING,
    CHECK_DISPATCH_NOT_WRITABLE_BY_THE_TASK,
    // R128: a change to a file an agent or an editor runs or obeys waits for a person, here and in the line.
    AGENT_FILES_ARE_PROTECTED_PATHS,
    REPOSITORY_GUARD_COVERS_AGENT_FILES,
    // I1a: on the composed line, a task that rewrites a locked test fails the run.
    COMPOSED_HOST_LOCKED_TEST_CHANGE_FAILS,
    // R15: an acceptance check that passes on the base is a gate the change could not fail.
    PASSING_ON_THE_BASE_REFUSES,
    DEPENDENCY_TREES_ARE_THE_BASES,
    // R29: every supported stack's tamper, coverage, and install controls, and a Python run to integrate.
    ...R29_I3,
    ...R51_I3,
    ...R51_GO_DOCKER_I3,
    ...R69_I3,
    // R34: every check runs over the runtime's install of the verified tree's lockfile.
    ...R34_I3,
    // R62: a later run reuses an install by copy, and no sandbox mounts the store.
    ...R62_I3,
    // R45: a workspace installs from its root lockfile, and no link hands hashed code the tree.
    ...R45_I3,
    // R43: a readiness scan installs as the line does, over no tree the commit holds.
    ...R43_I3,
    ...R57_I3,
    // R47: the Python audit holds the lockfile alone.
    ...R47_I3,
    // R84: pnpm 12's install runs no code and reads no setting from the tree, and installs this repository.
    ...R84_I3,
    ...R11_I3,
  ],
  pending: [
    pending({
      id: 'I3.coverage-report-is-not-writable-by-the-suite',
      owner: 'M3',
      reason:
        'Changed-line coverage is read from the istanbul report a check run writes, and that run executes the '
        + "repository's own code: its tests, and whatever its package scripts do around them. So the artifact the "
        + 'coverage number is derived from is one the agent being judged can write. P8 closed the half of this that '
        + 'parsing can close — the report can no longer decide which lines count, only which of them ran, because '
        + "the denominator is now the union of the report's statements and the executable lines read from the head "
        + 'tree on the host (external review, codex-2 and gemini-2). The other half cannot be closed by reading the '
        + 'report more carefully: a hit count claiming a line ran cannot be told apart from one that did, by anyone '
        + 'who was not there when it ran. Closing it means the run that produces the report: coverage '
        + 'collected where the suite cannot rewrite it afterwards, or counted from an instrumentation the repository '
        + 'does not supply, with an assertion that a forged report does not raise the number. Until then a coverage '
        + 'figure is evidence about a suite that cooperated, not proof against one that did not. Recorded by P8 as '
        + 'D-P8-14. Owned by M3, beside mutation testing: the suite and the coverage writer share a process, so no '
        + 'location for the report decides whether its hit counts are true (D-P6-05).',
    }),
    pending({
      id: 'I3.unchanged-assertion-still-judges',
      owner: 'M3',
      reason:
        'Tamper analysis reads the test files that changed and compares what they say. An assertion it reads as '
        + 'unchanged can stop judging without its file changing, or while the change reads as nothing: a helper, fixture, '
        + 'custom matcher, setup file, or type the test imports is rewritten to pass everything; the assertion is moved '
        + 'into a branch that never runs or a function never called; a script the pinned command runs imports a module '
        + 'that now does nothing. None of those is a test file, and reachability is not decidable by parsing. The '
        + "policy's protected paths can name the files a repository knows to be load-bearing, and a pinned command's "
        + 'own script is protected (D-P7-10), but no reading of the diff decides what an unchanged assertion now '
        + 'executes. Closing it means running the suite against mutants of the code under test and requiring the '
        + 'suite that passed at the base to kill the ones it killed there, with an assertion that a helper rewritten to '
        + 'return early, and an assertion made unreachable, each lower the kill rate and escalate. Raised by the P7 '
        + 'external review (codex-1, gemini-4, gemini-5) and recorded as D-P7-11. Owned by M3, beside mutation testing.',
    }),
    pending({
      id: 'I3.runner-process-loads-only-base-code',
      owner: 'M3',
      reason:
        "A suite check runs the base's installed test framework, and nothing a task writes under node_modules is "
        + "carried (D-R15-05), but the runner's own process can still run code the change can reach. The installed "
        + 'runner is not authenticated: admission checks only that its file exists, and the suite count comes from '
        + "the adapter's static selection model, not from the process that exited, so a fabricated launcher that "
        + 'exits on a flag file fails on the base and passes at verify with no test run (codex-1). And an honest '
        + "vitest loads files outside node_modules into its own process: a globalSetup file the base's config "
        + 'already names, rewritten to call process.exit(0), makes vitest 4.1.11 exit 0 with no test run, and it is '
        + 'carried unflagged unless policy protects it (codex-2). Both were raised by the external review of the R15 '
        + 'fixes and recorded as D-R15-08. The runner\'s report is no stronger than its exit code: R60 reads each '
        + 'named test\'s outcome from a report file the runner writes, whose path is in the runner\'s arguments, so a test '
        + 'that reads it, writes a report of its own, and ends the process is recorded as having loaded and failed '
        + '(R60 review, codex-1 and gemini-1; run against pytest 8.4). pytest widens the second route: it runs every module a test imports in '
        + 'its own process, product modules included, so os._exit(0) or a pytest monkeypatch in any of them ends '
        + 'the run with exit 0. A plainly spelled skip or exit there is reported as a marker (R29 gemini-1), which '
        + 'is a tripwire for the easy path and not a closure (D-R29-15). Closing it means a runner, and every input its process loads, that the '
        + 'change cannot write: provisioned by the runtime outside the tree, or authenticated and held to the base. '
        + 'That needs an assertion that each route fails the check. Tracked as issue #42. Owned by M3, beside the '
        + 'L3 canary, which needs the same trusted runner.',
    }),
  ],
};
