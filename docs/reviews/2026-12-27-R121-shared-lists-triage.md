# Triage of the external reviews of R121, 2026-12-27

Reviews: `2026-12-27-R121-shared-lists-review-codex.md` (gpt-6-sol) and
`2026-12-27-R121-shared-lists-review-gemini.md` (gemini-4-neon). Both runs were
`counted`, and each reply's SHA-256 matches its manifest's `replySha256` in
5871c06d. No family was rerun.

**Counts.** Codex raised 6 findings and Gemini 7. Four were raised by both
families: codex-1/gemini-2, codex-3/gemini-6, codex-5/gemini-3 (part 1), and
codex-6/gemini-4.

- Holds, fixed on this branch: 8 findings. Six of them are both families'
  (three pairs): codex-1, codex-2, codex-3, codex-4, codex-5; gemini-1,
  gemini-2, gemini-3 (parts 1 and 2), gemini-5, gemini-6.
- Does not hold as a defect: the rest of gemini-3 (the controls' fixed
  patterns).
- Holds, belongs elsewhere: codex-6 and gemini-4 (working rule 8, from the
  amendment that rode in the range).
- Does not hold: gemini-7, and the framing point in codex's closing
  paragraph, which is out of scope.

Each finding was checked by a verifier with fresh context, given the
finding's text and the files it cites. The verifier read the code and ran
what could be run, for example `Dirent.isFile()` on a symlink on this host.
Its answer is evidence for the verdict below, not the verdict itself.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-2 | A file under `units/` that is not a direct `<id>.ts` (a subdirectory, `.tsx`, `.mts`) is never loaded and never reported. The directory test checks its own glob, not what the registry gathered. | both | holds (the narrowed-literal case in gemini-2 is caught by the isolation check) | fixed |
| codex-2 | The property test only exercises two units appended at the end. | codex | holds | fixed |
| codex-3 / gemini-6 | `isAssertion` accepts any object with an id and a kind. | both | holds in part: the gate still fails later (see below) | fixed |
| codex-4 | Only the first of each marker is read, and a record-shaped line outside the blocks passes `check`. | codex | holds (as an extra line only) | fixed |
| codex-5 / gemini-3.1 | The test detects the gather by an exact substring (matches a commented-out line, misses a reformat). Nothing checks the other nine spreads. | both | holds | fixed |
| gemini-3.2 | The merged files are checked by substring, not by `check`. | gemini | holds | fixed |
| gemini-3.3 | `git()` returns stdout and stderr together, and that is used as a tree id. | gemini | holds (bites only on stderr text with exit 0) | fixed |
| gemini-3, the rest | The negative controls hard-code the filler and anchor patterns. | gemini | does not hold as a defect | rejected |
| gemini-1 | A symlink under `units/` is skipped by the isolation check, and a path is compared unresolved, so a link out of the package passes. | gemini | holds | fixed |
| gemini-5 | A glob whose directory does not exist expands to nothing, where a static import to nothing is a problem. | gemini | holds | fixed |
| gemini-7 | Unit ids with a third part (`R5c`) render and then fail to parse. | gemini | does not hold | rejected |
| codex-6 / gemini-4 | Working rule 8 as widened still leaves some ways to change what is published. | both | holds in part; not R121's | recorded, issue filed |
| codex, closing | A layout check cannot prove an assertion fails when its capability is deleted. | codex | true, and outside this unit | rejected as out of scope |

## codex-1 / gemini-2: files the gather never loads

**Checked:** `src/registry/units.ts:10` globs `./units/*.ts`.
`test/kit/units.test.ts` compared its own glob with a listing filtered to
names ending `.ts`. So `units/R122/index.ts`, `units/R122.mts` and
`units/R122.tsx` appear in neither list, and their entries are absent with no
failure. The verifier confirmed this by reading. Gemini's first construction
narrows the glob in `units.ts` to a literal path. The isolation check already
refuses that, because its pattern rule requires `*.ts`, so that part is caught
today. A filter applied to the modules after the glob would not be caught.

**Fix:** `src/registry/units.ts` now exports `UNIT_FILES`, the file names the
registry actually gathered. The test compares them with the unfiltered
directory listing, and refuses any entry that is not a regular file named
`<unit id>.ts`. So a subdirectory, another extension, or a file the gather
dropped each fail.

## codex-2: only the tail of each file is exercised

**Checked:** every scenario used `placed()`, which appends two new `R` ids.
A layout that separated only the last units, or only `R` units, would pass.

**Fix:** the scenario also runs over the decomposition's first two units, in
the first table, as if both were open and had no record yet. So the head of
each file, and a unit id of another letter, are held to the property too.

## codex-3 / gemini-6: the loose assertion check

**Checked:** `isAssertion` checks `id` and `kind` only. What the gate does
with such an object was traced. A local entry with no `run` throws at
`await assertion.run()` in `test/registry/entries.ts`. An external one with
no `package` or `file` is refused by reconciliation (`package-unknown`, or a
file mismatch) in `src/kit/reconcile.ts`. So the gate already fails, later
and with a less direct message.

**Fix:** the gather now refuses a malformed entry at load, naming the file.
Every entry must have a string `title` and `level`. A local entry must have
a `run` function. An external entry must have a string `package` and `file`.

## codex-4: marker lines and record lines outside the blocks

**Checked:** `parseIndex` uses `indexOf` for each marker, and keeps
everything outside the blocks verbatim. A second record line for a file
listed in a block passes `check` as prose. A file listed only outside the
blocks still fails, as "has no line".

