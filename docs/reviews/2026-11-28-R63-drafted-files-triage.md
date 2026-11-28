# Triage of the R63 reviews, 2026-11-28

Two reviews, both counted on their first run; no rerun was made.

- **codex** (gpt-6-astra): 2 findings. 1 holds in part, 1 holds. 0 do not
  hold. Both fixed.
- **gemini** (gemini-3.1-pro-preview): 1 finding. It holds in part. Fixed
  with codex-1.
- **Raised by both families:** one mechanism, the order of the collision
  check and the draft lock's record in `lockApproved` (codex-1 and gemini-1).
- **Where they disagree:** nowhere on a finding. Gemini left four of the
  prompt's seven items empty, so its silence on codex-2 is not a judgement
  of it.

Each finding was checked against the code by a reader given the finding and
the files and nothing about who wrote either, and then by a test.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | The draft lock is recorded before the collision check, so a stop between them leaves a resume to overwrite a file the base held | codex, gemini | holds in part: the order is as described; nothing the stated party controls puts a file in the way | fixed, 17563a6 |
| gemini-1 | The same, with the consequence that the file is locked and the build goes on over it | gemini, codex | holds in part, as codex-1 | fixed with codex-1, 17563a6 |
| codex-2 | The approval fail-closed scenario accepts any exception as the refused write | codex | holds; the scenario is older than this unit, which put a new read in front of the write | fixed, 119508d |

## codex-1 and gemini-1: the collision check came after the record

**What was checked.** `lockApproved` (`packages/api/src/drafting.ts`)
recorded the draft lock and committed its reference, and only then compared
each unlocked draft path with what the base held. `settleBase`, which a
resume runs first, writes every draft file the Vault has not locked,
whatever the base holds there. The reader confirmed all four steps of the
construction: a stop after the commit and before the check leaves a resume
that overwrites the file, finds the base at the digest the lock recorded,
and passes the check on the bytes it has just written.

**What the consequence is.** Smaller than either review could tell from the
bundle, and Codex said so. A file can only be in the way if the base holds
it when the lock begins, and three checks the bundle did not show keep the
stated party from arranging that:

- admission refuses a commit or a working copy that already holds the run's
  `.drafts/<run id>/` directory (`run.ts`, both `exists` refusals), which is
  where a spec, its parts, the manifest, the plan, and a graph are drafted;
- a drafted test at a path the base holds is recorded with the problem
  `exists` (`drafting.ts`, `readTestDraft`), and a draft with a problem
  cannot be approved;
- a resume refuses a base whose digest is not the one its records name, so a
  file added to the base between two drives stops the next one.

What remains is a file that appears in the runtime's own directory inside
one process, between the resume's digest check and the lock, followed by a
stop. That is outside what the party controls. A first attempt at the test,
with the file committed beforehand, was refused at admission, and a second,
with a drafted test, was refused at approval; both refusals are the checks
above.

**Why it is fixed anyway.** The order is a regression of this unit. Before
it, the check ran against the working copy, which no resume rewrote, so a
collision could not be laundered. The fix restores that at no cost.

**What changed.** The collision check now runs over every draft file before
the lock is recorded, and a collision is refused as a tamper with no lock
committed. The check after the record stays, for a file that appears
later. *Considered and not taken:* making `settleBase` write only absent
paths, which needs every write into the base to be atomic first, or a stop
mid-write leaves a file a resume would then refuse forever.

**The test.** `I3.draft-over-a-base-file-is-refused-before-its-lock` puts a
file in the base as the lock reads the approved draft back, and stops the
process at its first step after a draft lock is committed. Against the code
before the fix it failed: the lock was committed and the stop was reached.
Against the fix it passes: the draft is refused as a tamper naming the path,
no lock is committed, the file keeps its bytes, and a resume refuses the
base.

## codex-2: any exception passed for the refused write

**What was checked.** `failsClosed` in
`packages/conformance/src/registry/decisions.ts`. The approval scenario
caught every exception and asserted only that the approval was not granted
and that no grant reached run state. The scenario beside it, for the line,
counts the attempts to write and says why (an earlier review's finding);
this one never had the guard. The reader confirmed it.

**Whose it is.** The scenario is older than R63: this unit's diff to it is
one argument. But the argument is the workspace store, which an approval now
reads the run's base through before it records anything, so R63 put a new
source of exceptions in front of the write the scenario is about. It is in
`packages/conformance/`, the gate path the unit declares.

**What changed.** The scenario counts the attempts to write a decision,
requires at least one, and requires the caught error to be the one the
refusing Vault threw. It passes: the approval does reach the write. No
production code changed, and Codex said none needed to.

## What neither review numbered

- Codex said the bundle did not show `contains` and `artifactRoot`, so it
  could not judge whether the store and a per-run artifact root are kept
  apart when one is reached through a symlink or a junction. `#apart`
  compares resolved paths, not real ones, as the constructor did before this
  unit for a single root; `artifactRoot` takes the real path when a lock is
  taken or verified. The unit changed when the comparison is made, not how.
  Not a finding, and recorded here so the question is not lost: owner, an
  amendment to the Vault, if the alias case is wanted.
- Codex's added question, whether every interruption keeps the collision
  decisions of an uninterrupted run, is what codex-1's fix and test answer
  for the one place this unit has such a decision.
