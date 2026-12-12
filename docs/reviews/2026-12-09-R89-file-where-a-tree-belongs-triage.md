# Triage of R89's external reviews, 2026-12-09

Two reviews, both `counted`, no reruns: codex (`gpt-6-astra`, 31,810 input
tokens against a floor of 13,338) and gemini (`gemini-4-neon-medium` through
the Antigravity CLI on the subscription, 20,650 against 13,338, nothing
billed). Both replies matched their manifests' `replySha256` before their
headers were added.

**Counts.** Codex: 3 findings, of which 1 holds (tooling, filed), 2 hold in part.
Gemini: 6 findings. Five are numbered findings with sub-points counted
separately, so 10 points: 3 hold, 3 hold in part, 2 do not hold, and 2 hold
but are tooling (filed). Raised by both families: 3 mechanisms (the ledger
lock, `site-packages` coverage, the five-path cap). Did not hold: 2, both
gemini's.

Every finding was checked against the code on `unit/r89`, with a
fresh-context subagent checking the code findings independently, and the
coverage findings were tested by mutation.

| Finding | Restatement | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| gemini-1 | The plan tests every installer's names, so an npm repository with a `.venv` file is refused with a false reason | gemini; codex as a framing note | holds | fixed: the installing installer's names only |
| codex-2 / gemini-4.2 | No test covers `site-packages`; skipping it passes | both | holds in part | fixed: pip case with all three Python names |
| codex-3 / gemini-6 / gemini-4.3 | The refusal names five paths, while tests and docs say each; no test past five | both | holds in part | fixed: wording corrected, seven-file test |
| gemini-2 | No test has a link named as a tree; dropping the link guard passes | gemini | holds | fixed: junction case |
| gemini-3 | A version-control directory hides a file from the walk, and placement throws | gemini | does not hold | none |
| gemini-4.1 | The line's install could reuse the admission plan | gemini | does not hold | none |
| codex-1 / gemini-5.3 | The merge-unit ledger is read and appended without a lock | both | holds | tooling: #424 |
| gemini-5.1 | `run-driver` stays on after a failed paid run, so a later push runs unrecorded | gemini | holds | tooling: #424 |
| gemini-5.2 | The re-trigger step comes before the cap check | gemini | holds in part | tooling: #424 |

## gemini-1: the installing installer's names only

**Checked.** `planInstall` called `notTrees(tree, treeNamer(installers))`
with every installer's names. `runInstall` reports the trees an install wrote
under `treeNamer([installer])`. npm and pnpm run with `--ignore-scripts`, pip
installs into `.venv`, and `inputFiles` copies only declared files from
directories not named as trees. So an npm install writes no outermost
`.venv`, `site-packages` or `__pycache__`, and a file of one of those names is
in no npm install's way. The refusal's reason ("the install from
package-lock.json cannot place its tree there") was false for it. Codex made
the same point about `docs/.venv` in its note on the framing.

**Choice.** Narrow to `treeNamer([installer])`. The rejected option was to
keep every name and correct the reason. That refuses harmless polyglot
repositories, such as a pipenv `.venv` file beside a `package-lock.json`, and
the reviewers named the pressure that puts on the check. If an installer ever
wrote another stack's tree, placement would throw as before R89, which fails
closed. This revises D-R89-03, recorded in D-R89-05.

**Shown failing first.** Two new tests (pip names refused, npm's `.venv` not
refused) failed against the old code and pass now.

## codex-2, gemini-4.2: `site-packages`

**Holds in part.** No test held `site-packages`, and a mutation skipping it
passed. Gemini's second mutation, hardcoding `node_modules`, was already
caught by the unit test's `.venv` and `__pycache__` cases (subagent finding D).
**Fixed.** A pip case holds `.venv`, `lib/__pycache__` and `x/Site-Packages`.
The `site-packages` mutation now fails it.

## codex-3, gemini-6, gemini-4.3: five paths

**Holds in part.** The cap is the plan's own convention (`NAMED`, as for
unhashed packages), and the refused run is refused either way. What was false
was "every path" and "each path" in the test title, the README and the
changeset. Rejected: naming every path, since the repository chooses how many
there are and an unbounded reason is not owed. **Fixed.** The wording is
corrected and a seven-file test pins "and 2 more".

## gemini-2: a link named as a tree

**Holds.** No R89 test had a link. **Fixed.** A junction (`src/node_modules` to
`vendor`, which needs no privilege on Windows) is planned as `install`. With the
link guard dropped from `notTrees`, the case fails.

## gemini-3: version-control directories

**Does not hold.** `VCS_DIRECTORIES` is `.git`, `.hg`, `.sl`, `.svn`, and
`notTrees` skips them as the removal does. But `inputFiles` skips them too, so
no manifest under one is copied into the install's work copy. The install
writes no tree there and nothing is placed there, so the throw cannot occur.
The committed-content half of the finding is R67's rejected codex-1 and
gemini-4.

## gemini-4.1: reusing the admission plan

**Does not hold.** `installInto` calls `planInstall` itself
(`packages/api/src/install.ts:119`) at every install (`line.ts:609`, `:1727`,
`:1884`). A task's write of a file named as a tree is never carried:
`inDependencyTree` matches any path segment, the last included
(`packages/api/src/workspace.ts:346`).

## codex-1, gemini-5: the merge-unit skill

**Hold.** These are in the D-TOOLING-37 change that rode in the range. The
ledger's read, check and append take no lock. The label is removed only on
green. The re-trigger step (lines 77–81) names the ledger line and not the cap
check below it. Session tooling has no unit, so these are filed as
[#424](https://github.com/mikev10/olympus/issues/424) for a tooling change,
not fixed on a unit branch.

## Framing (item 7)

Gemini's three better questions were false-positive pressure, callers after
agent edits, and walk parity. They are answered above by gemini-1, gemini-4.1
and gemini-3. Codex's note on the framing is gemini-1.
