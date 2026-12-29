# Triage of the external reviews of R50, 2026-12-28

Both reviews counted, and this triages both: `2026-12-28-R50-runner-review-codex.md` (gpt-6-sol) and `2026-12-28-R50-runner-review-gemini.md` (gemini-4-neon). Both reviewed the same bundle, `2026-12-28-R50-runner-review-bundle.txt`, SHA-256 `79569bb7a974403a64a40506051efc3b7d9703bec0b4559b0ca2ff6ff4bf7506`, base `reviewed/R134`, head `4a6b96bc`.

Every finding was checked against the code before any change. A subagent given only the findings and the files checked seven of the mechanisms and ran five of them against the built adapters. Its answers are recorded under each finding. Where code could be run, it was run.

## Counts

- **codex:** 5 findings. 4 hold, 1 holds in part, 0 do not hold.
- **gemini:** 9 findings. 6 hold, 2 hold in part, 1 does not hold.
- **Raised by both families:** 4 defects. The pnpm alias (codex-3, gemini-1), the import guard (codex-2, gemini-4), the paid-run hold (codex-4, gemini-5), and registry entries narrower than their titles (codex-5, gemini-7). The forged report of codex-1 is also gemini's answer to prompt item 7, though gemini did not number it.
- **Reruns:** none. Both families counted on their first run. Gemini's three flex requests were refused with HTTP 503, and the runner went on to the standard tier within the same run.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A valid passing report written by the change's own code passes verify | codex (gemini, item 7) | holds | known limit, owned by #216 |
| codex-2 | `createRequire` and other aliased loaders get past the config import guard | both (gemini-4) | holds | fixed, FIX2 |
| codex-3 | A reporter named by a pnpm alias is not held | both (gemini-1) | holds | fixed, FIX1 |
| codex-4 | `scripts/paid-run.ts` lets any session release or rerun another's hold | both (gemini-5) | holds | owned by #540 |
| codex-5 | Registry entries are narrower than their titles | both (gemini-7) | holds in part | cases added in FIX1, FIX2, FIX5; the rest recorded |
| gemini-1 | A pnpm importer can bind `vitest` to another package | both (codex-3) | holds | fixed, FIX1 |
| gemini-2 | pytest's `pytest11` plugins and `.pth` files from an added package run in pytest's process | gemini | holds | known limit, owned by #216 |
| gemini-3 | An own-process file named without its extension, or as a directory, is not protected | gemini | holds | fixed, FIX3 |
| gemini-4 | Packages a config imports are not held; the import guard misses `file:`, `#`, `.`, `..` and `createRequire` | both (codex-2) | holds | fixed, FIX2 |
| gemini-5 | Races in `paid-run.ts` release, rerun and `readHold` | both (codex-4) | holds | owned by #540 |
| gemini-6 | `analyzeTamper` throws at verify on a config it cannot read when no suite check runs, or over an earlier task's tree | gemini | holds | fixed, FIX4 |
| gemini-7 | No configured-package case; no exit-0 failed-report or property case; prose matching | both (codex-5) | holds in part | 7.1 and 7.2 added in FIX1, FIX2, FIX5; 7.3 rejected |
| gemini-8 | A unit check on the base is not held to its report | gemini | does not hold | rejected |
| gemini-9 | The pnpm alias regex drops edges to packages whose name starts with a digit | gemini | holds in part | fixed, FIX1 |

## codex-1: a forged passing report

**Checked.** `packages/api/src/gate.ts` `reportedPassing` reads the report the runner wrote. The report path is in the runner's argument vector. Product code and test code run in the processes the framework starts. So code the change wrote can write a well-formed passing report and exit 0.

