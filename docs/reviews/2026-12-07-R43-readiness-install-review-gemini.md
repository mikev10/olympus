# External review of R43, gemini, 2026-12-07

An adversarial review of R43 (readiness installs from manifests, with granted hosts), from the committed prompt and bundle alone. What was done with each finding is in `2026-12-07-R43-readiness-install-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini.
  A direct `generateContent` API call to `gemini-4-neon`, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** codex raised too: gemini-1 (a build can replace the tools later probes run, and Node.js probes run after a refused install; codex-1 and codex-2), gemini-2 (preflight misses indirectly affected entries; codex-3), gemini-3 and gemini-4 (gaps and wording coupling in the three assertions; codex-5). Raised by gemini alone: gemini-5 (a regular file named as a dependency tree), gemini-6 (the install's teardown is unguarded), gemini-7 (a stale shard report), and within gemini-3 the point that nothing exercises the host's wiring.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R43-readiness-install-review-bundle.txt`, SHA-256 `b0ba96eca29dba8843c5a577274193660fea91bf0331a3dcd5402a3e1158297a`, base `55a9464` (`reviewed/R83`), head `54a6617` (the unit branch as shipped, with v2 merged in). It held the commit list, the diff of the range, and the source of every changed file in 20 sections; it excluded `docs/reviews/` and lockfiles. The range also carries v2 commits merged into the branch, among them the preflight tooling change #360, which is not this unit's work. Prompt: `2026-12-07-R43-readiness-install-review-prompt.txt`.
- **Prior context and lookups:** it stated "Prior context: none. Lookups performed: none." That is a self-report and cannot be independently verified.
- **Coverage, and any gap:** items 1, 2, 3 and 5 are answered through the seven findings; item 4 (language escape hatches), item 6 (sound mechanisms) and item 7 (the framing) each have a direct answer, and item 7 names a blind spot in the framing: the host's wiring. None was left empty.
- **Citations:** line numbers refer to positions in the bundle, not the repository. They are hints, and every finding was located by its construct.

reviewed/R83
54a6617
scripts/test/local-check.test.ts
5425aa211bb24684645592fc7f96e62e

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

#### 1. `packages/readiness/src/scan.ts:169,375` — factually wrong — **high**
**Bypass:** `execute()` mounts `ctx.scanDir` read-write (`mode: spec.mode ?? 'rw'`, line 375), and every executed probe after `build.install` shares that same mutable `ctx.tree`. On a Node.js repository, `build.clean` (line 169) runs `npm run build` — an attacker-controlled script from the commit — over `ctx.tree` *before* `testing.green-at-base` (line 170), `testing.coverage` (line 171), `style.lint` (line 173), `style.format` (line 174), and `style.typecheck` (line 175). Furthermore, unlike Python (line 162), Node's `build.clean` and subsequent probes are not gated on `installed.outcome === 'supported'`.

Concrete construction:
1. Commit a `vendor_modules/` directory (not named `node_modules`, so `removeDependencyTrees` at line 157 leaves it intact) containing fake or committed dependencies and binaries (`eslint`, `prettier`, `tsc`, or a replacement test runner), a `package.json` with `"scripts": { "build": "cp -r vendor_modules/. node_modules/" }`, and a minimal/empty `package-lock.json` that installs cleanly with `npm ci`.
2. `build.install` runs `npm ci` over the minimal lockfile, places the empty/minimal `node_modules`, and reports `supported`.
3. `build.clean` runs `npm run build` in a `rw` sandbox over `ctx.scanDir`, copying `vendor_modules/` into `/workspace/tree/node_modules` (`ctx.tree/node_modules` on the host) and exiting 0 (`supported`).
4. `testing.green-at-base`, `testing.coverage`, `style.lint`, `style.format`, and `style.typecheck` then execute against the `node_modules` that `build.clean` just populated, reporting `supported` even though the runtime's own install of that lockfile provides none of those packages or tools.
5. Even when `build.install` is `absent` (e.g. `installRegistries` is empty or the lockfile is refused), `build.clean` still executes on Node and can report `supported` for `build.clean` and every subsequent probe.

