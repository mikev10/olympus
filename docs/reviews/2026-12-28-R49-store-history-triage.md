# Triage of R49's external reviews, 2026-12-28

Reviews: `2026-12-28-R49-store-history-review-codex.md` and
`2026-12-28-R49-store-history-review-gemini.md`. Both runs counted, at the
first attempt. Bundle SHA-256
`4e6fadf351be9d77f5f98b8af13fe01dd70dca4730c6e99c4ba00a735cc0c8ba`, the value
in the prompt's first paragraph. Each finding was checked against the code
by a fresh-context checker that was given the finding and the files it
cites. Four were also run as tests, before and after any change.

## Counts

- **codex:** 8 findings. 4 hold, 3 hold in part, 1 does not hold as a
  defect of this unit (codex-4).
- **gemini:** 10 findings. 7 hold, 2 hold in part, 1 does not hold
  (gemini-7).
- **Raised by both:** 5. The append after a refused night (codex-1,
  gemini-1), the anchored record rewritten in place (codex-2, gemini-2),
  the anchor with no entry (codex-3, gemini-3), the paid-run hold
  (codex-5/6, gemini-5/8), and the untested reader and host cases (codex-8,
  gemini-6).
- **Fixed on the branch:** 3 commits, covering codex-2, codex-8 in part,
  gemini-2, gemini-4, gemini-6 and gemini-10.