**Verdict: holds.** This is the limit R50 names. `suite-verdict` is a control that is always missing, so no run is admitted at L3 on a test verdict. The pending entry `I3.verdict-is-written-where-the-change-runs` (owner M3, #216) counts it. R50's out-of-scope list puts an out-of-process verdict in #216. Nothing changes here.

## codex-2 and gemini-4: the config import guard and packages a config imports

**Checked.** In `packages/adapters/src/discovery.ts`, `assertImportsNoRepositoryCode` refused only specifiers matching `^(?:\.\.?[\\/]|[\\/]|[A-Za-z]:[\\/])`. It looked only at calls to `import()` and to an identifier named `require`. The subagent ran each form through `vitestDiscovery` and `vitestOwnProcess`, and both accepted all five: `import 'file:///…'`, `import '#setup'`, `import '.'`, `import '..'`, and `createRequire(import.meta.url)` assigned to `load`. `vitestOwnProcess` read settings values only, so `import tsconfigPaths from 'vite-tsconfig-paths'` gave packages `[]`, and `frameworkUnheld` used only `[framework, ...loaded]` as roots.

**Verdict: holds, both parts.** The consequence is as stated. Repository code runs in the framework's own process without being refused or protected, and a plugin package the config imports can be repinned without being held.

**Fix (FIX2).** Of the two options, an allowlist was chosen over extending the deny pattern. A deny pattern has already missed four spellings. The guard now accepts only a package's bare name or one of Node's own modules. A subpath that climbs with `.` or `..` is refused too, because `pkg/../../tools/x` resolves into the tree. A loader under another name is refused with `unresolvable-config`. That covers `require` used other than as a direct call, and the identifiers `createRequire`, `getBuiltinModule`, `eval`, `Function` and `dlopen`. So is an import of a Node module that loads or runs code by a name given at run time: `module`, `vm`, `worker_threads`, `child_process` and `cluster`. Each bare package the config imports is returned and added to the own-process packages, for vitest and for a jest config module. Jest's preset package was added too. It is the same class (jest's own process loads the preset), though neither reviewer named it.

A deny list of loader names cannot be complete. What it cannot catch is the limit #216 closes, with a verdict the change's code cannot reach. That is recorded in `docs/decisions/R50.md`.

## codex-3, gemini-1 and gemini-9: pnpm aliases

**Checked.** In `packages/adapters/src/install.ts`, `pnpmProject` read importer entries only for `file:` and `link:`. `frameworkSet` in `lock-edges.ts` picked roots by `packageName(key)`. The subagent checked pnpm 12.3.4 with `pnpm install --lockfile-only`. It records an alias as `specifier: npm:is-number@7.0.0, version: is-number@7.0.0`. Given a head lockfile that binds `vitest` to `evil-runner@1.0.0` and keeps `vitest@4.1.11` under another name, `frameworkPackagesDiffer` returned null. For gemini-9: a plain `7zip-bin: 5.2.0` resolves correctly. Only an alias to a package whose name starts with a digit was dropped.

**Verdict: gemini-1 and codex-3 hold. gemini-9 holds in part:** only aliased edges are affected.

**Fix (FIX1).** Each importer's registry dependency is now an entry `<importer> > <name>`. Its edge goes to the package the name installs, and it carries that package's hash. `packageName` reads the name after ` > `, so the framework's name and a configured reporter's are roots wherever an importer binds them. A resolved value is an alias when it holds `@` once its peer suffix is removed, since a version never does. A difference names a package entry before a binding, so the reason stays specific. Four api tests that list every entry of a pnpm lockfile now list the binding entries too. That is the same reading, now complete, and no assertion was relaxed.

## codex-4 and gemini-5: `scripts/paid-run.ts`

**Checked.** I read lines 75 to 180. `release` compares only the PR number, and `reserve --kind rerun` skips `take()` when the hold names the same PR. `readHold` calls `existsSync` and then `readFileSync`, which is a window for ENOENT.

**Verdict: holds.** The script came into this range from #537, the paid-run hold. It is tooling outside R50's scope. Issue #540 already tracks the ownership and race findings, raised by the reviews of R118 and R137. gemini-5.3 (the `readHold` ENOENT race) and rerun being allowed under a merge hold were added to #540 as a comment.

## codex-5 and gemini-7: registry entries narrower than their titles

**Checked.** Each case named against `packages/conformance/src/registry/runner.ts`.

