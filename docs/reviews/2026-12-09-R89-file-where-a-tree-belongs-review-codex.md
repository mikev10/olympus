# External review of R89, codex, 2026-12-09

The codex family's review of R89 (the install's plan refuses a file where a dependency tree belongs), as the runner wrote it. The triage is `2026-12-09-R89-file-where-a-tree-belongs-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (the merge-unit ledger read without a lock) paired with gemini-5; codex-2 (`site-packages` uncovered) with gemini-4.2; codex-3 (five paths named) with gemini-6 and gemini-4.3. Codex's closing note on the framing (a `docs/.venv` file in an npm repository refused) is gemini-1's finding, which codex labelled a tradeoff rather than numbering.
- **Date:** 2026-12-09
- **Bundle:** `2026-12-09-R89-file-where-a-tree-belongs-review-bundle.txt`, SHA-256 `e0e59620ea3882f95e79bff3fc91f50a12135c64dc0fc7e189184ef3ee9f4fec`, base `993e979` (`reviewed/R42`), head `ce82cf8` (the R89 branch as shipped, with v2 merged in). It held the changeset, the merge-unit skill, the README, and five source and test files; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and the lockfile were excluded. Prompt: `2026-12-09-R89-file-where-a-tree-belongs-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior project context and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2 (by mutation), 6 and 7 answered; items 3, 4 and 5 not answered as separate findings (item 4 dismissed in one line under sound mechanisms).
- **Citations:** line numbers are positions in the bundle's new side, not in the repository, and were treated as hints.

---

BASE: reviewed/R42
HEAD: ce82cf8
packages/readiness/test/faults.test.ts
7e41f31ee789503ba75b171ae0dc5b4b

No prior project context; no lookups performed. I reviewed the supplied inline bundle. The caller implementations, `treeNamer`, `VCS_DIRECTORIES`, and test harness implementations are absent, so some end-to-end properties cannot be established.

1. **.claude/skills/merge-unit/SKILL.md:108 — factually wrong — medium — The shared ledger does not prevent concurrent sessions exceeding the cap.**  
   At $7.60, two sessions can both read the ledger, calculate $8.00 including their next run, then each append and launch. Actual spending becomes $8.40 without either asking. Writing before launching protects against interruption, but does not make checking and reserving the remaining budget atomic. The text consistently states $8; the enforcement procedure is the problem.  
   **Resolve:** require an exclusive lock around reading, checking, and recording the reservation, with an explicit stop if locking or reading fails.

2. **packages/api/test/install.test.ts:76; packages/conformance/src/registry/committed-trees.ts:121 — factually wrong — medium — The assertions permit narrowing away one explicitly protected tree name.**  
   A realistic mutation is to change the new `planInstall` scan to:
   ```ts
   const blocking = (await notTrees(
     tree,
     name => name.toLowerCase() !== 'site-packages' && treeNamer(installers)(name),
   )).sort();
   ```
   Every new refusal fixture shown still passes: the unit fixture covers `node_modules`, `.venv`, and `__pycache__`; conformance covers only `node_modules`; readiness covers only root `node_modules`. An otherwise installable repository containing a regular file at `site-packages` now escapes the promised refusal. This is a coverage defect, not a demonstrated bypass in the current implementation.  
   **Resolve:** exercise every protected name, including mixed case and nesting, through `planInstall`, and verify that deleting each name’s protection fails an assertion.

3. **packages/adapters/src/dependency-install.ts:173 — factually wrong — low — The refusal does not name every blocking path.**  
   With a valid installing lockfile and regular files at `a/node_modules` through `f/node_modules`, the reason lists only the first five and says “and 1 more.” The run is safely refused, but the stated diagnostic contract—and the unit test’s “naming every path” claim—is not satisfied.  
   **Resolve:** return the complete blocking-path list, optionally retaining a shortened prose summary, and test more than five blockers.

The following mechanisms look sound within the visible code:

- The refusal occurs after earlier refusal outcomes and after the `none` outcome. Repositories with nothing to install retain that outcome.
- `notTrees` tests filesystem entry types directly. It descends into ordinary directories and stops at recognized tree directories and links. Stopping there is appropriate **provided removal deletes those entire entries before placement**.
- The new conformance assertion is not tautological: it calls `startRun`, checks the specific refusal and paths, checks base disposal, and includes a control that reaches integrate. Its visible body does not turn thrown exceptions into passes.
- TypeScript casts, declaration merging, and erased generics are not repository-controlled escape hatches under the stated threat model. Runtime-selected components are trusted.

The broader adversarial question remains only partially answerable from this bundle. Both walkers skip `VCS_DIRECTORIES` and do not traverse ordinary symlinks. Establishing an exploit requires knowing those excluded names, how snapshots preserve links, and whether placement or dependency resolution can reach excluded content. Likewise, the ordering of removal, planning, and placement in admission, drafting, readiness, and each check is not shown. I would inspect those implementations before asserting either a bypass or end-to-end safety.

The framing also combines two different requirements: refusing **every reserved-name file** and refusing **actual placement collisions**. An npm repository containing a documentation fixture at `docs/.venv` is harmless if the install only writes root `node_modules`, yet the shown unit test explicitly requires refusing it. That is a conservative policy tradeoff, not an accidental implementation defect. Keeping that distinction explicit would reduce pressure to weaken a security rule merely because its explanation overstates where installation actually writes.