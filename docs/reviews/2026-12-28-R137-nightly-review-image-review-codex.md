# External review of R137, codex, 2026-12-28

Codex's review of R137, which gives a nightly review seat's record the image its sandbox was started from, and of the tooling that rode in the range (`scripts/paid-run.ts`, four skills, one `CLAUDE.md` line). The triage of both reviews is `2026-12-28-R137-nightly-review-image-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run (CLI 0.155.1) under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`. 60,375 input tokens against a floor of 35,501; all four bundle markers echoed.
- **Cross-family agreement:** codex-1 and codex-2 (the paid-run hold's rerun and release races) match gemini-1 and gemini-4; codex-4 matches gemini-2; codex-6 matches gemini-3 in part (the vacuous byte check). codex-3, codex-5, codex-7, codex-8 and codex-9 were raised by codex alone.
- **Date:** 2026-12-28
- **Bundle:** `2026-12-28-R137-nightly-review-image-review-bundle.txt`, SHA-256 `a450ef7e90c6032fc0a4ac8beaabc660482e64de4be036c0adeb5ec6fd28b2d2`, base `8351aeed` (`reviewed/R134`), head `6b0d809a` (R137's branch with the unit marked done). It held 17 sections: R137's code and registry entries, its changeset, and the tooling and amendment changes merged since R134 (#537, #538). `docs/decisions/` and `docs/plan/` were left out and named in its header. Prompt: `2026-12-28-R137-nightly-review-image-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had none and made no external or project lookups, and that a local file metadata check was blocked. This is a self-report and cannot be checked independently.
- **Coverage, and any gap:** items 1, 2, 3 and 5 are answered through the findings, and item 6 (sound mechanisms) and item 7 (the framing) in the closing assessment. Item 4 (language escape hatches) has no finding of its own; codex-3 touches type erasure at the write boundary.
- **Citations:** line numbers are positions in the bundle's files, and are treated as hints, not as located lines in the repository.

---

BASE: reviewed/R134
HEAD: 6b0d809a
scripts/test/paid-run.test.ts
89fbc6bad2b4956f5ac641f57228f947

Prior context: none. Lookups: no external or project lookups; a local file metadata check was blocked. This review uses the complete bundle supplied in the prompt.

### Findings

1. **scripts/paid-run.ts:158 — factually wrong — high.** Any process reserving a `rerun` for the held PR skips acquiring the lock. Two such processes can both read a $7.60 ledger, both pass the cap check at line 164, and both append a $0.40 run at line 168. The total becomes $8.40 without approval. Require a session ownership token for reruns and serialize each ledger check with its append.

2. **scripts/paid-run.ts:133 — factually wrong — high.** `release` checks only the PR number. Another session working on that PR can release the live holder’s lock; a third session can then acquire it while the first still believes it holds it. This also permits the rerun path above. Bind release to the holder’s token and make release safe against a concurrent replacement.

3. **packages/vault/src/local/vault.ts:2204 — factually wrong — medium.** `nightlyReviewImageProblem` accepts every non-object `review`, including `[]` or a string cast to `NightlyReview`. Both Vaults can therefore write a present review with no image field; TypeScript’s type is erased at the write boundary. Accept `null` for no review, but reject other non-record values. The model cannot construct this record through the shown `seatOnce` path, so this is a Vault contract gap, not a demonstrated model-controlled exploit.

4. **packages/conformance/src/registry/units/R137.ts:75 — factually wrong — medium.** The positive call test uses one content ID. A change that always records the fixture’s `sha256:777…` for image-backed seats would pass it while misnaming every other image. The tests also never return an unreadable `TaskResult` or a result that fails regrading: changing either corresponding `seatOnce` return to `UNSEATED` would record `null` for a made call and leave both assertions passing. Test at least two distinct IDs and those return paths.

5. **packages/conformance/src/registry/units/R137.ts:49 — a tradeoff I would have made differently — low.** `names()` requires the image object to have exactly one key. Adding harmless provenance beside the correct `id` would fail the assertion although the record still names the right image, creating pressure to loosen the test. Compare the required ID and validate any new field separately.

6. **packages/conformance/src/registry/units/R137.ts:166 — factually wrong — medium.** The legacy read assertion exercises only `LocalVault`; removing normalization from `StubVault.readNightly` would leave it passing. The later `listObjects` byte check is also vacuous if no matching object is yielded. Seed and read a legacy Stub record, and require finding the named object before comparing its bytes.

7. **.claude/skills/open-prs/SKILL.md:150 — unclear — medium.** After listing *all* labelled PRs, the command checks CI on “that branch” once. If selected PR B has a completed run while labelled PR A has a paid run in progress, the displayed check can permit B’s merge during A’s run. Check the newest CI run for each labelled branch while holding the lock. Confidence: medium; the intended meaning of “that branch” needs confirmation.

8. **CLAUDE.md:61 — unclear — medium.** “Merge and tag are the maintainer’s” conflicts with `.claude/skills/merge-unit/SKILL.md:332`, which lets a session merge after the maintainer types `/merge-unit`, and with that skill’s tag step. State explicitly whether the maintainer must perform those acts or may authorize the session to perform them. Confidence: high that the wording conflicts; the intended authority needs confirmation.

9. **scripts/paid-run.ts:164 — a tradeoff I would have made differently — medium.** Any nonblank `--approved` value bypasses the cap; the script cannot tell whether the maintainer supplied it. A session can copy the example approval string without receiving the maintainer’s word. If the cap must be enforced by tooling, obtain approval from a trusted channel or record a maintainer-issued authorization tied to the run. The current skill wording supplies only a procedural guard.

### Assessment

The shown `seatOnce` image assignment is sound for its current return paths: it validates the supplied image before provisioning, passes that same string to the sandbox, and does not read the image from `TaskResult`. The Vault checks correctly refuse a missing image field on an object review, tags, `not-recorded`, and `null` paired with a non-null reading. The hard-link acquisition and unreadable-ledger behavior fail closed for distinct PRs; a crashed holder requires the documented maintainer release.

The model-and-tree adversary is not the main route to an incorrect image in this code. It can select failure paths, but cannot select the provisioned image or write the review object. The sharper questions are whether each runtime return path remains tied to the provisioned image, whether the Vault rejects malformed typed callers, and whether separate agent sessions can coordinate paid runs and merges safely.