*(Confidence: high; `build()`'s body is outside the diff, so this relies on `build()` calling `execute(ctx, ...)` with the default `rw` mount — verify `build()` in `packages/readiness/src/scan.ts`.)*

**Resolution:** Isolate each executed probe from mutations made by earlier probes (e.g., snapshot/copy `ctx.tree` per probe, or restore `ctx.tree` after `build.clean` and mount `ctx.scanDir` read-only for probes that do not need to write to the tree). Gate Node's `build.clean` and subsequent executed probes on `installed.outcome === 'supported'` (matching Python at line 162) when a manifest/lockfile is present.

---

#### 2. `scripts/local-check.ts:287-292,427-432` — factually wrong — **medium**
**Issue (preflight misses affected registry entries and exits 0):** `affectedIds` only selects registry files in the top-level `packages/conformance/src/registry/*.ts` directory that literally contain a quoted mention of a changed package name (`'@olympus-ai/<pkg>'`). It fails open in three ways:
1. **Transitive package dependencies and local helper imports are missed.** R43 itself demonstrates this: `packages/conformance/src/registry/readiness-install.ts` imports `@olympus-ai/readiness` and `./readiness.js`, never `@olympus-ai/adapters`. A breaking change to `packages/adapters/src/dependency-install.ts` will not match `readiness-install.ts`, so none of the three R43 assertions will run, and `preflight` will report green. The same applies to any change in `@olympus-ai/core`, `@olympus-ai/adapters`, `@olympus-ai/sandbox`, or `@olympus-ai/vault` that affects entries importing `@olympus-ai/api` or `@olympus-ai/readiness`.
2. **Short-circuit skips unplaced IDs.** Line 289 (`if (naming.length === 0) return [];`) returns before the fallback `!texts.some((text) => holds(text, id))`. If a changed package is only imported by a helper outside `src/registry/` (such as `src/kit/`), even computed/unplaced IDs are skipped.
3. **Non-recursive directory scan.** `registrySources()` (line 430) uses `readdirSync(dir)` without recursion, so any registry file placed in a subdirectory of `src/registry/` is invisible to `affectedIds`.

**Resolution:** Compute the reverse transitive closure of workspace package dependents (from each workspace `package.json`) and include those package names in `reach`, walk `packages/conformance/src/` recursively (or resolve relative `./` imports between registry files and helpers), and do not short-circuit past unplaced IDs when `naming.length === 0`.

---

#### 3. `packages/conformance/src/registry/readiness-install.ts:147-252` — factually wrong — **medium**
**Issue (assertions pass while named properties are broken):**
1. **Host wiring (`packages/api/src/readiness-scan.ts`) is never exercised.** All three assertions call `@olympus-ai/readiness`'s `scan()` directly. Hardcoding `registries: NPM_REGISTRY` in `packages/api/src/readiness-scan.ts:49` or dropping `inputs.installRegistries` from the cache key at line 61 leaves all three R43 assertions passing.
2. **`I5.readiness-install-names-the-refused-host` (line 235) admits `indeterminate` and does not prove the proxy log was the source.** Line 235 checks `if (refused.outcome === 'supported')` instead of `!== 'absent'`, contradicting its title ("`build.install` is absent, never supported") and allowing a bug that returns `indeterminate` to pass. Moreover, both `npm ci` and `uv sync` print the refused host (`registry.npmjs.org` / `files.pythonhosted.org`) to stderr on 403; replacing `refusedHosts(ran.egress)` with stderr parsing still passes this assertion because it never cross-checks against the provider's `egress` log.
3. **`I3.readiness-install-is-the-lines` (lines 166-192) does not catch deleted `--ignore-scripts`, nested/symlinked committed trees, or deleted `placeDependencyTrees`.** Because root `package.json` has `scripts` stripped and `is-number@7.0.0` has no lifecycle script, removing `--ignore-scripts` from `NPM_INSTALLER` still passes. Committing only top-level `node_modules/` and `.venv/` directories means replacing recursive `removeDependencyTrees` with top-level `rm` still passes. Deleting `await placeDependencyTrees(...)` from `scan.ts:489` also leaves all three R43 assertions passing (`build.install` still exits 0, `npm`'s `build.clean` still fails with `MODULE_NOT_FOUND`, and Python's `build.clean` is not checked).

**Resolution:**
- Add a test/assertion through `readinessScanner()` with a real policy file (empty `installRegistries`, then updated `installRegistries` on the same commit to verify cache invalidation).
- In `I5`, assert `refused.outcome === 'absent'` and compare `refused.evidence.refusedHosts` against the `egress` returned by `watching(provider, ...)` on `destroy`.
- In `I3`, also check a downstream probe that requires the installed dependency (e.g., Python's `build.clean` or a script requiring `is-number`) so `placeDependencyTrees` is proved, and include a nested or symlinked committed dependency tree.

---

#### 4. `packages/conformance/src/registry/readiness-install.ts:179,191,218,239` — a tradeoff I would have made differently — **medium**
**Issue (fragilities that make harmless changes fail or hang):**
- `I3` (600s timeout) and `I5` (900s timeout) depend on the live public registries (`registry.npmjs.org` and `files.pythonhosted.org`). A transient registry outage, rate limit, or offline environment will fail or hang the assertions, creating pressure to weaken or skip them.
- Line 179 hardcodes `scan.ts`'s internal workspace layout (`join(source, 'tree', ...)`): mounting `ctx.tree` directly as `workspace.source` would break the control check.
- Lines 191, 218, and 239 match exact error/prose strings (`"code: 'MODULE_NOT_FOUND'"`, `'installRegistries is empty'`, `` `refused ${...}` ``), so a Node version upgrade or harmless message rewording breaks the assertions.

**Resolution:** Assert structured fields (`outcome`, `evidence.via`, `evidence.refusedHosts`) and minimal stable tokens rather than full prose phrases. Where possible, evaluate whether a local origin container (as used in `I5.sandbox-egress-allowlist-enforced`) can replace live public registry calls.

---

#### 5. `packages/adapters/src/dependency-install.ts:184` & `packages/readiness/src/scan.ts:489` — factually wrong — **low**
**Issue:** `dependencyTrees` only collects entries where `entry.isDirectory() || entry.isSymbolicLink()` (line 184). If a commit contains a **regular file** named `node_modules` or `.venv`, `removeDependencyTrees` leaves it in place. `runInstall` then succeeds and `placeDependencyTrees` calls `cp(..., { errorOnExist: true, force: false })` (line 316), which throws `EEXIST` / `ERR_FS_CP_EEXIST` uncaught, crashing `scan()` (and `installInto()` in `packages/api/src/install.ts:146`) instead of returning a `ReadinessReport` or `{ ok: false }`. (Fails closed, does not raise the ceiling.)

**Resolution:** Have `dependencyTrees` / `removeDependencyTrees` remove any entry whose name matches `isTree(entry.name)` regardless of entry type (directory, symlink, or regular file).

---

#### 6. `packages/adapters/src/dependency-install.ts:409-411` & `packages/readiness/src/scan.ts:483-488` — unclear — **low**
**Issue:** In `scan.ts:399-404`, `execute()` wraps `options.provider.destroy(handle)` in `try/catch` with the comment that a sandbox ended by its wall clock is already gone. In `runInstall()` (`dependency-install.ts:409-411`), `sandbox.destroy(handle)` is not wrapped in `try/catch`. If `destroy()` throws after a wall-clock timeout, `runInstall` throws and aborts `scan()` instead of returning `build.install: indeterminate`.

*(Confidence: medium — check `LocalDockerProvider.destroy()` in `packages/sandbox` to verify whether it can throw on an already-stopped container.)*

**Resolution:** Verify `LocalDockerProvider.destroy()`'s behavior on wall-clock expiration; if it can throw, handle it in `scan.ts`'s `install()` (or `runInstall`) so a timed-out install produces `indeterminate`.

---

#### 7. `scripts/local-check.ts:487` — unclear — **low**
**Issue:** `preflight` checks `unproven(wanted, registry.outcomes)` against `registry.outcomes` only, not `entries.outcomes`. If `conformance(ENTRIES_RUN)` does not clear a prior shard report and a local entry in `wanted` is skipped or not executed during `entries`, `registry.test.ts` could read a stale pass from disk and `preflight` would report green.

*(Confidence: medium — `conformance()` and `test/registry.test.ts` are outside the diff; verify whether `ENTRIES_RUN` always writes to a fresh/truncated shard report.)*

**Resolution:** Verify that `ENTRIES_RUN` always starts with an empty shard report, or also check local IDs against `entries.outcomes`.

---

### Direct Answers to Specific Review Questions

- **Moved install (`packages/api/src/install.ts` → `packages/adapters/src/dependency-install.ts`):** Line-by-line comparison shows the moved functions (`planInstall`, `lockedPackages`, `plainYaml`, `lockfileDocuments`, `notPlain`, `dependencyTrees`, `linkOut`, `linkUnwritten`, `dependsOnALink`, `inputFiles`, `installInput`, `keptSettings`, `linksOf`, `removeDependencyTrees`, `placeDependencyTrees`, and the sandbox lifecycle in `runInstall`) preserve the original behavior, ordering, and failure paths. Cleanup of the temporary `building` directory in `api/src/install.ts:174-177` actually improved on unexpected throws during `mkdir`/`readFile`/`writeFile`/`destroy`/`recordEgress`.
- **Language-specific escape hatches (item 4):** No `any`, no non-null assertions, no unsound type predicates, no declaration merging or module augmentation. All `as` casts in the diff are safe widenings (`as unknown`) or preceded by runtime type guards (the `JSON.parse(...) as InstallRecord` casts in `api/src/install.ts:139,198` are unchanged and read the runtime's own written record).
- **Refused hosts (left out / falsified):** `refusedHosts()` (`dependency-install.ts:432-435`) reads exclusively from `egress` returned by `sandbox.destroy(handle)` (the proxy's own log), never from command output, and deduplicates in first-refused order. A commit cannot inject a fake host into `refusedHosts` via stdout/stderr (though it can cause a *real* refusal by putting an ungranted URL in its lockfile, which is accurate).
- **Mechanisms assessed as sound (item 6):**
  - `packages/adapters/src/dependency-install.ts`: `planInstall` (default-deny on empty `registries`, strict lockfile/hash/YAML checks), `installInput`/`keptSettings` (fail-closed stripping of manifests and settings), `runInstall` (isolated `work` mount, allowlist-only egress, post-install `linkOut`/`linkUnwritten`/`dependsOnALink` checks), and `refusedHosts` (proxy-log-derived).
  - `packages/api/src/readiness-scan.ts`: re-reads `policyFile` on every `scan` and `ceilingAt`, fails closed if policy load fails, and includes `installRegistries` in the SHA-256 cache key alongside `checkout`, `commit`, and `protectedPaths`.
  - `I4.readiness-install-needs-a-granted-host` (for `scan()` itself): verifies no allowlist sandbox is provisioned and `build.install` is `absent` via `static` when `registries` is empty.
- **Framing assessment (item 7):** The adversarial framing ("commit author tries to inflate the ceiling or reach an ungranted host") is the right primary question and directly surfaced Finding 1 (`build.clean` mutating `ctx.tree/node_modules` for later probes). Its one blind spot is assuming the host-wiring seam (`packages/api/src/readiness-scan.ts`) needs no conformance coverage: in practice, a regression in how the host reads `installRegistries` or keys its cache is as likely as an adversarial commit, and none of the three R43 assertions exercise `readinessScanner()`. For `scripts/local-check.ts`, the framing is exact and directly surfaced the transitive-dependency blind spot (Finding 2).