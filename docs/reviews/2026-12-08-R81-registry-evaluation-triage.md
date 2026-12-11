# Triage: external reviews of R81, 2026-12-08

Reviews: `2026-12-08-R81-registry-evaluation-review-codex.md` (gpt-6-astra,
family codex, outcome `counted`) and
`2026-12-08-R81-registry-evaluation-review-gemini.md` (gemini-4-neon-medium,
family gemini, outcome `counted`), both against
`2026-12-08-R81-registry-evaluation-review-bundle.txt` (SHA-256
`688ffc97867e9be0b86ea005ffeeb32b887694b11dcf7b3f56c3dfcacbf701c3`, base
`a776f30` = `reviewed/R97`, head `9ae72ac`). Each reply's SHA-256 matched
its manifest's `replySha256` before its header was added. Both families
counted on their first run; nothing was rerun.

**Counts.** Codex: 6 findings; 4 hold, 2 hold in part, 0 do not hold.
Gemini: 8 findings (finding 4 has three parts, triaged as 4a to 4c, and
finding 6 two, 6a and 6b); 9 hold, 2 hold in part, 0 do not hold. Raised
by both families: 5 mechanisms (codex-1/gemini-1, codex-2/gemini-3,
codex-3/gemini-4a, codex-4/gemini-5, codex-5/gemini-6a).

Every finding was checked against the cited code by a subagent with fresh
context, given the finding's text and the files, and then by tests: each fix
below has a test shown failing against the code before the fix.

| # | Finding | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| T1 | The lockfile is not a protected path, so a change can point the evaluator's own dependencies (vitest, typescript, or a transitive one) at other bytes, and the frozen install installs them | codex-1, gemini-1 | holds | fixed: `pnpm-lock.yaml` protected (ae351c8) |
| T2 | Application code still runs in the jobs that produce reports, so a producer can rewrite its own report; the entry's title claims more | codex-2, gemini-3 | holds in part | title narrowed (5c057cb); producer integrity is a known limit, #413 filed (D-R81-09) |
| T3 | An `import()` inside a function called at load, or an immediately invoked one, loads a module outside the package past the check; a relative path needs no alias | codex-3, gemini-4a | holds | fixed: every literal `import()` is followed wherever it stands (5c057cb) |
| T4 | `createRequire` from `node:module` is not detected | gemini-4b | holds | fixed: importing `node:module` is refused (5c057cb) |
| T5 | `export {} from 'x'` is read as type-only | gemini-4c | holds | fixed (5c057cb) |
| T6 | The configuration check is a denylist that misses `reporters`, `runner`, `projects` and others; computed keys, getters, spreads and non-literal `include` entries pass | codex-4, gemini-5 | holds | fixed: the configuration is read as an allow-list (5c057cb) |
| T7 | The workflow check reads only `run`, `uses` and `cache`: `env` (`NODE_OPTIONS`), `shell`, `run_install`, `continue-on-error` or `if: false` on the evaluation, and a download into any path pass | codex-5, gemini-6a | holds | fixed: the job is read as an allow-list, and a workflow-level `env` or `defaults` is refused (5c057cb) |
| T8 | A comment on the job's key line, or on the next job's, breaks the job reader | gemini-6b | holds in part (it failed closed) | fixed (5c057cb) |
| T9 | `environment: 'node'` is refused though harmless, and an `include` glob is misread as a path | codex-6 | holds in part | the glob is refused with its reason (5c057cb); `environment` stays refused by design |
| T10 | A shard job could upload a directory of forged reports in its report's place, and the merged download lets it replace another shard's report | gemini-2 | holds | fixed: each shard's artifact downloads into its own directory and may hold only its own report (1194352, 5c057cb) |
| T11 | The merge uploads warn rather than fail when there is no report to keep | gemini-7 | holds | fixed: `if-no-files-found: error` (5c057cb), held by the tooling test (6547a66) |
| T12 | An extensionless import of a directory resolves to the directory and throws `EISDIR` | gemini-8 | holds (it failed closed) | fixed: a candidate must be a file (5c057cb) |

## T1 — the lockfile (codex-1, gemini-1)

**Checked:** `.github/protected-paths.txt` had no pattern for
`pnpm-lock.yaml`; `pnpm-workspace.yaml` holds only `packages:` and there is
no `.npmrc`. pnpm's frozen install checks the importers' specifiers against
the manifests and installs the resolutions the lockfile records; it does not
re-resolve. Not reproduced here (it needs a published or hosted tarball), so
the verdict rests on that documented behaviour, and on the agreement that
nothing in the repository constrains a resolution.

**Options weighed:** (a) protect the lockfile; (b) install the evaluator from
the base branch's lockfile; (c) a pre-install check that refuses a tarball
resolution. (b) fails every pull request that legitimately changes the
conformance package's dependencies, which are behind the gate label already.
(c) still accepts any published package the lockfile names, and a
transitive dependency's name and version are the lockfile's word alone. (a)
puts every resolution change behind the maintainer's declared intent, and
costs almost nothing: a dependency change already edits a manifest, which is
protected. Chosen: (a). It covers every job, not only the evaluator's.

**Changed:** `^pnpm-lock\.yaml$` in `.github/protected-paths.txt`;
CONTRIBUTING.md lists it with the other protected configuration.

## T2 — producer integrity (codex-2, gemini-3)

**Checked:** holds. `sweep-setup.ts` is `globalSetup` in the entries and
default configurations and is not protected; the shard jobs,
`registry entries (after-reports)` and the suite jobs run application code
in the process and on the runner that write their reports. **Does not
hold:** that the registry job itself runs any of it, which this unit set out
to end. The entry's title said "no report is rewritten between its run and
its reading", which is more than the check proves.