**Fix:** a marker line that appears more than once, and a record-shaped line
outside the two blocks, are each refused by name.

## codex-5 / gemini-3 part 1: how the test finds the gather

**Checked:** the test decides by `includes('    ...UNIT_ENTRIES.I5,')`.
That matches a commented-out line and misses a two-space reformat. Nothing
held the other nine invariant files to their spread: with only R120's I5
entry in `units/`, deleting `...UNIT_ENTRIES.I1` broke nothing.

**Fix:** a conformance test (`test/kit/units.test.ts`) now reads each of
`i1.ts` to `i10.ts` and requires an uncommented spread of that file's own
invariant. The scratch test uses the same whitespace-tolerant pattern, which
does not match a commented-out line.

## gemini-3 part 2: the merged result is checked by substring

**Fix:** for both merge orders, the merged `STATUS.md` is held to
`problemsOf` and the merged index to `renderIndex` over its own parse. So a
clean merge into a file `write` would not produce fails.

## gemini-3 part 3: `git()` mixes stdout and stderr

**Fix:** the helper keeps stdout alone, and the tree id is read from it.
stderr is kept for the failure message.

## gemini-3, the rest: the controls' fixed patterns

**Rejected.** Each negative control removes one mechanism by its own
pattern, so the control has to name that pattern. A change to the layout is
a change to the mechanism, and its control should change with it in the
same pull request. The positive test does not depend on these patterns.

## gemini-1: symlinks

**Checked:** on this host, `Dirent.isFile()` is false for a symlink to a
file and `isSymbolicLink()` is true. Vite's glob calls tinyglobby, whose
`followSymbolicLinks` defaults to true, and the verifier saw tinyglobby
return a symlink. So the glob would load a linked file that `globbed()`
skipped. `closureProblems` compared `resolve()`d paths, and
`readFileSync`/`statSync` follow links, so a link inside the package to a
file outside it passed the "inside the package" test. That held for globbed
files and for static imports alike.

**Fix:** `globbed()` now lists symlinks as well as files. `closureProblems`
judges each module by its real path (`realpathSync`), so a link is walked
where it leads, and refused when that is outside the package. The static
import case is closed by the same line. It predates R121, and it rides here
because one comparison serves both. Two cases the fix met on the way are
refused too: a link that leads to a directory ("not a file") and a link that
leads to nothing ("not there"). Both are tested with real links.

## gemini-5: a glob over a missing directory

**Fix:** a glob whose directory does not exist is a problem ("matches no
directory"), as a static import that resolves to no file already is.

## gemini-7: a third part of a split unit

**Does not hold.** `parseUnits` refuses `R5c` ("a unit table row names no
unit id"), so `renderIndex` is never reached with one, and `write` exits 1.
The tool supports a split into `a` and `b` throughout, consistently.

## codex-6 / gemini-4: working rule 8

**Checked:** `CLAUDE.md:61` bars a session from pushing a `v*` tag,
approving the `npm` deployment, running four named `npm` commands, and
"publish[ing] by any other command or workflow". Gemini's examples include
moving a dist-tag with another tool (`pnpm dist-tag`), `npm access` or
`npm owner`, and editing a GitHub release. Each changes what is published,
or who may publish, without publishing, so the catch-all does not reach
them. That holds. Codex's point is that approving publication does not
cover changes to the packaging that decides the tarball. That holds in part:
packaging changes go through review and the merge gate like any change.

**Not R121's.** The text came from amendment #528, already merged. A change
to `CLAUDE.md` is a protected path outside this unit's gate paths, and a
rule change is an amendment that waits for the maintainer. No open unit owns
working rule 8, so an issue is filed for the amendment.

## codex, closing paragraph: what a layout check proves

**Rejected as out of scope.** It is true that nothing here shows an
assertion fails when its capability is deleted. That is a property of each
entry, held by its own unit's evidence. R121 only decides where entries are
listed.

## Fixes applied

One commit per fix, each after `node scripts/local-check.ts preflight`
passed with the entries it touches named. The full local check ran once
after the last fix.

| Finding | Commit | Change |
|---|---|---|
| codex-1 / gemini-2 | c360e545 | `UNIT_FILES` names the files the glob loaded; a test holds them equal to the unfiltered directory, each a regular `<UNIT>.ts` file |
| codex-3 / gemini-6 | c514c68e | the gather refuses an entry missing a field the gate reads |
| gemini-5 | abb16b0a | a glob over a missing directory is a problem |
| gemini-1 | 686bfa9b | the isolation check judges each module by its real path; links are listed and followed; a link to a directory or to nothing is refused |
| codex-4 | ecd622f2 | the index refuses a marker line twice, and a record's line outside both blocks |
| codex-5 / gemini-3.1 | 2b443810 | a test holds each `i<n>.ts` to spread `UNIT_ENTRIES.I<n>` in a line of code; the merge test uses the same pattern |
| gemini-3.2, 3.3 | c4262249 | `git()` keeps stdout apart; both merges are held to `problemsOf` and to what `write` makes of the index |
| codex-2 | fd2684b8 | the scenario and its three controls also run on the decomposition's first two units |

The codex-4 commit was made before its preflight finished, and that first
run refused because no registry id was named. The second run, on the same
tree with an id named, passed. No file changed between the two.

Filed: #534, working rule 8 (codex-6 / gemini-4), for an amendment.
