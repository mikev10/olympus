# Decisions: nightly-placement-2026-12-10 (amendment)

## Amendment: the backlog after R89 and R93

### D-A-BL-25: #426 and #424 are tooling, and neither needs a unit

Drafted by the nightly agent on 2026-12-10 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at c45c2a7
holds unit ids up to R108 and decision ids up to D-A-BL-24, and no
`amend/*` pull request is open, so this one is 25. It takes no unit id.
The three open unit branches (R89, R93, R106) take no unit id and no
D-A-BL id.

- **Problem:** two open issues are named nowhere under `docs/plan/`. #426
  was filed by R93's review triage (gemini-6) against
  `scripts/local-check.ts` as #418 left it. #424 was filed by R89's
  (codex-1, gemini-5) against the `/merge-unit` skill as D-TOOLING-37
  (#420) left it, and R93's review added two points to it in a comment
  (codex-3, codex-4, gemini-5). An issue with no owner is not triaged
  (`docs/plan/WORKFLOW.md`, "Issues: what stays open", rule 1).
- **Verified before deciding, on `v2` at c45c2a7, for #426:** (1)
  `changedPackages` keeps a path only when it starts with a workspace
  package's directory (`scripts/local-check.ts:523-531`), so a list of
  root files yields no package. (2) `preflight` runs the step that chooses
  entries only under `if (named.length > 0 || gate)` (`:701`), and goes on
  to `runIds(affected, ids)` (`:710`), which is the ids always run and the
  ids named (`:409-411`). `choiceNote` (`:394-406`) is not reached, so no
  step's note says the change was mapped to no entry. (3) The changed
  paths are read with `git diff --name-only` and
  `git ls-files --others --exclude-standard` (`:684`) through `git()`,
  which splits the output on line ends (`:666-670`); neither call passes
  `-z` or sets `core.quotepath`. (4) Reproduced, nothing committed: in a
  fresh repository `git ls-files --others --exclude-standard` prints a new
  file `packages/core/src/é.ts` as `"packages/core/src/\303\251.ts"`;
  `changedPackages` given that line and a package at `packages/core`
  returns no package, and given the plain path returns it; given
  `package.json`, `pnpm-lock.yaml` and `tsconfig.base.json` it returns
  none. (5) Neither `scripts/local-check.ts` nor
  `scripts/test/local-check.test.ts` matches a pattern in
  `.github/protected-paths.txt`, and neither is in a workspace package.
- **For #424:** (6) the week is summed, and the line appended, as two
  steps of the skill's text (`.claude/skills/merge-unit/SKILL.md:108-113`)
  on a ledger every worktree shares (`:92-101`); nothing makes the two one
  step. (7) The label is removed only "When every newest check is green"
  (`:141-143`); a failed check that is not on the intermittent list stops
  the skill (`:128-129`) with the label on. (8) "remove it and add it
  again, writing a ledger line first" is at `:78-80`, above the rule to
  sum the week (`:108-112`). (9) The one rule about the ledger's state is
  "A missing ledger is an empty one" (`:112`). (10) The ledger's path is
  derived from `git rev-parse --git-common-dir` (`:96`), which a second
  clone does not share. (11) Nothing outside the skill reads the ledger:
  `git grep run-driver-ledger -- scripts packages .github` finds nothing,
  so the cap is held by a session following the text and by no code.
- **Not verified:** either of #424's races by running it. Running the
  skill adds `run-driver` and starts a paid run, which the nightly agent
  never does. The five points are read from the text.
- **Chosen:** neither issue gets a unit, and each is recorded in the
  backlog section as placed outside the tables. #426 is maintainer tooling
  in one script and its test, as #385 (D-A-BL-22) and #399 (D-A-BL-24)
  were, and goes through a tooling pull request of its own. #424 is the
  skill's own file, and every change to what the cap is or how it is
  counted has been a `D-TOOLING` decision by the maintainer (D-TOOLING-11,
  -12, -18, -30, -37), so it goes through a tooling change of that kind.
- **Rejected:** (a) a unit for #426: it is one file and its test, with no
  package change. (b) A unit for #424: session tooling has no unit, and
  the decomposition's units are the runtime's; the issue itself names its
  owner as a tooling change. (c) Placing #424 with R86, which bounds the
  paid benchmark's spend from the base branch: R86 is a workflow change
  that GitHub enforces, and #424 is a ledger on the maintainer's own
  machine that no workflow can read. (d) Leaving #424 unplaced for a
  decision: who owns it is not in question. How the cap is held (a lock
  file, a script, the ledger outside the repository) is the question, and
  it belongs to the tooling change, not to the placement.
- **Reverse:** delete the backlog section from
  `docs/plan/DECOMPOSITION.md`, this file, and its row in `README.md`. No
  table row changed, so `docs/plan/STATUS.md` is the same bytes either
  way.
- **The ids:** D-A-BL-25 and no unit id. An amendment that merges after
  this one and took the same decision id needs `v2` merged in and
  `node scripts/unit-status.ts write` run again.
