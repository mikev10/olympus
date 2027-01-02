# Triage of the R124 reviews, 2027-01-02

This triage covers the two external reviews of R124:
`2027-01-02-R124-merged-unit-counts-review-codex.md` (gpt-6-sol, counted) and
`2027-01-02-R124-merged-unit-counts-review-gemini.md` (gemini-4-neon-medium,
counted). Both ran once; neither was rerun. Both reply hashes matched their
manifests' `replySha256` before the headers were prepended.

**Counts.** Codex: 11 findings; 6 hold, 5 hold in part, 0 do not hold.
Gemini: 15 findings; 8 hold, 7 hold in part, 0 do not hold. Every Codex
finding was raised by Gemini too. Gemini raised gemini-11, gemini-14,
gemini-15 and the distinct-issue half of gemini-13 alone.

Each finding went to a fresh-context subagent that was given only the
finding's text and the code. It was not told who wrote the code. Its
answer was evidence, and where a test could settle a finding, the test
decided. One of those answers was wrong and was corrected here. For
gemini-5, the subagent said that amendment entry ids are matched, because
`D-A-` ids match. They are not matched: 68 decision files use plain `A-`
entry headings (`### A-HS-03`), and `ENTRY_ID` required `D-`. That part
holds and is fixed (9f306684).

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | Session-written judgments are counted as if a reader made them | codex, gemini | holds in part | fixed in part (e95fc6c5); the rest is a known limit, owner R122 |
| codex-2 | A public salt and writable keys let a writer steer the sample | codex, gemini | holds | fixed (a9b8673f) |
| codex-3 | A bug that names no unit shows nowhere | codex, gemini | holds in part | fixed (87ad76db); edited issue text is a known limit, owner R125 |
| codex-4 | Only the first Verdict/Outcome table is read | codex, gemini | holds | fixed (ea3832d8) |
| codex-5 | A missing or renamed record leaves no gap listed | codex, gemini | holds | fixed (b2d472ef) |
| codex-6 | The exact `Overnight` prefix misses Markdown forms; classes are trusted | codex, gemini | holds in part | fixed in part (d69532cc); the classes are the codex-1 limit |
| codex-7 | Reversals are read per line, the Reverse line is skipped, and repeats count twice | codex, gemini | holds in part | fixed (ff66e747, 9f306684); a reversal written on a Reverse line is a known limit, owner R122 |
| codex-8 | A failed blame is silent; a double-backtick span splits a row | codex, gemini | holds | fixed (f4857e4c, ea3832d8) |
| codex-9 | Outcomes are classed on the word "reject" | codex, gemini | holds in part | fixed (386eac95); "out of scope" is not taken as a rejection |
| codex-10 | Any successful workflow makes a run "passed" | codex, gemini | holds | fixed (b0636e8c) |
| codex-11 | The render test compares the implementation with itself | codex, gemini | holds | fixed (1973ea53) |
| gemini-1 | Judgments are read from the working tree, with no provenance | gemini, codex | holds in part | fixed in part (e95fc6c5); the rest is the codex-1 limit |
| gemini-2 | Picks can be steered through the file name and finding label | gemini, codex | holds | fixed (a9b8673f) |
| gemini-3 | "Does not hold" with outcome "none" is not counted as rejected | gemini, codex | holds | fixed (386eac95) |
| gemini-4 | A summary table above the findings hides them | gemini, codex | holds | fixed (ea3832d8) |
| gemini-5 | Reversals are read per line, with two-digit ids only, no `A-` ids and few verbs | gemini, codex | holds | fixed (ff66e747, 9f306684); the Reverse-line part is the codex-7 limit |
| gemini-6 | A failed blame is silent, some links are not read, comments are not scanned, a defect labelled enhancement is dropped | gemini, codex | holds in part | fixed in part (f4857e4c); comments are a known limit, owner R125; the label rule is rejected |
| gemini-7 | A record the discovery never found leaves no gap | gemini, codex | holds | fixed (b2d472ef) |
| gemini-8 | Markdown or case before `Overnight` hides a stop | gemini, codex | holds in part | fixed (d69532cc); no live comment was hidden |
| gemini-9 | Runs pass without CI; only one page is read; the branch is a literal | gemini, codex | holds in part | fixed (b0636e8c); no commit had more than one page |
| gemini-10 | At-gate reversals in amendment files are dropped; lines are counted, not reversals | gemini, codex | holds | fixed (ff66e747); the three repeated pairs marked `sameAs` |
| gemini-11 | Reverts by GitHub's button are missed; "after" is by clock | gemini | holds in part | fixed (c0b41f9b); no unit has been reverted |
| gemini-12 | A sample test never pins a pick; parts have no tests | gemini, codex | holds in part | fixed (1973ea53); a temporary-repository test of `collect.ts` is rejected |
| gemini-13 | Pairs are counted as issues; the rate hides pending picks | gemini, codex (in part) | holds | fixed (87ad76db, a9b8673f) |
| gemini-14 | `gh` JSON is cast without checks; one later comment hides the closer | gemini | holds | fixed (75ea3945) |
| gemini-15 | Unknown sections and fields in the judgments file are ignored | gemini | holds | fixed (d47dc1a5) |

