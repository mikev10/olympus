# Amendment: files an agent obeys, and what parallel work and a migration cost

### D-A-BL-35: R128 comes before `5.0.0`; R129 and R130 come after it

Recorded on 2026-12-21, at the maintainer's request.

- **Problem.** The maintainer asked for a weekly summary of outside work to
  be checked at its sources and read against the code. Three things had no
  unit. A change can add a file that an agent or an editor runs on opening
  the repository, and the person approving it is not told. Conflicts between
  tasks built at once are recorded and not published. And no real piece of
  work has been run to learn what the line costs against an estimate.
- **Checked.** The globs of the shipped policy and of the default policy
  document were run, with the matcher the analysis uses, over the worm's
  paths: `.github/setup.js` matched, and `.claude/settings.json`,
  `.gemini/settings.json`, `.cursor/rules/setup.mdc`, `.vscode/tasks.json`,
  `.mcp.json`, `AGENTS.md` and `CLAUDE.md` did not. `CONFIG_FILE_GLOBS` was
  read and names none of them. This repository's own patterns were run over
  `.claude/skills/merge-unit/SKILL.md`, `.mcp.json`, `.vscode/tasks.json`
  and `scripts/run-external-review.ts`: none matched. `outcomes.ts` was read
  for a conflict figure: there is none, and `report.ts` has them per run.
- **Decided.**
  1. R128, M2, before `5.0.0`'s version pull request. The list is the
     runtime's and not the policy's.
  2. R129, M2, after the publish.
  3. R130, M2, after the publish, on a migration the maintainer chooses and
     under a cap the maintainer sets.
- **Rejected.**
  - *Adding the paths to the shipped policy only.* This is what was first
    recommended in conversation. A policy already written would not gain
    them, and one line removed would turn them off.
  - *Refusing such a change.* A person may want one; escalating is what
    every other protected path does.
  - *Lowering `maxParallelTasks` now.* The figures that suggest it are
    another company's, on its own tasks.
  - *A calculator of savings in the product.* It would publish an assumption
    beside figures the runtime derived.
- **Not verified.** No run was made that plants one of these files, so that
  the merge goes unremarked is read from the code and the matcher. Whether a
  conflict can be tied to the build call it discarded, and how the analysis
  reads a change of test runner, are each checked first by their unit.
- **Reverse.** Delete the three rows, their sections and the backlog section
  above them, the sentences naming D-A-BL-35 in "The order to daily use",
  and this file; remove the index row; run
  `node scripts/unit-status.ts write`.
