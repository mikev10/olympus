# Triage of R137's external reviews, 2026-12-28

Two reviews, both `counted`, on bundle `2026-12-28-R137-nightly-review-image-review-bundle.txt`
(SHA-256 `a450ef7e…b2d2`, `reviewed/R134`..`6b0d809a`):

- codex: gpt-6-sol, 60,375 input tokens against a floor of 35,501.
- gemini: gemini-4-neon-medium through the subscription, 53,614 tokens against the same floor, nothing billed.

No rerun. Before each header was prepended, each reply's SHA-256 matched its manifest's `replySha256`.

**Counts.**

- **Codex:** 9 findings. 2 hold, 3 hold in part, 2 do not hold, 2 hold and belong elsewhere.
- **Gemini:** 7 findings. 1 holds, 3 hold in part, 1 does not hold, 2 hold and belong elsewhere.
- **Raised by both families:** four of them.

**How each was checked.**

- **R137's own findings:** a verifier with fresh context checked each against the files. Then every strengthened check was run: the new cases against the code as it is, and each against a mutation of `seatOnce` made on purpose.
- **Tooling findings:** a second verifier checked them against the files. Four of them, the paid-run hold's races, were already reproduced in a temporary repository by R118's triage and filed as #540.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-4 / gemini-2 | the I2 entry never drives the unreadable-result or regraded path, uses one image ID, and no driver says an image | both | holds in part | fixed: five cases added |
| codex-6 / gemini-3 | the byte check passes if the store lists nothing; the legacy read is LocalVault only | both | holds in part | byte check fixed; the Stub half rejected |
| codex-3 | a review that is not an object passes the Vault's check | codex | holds in part | fixed |
| gemini-6 | a null image beside a claim or a finding is stored | gemini | holds in part | fixed; the edge cases rejected |
| codex-5 | `names()` asks for exactly one key | codex | does not hold | rejected |
| codex-1 / gemini-1 | `reserve --kind rerun` sums and appends with no hold | both | holds, another owner | #540 |
| codex-2 / gemini-4 | `release` checks the pull request alone, in two steps | both | holds, another owner | #540 |
| gemini-5 | `merge-unit` can release a hold it did not take, and keeps it through a wait | gemini | holds, another owner | added to #540 |
| codex-9 | any `--approved` text passes the cap | codex | holds, a recorded limit | D-TOOLING-47 |
| codex-7 | `open-prs` checks one branch for a paid run in progress | codex | does not hold | rejected |
| codex-8 | "merge and tag are the maintainer's" conflicts with `merge-unit` | codex | does not hold | rejected |
| gemini-7 | working rule 8's closing clause is narrower than its lead | gemini | does not hold | rejected, as in R118 |

## R137's findings

**codex-4 / gemini-2. Holds in part.** Verified against `packages/conformance/src/registry/units/R137.ts` and `packages/api/src/nightly-review.ts`.

What holds:

- No case drove `seatOnce`'s unreadable-result return or its refusal after a second grade.
- Every image-backed case used one content ID.
- No driver returned an image of its own.

What does not hold: a change that set only `harnessImage: null` on those paths would have recorded nothing. The reading stays beside it, and both Vaults refuse that. Only dropping all of what was read would store null.

The fix adds five cases to `I2.nightly-review-names-its-harness-image`, for both jobs:

- a second content ID;
- a driver whose result carries an image of its own, which the contract has no field for, so it is unreadable;
- a driver whose result names another task;
- a driver whose result names the author's family at L3, so the seat is graded again after the call and refused.

Each case asserts the provisioned image. Against the code as it is, all pass. Each mutation of `seatOnce` below fails them:

| Broken on purpose | What failed |
|---|---|
| the unreadable-result return drops what was read | `nightly-tree-review's call whose result says another image names null` |
| every image-backed seat records `sha256:7…` | `nightly-tree-review's record names {"id":"sha256:777…"}, not sha256:888…` |
| the regraded return drops what was read | `nightly-tree-review's call whose result names the author's family at L3 names null` |

**codex-6 / gemini-3. Holds in part.**

- **The byte check (fixed).** The loop over `listObjects` had no flag, so a store that listed nothing would have passed it. Today `LocalVault.listObjects` does yield the object, so the check was not vacuous in fact. It now fails when no object is found.
- **The legacy read in the Stub (rejected).** A `StubVault` cannot hold a review stored before R137: its `recordNightly` refuses one, and its store is a private map. No test can seed one through its interface. Its default on read is kept for parity with the filesystem Vault.

