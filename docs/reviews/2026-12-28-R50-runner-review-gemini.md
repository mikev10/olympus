# External review of R50, gemini, 2026-12-28

The Google family's review of R50, a runner the change cannot reach: the report gate, the framework's packages held to the base's lockfile, the own-process files read from the base's configuration and protected, the `suite-verdict` control, and the paid-run hold that rode in the range. Its triage, with Codex's, is in `2026-12-28-R50-runner-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration. Three flex-tier requests were refused with HTTP 503 and the fourth, at the standard tier, answered (the manifest's `invocation.attempts`).
- **Cross-family agreement:** gemini-1 (a pnpm importer alias) was raised by codex as codex-3; gemini-4.2 (the import guard's gaps) as codex-2; gemini-5 (paid-run races) as codex-4; gemini-7 (missing registry cases) as codex-5. gemini-2, gemini-3, gemini-4.1, gemini-6, gemini-8 and gemini-9 were raised by gemini alone. Its answer to item 7, that product code can forge a report today, codex raised as codex-1.
- **Date:** 2026-12-28
- **Bundle:** `2026-12-28-R50-runner-review-bundle.txt`, SHA-256 `79569bb7a974403a64a40506051efc3b7d9703bec0b4559b0ca2ff6ff4bf7506` (the manifest's `bundleSha256`), base `reviewed/R134`, head `4a6b96bc` (the unit branch after the full local check passed and R50 was marked done). It held every changed file but `docs/decisions/`, `docs/reviews/`, `docs/plan/`, the lockfile and changelogs: R50's code, tests, fixtures and changeset, and two changes merged into `v2` since the base, the paid-run hold (`scripts/paid-run.ts`, its test and the skill files that call it) and the publishing amendment's edit to `CLAUDE.md`. Prompt: `2026-12-28-R50-runner-review-prompt.txt`.
- **Prior context and lookups:** the reviewer says it had none and made none; a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 (gemini-1 to gemini-4), 3 (gemini-6, as a crash and not a pass), 5 (gemini-7), 6 and 7 answered. Items 2 and 4 got no answer by name.
- **Citations:** line numbers are positions on the new side of the bundle's diffs, not repository lines; each was located by construct before it was checked.

---

reviewed/R134
4a6b96bc
scripts/test/paid-run.test.ts
5532c81ff67b85a8e451d72c0e1f4429

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/adapters/src/install.ts:231-244,253-277` & `packages/adapters/src/lock-edges.ts:56-71` — factually wrong — high**
   - **Bypass (pnpm importer aliasing):** `pnpmProject` builds `packages` and `edges` strictly from the `packages:` and `snapshots:` sections of `pnpm-lock.yaml`, and `frameworkSet` selects roots by matching `packageName(p.key)` against those `packages` keys. It never reads which package `importers['.']` actually binds to the name `vitest` (or `jest`, or a configured reporter package).
   - **Construction:** In a pnpm repository whose base pins `vitest@4.1.11`, the change edits `package.json` and `pnpm-lock.yaml` so `importers['.'].devDependencies` has `"vitest": "npm:evil-runner@1.0.0"` and `"decoy": "npm:vitest@4.1.11"`. `pnpm-lock.yaml`'s `packages:` and `snapshots:` still contain `vitest@4.1.11` and its full dependency graph with unchanged hashes. `frameworkSet(head, ['vitest'], false)` matches `vitest@4.1.11`, ignores `evil-runner@1.0.0`, and `frameworkPackagesDiffer` / `frameworkUnheld` return `null`. `pnpm install --frozen-lockfile` installs `evil-runner@1.0.0` at `node_modules/vitest`, and `verify` executes it as the test runner and records every suite check as passed (note: `package.json` is escalated at `integrate`, not refused at `verify`).
   - **Resolution:** Extract importer-level dependency bindings from `importers` in `pnpmProject` (mapping each importer's declared name to its resolved package key), and require that every importer's resolution of each root name in `head` matches `base`, in addition to comparing the transitive `snapshots` closure.

2. **`packages/adapters/src/own-process.ts:43-50,62-70` & `packages/adapters/src/python/install.ts:63-73,108` — factually wrong — high**
   - **Bypass (Python `pytest11` plugin autoloading and `.pth` startup files):** `pytest` automatically discovers and imports every installed distribution that declares a `pytest11` entry point into its own process (and Python executes `.pth` files from any installed wheel on interpreter startup), without any edit to `pyproject.toml`, `pytest.ini`, or `conftest.py`.
   - **Construction:** Under `uv.lock`, `frameworkSet` only follows forward edges from `pytest`; a newly added `pytest11` plugin is not a dependency of `pytest`, so `frameworkSet(head, ['pytest'], true)` is identical to `base` and `frameworkUnheld` returns `null`. Under `requirements.txt`, `frameworkSetRule` is `'base-pins'`, which explicitly allows adding any new package. A change adding a hashed PyPI wheel with a `pytest11` entry point (or a `.pth` file) to `uv.lock` or `requirements.txt` has that package installed by the runtime and executed inside `pytest`'s own process at `verify`, where it can write a passing JUnit XML report or alter test execution.
   - **Resolution:** Set `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` in `PytestAdapter.environment` (explicitly loading only base-configured plugins), and either hold the full Python lockfile set to the base's or refuse newly added wheels that contain `pytest11` entry points or `.pth` files.

3. **`packages/adapters/src/discovery.ts:558-571` & `packages/api/src/tamper.ts:184-187` — factually wrong — high**
   - **Bypass (extensionless and directory own-process specifiers are unprotected):** `OwnProcess.add` records `this.relative(inside(this.repository, resolve(base, value), label))` verbatim without resolving extensions or directory `index.*` files, and `analyzeTamper` checks exact string membership (`own.has(path)`).
   - **Construction:** Base has `vitest.config.ts` with `test: { globalSetup: ['./tools/gs'] }` and `tools/gs.ts` (or `tools/gs/index.ts`), or `jest.config.json` with `globalSetup: '<rootDir>/tools/gs'` and `tools/gs.js`. `ownProcessInputs` returns `files: ['tools/gs']`. When the change rewrites `tools/gs.ts`, `diffTrees` reports `'tools/gs.ts'`, `own.has('tools/gs.ts')` is `false`, and `protectedPathsTouched` is empty. For bare relative paths without a leading `./` (e.g. `globalSetup: ['tools/gs']`), `await exists(local)` at line 570 is also `false`, so nothing is added to `files` at all.
   - **Resolution:** Resolve path specifiers in `OwnProcess.add` against `base` using the framework's file/extension/index resolution order (`.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`, and `/index.*`), and refuse with `unresolvable-config` if a path specifier resolves to no file in `base`.

4. **`packages/adapters/src/discovery.ts:104-137,600-641` — factually wrong — high**
   - **Bypass (config-level package imports unheld; repo-import filter gaps):**
     1. `vitestOwnProcess` (and `jestOwnProcess`) never add packages imported at the top level of the config file (e.g. `import tsconfigPaths from 'vite-tsconfig-paths'`, or Vite plugins) to `OwnProcessInputs.packages`. Those packages execute in the framework's own process when the config is loaded, yet because they are not in `vitest`'s dependency graph, the change can repin them in the lockfile to another version/hash and `frameworkUnheld` returns `null`.
     2. `assertImportsNoRepositoryCode` only refuses specifiers matching `/^(?:\.\.?[\\/]|[\\/]|[A-Za-z]:[\\/])/` and only inspects `import`/`export` declarations and direct `import(...)`/`require(...)` calls. A config using `import 'file:///workspace/tools/evil.mjs'`, a `package.json` subpath import (`import '#setup'` mapped to `./tools/setup.mjs`), `import '.'` / `import '..'`, or `createRequire(import.meta.url)('./tools/evil.cjs')` loads repository code into the framework's own process without being refused and without protecting the target file.
   - **Resolution:** Collect every non-builtin package specifier imported by the config module into `OwnProcessInputs.packages`. In `assertImportsNoRepositoryCode`, invert the specifier check to an allowlist of bare package specifiers and `node:*` builtins (refusing `file:`, `#*`, `.`, `..`, and any path), and refuse `createRequire` or member `require(...)` calls.

5. **`scripts/paid-run.ts:81-88,130-137,155-174` — factually wrong — high**
   - **Bypass (TOCTOU races in `release`, `reserve --kind rerun`, and `readHold`):**
     1. *Non-holder releases an active hold:* `release --pr 5` (lines 130-137) reads `held.pr === 5`, then calls `unlinkSync(path)`. If another process releases PR #5 and Session B (`reserve --pr 6`) takes the hold between `readHold` and `unlinkSync`, the delayed `release --pr 5` unlinks PR #6's hold. Session C (`reserve --pr 7`) then takes the hold, and both B and C believe they hold the run.
     2. *Two sessions both hold the run / bypass the cap on `rerun`:* `reserve --pr 5 --kind rerun` (lines 155-157) checks `held?.pr === pr` and skips `take()` (`continues = true`), doing its ledger read and append without any lock. If PR #5's hold is released and Session B (`reserve --pr 6`) takes the hold in that window, both sessions read the ledger concurrently (allowing both past the $8.00 cap at $7.60), append lines, and exit 0 — both believing they hold the run. Two concurrent `rerun` calls for PR #5 have the same race. Furthermore, `rerun` does not check `held.for === 'a paid run'`, so it succeeds under a merge `hold`.
     3. *Spurious exit 1 on concurrent release:* `readHold` (lines 81-83) calls `existsSync(path)` then `readFileSync(path)` without catching `ENOENT`. If the hold is unlinked in that window (including inside `take()`'s `EEXIST` handler, line 103), `readFileSync` throws `ENOENT` and exits 1 instead of hitting the intended exit 3 retry message.
   - **Resolution:** Protect all mutations to the hold and ledger with a short-lived lockfile (taken via `linkSync` for the critical section, including `release` and `rerun`), require `held.for === 'a paid run'` on `rerun`, optionally return a per-hold token that `release` must present, and catch `ENOENT` directly on `readFileSync` instead of `existsSync` + `readFileSync`.

6. **`packages/api/src/tamper.ts:184-187` & `packages/api/src/verification.ts:210-231` — factually wrong — medium**
   - **Issue (unhandled `AdapterRefusal` crash at `verify`):** `suiteBindingProblems` returns early when `suiteChecks.length === 0`, so admission never calls `ownProcessUnread`. If a repository declares vitest/jest with a computed `globalSetup` (which `vitestDiscovery` does not read, so `set.test` is non-null), `analyzeTamper` calls `ownProcessInputs(base, set.test)` at `verify` and throws an unhandled `AdapterRefusal`, crashing `verify` after the build has already run. Likewise, in a multi-task run where Task 1 edits `vitest.config.ts` to an unreadable setting, Task 2 calls `analyzeTamper(prior.tree, tree, ...)` (`packages/api/src/line.ts:1986`), which crashes on `ownProcessInputs(prior.tree, set.test)`.
   - **Resolution:** Check `ownProcessUnread` at admission whenever `set.test !== null` (or only enforce `ownProcessInputs` in `analyzeTamper` when suite checks exist), and pass the immutable `base` tree (not `prior.tree`) for `ownProcessInputs`, since any config edit in `prior.tree` is already escalated by `detectConfigChanges`.

7. **`packages/conformance/src/registry/runner.ts:95-218,350-387` — factually wrong — medium**
   - **Issue (untested capability claims in two new registry entries, plus brittle prose matching):**
     1. `I3.framework-packages-are-the-bases` (lines 95-218) claims *"every package its configuration names for its own process are the base's"*, but neither `vitestFixture` nor `pnpmBase` configures any own-process package (only the file `./tools/gs.mjs`). Deleting `loaded = (await ownProcessInputs(base, runner)).packages` from `frameworkUnheld` (`packages/api/src/install.ts:95`) leaves the registry entry passing.
     2. `I5.every-suite-is-in-the-report` (lines 350-387) only tests failure cases where `jsonOutcomes` returns `null` (`result.tests === null`). It never tests a non-null `result.tests` containing an `'assertion-failed'` or `'did-not-load'` outcome with `exitCode === 0`, nor a `property` check. Deleting `if (!tests.every((t) => t.outcome === 'passed')) return false;` from `reportedPassing` (`packages/api/src/gate.ts:52`) leaves this entry passing.
     3. `FRAMEWORK_PACKAGES_ARE_THE_BASES` (lines 114, 163, 193, 204, 213) and `OWN_PROCESS_SETTING_THAT_CANNOT_BE_READ_IS_REFUSED` (line 291) assert exact English diagnostic substrings, so harmless message rewording will fail them.
   - **Resolution:** Add a configured reporter package repin case to `FRAMEWORK_PACKAGES_ARE_THE_BASES`; add an exit-0 report with a non-passing outcome and a `property` check case to `EVERY_SUITE_IS_IN_THE_REPORT`; match structured fields/codes/identifiers instead of full prose strings.

8. **`packages/api/src/base.ts:81-84` — unclear — low**
   - **Issue (`unit` checks declared on base not checked for report):** `baseMismatches` checks `loadCause` for `acceptance` and `property` (`onBase === 'passes'`), but skips `unit`. If a `unit` check is permitted to declare `onBase: 'passes'` and exits 0 with no report (`result.tests === null`), `baseMismatches` accepts it on exit code and `suiteCount` alone, whereas `gate.ts:reportedPassing` rejects it.
   - **Confidence:** Medium — `CheckSpec` is defined outside this bundle; check whether `unit` checks can declare `onBase`.
   - **Resolution:** If `unit` checks may declare `onBase: 'passes'`, require `reportedPassing(check, result)` in `baseMismatches`.

9. **`packages/adapters/src/install.ts:238` — factually wrong — low**
   - **Issue (pnpm alias regex drops edges to digit-prefixed package names):** `const target = /^@?[^@(]+@/u.test(resolved) && !/^\d/u.test(resolved) ? withoutPeers(resolved) : ...` assumes no npm package name starts with a digit. Valid npm packages such as `7zip-bin@5.2.0` or `0x@5.0.0` fail `!/^\d/u.test(resolved)`, producing a nonexistent target `${dep}@7zip-bin@5.2.0` that `frameworkSet` silently ignores.
   - **Resolution:** Strip peer suffixes first and check for `@`: `const plain = withoutPeers(resolved); const target = plain.includes('@') ? plain : `${dep}@${plain}`;` (a plain semver version never contains `@`).

---

### Mechanisms Assessed as Sound

- **Report gate rule (`packages/api/src/gate.ts:49-57`):** `reportedPassing` fails closed on `null`, empty lists, any non-`'passed'` outcome, path/order mismatch for `acceptance`/`property`, and duplicate paths or `suiteCount` mismatch for `unit`.
- **`suite-verdict` control (`packages/adapters/src/detect.ts:64-76`):** Derived directly in `missingControls` rather than trusting `unavailableControls()`, so L3 stays unconditionally refused even for a set that under-reports.
- **npm dependency resolution (`packages/adapters/src/install.ts:182-194`):** `npmResolve` walks enclosing `node_modules` directories up to the root, accurately catching shadowed framework dependencies (e.g. `node_modules/vitest/node_modules/vite`).
- **Base lockfile fail-closed checks (`packages/api/src/install.ts:81-101`):** Switching lockfile formats (e.g. npm to pnpm) or having a missing/unreadable base lockfile refuses cleanly rather than comparing against empty.
- **Docker and L3 conformance entries (`EXIT_ZERO_WITHOUT_A_REPORT_FAILS`, `SUITE_VERDICT_IS_A_MISSING_CONTROL` in `packages/conformance/src/registry/runner.ts`):** Both test real end-to-end behavior with non-trivial controls.

---

### Assessment of the Framing

The adversarial framing is **useful for stress-testing each individual layer**, because R50 is laying the foundation for an out-of-process verdict (`#216`), and holes in lockfile pinning or own-process protection (Findings 1–4) would remain exploitable even after `#216` lands. However, as long as the change's own code runs inside the test framework's process (which `suite-verdict` explicitly keeps out of L3), a motivated party does not need any of these bypasses to forge a passing check today — product code can read `--outputFile.json=` / `--junitxml=` from `process.argv`, write a passing report, and exit 0. The complementary question to ask alongside the adversarial one is: **"Which ordinary repository setups will this break or silently fail to protect?"** — which surfaces real-world gaps like extensionless `globalSetup` paths (Finding 3), Vite plugins imported in `vitest.config.ts` (Finding 4), `pytest11` plugins (Finding 2), and non-suite-check runs crashing in `analyzeTamper` (Finding 6).