**Changed:** the title now says "between its hand-over and its reading".
Protecting `sweep-setup.ts` (gemini's suggestion) was not taken: the code a
shard tests runs in the same process and can do the same thing, so it would
narrow nothing that matters. What would close it is evidence produced by a
runner the change cannot reach; that is outside this unit's out-of-scope
line ("what the registry asserts") and no open unit owns it for CI (R50 is
the product's runner). Recorded in D-R81-09 and filed as #413.

## T3 — `import()` inside a function (codex-3, gemini-4a)

**Checked:** `runsAtLoad` skipped any `import()` with a function ancestor, so
both constructions passed. **Shown:** the fixtures
`const initialize = async () => import('../../../sandbox/test/hook.ts'); await initialize();`
and an immediately invoked async arrow passed before the fix.

**Changed:** every literal `import()` is followed wherever it stands: a
relative one into the closure, where a file outside the package is refused;
an absolute one is refused. A workspace package by name is still allowed
inside a function, because under a configuration with no alias it fails to
resolve if it runs. A non-literal `import()` inside a function cannot be
followed by a static check. None is in the package's source today (the two
that read like one, `base-run.ts:59` and `local-vault.ts:92`, are text
written to a file for a child process an assertion starts); the limit is
recorded in D-R81-09.

## T4, T5, T12 — `createRequire`, `export {}`, a directory import

All three checked and shown with a fixture before the fix. `node:module` and
`module` are refused as imports; an export clause with no elements runs its
module and is now a load; a resolution candidate must be a regular file, so
`./lib` reaches `lib/index.ts`.

## T6 — the configuration (codex-4, gemini-5)

**Checked:** a denylist, missing `reporters`, `runner`, `projects`,
`snapshotSerializers`, `coverage`, `root` and `dir`; computed keys and
getters had no name and passed; `include` entries that were not string
literals were dropped. **Shown:** a reporter, a runner, `['setupFiles']`, a
getter and a non-literal `include` entry all passed before the fix.

**Changed:** an allow-list. The file may import `defineConfig` from
`vitest/config` and export `defineConfig` called on one object literal
holding `test`, which may hold `include` (file names, no pattern, no `..`)
and two numeric timeouts. Anything else is a problem, `mergeConfig` and any
other statement included. Chosen over adding keys to the denylist, which a
later vitest option would outgrow.

## T7, T8 — the registry job (codex-5, gemini-6a, gemini-6b)

**Checked:** `workflowProblems` read only `run`, `uses` and cache lines; codex
notes rightly that the workflow is a protected path, so this is drift
detection, not an unprotected attack. **Shown:** `env: NODE_OPTIONS`,
`shell`, `run_install`, `continue-on-error` and `if: false` on the
evaluation, a workflow-level `env`, and a download into
`packages/conformance/src` all passed before the fix; a comment on a job key
made the reader refuse a valid job.

**Changed:** the job is read line by line as an allow-list of keys at each
level: the job's own (`name`, `if: ${{ !cancelled() }}`, `needs`, `runs-on`,
`timeout-minutes`, `steps`), each step's, and each action's inputs (none for
the checkout and pnpm's setup, `node-version` for Node's, `pattern`, `path`
and `merge-multiple` for a download). `continue-on-error` is allowed only on a
download; a download must land in a report directory; a block scalar is a
script and refused; the evaluation must be the last step and run once. A
workflow-level `env` or `defaults` is refused. Comments are stripped before
keys are read. Exact command strings stay exact: a change to the install or
the evaluation command is meant to be a change to this check.

## T9 — harmless settings (codex-6)

**Holds in part.** A glob in `include` was joined as a path and failed with a
missing-file message; it is now refused with the reason (name each file).
`environment: 'node'` stays refused: the allow-list is the point of T6, and a
setting the evaluation does not need is one fewer to reason about. Reverse by
adding the key to `CONFIG_TEST_KEYS` with its allowed values.

## T10 — one shard's artifact in place of another's (gemini-2)

**Checked:** holds. `upload-artifact` uploads a directory's contents when
its path is a directory, the registry job downloaded every
`registry-shard-*` artifact with `merge-multiple: true` into one directory,
and `readShardReports` took a shard's name from the file name. A file beside
a genuine one would be refused as carried twice; an overwrite would not.
The upload behaviour was not exercised here; the fix does not depend on it.

**Changed:** the download no longer merges, so each artifact lands in
`registry-shard-<name>/`; `readShardReports` reads such a directory only
when it holds exactly `<name>.json`, a regular file, and throws otherwise.
The evaluation check refuses `merge-multiple: true` on that download.
**Shown:** the new test in `test/kit/shard-report.test.ts` throws against the
old reader at its first read, which refused any directory.

## T11 — the merge upload with nothing to keep (gemini-7)

Holds as a cost, not a forgery: a missing report kept nothing and the merge
paid again. `if-no-files-found: error` on the three steps, and
`scripts/test/ci-merge-report.test.ts` requires it (it fails without).

## Acceptance after the fixes

`node scripts/local-check.ts preflight` on the I8 entries the fixes touch:
nothing failed (334 entries chosen, the sandbox package's tests included).
`node scripts/local-check.ts full` on `6547a66`: everything passed but two
things. In `@olympus-ai/api`, `cost-bound.test.ts` timed out under load from
parallel lanes, the same timeout this host shows on the base branch; run
alone, it passes, 4 of 4. In the conformance registry, 29 entries could not
run here because they need CI's paid suites, plus 3 aggregate tests that fail
only because of those entries. They are left to the paid run at the merge
gate.
