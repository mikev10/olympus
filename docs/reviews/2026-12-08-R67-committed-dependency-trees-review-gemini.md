# External review of R67, gemini, 2026-12-08

A review of R67 (a base that holds a directory named as a dependency tree is
refused at admission) by the Gemini family, from the bundle alone. Each
finding is verified in the companion file
`2026-12-08-R67-committed-dependency-trees-triage.md`. Everything below the
rule is the reviewer's reply as the runner wrote it, unedited.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini.
  Google's Antigravity CLI, signed in to the maintainer's subscription,
  running `gemini-4-neon-medium` as an agent with no tools and every action
  denied, in a scratch home that was empty and a scratch work folder holding
  only the agent definition. The pre-run listing is the manifest's
  `cleanRoom`. `modelReported` is the name the CLI gave, which is the model
  asked for. One run; it counted, and nothing was billed.
- **Cross-family agreement:** gemini-1 was raised by Codex too (codex-4),
  gemini-2 (codex-2), gemini-3 (codex-3) and gemini-4 (codex-1). gemini-5,
  6 and 7 were raised by Gemini alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R67-committed-dependency-trees-review-bundle.txt`,
  SHA-256 `8ac62137de77b49875c9bb2e014fec66c7937333ec88249c562b33da96510388`,
  base `628b793` (`reviewed/R85`), head `3c28028` (the unit branch with v2
  merged in). It held every new file in full and every modified file as a
  diff showing each changed function whole, 11 sections. The decision
  records, earlier reviews, the plan and the lockfile were excluded. Prompt:
  `2026-12-08-R67-committed-dependency-trees-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and made no external or filesystem lookups. This is a self-report and
  cannot be checked.
- **Coverage, and any gap:** items 1, 2, 3, 4, 6 and 7 were answered. Item 5
  (configuration satisfied without effect) was not addressed. Item 7 says
  the framing is only partly right: the admission check is glue over two
  functions the bundle did not hold, so the question that matters is whether
  admission and the install's removal use the same walk.
- **Citations:** line numbers refer to positions in the bundle and are
  hints. Each finding was located by the function it names.
- **Ingestion and echo:** 27,967 input tokens reported by the CLI against a
  floor of 18,524; all four bundle markers echoed.

---

reviewed/R85
3c28028
packages/conformance/test/kit/git.test.ts
0855156623c989554b589e973f6631fb

**Prior context & lookups:** None. This review is based solely on the provided bundle, with no prior context and no external or filesystem lookups.

---

### Findings

1. **`packages/conformance/src/registry/committed-trees.ts:55-58`** — `factually wrong` — **medium**
   - **Issue (fails open):** The `control` case checks only `if (!outcome.ok && outcome.reason === 'invalid-request') throw ...; return;`. Because an L1 run on the hello fixture returns `{ ok: false, reason: 'refused', at: 'integrate', ... }`, this check silently passes if the control run is refused at admission for any non-`invalid-request` reason (`policy-refused`, `instructions-refused`, `cost-unapproved`, `trigger-refused`, `unsafe-above-l1`, or a capability refusal at `intake`). A broken admission path that refuses every run with one of those reasons would still pass the control.
   - **Resolution:** Assert the expected post-admission outcome (matching `packages/conformance/src/registry/i5.ts:246`: `outcome.reason === 'refused' && outcome.at === 'integrate' && outcome.transition.reason === 'approval-required'`, or assert that `await rig.state()` exists so admission is proven to have succeeded).

