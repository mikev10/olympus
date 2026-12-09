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