**Verdict: holds in part.**
- **Holds, case added:** the pnpm alias (FIX1); a reporter package the config names, repinned (FIX1, gemini-7.1); a package the config imports, repinned (FIX2); a config loading through `createRequire` (FIX2); a report naming a failed test from a runner that exited 0, and a property check held to its report (FIX5, gemini-7.2).
- **Known limit:** a well-formed forged report (codex-1, #216). No entry claims to stop it.
- **Does not change an entry:** codex's table names jest's `testSequencer` as an unread setting that would keep `I5.own-process-setting-that-cannot-be-read-is-refused` green. That entry's title names three forms and claims no more. `testSequencer` is read, and the unit test `own-process.test.ts` covers it.
- **Rejected, gemini-7.3:** the reasons are matched as text because each title promises the refusal names what could not be read, or names the entry. A structured code carries neither. Rewording a reason is a change to what the maintainer reads, and an entry failing on it is the intended signal.

## gemini-2: pytest plugins and `.pth` files

**Checked.** pytest loads every installed distribution's `pytest11` entry point into its one process. Python runs `.pth` files at start-up. Under `uv.lock` a new plugin is not an edge of `pytest`. Under `requirements.txt` the rule is `base-pins`, which allows additions.

**Verdict: holds as described.** It does not change what a change can do, though. pytest runs every test and the product code it imports in that same process (the doc comment of `ownProcessInputs` says so), so code the change wrote can already write the JUnit report. `PYTEST_DISABLE_PLUGIN_AUTOLOAD` would not close that. This is codex-1's limit for pytest, owned by #216, and recorded in `docs/decisions/R50.md`.

## gemini-3: extensionless and directory specifiers

**Checked.** The subagent ran it. `'./tools/gs'` gave files `['tools/gs']`. Bare `'tools/gs'` with `tools/gs.ts` present gave files `[]` and packages `['tools']`. `analyzeTamper` tested `own.has(path)`.

**Verdict: holds.**

**Fix (FIX3).** Two options were weighed: resolve each name to one file as the framework's resolver would, or match every file a resolver could pick. Matching was chosen. Vite's resolver and jest's differ in extension order and in rewriting `.js` to `.ts`, and copying either one exactly is a second resolver to keep in step. Matching protects more than the one file loaded, and a match only escalates. `isOwnProcessFile` matches the name as written, the name with an extension, another extension in place of the one written, and the name as a directory's `index`. A bare name is a file too when any such candidate exists in the base.

## gemini-6: `analyzeTamper` throws at verify

**Checked.** `suiteBindingProblems` (`packages/api/src/verification.ts`) returns early when there is no suite check, so admission never reads the own-process settings. Even so, `analyzeTamper` read them from whatever tree it was given. That is the base on a run with only command checks, and `prior.tree` on a later task. The subagent ran a computed `globalSetup`, and `ownProcessInputs` threw `unresolvable-config`. Nothing between `line.ts` and `drive` catches it.

**Verdict: holds.** The subagent did not run the rejected `drive()`; that part was read from the code.

**Fix (FIX4).** `TamperOptions` gains `ownProcess`: the run's base and its runner, which admission read, and whether a suite check runs. An earlier task's tree is no longer read for it; a config change in that tree was escalated when it was made. Where no suite check runs, a config that cannot be read protects nothing, since nothing the framework's own process loads judges anything. A readable one still protects its files there, as `I3.own-process-file-is-a-protected-path` asserts on the line. Where a suite check runs, admission has already read the config, and a refusal stands. The first version of this fix passed null where no suite check runs. That dropped the protection the registry entry asserts, so it was replaced before commit.

## gemini-8: a unit check on the base

**Checked.** `packages/api/src/validate.ts:623-625` allows `onBase` only on acceptance, property and behavioral checks. A unit check that declares it is refused as `not-declarable`.

**Verdict: does not hold.** The construction cannot be admitted. Nothing changed.

## Fixes

| Id | Commit | Findings | Change |
|---|---|---|---|
| FIX1 | `0aa44b42` | gemini-1, codex-3, gemini-9, gemini-7.1 | pnpm importer bindings; aliases by `@`; registry alias and reporter cases |
| FIX2 | `8369e330` | codex-2, gemini-4 | import allowlist, loader refusal, config packages held; registry cases |
| FIX3 | `9bbb2207` | gemini-3 | `isOwnProcessFile`; registry extensionless case |
| FIX4 | `7b87316b` | gemini-6 | own-process read from the run's base, only where a suite check runs |
| FIX5 | `d044a678` | gemini-7.2, codex-5 | exit-0 failed report and property cases in `I5.every-suite-is-in-the-report` |

Fixes 1 to 4 each began with a test that failed against the old code. Fix 5 adds cases for behaviour the code already had. Its property case was shown failing with property checks exempted from the rule in `gate.ts`, and the gate was then restored. Each fix was committed after `node scripts/local-check.ts preflight` passed with the entries it touches named. Two preflights failed on entries known to time out or race on this host under load: `api` `cost-bound.test.ts`, and `I9.packaged-host-runs`, whose tarball lacked a built file once. Each passed when rerun alone, or on the rerun of the whole preflight.
