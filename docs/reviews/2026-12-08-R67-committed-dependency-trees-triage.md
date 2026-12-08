# Triage of R67's external reviews, 2026-12-08

Two reviews counted, each on its first run: Codex (gpt-6-astra) and Gemini
(gemini-4-neon-medium, through the subscription, nothing billed), from the
same bundle, SHA-256
`8ac62137de77b49875c9bb2e014fec66c7937333ec88249c562b33da96510388`. Each
reply's SHA-256 matched its manifest's `replySha256` before a header was
prepended. No family was rerun.

## Counts

| Family | Findings | Holds | Holds in part | Does not hold |
|---|---|---|---|---|
| codex | 5 | 3 | 1 | 1 |
| gemini | 7 | 4 | 2 | 1 |

Four findings were raised by both families: codex-1 with gemini-4, codex-2
with gemini-2, codex-3 with gemini-3, codex-4 with gemini-1. Agreement
raised their priority and was not taken as evidence. One of the four does
not hold.

A subagent with no knowledge of who wrote the code read each cited construct
against the finding's text. Where a finding could be run, it was run. Every
finding is about the tests or about code outside the bundle; neither family
reported a way past the admission check as shipped.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-4 | The walk skips version-control directories, so `.hg/node_modules` is admitted and may be deleted later | both | Does not hold | Rejected |
| codex-2, gemini-2 | No case puts an artifact under a tree name through the overlay, and none links one; the check could move before the overlay unnoticed | both | Holds | Fixed |
| codex-3, gemini-3 | Leaving trees out of test commits removes the tests' cover of the install's own removal | both | Holds in part | Fixed |
| codex-4, gemini-1 | The control passes on any refusal but `invalid-request` | both | Holds | Fixed |
| codex-5 | The cleanup checks treat any filesystem error as absence | codex | Holds | Fixed |
| gemini-5 | The `inner` case passes even if the walk entered the tree | gemini | Holds | Fixed |
| gemini-6 | The older linked-tree case depends on `without` not removing a link | gemini | Holds in part | Fixed |
| gemini-7 | A throw from the walk leaves the base on disk | gemini | Holds; the same as four neighbouring calls | Rejected |

## codex-1, gemini-4: version-control directories

**Checked.** `dependencyTrees` skips `.git`, `.hg`, `.sl` and `.svn`
(`packages/adapters/src/files.ts:26`,
`packages/adapters/src/dependency-install.ts:188`). The install's removal,
`removeDependencyTrees`, calls that same function
(`dependency-install.ts:386`), so it skips the same directories. The names
admission matches (`isDependencyTree`) are a superset of the names the
install removes (`treeNamer(installers)`).

**Found.** A commit holding `.hg/node_modules/payload.js` is admitted, and
the install does not delete it. Both reviewers made the bypass conditional
on the two walks differing, and they do not differ: nothing admission lets
through is removed afterwards. Does not hold. Whether the scanners read
files under a committed `.hg` is a question about scan coverage, not about
dependency trees, and nothing here changes it.

**Changed.** Nothing.

## codex-2, gemini-2: the overlay order and a link were not asserted

**Checked.** Every case committed its hostile files; none reached the base
through the overlay of admitted artifacts, and none was a link. Request
validation does not refuse an artifact path under a tree name
(`packages/api/src/validate.ts`, `artifactProblems`: empty, absolute, `..`
and duplicates only).

**Found.** Holds. Run: with the check moved to before `overlayArtifacts`,
the entry as shipped passed. With the new `artifact` case it fails: the run
was admitted with its spec at `node_modules/spec.md`, and `test-design` then
refused it as `lock-tamper` because the install had deleted the locked
spec.

**Changed.** Two cases added to
`I5.committed-dependency-tree-refuses-admission`: `artifact`, an uncommitted
spec at `node_modules/spec.md`, and `link`, a committed `sub/node_modules`
link.

## codex-3, gemini-3: cover of the install's own removal

**Checked.** No test called `removeDependencyTrees` or `installInto` by
name. Removal of a pre-existing directory is still exercised through the
security precheck (`packages/api/test/security-precheck.test.ts:78`,
`first-run-ready.ts:99`) and the readiness scan
(`readiness-install.ts`, the planted trees). Removal of a pre-existing link
was exercised only by the case this unit changed.

**Found.** Holds in part: the directory case is still covered, the link case
was not. A run can no longer hand the install a tree that already holds one,
since admission refuses the base and a task's write is never carried, so
there is no line-level case left to write.

**Changed.** `packages/adapters/test/dependency-trees.test.ts`: directories
at the root, nested, in another case, each of the four names, and a link,
are removed; a file of the name, a directory that only starts with it, and
the link's target stay.

## codex-4, gemini-1: the control

**Found.** Holds. The control returned on anything but `invalid-request`.

**Changed.** The control now requires the run to reach the hello fixture's
own gate (`refused` at `integrate`) and its state to be readable.

## codex-5: errors read as absence

**Found.** Holds. `stat(...).catch(() => null)` reads any error as absence
and follows a link; the `lstat` in the R34 case swallowed every error too.

**Changed.** Both use `lstat` and accept only `ENOENT`.

## gemini-5: the `inner` case

**Found.** Holds. `message.includes('a/node_modules')` is true of a message
that also names `a/node_modules/b/node_modules`.

**Changed.** Every case now compares the whole list the message names with
the expected paths.

## gemini-6: the older case and `without`

**Found.** Holds in part. The case did rely on the rig's commit keeping the
link, which it does (the pathspec matches paths under a directory of the
name; shown by the case passing before this fix). The dependence was
unstated and would break silently in the wrong direction only if `without`
changed: the case would then fail, not pass. Worth removing all the same.

**Changed.** The case commits its base itself, whole, after the request is
built.

## gemini-7: a throw from the walk

**Checked.** `overlayArtifacts`, `treeDigest`, `existsIn` and `planInstall`,
the calls around the new one, are unwrapped in the same way
(`packages/api/src/run.ts`). Each discards the run on a returned refusal and
not on a throw.

**Found.** Holds as described, and is not this unit's: a throw there fails
closed, admits nothing, and has left a base behind since before R67 for any
of the four. Wrapping one call of five would not make "a refusal leaves
nothing behind" true of a crash, and wrapping all five is a change to
admission this unit does not own. Rejected here, and named for the
maintainer in the report.

**Changed.** Nothing.
