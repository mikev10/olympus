# Triage of R132's external reviews, 2026-12-26

Both reviews counted:

| Family | Model | Ingestion (floor 22,461) | Runs |
|---|---|---|---|
| codex | gpt-6-sol | 43,151 | the second; the first exited 1 with no reply (`FAILED`) |
| gemini | gemini-4-neon-medium (subscription, nothing billed) | 34,136 | the first |

| Family | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|
| Codex | 3 | 3 | 0 | 0 |
| Gemini | 5 | 4 | 1 | 0 |

One finding was raised by both (codex-3, gemini-1). None shows an entry counted that should have been refused, beyond the limit R108 recorded.

**How they were checked:** each construction that can be run was applied to the committed code and `I8.registry-refuses-entry-outside-its-shard` run against it. A second reader with fresh context, told neither who wrote the code nor what the run had shown, read each finding against the source and agreed on all of them.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | a shard can write a passing report without running anything | codex | holds | a limit already recorded: D-R108-05, owner R50 |
| codex-2 | the widened check tries one pair of each kind, so exempting another file passes | codex | holds | fixed, 94b3f786 |
| codex-3 / gemini-1 | putting every part in one shard, or undoing the split, fails the check though nothing is broken | both | holds | fixed, 94b3f786 |
| gemini-2 | a file given to two shards passes; a missing file and the claims file are not checked | gemini | holds in part | the part that holds fixed, 94b3f786 |
| gemini-3 | a part count of 0 or 1.5 is taken | gemini | holds | fixed, 2f3fc7f1 |
| gemini-4 | the unknown-name case accepts any refusal | gemini | holds | fixed, 94b3f786 |
| gemini-5 | a test helper casts an id it could type | gemini | holds | fixed, 2f3fc7f1 |

## The findings

### codex-1: a report is its shard's word

**Checked.** The reconciler reads the fields a report holds. A shard runs the change with root, so it can write any of them.

**Not changed.** `provenance.ts` states this at its head and the CI summary says it for every counted entry. D-R108-05 records it, and closing it needs a runner the change cannot reach, which is R50. R132 neither widens nor narrows it. Codex is right that no file or shard check can close it.

### codex-2: one pair is not every pair

**Checked.** Three regressions passed the entry as reviewed: the claims file exempted from the shard check, I4's file exempted, and I5's parts 2 and 3 accepted for each other. Each fails it now, and the error names the file.

**Changed.** Every entry file the registry names, the claims file included, is tried against every other: relabelled as the shard's own, named from its own file where another shard has it, and reported twice.

### codex-3 and gemini-1: a harmless repack failed the check

**Checked.** Moving I5's four parts into one shard failed the entry with nothing broken. So would undoing the split, which is D-R132-02's own way back.

**Changed.** The demand for two parts in two shards is gone. It was there so the sample was never empty, and there is no sample now. Trying every pair of files refuses one part's entry from another part's file wherever the two are placed. Rejected: gemini's fallback to an invented assignment, and codex's demand only when the workflow splits the parts. Both keep a sample, which is codex-2.

**What this lets through that failed before:** a workflow that gives every part of a split invariant to one shard. No entry is counted wrongly there. The shard is only slow, and its time limit is what catches that.

### gemini-2: files given twice, missing, or the claims file

**Does not hold:** a file given to two shards. `shardAssignment` reports it and the entry throws; run with I4's file in two shards, it failed. Gemini said to check this, as that function was not in its bundle.

**Holds:** with the claims file deleted and dropped from the workflow, the entry passed. The evaluation would still have refused those entries as not run, so nothing was open.

**Changed.** Every file the registry names must be on disk and in a shard, the claims file included.

### gemini-3: a part count that splits nothing

**Checked.** With 0 the entry's file is part `NaN` and the invariant has no files; with 1.5 an id can fall in part 2 or a fractional part while one file is listed. Both were refused only through the demand removed for codex-3, with an error about shards.

**Changed.** `entryPartsOf` throws, naming the invariant and the count, on anything but a whole number of two or more. Its test failed first. It lands before the entry's change, so no commit is without either check.

### gemini-4: refused, for whatever reason

**Checked.** A reconciler that refused the name `local` as `tree-changed` passed. It fails now.

**Changed.** The refusal must be `entry-outside-shard`.

### gemini-5: a cast in a test helper

**Changed.** The helper returns the id's type and the cast is gone. No behaviour moves.

### Gemini's answer to item 7

- **Two parts in one shard are not isolated from each other.** True of shard-3, as of any two files in one shard. The property is that a shard vouches only for the files it was given. An entry relabelled between the two is still refused.
- **A hash does not balance time.** True, and measured: the shares took 342 to 522 s across the branch's complete runs. D-R132-06 weighs the limit against them.

## The checks removed, on the entry as it is now

Each change below was applied to the fixed code and reverted; each fails the entry.

| Change | The error, shortened |
|---|---|
| any file of the invariant accepted | an entry of `I5.part-2`, reported from `I5.part-1`, was counted |
| one file per invariant | no I5 id is run by `I5.part-1` |
| the twice check gone | an entry reported from two files was refused as `entry-outside-shard` |
| `I5.part-4` given to no shard | no shard is given `I5.part-4` |
