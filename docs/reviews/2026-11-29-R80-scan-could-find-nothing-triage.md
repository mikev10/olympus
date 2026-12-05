# Triage of the external reviews of R80, 2026-11-29

Both families' runs counted on the first attempt; no run was rerun. Each reply's
SHA-256 matched its manifest's `replySha256` before its header was added.

**Counts.** Codex raised 3 findings: all 3 hold. Gemini raised 7: 4 hold, 3 hold
in part, and within those three parts did not hold (the minified-file half of
gemini-1, `disabledRules` in gemini-3, and the symlink construction in
gemini-4). Three findings were raised by both families. Six fixes were applied;
two findings are recorded as a known limit under issue #321.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-3, gemini-3 (first part) | A finding at the seeded file's name satisfies the proof whatever it is a finding of | both | holds | fixed |
| codex-2, gemini-4 (first part) | The scanned tree's manifests decide what source the scan must have read, so removing one turns the check off | both | holds | fixed |
| gemini-1 | Semgrep leaves a source file over 1 MB, or a minified one, out of the scan with no error | gemini | holds for size; does not hold for minified | fixed for size |
| gemini-5 | In-tree scanner files and the seeded file's name are matched by exact case | gemini | holds | fixed |
| gemini-6 | A unit test of proof removal runs over a tree with no finding | gemini | holds | fixed |
| gemini-7 | The line-level assertion merges every `verify` iteration into one map; no `verify` case for the secret scan | gemini | holds in part | fixed for iterations; the secret-scan case is not added |
| codex-1, gemini-2 | One scanned source file satisfies the coverage check for the whole tree | both | holds | known limit, issue #321 |
| gemini-3 (path allowlists) | A path allowlist that spares the root hides every subdirectory and still reports the seeded secret | gemini | holds | known limit, issue #321 |
| gemini-3 (`disabledRules`) | `[extend] disabledRules` blinds the default rules and still passes | gemini | does not hold as stated | none |
| gemini-4 (symlinks, case, nested manifests) | Source behind a link, with an upper-case extension, or under a nested manifest is not counted | gemini | does not hold for links; holds for the other two | none for links; the rest join #321 |

Each finding that could be run was run against the pinned images with the
runtime's own arguments, and a test was written for each fix and shown failing
before the fix. A reader with fresh context, given the claims and the files and
nothing about who wrote the code, checked the claims that are about what the
code says: it confirmed codex-1, the pooling in gemini-2, the link and case
behaviour in gemini-4, the root-only manifest lookup, and that
`gitleaksRulesProblem` reads no allowlist.

The six fixes are in one commit, not one each as the triage skill asks: three
of them change `scanTree` in the same few lines and were written together.

## codex-3, gemini-3: what proves the secret scan

**Run.** gitleaks 8.21.2 over a tree holding the seeded file and a second
token, under codex's configuration (`[extend] useDefault = true`, an allowlist
of `ghp_[0-9A-Za-z]{36}`, and a rule `token-label` matching `TOKEN=`): the
report holds `token-label` at `runtime-scan-proof.txt` and nothing else. The
proof was satisfied and the tree's token suppressed.

**Changed.** `SecurityScanner.proof` declares the fingerprint of the finding its
default rule makes of the seeded secret, and `unableToFind` requires a finding
at the file with that fingerprint. `I5.secret-scan-that-cannot-find-is-refused`
runs codex's configuration on the real image and expects a refusal. Unit test
`codex-3` failed before the change.

## codex-2, gemini-4: who names the stack

**Checked.** `scanTree` called `stackSource(scratch.tree)`, the copy of the tree
a task wrote. D-R80-01 recorded that a change removing its manifest turns the
check off at `verify`, and reasoned the rules were already held to the base. That
reasoning fails where the base holds no source: its scan passes with nothing to
have read, the change writes the first source file and drops the manifest, and
`verify` reads nothing and passes.

**Changed.** `ScanOptions.stack` is the tree whose manifests name the stack. The
line passes the run's base, which no task writes; the sweep passes the tree it
materialized. Unit test `codex-2` failed before the change. D-R80-01 is
corrected in D-R80-09.

## gemini-1: files Semgrep skips by size

**Run.** A 1.3 MB `.ts` file holding `eval(x)` beside a small one: Semgrep
1.95.0 exits 0, `errors` is empty, and the file is in neither `results` nor
`paths.scanned`. With `--max-target-bytes 0` it is in both. A 17 KB file on one
line was scanned and its sink reported, so the minified half does not hold for
this image.

**Changed.** The scanner's arguments carry `--max-target-bytes 0`.
`I5.static-analysis-skips-no-directory-of-its-own-accord` holds a sink in a
file over 1 MB. It is the same fault as the built-in ignore list: the scanner
skipping by a rule of its own.

## gemini-5: case

**Run.** On this host, Windows with Docker Desktop, a tree holding
`.GITLEAKSIGNORE` naming a token's line: the container reads it as
`.gitleaksignore`, and the report holds the seeded finding and not the tree's.
`setAsideNamed` matched names exactly, so it left the file where it was. That
predates R80. R80's own writes made it this unit's: a tree holding
`.SEMGREPIGNORE` or `RUNTIME-SCAN-PROOF.TXT` made the runtime's exclusive write
throw on such a host.

**Changed.** `setAsideNamed` and the seeded file's clash check compare by lower
case. Unit test `gemini-5` failed before the change.

## gemini-6 and gemini-7: the tests

`a secret scan reports the tree's findings…` ran over a tree with no finding;
a second test now seeds one and expects exactly it. The line-level assertion
keeps one map per `verify` iteration and requires the refusal in every one. A
`verify` case for the secret scan is not added: the configuration is locked, so
the only refusal `verify` can add is the seeded file's name, which the unit
test and `I5.secret-scan-that-cannot-find-is-refused` cover at the scan.

## codex-1, gemini-2, and gemini-3's path allowlists: known limit

**Checked.** `unableToFind` passes when one file of `source` is in the scanned
list, and `source` pools every stack the tree declares. **Run.**
`[allowlist] paths = ['''/''']` over a tree with a token in `sub/app.py`: the
report holds the seeded finding alone.

Both hold. Both ask for coverage of each file, which is past what the
maintainer confirmed for this unit (A-R80-01, decision 1: refuse when none of
the source was scanned) and would refuse rule sets admitted today, such as
`languages: [typescript]` on a repository with one `.js` configuration file.
Neither is in a change's reach: the rules are locked and held to the base
before a task runs. No open unit owns security scanning, so issue #321 holds
them, with the nested-manifest and upper-case-extension cases of gemini-4
(D-R80-12).

## gemini-3: `disabledRules`

**Run**, before the review, for A-R80-01: `[extend] useDefault = true` with
`disabledRules = ["github-pat"]` still reports the token under gitleaks 8.21.2
with the runtime's arguments. The construction that adds a rule of its own to
report the seeded file is codex-3, and is fixed.

## gemini-4: links

`filesWith` counts neither a link nor what is behind one. A source file in the
tree is a real file somewhere in it and is counted there; a link to a path
outside the tree is copied as a link and points at nothing in the sandbox. No
construction leaves real source uncounted.
