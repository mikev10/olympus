# External review of R49, codex, 2026-12-28

The Codex family's review of R49, the store's history anchor and an evidence bundle's attempt, together with the two changes that rode in the range. The triage of both reviews is `2026-12-28-R49-store-history-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`. It took in 103,290 input tokens against a floor of 69,422, and echoed all four bundle markers.
- **Cross-family agreement:** codex-1, codex-2 and codex-3 were raised by gemini as well (gemini-1, gemini-2, gemini-3). codex-5 and codex-6 overlap gemini-5 and gemini-8 on the paid-run hold. codex-8's table overlaps gemini-6 on the torn last line and the symlink. codex-4 and codex-7 are this family's alone; gemini made codex-4's point as a framing remark, not as a finding.
- **Date:** 2026-12-28
- **Bundle:** `2026-12-28-R49-store-history-review-bundle.txt`, SHA-256 `4e6fadf351be9d77f5f98b8af13fe01dd70dca4730c6e99c4ba00a735cc0c8ba` (the manifest's `bundleSha256`), base `8351aeed` (`reviewed/R134`), head `c86d7c47` (the unit commit on `unit/r49`, with STATUS marked done). It held 30 sections: every new file in full and every modified file as a function-context diff, covering R49's code, tests and documents, and two changes that rode in the range: the paid-run hold tooling (#537) and the amendment that rewrote `CLAUDE.md` working rule 8 (#538). Eleven paths were left out by construction: `docs/decisions/` and `docs/plan/`. Prompt: `2026-12-28-R49-store-history-review-prompt.txt`.
- **Prior context and lookups:** it said it had no prior context and made no project, author or external lookups, and that local file access was blocked. This is the reviewer's own report and cannot be checked independently.
- **Coverage, and any gap:** items 1, 3 and 5 answered through the numbered findings; item 2 (tautological checks) through codex-8's table; item 6 in "Assessed as sound"; item 7 inside codex-4, which says the attempt question should be told apart from authenticating evidence. Item 4 (language escape hatches) has only the casts named in codex-4 and no separate answer.
- **Citations:** line numbers refer to positions in the bundle's new-side diff hunks, not to the repository. They are hints; each finding was located in the code at triage.

---

BASE: reviewed/R134  
HEAD: c86d7c47  
scripts/test/paid-run.test.ts  
6ba292cdae5709a9e6b42d2739653a53

I had no prior context about this project. I used only the complete bundle embedded in the prompt; I performed no project, author, or external lookups. Local file access was blocked, so I did not verify the stated SHA-256 or run tests.

## Findings

1. **packages/api/src/nightly.ts:228 — factually wrong — high.** The job appends its record even after `anchor-mismatch` or `anchor-behind` refuses the night. To launder a rewritten store, remove the anchored record and its firing, let one night report `anchor-mismatch`, then leave that refused night’s record in the store. The anchor now names the refused record. The following night compares against its snapshot of the rewritten store and can complete without finding the removed history. Append only a record whose anchor and store checks passed; keep a refusal from advancing the trusted baseline.

2. **packages/api/src/nightly.ts:280 — factually wrong — high.** An anchored record is selected by its filename hash and date, but the reader shown in **packages/vault/src/local/vault.ts** does not verify that its bytes hash to that name. Rewrite that file in place with the same schedule and date and a snapshot of the forged store. It is selected as the baseline. The object walk reports a hash-mismatch finding, but `run()` derives `outcome` from refusals alone (**nightly.ts:225**), so this night can say `completed`. Verify the anchored record’s bytes before using any field in it, and make integrity drift prevent a passing outcome. The visible finding limits this particular bypass: a reader that examines findings would see it.

3. **packages/api/src/nightly.ts:294 — factually wrong — medium.** When an anchor is named but has no entry for the schedule, the `else` branch selects the store’s latest integrity record. An empty, operator-created anchor therefore lets a wholly rewritten store supply its own baseline on the first anchored night, while coverage says `no-entry`. Use `comparedWith: 'none'` for `no-entry`; reserve the store-selected baseline for `not-named`.

4. **packages/api/src/line.ts:1542, 2240 — factually wrong — high for the stated adversary.** The attempt check compares two values read from attacker-writable store state and bundle bytes. A party can leave the earlier bundle intact, add a copy with passing results and `attempt` set to the resumed state’s current `starts`, give that copy a matching content-addressed name and evidence-order entry, and have the resume adopt it. `writeEvidence`’s numeric validation does not run when the resume reads stored bytes. The `JSON.parse(...) as Partial<UsageRecord>` and `as EvidenceBundle` casts, and the string comparison of `collectedBy`, provide no provenance at this boundary. This is a useful guard against *accidental* reuse in an honest store, but cannot establish which attempt actually wrote attacker-controlled bytes. The review question should distinguish that narrower guarantee from authentication of evidence; the latter needs trusted state outside the writable store or a different trust boundary.

5. **scripts/paid-run.ts:133 — factually wrong — high.** Release is a read followed by an unconditional unlink. Two releases of PR A can both read A’s hold; the first removes it, PR B acquires it, and the second removes B’s hold. B proceeds believing it holds the lock while another session can acquire it. Release must atomically establish that the directory entry being removed is still the one read, under a lock or an equivalent ownership protocol.

6. **scripts/paid-run.ts:158 — factually wrong — high.** Any session supplying the same PR number can successfully `reserve --kind rerun` while another session holds that PR. Both receive success and can start paid work. `release --pr` likewise identifies a PR, not its holding session. Give each acquisition an unguessable ownership token and require it for rerun and release; test two sessions using the *same* PR.

7. **scripts/paid-run.ts:64, 164 — unclear — medium.** The weekly cap is advisory rather than an enforced spend limit. A second clone has a separate ledger and hold, and any nonblank `--approved` string bypasses the cap without authenticating a maintainer’s answer. A session following the sample approval text can satisfy the flag without that answer. State this operational limit explicitly, or place the ledger and hold in a genuinely shared location and bind over-cap authorization to a verifiable approval. A crash after acquisition also leaves the hold indefinitely until a person intervenes; the documented manual recovery is a liveness tradeoff, not automatic stale-hold handling.

8. **packages/conformance/src/registry/store-history.ts:1 — unclear — medium.** The assertions exercise valuable cases, but several permit the failures above. The two halves for each entry are:

   | Entry | Broken change that can still pass | Harmless change that can fail or hang it |
   |---|---|---|
   | `nightly-rewritten-store` | Append the mismatch record, laundering the next night; the test stops after the refusal. | Move firing files while preserving Vault behavior; `removeFiring` relies on their path. |
   | `nightly-rolled-back-store` | Same refusal-append gap. | Same fixture dependence on the firing-file layout. |
   | `nightly-unreadable-anchor` | Accept a torn last line without a newline; none of its three corruptions tests that case. | A stricter implementation that records a refusal without an integrity coverage object breaks its direct `record.integrity.anchor` access. |
   | `nightly-store-ahead` | Miss an unanchored record with the anchor’s *same date*; the fixture uses a later date. | Refuse to append after `anchor-behind`, a safer policy, fails its expected two-line anchor. |
   | `nightly-baseline-is-anchored` | Put the anchor hash in `comparedWith` while taking comparison hashes from the store’s newer record. | Conservatively stop comparison on `anchor-behind`; this assertion requires a comparison. |
   | `nightly-record-says` | Synthesize the displayed anchor label while using the store as baseline. Its legacy `not-named` subcheck is masked by the Vault reader’s default, so it does not prove the writer supplied that field. | A compatible change in how the same status is represented requires rewriting exact-shape expectations. |
   | `host-refuses-anchor` | Remove real-path canonicalization; all tested paths are ordinary paths, so a symlink escape is missed. | An additional unrelated startup refusal leaves its deliberately short-token setup unable to demonstrate that a valid outside anchor starts. |
   | `history-anchor-not-mountable` | Remove the anchor from `composeHost`’s actual `vaultPaths`; the test calls `hostVaultPaths` directly. | A host without the real Docker provider fails before the path assertion is reached. |
   | `store-checked-by-hand` | Stop using the anchor as the job baseline while continuing to append records; its hand check still validates those records. | Move decision objects to another valid Vault layout; its chosen mutation path disappears. |
   | `bundle-names-attempt` | Copy `starts` directly rather than reading the build call’s usage record; the fixtures make those values agree. | Add a legitimate second build-stage usage call for one result; its list-length equality fails. |
   | `bundle-of-another-attempt` | Trust a forged bundle whose numeric attempt was changed to the current one; it does not test authenticated origin. | Change retry scheduling while preserving attempt matching; the fixture requires a particular second result and parked status. |
   | `bundle-with-no-attempt` | Remove the Vault’s write-time refusal of missing attempts; the test writes the missing-field object directly to disk. | Add an otherwise required check to the fixture; its expected `passed` task can fail for an unrelated reason. |

   Add checks at the actual composition and read boundaries, test a refusal followed by another night, and use narrowly targeted assertions that do not require unrelated fixture outcomes.

## Assessed as sound within their stated limits

**packages/vault/src/local/anchor.ts:50, 93 — factually right — low.** The shown reader rejects malformed entries, a broken per-schedule `previous` chain, and a last line without a newline. The append open uses `O_APPEND` without `O_CREAT`. Those choices fail closed for a missing or torn file. They do not, by themselves, prevent the nightly job from appending a valid entry for a refused snapshot.

**CLAUDE.md:61 — unclear — low.** Working rule 8’s wording covers publishing, changing an existing release or package publication, and changing who may publish through another tool, setting, or workflow. I found no concrete publishing act it clearly leaves free in the supplied text. It is a session instruction rather than an executable permission boundary; its effectiveness depends on sessions following it.