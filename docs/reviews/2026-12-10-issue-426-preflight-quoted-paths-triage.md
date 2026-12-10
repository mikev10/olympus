# Triage of the external reviews of issue-426 (PR #430), 2026-12-10

The nightly cross-family review of PR #430, which closes #426. Preflight now reads changed paths with git's `-z` option, from standard output alone. It runs the entry-choosing step for a change outside every workspace package, and names those files in the step's note (`scripts/local-check.ts`). Both families counted on their first run, and neither was rerun.

| Family | Model | Outcome | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|---|---|
| codex | gpt-6-astra | counted (24,026 input tokens, floor 6,908) | 7 | 4 | 2 | 1 |
| gemini | gemini-4-neon-medium, through the subscription, nothing billed | counted (11,702 input tokens, floor 6,908) | 8 | 3 | 3 | 2 |

Both families raised five findings independently:

- codex-1 with gemini-1
- codex-3 with gemini-2
- codex-5 with gemini-3
- codex-6 with the boundary point of gemini-8
- codex-7 with the exact-prose point of gemini-8

Codex's closing prose also raised the `@olympus-ai` scope, which is gemini-7. Every reply's SHA-256 matched its manifest's `replySha256` before the headers were prepended.

How each finding was checked:

- The path-reading findings were reproduced against real git in a scratch repository: the rename, the duplicate path, and the warning git writes to standard error.
- The rest went to a subagent that was given only the finding text and the files. Its answers were then checked against the code here.
- Every mutation a finding named was run against the tests. Every fix was shown failing before it passed: each new test failed against the old code or under the mutation it exists to catch.
- The one fix that is a type change (gemini-4) was shown by the 30 call sites the type checker refused before they were filled in.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A file git pairs as a rename is printed under its new path alone, so the package it left reads as unchanged | codex, gemini (gemini-1) | holds (was there before #430) | fixed, `2a9afff` |
| codex-2 | `replaceAll('\\', '/')` reads a POSIX name holding a backslash as a path inside a package | codex | holds in part: over-attributes to a package, whose tests then run | not changed |
| codex-3 | Names read under `-z` reach the note raw, so control characters can rewrite it on a terminal | codex, gemini (gemini-2) | holds (new with `-z`) | fixed, `33f1fbd` |
| codex-4 | Non-UTF-8 name bytes decode to U+FFFD, the path of no file | codex | holds (the old reader was no better) | fixed, `2ad1934` |
| codex-5 | No test catches reading `output` for `stdout`, per-chunk decoding, or a failing git; framing is not checked | codex, gemini (gemini-3) | holds in part: the three test gaps hold; malformed framing does not | fixed, `2ad1934` |
| codex-6 | One outside file alone, and a package that chose nothing beside outside files, are untested | codex, gemini (gemini-8, in part) | holds | fixed, `554788d` |
| codex-7 | Whole-note assertions make a harmless wording change fail | codex, gemini (gemini-8, in part) | does not hold as a defect: a tradeoff | rejected |
| gemini-1 | Same as codex-1 | gemini, codex | holds | as codex-1 |
| gemini-2 | Same as codex-3 | gemini, codex | holds | as codex-3 |
| gemini-3 | The reader test passes without `-z` on a host with `core.quotePath=false`, plus codex-5's gaps; its assertion is order-sensitive | gemini, codex | holds in part: the order point does not hold | fixed, `2ad1934` |
| gemini-4 | `own` and `outside` are optional, and omitting `own` prints that the conformance package changed | gemini | holds in part: no real caller omits them | fixed, `ca399c0` |
| gemini-5 | `Changed` carries both `gate` and `own`, which could disagree | gemini | does not hold: `preflight` derives both from the same directory | rejected |
| gemini-6 | A file taken out of the index and kept on disk is printed by both git calls and counted twice | gemini | holds | fixed, `e2e1683` |
| gemini-7 | `@olympus-ai/...` in test strings breaks the no-Greek-names rule | gemini (codex in prose) | does not hold | rejected |
| gemini-8 | The five-name boundary is untested at exactly five; whole-note assertions are brittle | gemini, codex | holds in part: the boundary holds, the prose point is codex-7 | boundary fixed, `554788d` |

## codex-1 and gemini-1: a moved file

**Checked.** In a scratch repository, a 50-line file was moved with `git mv packages/api/src/x.ts docs/x.ts` and committed. `git diff --name-only -z <base>` printed `docs/x.ts` alone. With `--no-renames` it printed both paths. Rename detection is on by default (`diff.renames`), so the package the file left was not changed in preflight's reading: its tests did not run and no entry was chosen for it. The old reader had the same gap. It is fixed here because it is the same function, and the same property #426 is about: each changed path is read as git holds it.

**Changed.** `changedPaths` passes `--no-renames`. The new test moves a test file out of `packages/api` and asserts both paths are read and `api` is a changed package. It failed before the change. Commit `2a9afff`.

## codex-2: a backslash in a POSIX name

**Checked.** `outsidePackages`, `changedPackages` (unchanged since `c45c2a7`) and `preflight`'s `own` all replace `\` with `/` before matching. Git always separates path parts with `/`, so on a POSIX host a `\` in git's output is part of a name, and a root file literally named `packages\api\hidden.ts` is read as inside `packages/api`. Windows cannot create such a name, so this was not reproduced here.

**Not changed, and why.** The consequence is that the file is attributed to a package whose tests then run. That is more checking, not less. The one thing understated is that the note leaves the file out of its outside list. The normalisation predates #430 in `changedPackages` and `own`, and existing tests pass Windows-style paths to both. Removing it in `outsidePackages` alone would make the three disagree. Removing it in all three changes behaviour this PR did not set out to change, for a name only a POSIX host can hold. If the maintainer wants it, the fix is to drop the three `replaceAll` calls and the backslash cases in the existing tests.

## codex-3 and gemini-2: control characters in the note

**Checked.** Without `-z`, git quotes any name holding a control character, whatever `core.quotePath` says. Under `-z` it prints the bytes raw. `choiceNote` interpolated the outside names and the unplaced conformance names directly, and the step's note is printed to the terminal as is. A name holding ESC, CR, LF, or a bidirectional override could erase, overwrite, reorder, or forge the lines around it. The exposure is new with `-z`, so it is this PR's to close.

**Changed.** A `shown` function escapes every control (`\p{Cc}`) and bidirectional-control (`\p{Bidi_Control}`) character as `\uXXXX`. It is applied to the outside names, the unplaced names in the passing note, and the unplaced names in the refusal note. Matching still uses the raw paths. The new test feeds `\n`, ESC, CR and U+202E and asserts the escaped text and that no such character survives. It failed before the change. Commit `33f1fbd`.

## codex-4: a name that is not UTF-8

**Checked.** `Buffer.toString('utf8')` replaces an invalid byte with U+FFFD without error (checked in node). A name holding such a byte became a string naming no file. The old reader was no better: it got git's octal-escaped form.

**Changed, and the choice.** Two options were checked: keep the bytes through matching, or refuse. Keeping bytes would mean every consumer, `changedPackages` included, works in bytes. That is a rewrite of code this PR did not set out to change. Refusing is fail-closed and exact. `run` now hands back standard output as bytes, joined once whole. A new exported `nulPaths` decodes them with a fatal `TextDecoder` (`ignoreBOM`, so a leading U+FEFF is kept) and throws `git printed a changed path that is not UTF-8` on bad input. A repository holding such a name cannot run preflight until the name is fixed, which is the intended cost. Commit `2ad1934`.

## codex-5 and gemini-3: what the reader's tests could not see

**Checked.** Each mutation the reviewers named was run against the tests:

- `gitPaths` reading `ran.output` passed, since the fixture had no output on standard error.
- Deleting the `status !== 0` throw passed.
- Per-chunk decoding could not be seen with one small chunk.
- `core.quotePath` was unset on this host, so the fixture quoted as git's default does, but nothing in the test forced it.

**Changed.**

- The non-ASCII fixture sets `core.quotePath true` in its repository. Dropping `-z` now fails it (run as a mutation).
- A new test turns on `core.autocrlf`, asserts git really writes a warning to standard error for the change, and asserts `changedPaths` reads only the path. Reading `output` instead fails it (run as a mutation).
- A new test asserts `changedPaths` against a base that does not exist rejects. Deleting the throw fails it (run as a mutation).
- `nulPaths` is tested with a character split across two buffers, which reads as one character, and with an invalid byte, which is refused. Since `run` now returns bytes and only `nulPaths` decodes, per-chunk decoding can no longer be reintroduced in `run` without a type error.

Commit `2ad1934`.

**Not changed.** Codex's malformed-framing point does not hold as a defect. Git ends every `-z` record with a NUL, and no path is empty, so discarding empty records and accepting a last record with no NUL changes nothing git can print. Gemini's order point does not hold either: `changedPaths` returns git's order, and a change to that order is a behaviour change a test should notice. The rename test, whose two git calls have no fixed order relative to each other, compares sorted lists.

## codex-6 and the boundary point of gemini-8

**Checked.** `choosingFor` was tested with three outside files alone and with one beside a package. A `<= 1` threshold passed every test (run as a mutation). No note test had a package that chose nothing beside outside files. `>=` for `>` in the five-name cut, which prints `and 0 more`, passed every test (run as a mutation).

**Changed.** One test covers all three: one outside file alone, exactly five, and a package that chose nothing beside one outside file. Both mutations now fail it. Commit `554788d`.

## codex-7 and the exact-prose point of gemini-8

**Rejected.** The note is the step's whole output to its reader, so what it says, word for word, is the behaviour under test. A harmless rewording that fails these tests costs one edit to an expected string. An assertion over fragments would let a wrong or missing clause through. The review of #399 rejected the same point for the same reason (codex-5, gemini-5 there).

## gemini-4: optional fields

**Checked.** Gemini's case is real: `choiceNote` with `named: []`, `outside` given, and `own` omitted printed `no workspace package but @olympus-ai/conformance changed`. But the one production caller, `chooseEntries`, always passed both fields, and its one caller, `preflight`, always passed `outside`. The fields were optional only so existing tests could leave them out.

**Changed.** `own` and `outside` are required on `Choice`, and `outside` on `ChoiceInputs`. The type checker then refused 30 test call sites. Each was filled in with the value its case implies: `own: 1` where the conformance package changed, `0` elsewhere, and `outside: []`. All 81 tests pass unchanged in what they expect. Commit `ca399c0`.

## gemini-5: `gate` and `own`

**Rejected.** In `preflight`, `gate` is true when `changedPackages` returns the package whose directory is `packages/conformance`. `own` counts paths under `CONFORMANCE_DIR`, which is `packages/conformance`. Both read the same paths with the same prefix rule, so they agree as built. Folding `gate` into `own > 0` would be a simplification, not a fix. It would also change `choosingFor`'s inputs for no defect, so it is left.

## gemini-7: the package scope

**Rejected.** `@olympus-ai` is the workspace's existing npm scope, used throughout the repository before #430. The new tests only name packages by it. Whether the scope stays is the business of A-R46-02 (merged), not of this change.

## Acceptance

`node scripts/local-check.ts preflight` passed after each fix, and `scripts/test/local-check.test.ts` holds 81 tests: the 74 the PR brought, and 7 new. The full run's result is recorded in the PR comment that reports this triage.

No document changed. `CONTRIBUTING.md` and `README.md` describe what preflight runs, and each sentence is still true. The fixes change how the same paths are read and how names are shown in a note.