- **Held for the maintainer:** 2, where the fix would change what the spec
  says (codex-1/gemini-1's store-unreadable case; codex-3/gemini-3).
- **Owned elsewhere:** the paid-run hold findings, already issue #540, with
  the four points it lacked added as a comment.
- **Reruns:** none.

## Table

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | A refused night is still appended, so the next night trusts the record that holds the refusal | both | Holds. For `anchor-mismatch` and `anchor-behind`, the spec asks for exactly this. For a `store-unreadable` night it does not say | Mismatch: known limit the spec states. Store-unreadable: held for the maintainer, answered 2026-12-29 and fixed (A-R49-04) |
| codex-2, gemini-2 | The anchored record is matched by its file name; its bytes are never checked against it | both | Holds | Fixed, `bb814543` |
| codex-3, gemini-3 | An anchor with no entry takes its baseline from the store, and reports no `anchor-behind` after a failed first append | both | Holds. The spec asks for the store baseline, and the spec also says a failed append reads as `anchor-behind` next night | Held for the maintainer, answered 2026-12-29 and fixed (A-R49-04) |
| codex-4 | The attempt check compares two values a store writer can set | codex | Holds as a limit; not a defect of this unit | Known limit, recorded |
| codex-5, codex-6, gemini-5 | The paid-run hold: release race, rerun by PR alone, rerun under a merge hold, ledger race, `ENOENT` | both | Holds | Owned by #540; comment added |
| codex-7 | The paid-run cap is advisory | codex | Holds in part, by design | Added to #540 |
| codex-8 | For each entry, a broken change that passes and a harmless one that fails | codex | Holds in part | Torn line, link, written field and composition fixed in `6346c535` and `70871abf`; the rest rejected below |
| gemini-4 | An anchor named through a link inside the store passes start-up | gemini | Holds | Fixed, `6346c535` |
| gemini-6 | Four claims with no assertion | gemini | Holds | Fixed in `6346c535` and `70871abf`; the first-night part is gemini-3's question |
| gemini-7 | Working rule 8's list leaves publishing acts out | gemini | Does not hold in substance | Rejected |
| gemini-8 | Stale hold, release race, unknown ledger kinds, the skill's status check | gemini | Holds | Owned by #540; comment added |
| gemini-9 | Records dated tonight or later escape `anchor-behind`; an unreadable night still runs the firing check | gemini | Part 1 does not hold (the spec asks for it). Part 2 holds, with no wrong result | Rejected |
| gemini-10 | The host test leaves three paths in the temporary directory each run | gemini | Holds | Fixed, `70871abf` |

## codex-1, gemini-1: a refused night is appended

**Checked:** `packages/api/src/nightly.ts`, the append decision and `run()`.
The checker ran each construction in a scratch vitest test.

- **Mismatch path.** Night 2 is refused `anchor-mismatch` and appended.
  Night 3 compares against night 2's snapshot of the forged store and
  completes with no findings. For this to work, the forger must also rewrite
  the firings, which the threat model allows. The spec chooses this on
  purpose: "A night that found a mismatch or a store ahead of the anchor is
  appended like any other, so the record that holds the refusal is the one
  the anchor names next", and under its known limits, "a mismatch is
  reported once, in a record the anchor names". `docs/decisions/R49.md`
  choice 6 records the rejected alternative: appending nothing leaves every
  later night refused. **Known limit, as the spec states it.** Both families
  would choose differently. Changing it is an amendment.
- **Store-unreadable path.** This one goes beyond the spec. Plant an object
  the walk cannot read (run here: a junction named `!x`). Night 2 is refused
  `store-unreadable`, its snapshot holds partial or empty hashes, and it is
  appended. Remove the decoy and rewrite the store. Night 3 compares against
  the empty snapshot and completes with no findings. So the rewrite is never
  reported, only an unreadable store the night before.
  - The malformed-JSON variant is partly wrong. `listObjects` still works, so
    night 2's hashes are not empty. But `anchor-mismatch` is suppressed,
    because the store's records could not be read (`held === null`). That
    variant needs the decoy named `<64 hex>.json`.
  - Before R49, a `store-unreadable` record was also the next night's
    baseline, so the hole is older than this unit. The anchor does not close
    it, though the guide says the check now finds a wholly rewritten store.
  - The spec says to append every night except one with an unreadable
    anchor. It says nothing about a night whose own snapshot is incomplete.
  - **Held for the maintainer.** The fix changes the spec's append rule,
    which is an amendment. Recommended: do not append a night refused
    `store-unreadable`. The next night then names that date `anchor-behind`
    and compares against the last record whose snapshot was whole.

## codex-2, gemini-2: the anchored record rewritten in place

**Checked:** `LocalVault.readNightly` takes a record's hash from its file
name and does not recompute it. `#integrity` matched the anchored entry on
that name.

- **Run before the change:** the new entry
  `I5.nightly-anchored-record-rewritten-in-place-is-refused` failed with
  `{"outcome":{"kind":"completed"},"comparedWith":{"record":"9eebfd12…"}}`.
  The walk raised one `hash-mismatch` finding on the file, and the night
  still completed.
- The spec asks for the refusal: "The store must hold it under its name …
  Where it does not … the night is refused as `anchor-mismatch`, and nothing
  is compared".
- **Fix, `bb814543`:** after the re-hash, the anchored baseline stands only
  where the bytes under its name hash to it. Otherwise the record is a
  `missing` finding, the night is refused `anchor-mismatch`, and nothing is
  compared. Where the store could not be walked, the baseline is dropped and
  no mismatch is claimed.
- **Other option, rejected:** making `readNightly` verify every file's hash.
  That changes `Vault`'s read behaviour for every caller, which the spec
  puts out of scope.
- **After:** the entry and its control pass, and all 30 nightly entries
  pass.

## codex-3, gemini-3: an anchor with no entry

**Checked:** with `no-entry`, the job takes the store's latest record as its
baseline and reports no `anchor-behind`. The checker ran it: after the first
night's append failed, night 2 completed against the store's record.

- The spec asks for this on the first anchored night: "The baseline is
  found as it is today, and the record says the anchor held none".
- The same spec, under its known limits, says "A stop between a record and
  its append leaves the store a night ahead, which reads as
  `anchor-behind`". That is false when the stop is on the first night. The
  spec contradicts itself here, so the unit stops on this point (CLAUDE.md,
  rule 6).
- The reviewers' fix, treating every held record as `anchor-behind` on a
  `no-entry` night, would contradict the first sentence. It would refuse the
  first night of every existing host that adds an anchor.
- **Held for the maintainer.** Recommended: on a `no-entry` night, a held
  record whose coverage says it was written under an anchor (anything but
  `not-named`) is named `anchor-behind` and is no baseline. A record written
  before any anchor is still the baseline, as the spec says. This makes both
  sentences true. A store writer could relabel a record `not-named`, but with
  an empty anchor the spec already trusts the store.

## codex-4: the attempt is read from the store

**Checked:** `storedBundle` compares `bundle.attempt` with the run state's
`starts`, and both come from the store. `bundleAt` checks only that the
value is a number, and a value of 0 or 1.5 would need forged run state to
match.

- What the reviewer says is true. But the unit's attempt guards an honest
  replay: a resume must not adopt an earlier attempt's bundle. It does not
  authenticate evidence against someone who writes to the store during a
  run.
- The spec scopes it that way ("a resume adopts a bundle only for that
  attempt"), and nothing in this unit's out-of-scope list asks for
  provenance mid-run. Gemini made the same point as a framing remark.
- The review prompt put the store writer in charge of both halves. For the
  attempt that was the wrong question, and the fault is the prompt's.
- **Known limit, recorded in `docs/decisions/R49.md`.** Proving who wrote a
  bundle needs state outside the store, which no unit owns today.

## codex-5, codex-6, codex-7, gemini-5, gemini-8: the paid-run hold

**Checked:** `scripts/paid-run.ts`, `scripts/test/paid-run.test.ts`, and
`.claude/skills/merge-unit/SKILL.md`. All confirmed by reading:

- release is read-then-delete (`:135-138`);
- a hold is identified by PR number alone (`:55`, `:137`);
- a rerun ignores `held.for` (`:160`);
- the ledger sum and append are not serialised for a rerun (`:163-170`);
- `existsSync` and then `readFileSync` (`:84-85`);
- unknown kinds are skipped without a word (`:75`);
- any `--approved` string passes (`:165`);
- the skill checks the PR number in `status` (`:270`).

These came in with #537 (D-TOOLING-47), not with R49. #540 already holds
five of them, from R118's reviews. The four it lacked (`ENOENT`, unknown
kinds, the advisory cap and second clone, the skill's status check) were
added to #540 as a comment. The script is maintainer tooling, so no unit
owns it and the fix is a tooling pull request. The stale hold is already
recorded as a limit in D-TOOLING-47.

## codex-8: per-entry halves

**Fixed:**

- **Torn last line:** a `torn` case was added to
  `I5.nightly-unreadable-anchor-is-refused`. Deleting the explicit newline
  check alone still refuses, because the reader drops the last character
  before parsing. The case asserts the refusal, not that one line.
- **Link escape:** see gemini-4.
- **Written field masked by the reader:**
  `I5.nightly-record-says-what-its-baseline-rested-on` now reads the
  record's bytes on disk too.
- **`composeHost` not exercised:** `packages/api/test/history-anchor.test.ts`
  now composes the host with a spy on `LocalDockerProvider.create`. It
  fails when `hostVaultPaths` is replaced by a list without the anchor.

**Rejected:**

- **The rewritten and rolled-back entries stop after the refusal.** What
  follows is codex-1, which the spec chose.
- **Firing-file layout.** That is fixture coupling, and it carries no false
  pass.
- **`anchor-behind` on the same date.** The spec says "after the entry".
- **Stricter policies that would fail the assertions.** They would be spec
  changes.
- **Copying `starts` directly.** It cannot differ: `line.ts:1383-1389`
  selects the usage record whose attempt equals `starts`.
- **`I8.store-is-checked-against-its-anchor-by-hand`.** It checks the guide's
  procedure, not the job's baseline. Other entries hold the job.
- **Fixture brittleness elsewhere.** No false pass shown.

## gemini-4: an anchor named through a link

**Checked:** `anchorProblems` compared only the resolved target. `main.ts`
then opened the anchor by the name it was given, and `hostVaultPaths`
received that name too.

- **Run before the change:** the entry failed on
  `…\state\store\out\anchor.jsonl`, a path through a junction inside the
  store, with no problem named.
- **Fix, `6346c535`:** the name as given and its resolved target are each
  checked against the guarded paths, both as given and as resolved. A sound
  start then replaces the setting with the resolved file, so the runtime and
  the mount check use that file and never the name again.
- **Option rejected:** refusing any link outright. That needs more than the
  check does, and it would refuse an operator's link that points to a safe
  place.
- **Entry:** now tests a link inside the store, a directory, and a sound
  start through a link outside everything.
- **Guide:** `docs/guide/configuration.md` says the anchor is checked by
  both the name and its target, and kept by the resolved file.

## gemini-6: claims with no assertion

- **(a) A bundle with no attempt.** Nothing tested `writeEvidence`'s
  refusal. Tests were added to both vault suites, following the
  harness-image precedent (A-R53-01). With the refusal deleted from both
  Vaults, the new tests fail and nothing else does.
- **(b) Torn line.** See codex-8.
- **(c) Link and directory.** See gemini-4.
- **(d) First-night failed append.** This waits on gemini-3's answer.

## gemini-7: working rule 8

**Checked:** `.github/workflows/release.yml` publishes only on a `v*` tag
push, through the `npm` environment, with OIDC and no npm token. Only the
CLI package is public.

- `<pkg>@<version>` tags publish nothing. `gh workflow run` has no dispatch
  trigger to start. Nothing pushes an image.
- The remaining acts change who may publish: the environment's protection
  rules, the trusted publisher, the workflow triggers. The rule's first
  sentence covers them in words: "every change to what is published or to
  who may publish it" is the maintainer's own act.
- **Rejected:** the gap is in a list that the sentence above it already
  covers.

## gemini-9

- **Part 1 does not hold.** The spec names the window: "dated after the
  entry and before tonight".
- **Part 2 holds.** On an unreadable night, the firing check adds a
  `baseline-unrecorded` refusal before the baseline is dropped. Its text
  ("nothing is compared against it") stays true. The spec keeps the firing
  check, and the night is refused either way. **Rejected:** no result is
  wrong.

## gemini-10: temporary files

**Checked:** the test made `-store`, `-anchor.jsonl` and `-policy.yaml`
beside the workspace. `removeWorkspace` removes `${workspace}.store` (with
a dot), so all three were left behind. Twelve such paths from this unit's
own runs were in the temporary directory and have been removed.

**Fix, `70871abf`:** the three paths now live in their own temporary
directory, which the test removes.

## After the fixes

`node scripts/local-check.ts full` ran once after the last fix, with three workers.

- Every step passed except two.
- **The api package:** one test failed, `cost-bound.test.ts`, at its 5 s limit. This is the known local timeout under load; it fails on `v2` too, and CI passes it. The api package then ran alone and passed (690 passed, 13 skipped).
- **The conformance package:** it failed only on the entries that need CI's paid suites (29), and on the three aggregate tests that fail for them alone. The check prints those as "NOT RUN HERE, and not passed".

- **CI's package tests** ran on `7de1176e` and failed one test: the new composition test in `packages/api/test/history-anchor.test.ts`. On Linux, the workspace store refused the container user the test named, because the host has uids of its own. `d560e547` names one only where the host has no uids, as `host-compose.test.ts` already does in CI. Its preflight passed.

## After the triage

The maintainer answered both held points on 2026-12-29, yes to each
recommendation. A-R49-04 in `docs/decisions/R49.md` is the change, with the
two registry entries that hold it.