## Pairs

Codex and Gemini found the same mechanisms:

- codex-1 and gemini-1
- codex-2 and gemini-2
- codex-3 and gemini-6's last point, plus the pending-picks half of gemini-13
- codex-4 and gemini-4
- codex-5 and gemini-7
- codex-6 and gemini-8
- codex-7 with gemini-5 and gemini-10
- codex-8 and gemini-6
- codex-9 and gemini-3
- codex-10 and gemini-9
- codex-11 and gemini-12

Agreement raised their priority, not their verdict. Each was checked on its
own.

## Each finding

### codex-1, gemini-1: judgments a session can write

I checked `collect.ts` as it stood at the shipped commit. It read
`docs/counts/judgments.json` from the working tree. Nothing tied a re-read
to the commit it claimed to be read against. That part held, and it is
fixed (e95fc6c5):

- The judgments are read at the same commit as every other record.
- A re-read counts only if its `commit` is the unit's squash commit; any
  other re-read is listed and counts nowhere.

The test "a re-read counts only when it was read against the unit's squash
commit" failed against the old code.

The larger claim also holds: every judgment is written by a session on the
maintainer's account, so nothing here can authenticate a reader. This
cannot be closed inside R124. R124 only counts; where a record can be held
that its author cannot write is the question R122 must answer before it
builds ("checked first"). It is recorded as a known limit owned by R122
(D-R124-03). It is also in `docs/counts/README.md`, under Limits. There,
the rule that a unit is not judged by a record its own author can write is
stated in words, with what would break it and what is allowed instead.

### codex-2, gemini-2: the sample could be steered

The salt was a public constant, and the key was the triage file name plus
the finding cell. Both are written by the session before the merge. That
holds.

Three options were checked:

1. A secret salt. Rejected: nobody here can hold a secret a session cannot
   read.
2. Normalizing the finding key. Rejected: a key's wording would still be
   chosen before the draw.
3. Drawing on the unit's squash commit as well. Chosen: that commit does not
   exist until the maintainer merges, so nobody writing a triage or closing
   an issue before the merge can know the picks.

