# External review of R89, gemini, 2026-12-09

The gemini family's review of R89 (the install's plan refuses a file where a dependency tree belongs), as the runner wrote it. The triage is `2026-12-09-R89-file-where-a-tree-belongs-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported.
- **Cross-family agreement:** gemini-5 (the merge-unit skill; its third point is codex-1), gemini-4.2 (codex-2), gemini-4.3 and gemini-6 (codex-3) were raised by both; gemini-1 matches codex's closing note on the framing. gemini-2, gemini-3, gemini-4.1, and gemini-5's first two points were raised by gemini alone.
- **Date:** 2026-12-09
- **Bundle:** `2026-12-09-R89-file-where-a-tree-belongs-review-bundle.txt`, SHA-256 `e0e59620ea3882f95e79bff3fc91f50a12135c64dc0fc7e189184ef3ee9f4fec`, base `993e979` (`reviewed/R42`), head `ce82cf8` (the R89 branch as shipped, with v2 merged in). It held the changeset, the merge-unit skill, the README, and five source and test files; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and the lockfile were excluded. Prompt: `2026-12-09-R89-file-where-a-tree-belongs-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior context and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 4, 6 and 7 answered; items 3 and 5 not answered as separate findings. The four echo lines were given without their `BASE:` and `HEAD:` labels; the runner verified them.
- **Citations:** line numbers are positions in the bundle's new side, not in the repository, and were treated as hints.

---

reviewed/R42
ce82cf8
packages/readiness/test/faults.test.ts
7e41f31ee789503ba75b171ae0dc5b4b

**Prior context & lookups:** No prior context; no lookups performed.

---

### Findings (ordered by severity)

1. **`packages/adapters/src/dependency-install.ts:169-174`** — `factually wrong` / `a tradeoff I would have made differently` — **medium**
   - **Issue:** `planInstall` has already resolved the single `installer` for `lockfile` at line 156, yet line 169 calls `notTrees(tree, treeNamer(installers))` against *every* registered installer rather than `treeNamer([installer])`.
   - **Concrete impact:** A harmless Node.js repository (`package-lock.json`) containing a regular file named `.venv`, `site-packages`, or `__pycache__` at any depth is refused with `"so the install from package-lock.json cannot place its tree there"`, which is false — npm will never place a tree under Python's names. Conversely, a Python repository with a regular file named `node_modules` (e.g., a test fixture) is refused. Notably, the conformance assertion's own title (`packages/conformance/src/registry/committed-trees.ts:132`) states `"named as its installer's dependency tree"` (singular). Over-broad refusals on harmless repositories create pressure to weaken or bypass the check.
   - **Resolution:** Pass `[installer]` to `treeNamer([installer])` at line 169. Update `packages/api/test/install.test.ts:76-81` to test each installer's own tree names and add a negative case confirming a Node repository with a `.venv` file is not refused.

2. **`packages/api/test/install.test.ts:83-86`** — `factually wrong` — **medium**
   - **Issue:** The test `'a directory or a link of that name is the removal’s, and not refused here'` only creates two directories (`node_modules/a/index.js` and `src/.venv/pyvenv.cfg`) and creates no symbolic link. Neither does `packages/conformance/src/registry/committed-trees.ts`.
   - **Concrete bypass of the assertion:** Removing `&& !entry.isSymbolicLink()` from `notTrees` (`packages/adapters/src/dependency-install.ts:214`) — breaking the documented contract that tree-named symlinks are left to the removal step rather than refused by `planInstall` — leaves all unit tests and the conformance assertion passing.
   - **Resolution:** Add symbolic links named as dependency trees (both pointing to a directory and dangling) via `symlink(...)` in `packages/api/test/install.test.ts:83-86`.

3. **`packages/adapters/src/dependency-install.ts:211`** — `unclear` — **medium** *(medium confidence — `VCS_DIRECTORIES` definition is not in the diff)*
   - **Issue:** `notTrees` skips any directory in `VCS_DIRECTORIES` (`if (VCS_DIRECTORIES.has(entry.name)) continue;`) and does not follow symlinks (`else if (entry.isDirectory())`), mirroring `dependencyTrees` at line 195.
   - **Concrete bypass:** If `VCS_DIRECTORIES` includes non-git names such as `.hg` or `.svn`, a git repository can commit a directory under that name containing a declared workspace (e.g., `"workspaces": [".svn/pkg"]`) with a regular file `.svn/pkg/node_modules` (or a directory `.svn/pkg/node_modules` with committed code). Neither `notTrees` nor `dependencyTrees` enters `.svn`, so `planInstall` returns `{ kind: 'install' }` and placement either throws over the regular file or leaves committed dependencies in place. A symlinked workspace pointing into a skipped `VCS_DIRECTORIES` directory hits the same blind spot.
   - **What to check / resolution:** Inspect `VCS_DIRECTORIES` in `packages/adapters/src/dependency-install.ts`. If it contains names other than `.git`, or if `.git` is skipped at arbitrary depths rather than only at `at === ''`, narrow the skip to the root VCS metadata directory.

