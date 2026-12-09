# Triage of the external reviews of issue-408 (PR #419), 2026-12-09

The nightly cross-family review of PR #419, which closes #408: when GitHub answers `403` to the change's tree and the accepted change adds or edits a file under `.github/workflows/`, `integrate` now names the "Workflows: Read and write" permission and the files, and keeps GitHub's answer (`packages/api/src/integrate.ts`). Both families counted on their first run; neither was rerun.

| Family | Model | Outcome | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|---|---|
| codex | gpt-6-astra | counted (23,638 input tokens, floor 6,625) | 5 | 2 | 2 | 1 |
| gemini | gemini-4-neon-medium, through the subscription, nothing billed | counted (11,463 input tokens, floor 6,625) | 6 | 4 | 1 | 1 |

Raised by both families: four findings, in whole or in part (codex-2 with gemini-1, codex-4 with gemini-2, codex-5 with gemini-4, codex-3 with gemini-6). Every reply's SHA-256 matched its manifest's `replySha256` before the headers were prepended. Each finding was checked by a subagent given only the finding text and the files, which ran every mutation a finding named against the tests, and then against the code here. Every new test was shown failing under the mutation it exists to catch.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | `#call` keeps only the first 300 characters of GitHub's answer, so the refusal does not keep it "whole" | codex | holds in part: the slice predates #419; the new comment's "whole" overclaims | comment corrected |
| codex-2 | No test shows the rewording applies only to the change's tree, not to the tests tree, the branch or the pull request | codex, gemini (gemini-1) | holds | fixed |
| codex-3 | Paths and GitHub's text are put into the message raw, so a path with a newline can write lines of its own | codex, gemini (gemini-6, in part) | holds in part: true of every path in `integrate`'s errors, and of this one no more | no change |
| codex-4 | No test of a workflow-only change, or of one that adds one workflow file and removes another | codex, gemini (gemini-2) | holds | fixed |
| codex-5 | The test pins the `, ` join of the files | codex, gemini (gemini-4, in part) | does not hold as a defect: a tradeoff | rejected |
| gemini-1 | Same as codex-2 | gemini, codex | holds | fixed |
| gemini-2 | Same as codex-4, its mixed case | gemini, codex | holds | fixed |
| gemini-3 | Reading `403` from the message, not the status, passes every test | gemini | holds | fixed |
| gemini-4 | Whole-message `toBe` assertions break on a harmless rewording | gemini, codex (in part) | does not hold as a defect | rejected |
| gemini-5 | Dropping the trailing `/` from `WORKFLOWS_DIR` passes every test | gemini | holds | fixed |
| gemini-6 | Raw paths, and "Workflows: Read and write" is fine-grained wording where classic tokens say `workflow` | gemini, codex (in part) | holds in part, as codex-3; the wording point does not hold | no change |

## codex-2 and gemini-1: where the rewording applies

**Checked.** Every test's `403` came from the change's `POST /git/trees`, and every test shipped no locked tests. Two mutations passed all tests: wrapping the whole of `open` in the same `.catch`, and adding it to the earlier tests-tree call. Either one would make a `403` on `POST /pulls`, after the branch exists, read as "refused the change's tree" and "created no branch and no pull request".

**Changed.** The test helper `behind` can now refuse any request, and `workflowRun` can ship a locked test. There are two new tests: `a 403 after the change's tree, for the branch or the pull request, is GitHub's answer and nothing more`, which covers `POST /git/refs` and `POST /pulls`, and `a 403 for the tree of the locked tests, before the change's, is GitHub's answer and nothing more`. Each mutation now fails them. Commit `b1c2d95`.

## codex-4 and gemini-2: a workflow-only change, and a mixed one

**Checked.** Two mutations passed all tests. One guards on "some workflow file is added or edited" but names every workflow path, removed ones included. The other returns early when the diff has one entry. Removing the `removed` filter outright was already caught by an existing test.

