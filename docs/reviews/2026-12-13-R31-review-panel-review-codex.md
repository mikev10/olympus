# External review of R31, codex, 2026-12-13

The multi-seat review panel (R31, PR #447), reviewed from the bundle alone. The companion triage is `2026-12-13-R31-review-panel-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: openai. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini also raised 3 (as part of gemini-3), 5 (gemini-5), 6 (gemini-1) and 8 (gemini-4). codex raised 1, 2, 4 and 7 alone.
- **Date:** 2026-12-13
- **Bundle:** `2026-12-13-R31-review-panel-review-bundle.txt`, SHA-256 `6bfa53c8c6a565bd94115090f6b1f36aa5906a24e9d6163937e331f715dcce8f`, base `b1d0ae53` (`reviewed/R106`), head `36cbbf2f` (the R31 unit branch tip at ship, STATUS marked done). It held every changed file outside `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml`: new files whole, modified files as function-context diffs, 46 sections. Prompt: `2026-12-13-R31-review-panel-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and performed no lookups. That is a self-report and cannot be checked independently. It also said a local shell read was blocked and it ran no tests.
- **Coverage, and any gap:** items 1, 3, 5 and 6 answered. Item 2 (tautological checks) was answered within findings 2 and 3, as checks that a mutation survives. Item 4 (language escape hatches) answered with "none demonstrated". Item 7 answered, saying the panel record is not an independence verdict.
- **Citations:** line numbers are new-side positions in the bundle, not repository locations. Treat them as hints.

---

BASE: b1d0ae53  
HEAD: 36cbbf2f  
packages/vault/src/types.ts  
0d711aff1a6fa2c2bc22ee3dd411ecd4

I have no prior project context. I performed no external lookups. This is a static review of the complete inline bundle; the environment blocked a local shell read, and I did not run tests. Citations use new-side source lines.

1. **packages/api/src/panel.ts:122 — factually wrong — high — An unreadable seat still completes the panel and permits review to exit.**

   A seated model can return a valid `TaskResult` whose narrative is `I looked and it seemed fine.` The runtime records unreadable findings, commits the task as passed, and combines that record into the panel. `combinePanel` copies `readable: false` without refusing it. The Vault accepts that value when it matches the source.

   This is directly reachable through model output. It violates the stated requirement that an unreadable seat is a refusal. The record does disclose unreadability, so this is **not** falsification of the readability flag; it is acceptance of an incomplete review.

   The conformance assertion at **packages/conformance/src/registry/panel.ts:348** explicitly requires this behavior. Consequently, making the runtime refuse unreadable seats would fail the current assertion.

   **Resolve:** distinguish unreadability from the presence of findings. Refuse completion when a seat’s findings message cannot be read, while leaving actual findings advisory. Alternatively, amend the stated property to explicitly permit an unreadable panel.

2. **packages/conformance/src/registry/panel.ts:329 — factually wrong — medium — The findings-integrity negative tests can pass without findings-integrity validation.**

   The first five altered records reuse the run and task of the panel already written by the successful run. Even if `reviewPanelProblem` stops validating entries and refused findings, the Vault’s write-once check rejects every altered record because its bytes differ from the existing panel.

   A concrete surviving mutation is to remove the entry/link/refused-finding validation while retaining seat validation. The first five negative cases still reject on overwrite; the sixth still rejects because the renamed seat does not match its source task. The unchanged panel remains accepted. All ten new assertions can therefore pass while the Vault accepts invented or omitted findings on a **first write**.

   This is an independent rejection masking the property under test, rather than a wholly tautological test.

   **Resolve:** test each malformed panel as its first write in a fresh store containing valid source findings. Assert the validation reason and verify that no panel was stored.

3. **packages/conformance/src/registry/panel.ts:222 — factually wrong — medium — “Every author” and the line’s L3 enforcement are not exercised by this assertion.**

   The line scenario has one build task whose author identities all have family `stub`. Checking that the recorded authors are nonempty and all `stub` does not establish completeness. The L3 case separately calls `seatReviewer`; it does not drive the line at L3.

   Two realistic mutations survive these ten assertions:

   - Truncate the author identities supplied by `review` to the first identity. A reviewer matching a later author can then be graded independent.
   - Pass level `1` to the line’s `seatReviewer` calls. The isolated L3 helper test still passes, while actual L3 enforcement is lost.

   **Resolve:** create a task authored by multiple families, including a failed or escalated attempt, and seat a reviewer matching only the later author. Exercise the line’s L3 refusal and verify the exact author set.

4. **packages/conformance/src/registry/panel.ts:242 — factually wrong — medium — The workspace-isolation test can pass without planting its distinguishing file.**

   Seat one’s file write ends with `.catch(() => '')`. There is no positive assertion that the write succeeded. If it fails, seat two’s observation of an absent file proves nothing about whether its workspace inherited seat one’s contents.

   A regression that copies seat one’s workspace into a different directory can evade this probe when the planting operation fails. Different directory names do not establish independent contents.

   **Resolve:** verify that the marker exists in seat one’s tree before testing seat two. If writes are correctly forbidden, assert that prohibition explicitly and use a separate controlled fixture to test whether prior-seat contents can reach the next seat.

5. **packages/core/src/station/machine.ts:211 — factually wrong — medium — Missing panel evidence defaults to success.**

   `input.panelsMissing ?? []` makes omission indistinguishable from a completed check finding nothing missing. With a panel policy and otherwise satisfied approval requirements, a caller can omit the field and receive a successful transition.

   The main `runLine` path supplies it, so this is **not a demonstrated model-controlled bypass of that path**. However, `standingOf` calls `transition` without it, and the abstraction itself violates the stated “missing check is a refusal” requirement. The conformance helper always supplies the field, so it misses this case.

   **Resolve:** require an explicit panel-check result for forward review transitions, reject its absence at runtime, and have status readers derive that evidence from the Vault.

6. **packages/api/src/run.ts:2089 — factually wrong — medium — Resume does not repeat panel admission checks.**

   Resume calls `capabilityRefusalFor(req.components, drafted)` with its default one-seat count and never calls `panelRefusal`. Per-seat execution still checks capability and family, but it does not check identity uniqueness across the panel.

   Concrete configuration failure: admit a policy naming `[family-x, family-x]` with distinct reviewer identities, stop before review, and resume with both seats bound to the same trusted driver/model. Both seats can run and produce a panel. The initial uniqueness check does not protect the resumed composition.

   This requires a host configuration change, which the specified adversary does **not** control. It is a lifecycle/configuration defect, not an exploit through model output. None of the ten assertions exercises panel resume.

   **Resolve:** repeat panel capability and fillability checks on resume, including comparison against identities of seats already completed before the stop.

7. **packages/conformance/src/registry/panel.ts:118 — factually wrong — low — Any inspection error counts as proof that admission left nothing behind.**

   Every `readRunState` rejection means “no state,” and every `readdir` rejection becomes an empty tree listing. Permission failures, malformed state, or I/O errors therefore let the cleanup assertion pass without establishing absence.

   **Resolve:** accept only the documented no-state error and the expected missing-directory condition. Propagate all other failures.

8. **packages/conformance/src/registry/panel.ts:264 — a tradeoff I would have made differently — low — Harmless naming changes break the isolation assertion.**

   The test locates workspace directories using `includes(\`${task}.\`)`. Replacing task-bearing directory names with opaque identifiers preserves isolation but fails the assertion. Furthermore, the seat-one search can match a derived seat’s path because that path also contains the base review id followed by a dot.

   Admission assertions similarly require particular prose fragments rather than solely structured refusal evidence.

   **Resolve:** associate captured sandbox provisions with task calls explicitly, compare the resulting workspace sources, and expose structured seat identifiers in admission refusals. I found no concrete assertion hang in the shown code.

The source also has mechanisms that appear sound under the stated trust boundary:

- **Graph-derived seats:** `parseGraph` rejects caller-supplied panel-shaped ids and derives later seats from the policy count (**packages/api/src/validate.ts:779, 856**). The shown creation, drafting, and loading paths carry that count. I found no graph-only construction that skips a required seat.
- **Family checks:** `review` checks resolved and reported families before committing a successful seat. Reporting another family cannot widen the runtime’s recorded independence grade. The pre-execution branch deserves its own mutation test; the new reported-family scenario does not exercise it.
- **Finding conservation:** the actual `reviewPanelProblem` implementation validates source membership, matching locations, duplicate links, omitted findings, and refused causes (**packages/vault/src/local/vault.ts:770**). The weakness above is in proving that protection through tests.
- **Missing source records:** `combinePanel` requires findings associated with each committed result; missing sources return `null`, and the main line supplies the missing-panel refusal. Read or JSON errors propagate rather than becoming successful panels.

The casts, branded identifiers, `readonly` fields, and `collectedBy: 'runtime'` literals are not security boundaries. Nevertheless, I found no demonstrated cast, declaration-merging, generic-erasure, or type-predicate exploit reachable through the allowed inputs. The party cannot execute TypeScript in the runtime or invoke the Vault directly. Replacing a trusted Vault or driver would exceed this threat model.

The adversarial framing is useful, but “a panel record claims a full, independent panel” overstates what this record represents. It contains source references and readability, not an independence verdict (**packages/vault/src/types.ts:1468**). Independence must be read with run state, and the explicitly excluded lower-level behavior permits reduced independence. The sharper question is whether runtime evidence proves every required seat ran with the required identity, family, and isolation—and whether exit requires that evidence. Unreadability is the clearest current mismatch; the tests also leave substantial room for those protections to regress unnoticed.