**codex-3. Holds in part.**

- Not as stated for `[]`: `isRecord` counts arrays as records, and an array has no image field, so it was refused.
- But a string, a number or a boolean passed `nightlyReviewImageProblem`, and neither `recordNightly` refused it.
- The one production writer, `NightlyJobs.#record`, sends an object or null, so no runtime path wrote one.

Fixed: a review that is neither null nor a plain object is refused. Two cases in `I5.nightly-review-image-unnamed-is-refused` hold it.

**gemini-6. Holds in part.**

- **What holds (fixed).** A review with a null image and null `usage` and `egress` was stored whatever its claim and findings held.
  - In `seatOnce` a claim is set only after the call, and findings exist only after a seat was filled, so no production path wrote one. A claim or a finding is still the output of a call, so the stronger rule is right.
  - The Vault now refuses a null image beside a claim, a finding, or a findings list that is not a list.
  - Shown failing first: `I5: LocalVault stored a nightly review naming null beside a claim`.
  - Three fixtures in other units' registry files (`findings-http.ts`, `findings-resolution.ts`, `findings.ts`) record a seat with findings. They now name `no-sandbox` and no longer null. No assertion of theirs changed.
- **The two edge cases (rejected).**
  - A non-enumerable own `harnessImage` passes `Object.hasOwn` and is dropped by `encode`.
  - `harnessImageProblem` accepts extra keys beside `id`.
  - No caller reaches either: the runtime builds a plain `{ id }` literal. The second is R53's shared check for usage records and bundles as well, so changing it is past this unit's scope.

**codex-5. Does not hold.** `HarnessImage`'s object form is declared as exactly `{ readonly id: string }` (`packages/vault/src/types.ts`), and `seatOnce` builds exactly that. A key added beside `id` would be a contract change, and an assertion that fails on one is the gate working.

## Tooling that rode in the range

**codex-1 / gemini-1 and codex-2 / gemini-4. Hold, and belong to #540.**

- R118's triage reproduced each in a temporary repository and filed them as #540:
  - a rerun on one pull request sums and appends with no hold;
  - a rerun continues under a merge's hold;
  - `release` checks the pull request alone, and reads, then deletes, in two steps.
- Both families raised them again here. Nothing new was found beyond R118's cases.

**gemini-5. Holds, and belongs to #540.** Verified against `.claude/skills/merge-unit/SKILL.md`:

- The step for a label already on with different trees can be reached before the session takes the hold itself. It then tells the session to release one, and `release --pr` would drop another session's hold on that pull request, which the later step forbids.
- When the session does hold it, the hold is kept through the wait for the free jobs.

Both added to #540 as a comment. The first closes with #540's fix to `release`; the second is the skill's order.

**codex-9. Holds, and is a recorded limit.** `scripts/paid-run.ts` passes the cap for any non-blank `--approved`. D-TOOLING-47 in `docs/decisions/tooling.md` already says the script cannot tell who approved. `merge-unit` limits the flag to the maintainer's own answer.

**codex-7. Does not hold.** `.claude/skills/open-prs/SKILL.md` lists every pull request with `run-driver` and stops on any whose newest run is queued or in progress. "That branch" is the template for each row, not one branch.

**codex-8. Does not hold.** Working rule 6's "merge and tag are the maintainer's" points to `docs/plan/WORKFLOW.md` step 7. That step makes the maintainer typing `/merge-unit <id>` the approval, with the merge and tag following from it, and `merge-unit` says the same and forbids a session starting it.

**gemini-7. Does not hold.** The same point was weighed and rejected in R118's triage. The rule covers "every change to what is published or to who may publish it", and "the same by any other command, tool, setting or workflow" closes that list (D-A-PB-03, D-A-PB-04).

## The framing (item 7)

Both reviewers said the same thing about the framing. The party who controls what the model returns has no path to the recorded image, because `seatOnce` never reads one from a result. The sharper question was whether the assertions would catch a regression on each return path. The added cases are the answer to that question. Gemini also named the sandbox provider running exactly the requested digest as an assumption outside this unit. Today's sandbox providers start the image they are given by content ID, as R53 recorded. That is unchanged here.