The summary now also shows how many picks are still unread, and bounds the
rate over all picks (gemini-13's second half). The test "a pick is drawn on
the unit's squash commit" failed against the old code. After the change the
sample is new: 23 picks, all read again by fresh subagents with no part in
any triage. The 19 earlier re-reads are kept in the file and listed as
outside the sample.

### codex-3, gemini-13, gemini-6 (last point): the bug population

A labelled bug that named no unit and cited no blamed line appeared
nowhere. That holds. It is fixed (87ad76db): every issue labelled `bug`,
opened after the first merge, that the rule ties to no unit is listed for a
person to attribute. There are 60 at this commit.

Attribution pairs are now also counted as distinct issues. 26 escapes are 20
issues; 39 unclassed pairs are 22 issues.

Issue text is read as it stands. An edited issue is read as edited; the
edit history is not read. That is a known limit owned by R125, recorded in
D-R124-03. It is caught only where the person's sample happens to check
that issue.

### codex-4, gemini-4: only the first table

I confirmed this by experiment: a summary table, a blank line, then the
findings table. The reader stopped at the blank line and read no findings.
The consequence is latent, since no real triage at this commit has two
qualifying tables.

It is fixed (ea3832d8):

- Every table with a Verdict and an Outcome column is read.
- A header with no rule row under it is listed as unread.

### codex-5, gemini-7: records expected and not found

This holds. It is fixed (b2d472ef). The counts now list:

- merged units with no triage record
- merged units with no decision record
- files that say "triage" in their name and are not read as one
- `reviewed/*` tags that `STATUS.md` does not list as a unit

At this commit that is F3 (no triage), R15 and R17 (no decision record),
and `reviewed/TOOLING`.

### codex-6, gemini-8: comments starting "Overnight"

The `jq` filter was `startswith("Overnight")`, which holds.

It is fixed (d69532cc):

- A pattern allows leading Markdown and any case.
- `gh`'s jq has no lookahead, so jq fetches on a looser pattern, and
  `startsOvernight` checks the exact boundary in TypeScript.

The live fetch found the same 16 comments before and after the change, so no
stop had been hidden. The comment classes are session-written; that is the
codex-1 limit.

### codex-7, gemini-5, gemini-10: reversals

The claims held:

- Detection was per line.
- `ENTRY_ID` took two digits only and no `A-` amendment ids.
- The verbs were few.
- A reversal written twice counted twice.

Gemini named F2.md:64/170, F3.md:19/93 and R20.md:103/143 as repeated gate
reversals, and they are.

It is fixed (ff66e747, 9f306684):

- **Paragraphs.** Detection is by paragraph. A heading and each table row
  are paragraphs of their own.
- **Context.** A paragraph under an entry's heading counts on a strong word
  ("reversed", "superseded", "changed at the merge gate"). A weaker word
  ("replaces", "overrides") counts only beside an id.
- **Ids.** Ids take two digits or more and the `A-` form.
- **Repeats.** A new optional `sameAs` field marks a paragraph that repeats
  another, so the reversal counts once. A `sameAs` that names no paragraph,
  or names another repeat, is listed and counts on its own.
- **No unit.** A gate reversal in a record that names no unit is listed
  apart.

The bare verb forms ("reverse", "reversal", "override") were measured. They
matched 480 paragraphs, almost all of them "how to reverse" text, so they
are left out.

All 39 earlier classes were carried to the new keys. The 49 new paragraphs
were classed by a fresh subagent, and the three pairs Gemini named were
marked `sameAs`. Reversals at the gate went from 7 lines to 5 distinct
reversals, 2 of them in units merged after the cutoff.

A real reversal written on a `Reverse:` line is still skipped. Every entry
carries such a line saying how it would be reversed, and reading them all
is the noise measured above. This is a known limit owned by R122, in
D-R124-03 and the README.

### codex-8, gemini-6: blame failures and links

`git blame` ran with `allowFail`, and a failure became a null attribution
with no trace. `LINK` took 40-hex commits only. A run of two backticks
toggled code state twice. All three hold.

They are fixed (f4857e4c, ea3832d8):

- A link by a short commit, a `reviewed/` tag or a branch is read.
- A branch link is blamed at the `v2` of the issue's opening.
- A line that cannot be blamed is listed.
- `cells` opens and closes a span on runs of equal length.

One line at this commit cannot be blamed.

Issue comments are not scanned for unit ids or lines. That is a known limit
owned by R125, recorded in D-R124-03. The escape rule reads the issue as filed.

The enhancement point is rejected as a defect. The rule counts `bug`, the
type label is the classification, and an issue with no type label is
already listed. A mislabelled defect is a limit of the label, stated in the
README.

### codex-9, gemini-3: outcome classing

Outcomes were classed on the word "reject" alone. My probe of the real
tables found 33 rows with verdict "does not hold" and outcome "none" or "no
change" that read as `other`. This holds.

It is fixed (386eac95):

- **Negative verdict.** A negative verdict with a no-action outcome is a
  rejection. An outcome that goes on to another action, after a `;`, is a
  rejection in part.
- **More words.** "Declined", "dismissed" and "won't fix" are rejection
  words.
- **Negation.** "Not rejected" is not a rejection.

Rejected findings went from 171 to 192.

"Out of scope" is not added. In this repository's triages such a finding is
recorded with the unit that owns it, which is not a rejection.

### codex-10, gemini-9: runs

A run of another workflow could make a commit read "passed". This holds. It
is fixed (b0636e8c):

- `passed` needs the `CI` workflow itself to succeed.
- Runs that all finished with no CI success are a new class, `no-ci`.
- Every page of runs is read.
- The branch is a named constant.

No commit at this commit has more than one page or falls in `no-ci`.

### codex-11, gemini-12: tests that took the code's word

This holds. It is fixed (1973ea53):

- The render test now checks summary and unit rows worked out by hand,
  including a Wilson interval.
- The sample test finds one picked and one unpicked key with `picked()`
  itself. It then asserts that the first is in the re-reads and the second
  is outside the sample.
- A Wilson test checks the bounds.

Mutations (an empty sample, a fixed interval) each failed the new tests.

An integration test of `collect.ts` against a temporary repository and a
fake `gh` is rejected. The git and `gh` calls are thin. The parsing they
feed is now tested (`issueFromNode`, `runFromLine`, `startsOvernight`), and
each change here was also run against live data.

### gemini-11: reverts

Only `git revert`'s own line and the exact quoted subject were read, and
"after" was by clock. This holds. It is fixed (c0b41f9b):

- GitHub's `Reverts owner/repo#N` for the unit's pull request is read.
- A short commit is read, and so is a subject without its `(#N)`.
- "After" is a position in the first-parent log.
- A commit starting `Revert` that reverts no unit read is listed.

That is one commit here, `54ad4d1b`, a revert of a gate change. No unit has
been reverted.

### gemini-14: JSON from `gh`

The records were cast, not checked, and only the last comment was read for
a closer. This holds. It is fixed (75ea3945):

- Small guards check each field and fail with the field's path.
- The newest of the last five comments that names a closer is used.

The guards were run over all 201 live issues without a refusal.

### gemini-15: unknown keys

This holds. It is fixed (d47dc1a5): the judgments file refuses a section or
a field it does not know.

## What changed in the counts

The counts were regenerated at this branch's head after the fixes:

- **Rejected findings.** 192 (163 whole, 29 in part).
- **Re-reads.** 18 of the 23 picks hold when read again (6 hold, 12 hold in
  part), with a 95% interval of 58% to 90%.
- **Bugs with no unit.** 60, listed for a person.
- **Reversals.** 88 paragraphs, all classed, 10 repeating another.
  Distinct reversals: 5 by the maintainer at the merge gate (2 after the
  cutoff), 8 by the maintainer elsewhere, 32 by a session, and 33 that are
  not reversals.
- **The person's sample.** 6 escape picks, all unchecked, which is the
  maintainer's to do: I1b#154, R17#97, R54#273, R59#273, R80#345 and
  R45#365.