2. **`packages/conformance/src/registry/committed-trees.ts:25-36` & `packages/api/src/run.ts:1380-1392`** — `unclear` — **medium**
   - **Issue (realistic mutation leaves assertion passing):** `packages/api/src/run.ts:1387` explicitly places `dependencyTrees` *after* `overlayArtifacts` "so an admitted artifact under such a name is refused too (R67, I5)." However, `committed-trees.ts` only places files inside `baseCommit`; no case supplies an uncommitted admitted artifact under a dependency-tree path (e.g., `node_modules/spec.md`), and no case in `committed-trees.ts` tests a symlink. A realistic refactor that moves the check before `overlayArtifacts` — or checks `git ls-tree` on `baseCommit` instead of walking the overlaid base — would leave `COMMITTED_DEPENDENCY_TREE_REFUSES` green while admitting an overlaid artifact under `node_modules/...` that the install later deletes.
   - **Resolution:** Add a case to `committed-trees.ts` where an admitted artifact is placed at an uncommitted path under `node_modules/` (e.g., via `artifacts` override) and assert it is refused as `dependency-tree`, and add a symlink case directly in `committed-trees.ts` so `I5.committed-dependency-tree-refuses-admission` does not depend on `I3.install-installs-no-code-from-the-tree` to catch a regression in symlink handling.

3. **`packages/conformance/src/registry/install.ts:284-300`, `packages/conformance/src/registry/line.ts:332`, `packages/api/test/harness.ts:308`** — `a tradeoff I would have made differently` — **medium**
   - **Issue (test coverage lost by stripping trees from every test commit):** Previously, test commits carried `node_modules`, and `r34-baselink-` specifically proved that the install step removed a symlinked `sub/node_modules` from `base-run` before checks ran. Now every test commit from `line.ts` and `harness.ts` strips `DEPENDENCY_TREES`, and `r34-baselink-` was rewritten to assert admission refusal instead. Nothing in the bundle exercises install-time deletion of a pre-existing dependency directory or symlink anymore, even though that cleanup is still relied on for defense in depth (and by readiness scans and post-task check trees).
   - **Confidence:** Medium — unit tests in `@olympus-ai/adapters` (not in this bundle) may still exercise the install-time stripping helper directly; check that package's tests to confirm whether symlink and directory removal at install time remain covered.
   - **Resolution:** Keep a dedicated test (at the installer/workspace-prep layer if admission now blocks committed trees) proving that a pre-existing directory or symlink named `node_modules` is still deleted before checks run.

4. **`packages/api/src/run.ts:1388`** — `unclear` — **medium**
   - **Issue (potential bypass via skipped version-control directories):** `dependencyTrees` skips version-control directories. Git itself forbids `.git` in a tree, but happily commits `.hg` and `.svn`. If `dependencyTrees` skips `.hg` or `.svn`, a repository can commit `.hg/node_modules/payload.js` (or `.svn/node_modules/payload.js`) and admission will not refuse it. If the install-time cleanup does not skip the exact same set of directories, those files will be deleted before checks run while admitted; if both install and scanners skip them, they ship unjudged.
   - **Confidence:** Medium — `dependencyTrees` and the install-time cleanup are in `@olympus-ai/adapters` (not in the bundle). Check which directory names `dependencyTrees` skips and verify that admission and install-time deletion invoke the exact same walk and predicate.
   - **Resolution:** Restrict the skip list in `dependencyTrees` to `.git` alone (or verify that install-time deletion uses the exact same `dependencyTrees` call and scanners do not silently skip committed `.hg`/`.svn` trees).

5. **`packages/conformance/src/registry/committed-trees.ts:35,66-67`** — `factually wrong` — **low**
   - **Issue (tautological assertion):** The `inner` case (`a/node_modules/b/node_modules/c/index.js`, `named: ['a/node_modules']`) is meant to prove "A tree is not entered: one inside another is named once, by the outermost." Line 67 only checks `!problem.message.includes(quoted)` (`'a/node_modules'`). If `dependencyTrees` entered `a/node_modules` and returned `['a/node_modules', 'a/node_modules/b/node_modules']`, the message would still contain `'a/node_modules'` and the assertion would still pass.
   - **Resolution:** Assert that `problem.message` does not contain `'b/node_modules'` (or match the full list segment between `: ` and `. A run replaces`).