4. **`packages/conformance/src/registry/committed-trees.ts:121-167`** — `a tradeoff I would have made differently` — **medium**
   - **Issue:** `I5.install-refuses-a-file-where-a-tree-belongs` leaves three realistic regressions undetected:
     1. It only exercises admission (`startRun`), not the line's install before checks after an agent modifies the workspace. Caching `planInstall`'s result from admission and reusing it before checks would pass every test in this bundle while throwing on an agent-created `node_modules` file.
     2. Because the rig wires only the npm installer, hardcoding `name.toLowerCase() === 'node_modules'` in `notTrees` instead of using `isTree(entry.name)` still passes the conformance assertion (and `packages/api/test/install.test.ts:77` omits `site-packages`).
     3. Neither the conformance assertion nor `packages/api/test/install.test.ts` tests `> NAMED` (6+) blocking files, leaving the `; and N more` truncation path at `packages/adapters/src/dependency-install.ts:171-173` untested.
   - **Resolution:** Add `site-packages` and a 6-file truncation test to `packages/api/test/install.test.ts`, and verify (or add a test) that the line's pre-check install re-runs `planInstall` on the post-agent tree rather than reusing the admission plan.

5. **`.claude/skills/merge-unit/SKILL.md:80-83,131-132,142-144`** — `unclear` — **low**
   - **Cap consistency:** All four cap references (`lines 93-94, 104, 115, 210`) consistently state `$8` / `$8.00` (`20 runs` at `40 cents`). No stale `$5` remains.
   - **Ways a paid run can start past the cap without asking:**
     1. **Lingering `run-driver` label on failure (`lines 131-132` vs `142-144`):** The skill only removes `run-driver` when every newest check is green (line 142). On a non-intermittent failure (line 131), it stops without removing the label. A subsequent push to the PR branch then triggers a paid CI run automatically, unrecorded in the ledger and unchecked against the `$8` cap.
     2. **Stale-`v2` re-trigger precedes the cap check (`lines 80-83`):** Line 81 instructs removing and re-adding `run-driver`, `"writing a ledger line first"`, before the `$8` cap check is introduced at line 91, without mentioning the cap check. A session executing section 2 top-to-bottom could re-add the label before checking the cap.
     3. **Unlocked shared ledger (`lines 98-117`):** Line 103 anticipates parallel worktree sessions sharing one ledger file, but the read-then-append is unlocked (TOCTOU: two concurrent sessions at `$7.60` can both start a `$0.40` run, reaching `$8.40`).
   - **Resolution:** Remove `run-driver` when stopping on a failed check as well; move or cross-reference the cap check in lines 80-83; note that `/merge-unit` should not be run concurrently across sessions (or use a lock).

6. **`packages/adapters/src/dependency-install.ts:171-173` vs `README.md:694` / `.changeset/r89-file-where-a-tree-belongs.md:9`** — `factually wrong` — **low**
   - **Issue:** `planInstall` caps reported blocking paths at `NAMED = 5` and appends `; and N more`, while `README.md:694`, `.changeset/r89-file-where-a-tree-belongs.md:9`, `packages/api/test/install.test.ts:76`, and `packages/conformance/src/registry/committed-trees.ts:132` state that the refusal names "each path" / "every path".
   - **Resolution:** Update the docs/titles to note the 5-path cap (matching `unverifiable` above it).

---

### Assessment of Sound Mechanisms & Type Safety

- **No TypeScript escape hatches:** The R89 changes introduce no `any`, `unknown`, casts, type predicates, or module augmentations.
- **`planInstall` control-flow placement (`packages/adapters/src/dependency-install.ts:169-174`):** Calling `notTrees` immediately before `return { kind: 'install', ... }` ensures no installing plan can bypass it while keeping `{ kind: 'none' }` unrefused.
- **Entry-type check (`packages/adapters/src/dependency-install.ts:214`):** `!entry.isDirectory() && !entry.isSymbolicLink()` fails closed on all non-directory, non-symlink entry types (regular files, FIFOs, sockets, device nodes) rather than checking `isFile()` alone, and not recursing into tree-named directories matches `dependencyTrees` (which removes them recursively).
- **Non-tautological controls:** `FILE_WHERE_A_TREE_BELONGS_REFUSES` (`packages/conformance/src/registry/committed-trees.ts:147-153`) includes a control case proving the same installing fixture without a blocking file reaches `integrate`, and `packages/readiness/test/faults.test.ts:90-103` proves `build.install` reports `absent` with the plan's refusal detail and `installs === 0` (no install sandbox provisioned).

---

### Assessment of the Framing (Question 7)

The second half of the adversarial framing — *"have the runtime's install leave something other than its own trees where a check loads dependencies"* — is mostly the wrong question for R89. A regular file named `node_modules` or `__pycache__` cannot be traversed as a dependency tree by Node or Python; it causes an uncaught crash when placing an installed tree over it, not silent loading of unverified dependencies. The "only runtime-installed trees are loaded" invariant is carried by the pre-existing removal step (`dependencyTrees`) and link-escape validation, not by `notTrees`.

The right questions for R89 are:
1. **False-positive pressure:** Does `notTrees` refuse harmless repositories where no placement collision can occur (such as cross-ecosystem tree names in Finding 1, or test fixtures at non-workspace depths), creating pressure to weaken the gate?
2. **Caller completeness after agent edits:** Does every caller that installs — especially the line's install *after* an agent writes to the workspace — re-run `planInstall` on the mutated tree rather than reusing the admission plan?
3. **Walk parity:** Does `notTrees` walk the exact same paths where an installer can attempt to place a tree (Finding 3)?