**Changed.** There are two new tests: `a change of one workflow file alone, refused, names the permission and the file`, and `a refused change that adds one workflow file and removes another names only the one it adds`. Each mutation now fails one. Commit `b1c2d95`.

## gemini-3: the status decides, not the text

**Checked.** Replacing `error.status !== 403` with `!error.message.includes('403')` passed every test, because the `422` test's answer did not contain "403".

**Changed.** The new test `another refusal whose answer mentions 403 is still not put down to the permission: the status decides` answers `422` with a message containing "403", and that mutation now fails it. Commit `b1c2d95`.

## gemini-5: the workflows directory's boundary

**Checked.** Dropping the trailing `/` from `WORKFLOWS_DIR` passed every test.

**Changed.** The new test `a 403 for a file under a sibling of the workflows directory is GitHub's answer and nothing more` adds `.github/workflows-other/ci.yml`, and that mutation now fails it. Commit `b1c2d95`.

## codex-1: GitHub's answer, cut at 300 characters

**Checked.** `#call` keeps `text.slice(0, 300)` of every failed answer. The slice is in `993e979` at the same place, so #419 did not introduce it. The new doc comment on `treeRefusal` said the refusal "keeps GitHub's answer whole", which is false past 300 characters. The changeset and the PR body say it "still carries GitHub's own answer", which is true of what `#call` kept.

**Changed.** The comment now says the refusal keeps GitHub's answer as the request recorded it, its first 300 characters. Commit `0eca6b5`. The slice itself is left alone. It applies to every error `integrate` raises, it predates #419, and #408 asked for none of it. If the maintainer wants the whole body kept, that change belongs to all of `#call`, not to this refusal.

## codex-3 and gemini-6: raw paths in the message

**Checked.** Accepted-diff paths come from a walk of the verified tree (`packages/adapters/src/files.ts`, `walkTree`). Nothing found refuses a control character in a path. So a workflow path containing a newline would put a line break in this message. The same is true of every other error in `integrate.ts` that names a path: `${test.path} is an acceptance test the run locked ...`, `${change.path} is in the accepted diff and not in the tree ...`, and the rest. GitHub's answer is appended raw by `#call` for every request, as before. A thrown `open` error propagates out of the `integrate` station. The subagent found task failures kept as untrusted detail and found no path into a prompt, but it did not trace the halt handler to the end.

**No change in #419.** Escaping only the paths in this message would leave the same exposure in every other path-naming error beside it, and would make this one message read differently from the rest. The defect, where it is one, is that diff paths are never checked for control characters. That belongs where paths are admitted, not in one diagnostic. Recommendation for the maintainer: open an issue for refusing control characters in accepted-diff paths at the point the diff is built, and confirm that a halt reason never enters a prompt.

## gemini-6, the wording point

Does not hold. `README.md` documents a fine-grained token with "Workflows: Read and write" for `integrate`, as does `docs/proof/r42/github-answers.md`. The message uses the token kind the project documents.

## codex-5 and gemini-4: exact assertions

Rejected. The two `toBe` assertions on the passed-through refusals are the only way to show the message is GitHub's answer *and nothing more*, which is what those tests claim. A `toContain` would pass a message that had the permission hint added. The `, ` join is sorted by `treeRefusal` itself (`.sort()`), so the order is the function's contract, not an accident. A deliberate change to the format edits the test with it.

## Fixes

Two commits on `agent/issue-408`, each after `node scripts/local-check.ts preflight` passed on it:

- `b1c2d95`: six tests and the helpers they need, for codex-2, codex-4, gemini-1, gemini-2, gemini-3 and gemini-5
- `0eca6b5`: the `treeRefusal` comment, for codex-1

Files: `packages/api/test/integrate.test.ts` and `packages/api/src/integrate.ts`, where only a comment changed. The existing changeset `.changeset/issue-408-workflows-refusal.md` already covers `@olympus-ai/api`, and its wording stays true. No document under `README.md`, `CONTRIBUTING.md`, `CLAUDE.md` or `docs/plan/` describes `treeRefusal`, so none needed a change.