6. **`packages/conformance/src/kit/git.ts:62-63` & `packages/conformance/src/registry/install.ts:292-294`** — `factually wrong` — **low**
   - **Issue (fragile coupling / incomplete `without` behavior):** `commitFixture`'s `without` option runs `git rm -r -q --cached --ignore-unmatch -- :(glob,icase)**/${name}/**`, which only matches paths *under* a directory named `${name}` and does not match a symlink entry named `${name}` (git index mode `120000`, no trailing slash). `r34-baselink-` in `install.ts:294` calls `rig.request(await rig.components())` (which passes `without: DEPENDENCY_TREES`) without overriding `baseCommit`, so it only keeps `sub/node_modules` in the commit because `without` fails to remove symlinks.
   - **Resolution:** In `install.ts:294`, commit explicitly with `commitFixture(rig.dirs.artifacts)` and pass `{ baseCommit }` (as `committed-trees.ts:52-54` does), rather than relying on `without` skipping symlinks.

7. **`packages/api/src/run.ts:1388`** — `a tradeoff I would have made differently` — **low**
   - **Issue (cleanup leak on exception):** Unlike `snapshotBase` (`run.ts:1369-1377`) and `readinessAt` (`run.ts:1417-1423`), `dependencyTrees(...)` is not wrapped in `try/catch` to call `discardRun(workspaces, req.runId)` if the walk throws (e.g., unexpected filesystem error). This still fails closed, but leaves the base directory on disk contrary to the comment at `run.ts:1366` ("a refusal leaves nothing behind").
   - **Resolution:** Wrap the post-`snapshotBase` checks (or `dependencyTrees`) so any thrown error also discards the run's base before rethrowing.

---

### Language-Specific Escape Hatches

None introduced in the reviewed diff. `RequestProblemCode` in `packages/api/src/validate.ts` remains a closed string union, and no casts, `any`, `unknown`, or type predicates were added in the changed code.

### Mechanisms Assessed as Sound

- **Admission placement and fail-closed refusal (`packages/api/src/run.ts:1385-1392`):** Running after `snapshotBase` and `overlayArtifacts` and before `treeDigest`, `planInstall`, `readinessAt`, cost approval, and vault writes ensures nothing is spent or recorded on refusal, `discardRun` cleans up the base on refusal, `unjudged.sort()` + `NAMED_TREES = 20` keeps the refusal deterministic and bounded, and importing `dependencyTrees` / `isDependencyTree` from `@olympus-ai/adapters` avoids duplicating the name list.
- **Conformance registration (`packages/conformance/src/registry/i5.ts:49,116`):** `R67_I5` is wired into `I5.assertions`, so the new assertion actually runs.
- **`commitFixture`'s directory exclusion (`packages/conformance/src/kit/git.ts:62-63`, `packages/conformance/test/kit/git.test.ts:20-31`):** Correctly strips directories at any depth and in any case while keeping files of the same name and similarly-prefixed directories (`node_modules_extra`).

### Assessment of the Framing (Question 7)

The adversarial question is only partly the right one for *this* bundle. The admission check in `packages/api/src/run.ts` is 8 lines of glue over `dependencyTrees` and `isDependencyTree`, neither of which is in the bundle, and the install-time deletion code is also absent. For this unit, the core security question is **equivalence**: whether admission and install-time deletion use the exact same walk, skip list, symlink handling, and name predicate (and whether any installer deletes additional paths outside `DEPENDENCY_TREES`). Without those functions in the bundle, the highest-value questions this diff *can* answer are about **test fidelity and regression coverage** — specifically, whether `committed-trees.ts` actually breaks under realistic mutations (it misses overlay ordering, symlinks, and the `inner` non-descent property, and its control fails open) and whether stripping `DEPENDENCY_TREES` from all test commits silently un-tests the install-time cleanup defense-in-depth.
