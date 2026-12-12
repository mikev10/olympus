# External review of R30, codex, 2026-12-10

The external review of R30, hosting-platform integration: a deploy's result recorded as an observation, and a plan that may name an environment. Each finding is checked against the code in `2026-12-10-R30-hosting-platform-integration-triage.md`. Everything under the rule below is the reviewer's text as the runner wrote it.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** Gemini raised codex-1 too (gemini-1), the store's record check this reply notes without a number (gemini-6), and three of the assertion gaps in codex-4 (gemini-4). Codex alone raised codex-2, codex-3, codex-5 and codex-6.
- **Date:** 2026-12-10
- **Bundle:** `2026-12-10-R30-hosting-platform-integration-review-bundle.txt`, SHA-256 `7859e2d46005684bd9513ce2dc8e169ce008da4dd6bf182c047cf22e6dcad61f` (the manifest's `bundleSha256`), base `reviewed/R81`, head `b16baf4` (the unit as shipped, before any review fix). It held every new file in full and every modified file as a function-context diff, 33 sections. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were left out. Prompt: `2026-12-10-R30-hosting-platform-integration-review-prompt.txt`.
- **Prior context and lookups:** it stated none of either, and that it could run nothing. A self-report; not independently verifiable.
- **Coverage, and any gap:** all seven items answered. Item 2 is answered with one vacuous check (codex-5) and no tautological assertion; item 7 says the framing is right, with one qualification.
- **Citations:** line numbers are positions in the bundle's diffs, not the repository. Each was treated as a hint to the function it names.

---

Prior context: none. External lookups: none. I reviewed the complete inline bundle. Shell access was blocked, so I did not run tests or independently verify the file’s SHA-256.

BASE: reviewed/R81  
HEAD: b16baf4  
packages/vault/src/types.ts  
b0b2ba58b3a99d5a8615bff3e0908e67

1. **`packages/api/src/observation-plan.ts:279` — factually wrong — high — delivery order can make an older success defeat a newer failure.**

   Construction: one deployment emits success and then failure within the same second. Both statuses carry the same `created_at` and deployment ID. Deliver the failure first and the success second. The comparison uses `recordedAt` before its failure-preferring tie breaker, so success wins. Both deliveries can be correctly signed; no timestamp forgery is needed.

   The available fixture timestamps have second precision. The implementation discards `deployment_status.id`, leaving it unable to recover status order within that second. The unit test explicitly expects the later-recorded success to win this case.

   **Resolve:** preserve a signed status identity/order discriminator and test reversed deliveries of same-second statuses. If their order cannot be established reliably, conflicting results must not resolve to working merely because success arrived later.

   Confidence: high in the selection bug; this construction requires two statuses generated within one timestamp interval.

2. **`packages/api/src/observe.ts:199`, `packages/api/src/observe.ts:233` — factually wrong — high — a partially written judgement preserves working after a newer failure arrives.**

   Construction:

   - The locked plan names production in both lists.
   - A signed success is stored.
   - Observation writes the `works:production` signal as working, then its next write fails.
   - The window remains open, and a newer signed failure arrives.
   - On retry, the new judgement sees the failure, but line 233 skips the already-recorded working entry. The remaining entry becomes regressed, and the completed reading retains the obsolete working result.

   A related case occurs if all plan signals were written but closing the window failed: line 199 returns `recorded` without consulting subsequently received deploy signals.

   This requires an ordinary storage failure, not a hostile Vault. The supplied existing partial-reading assertion expressly exercises that recovery model, but it does not change the evidence between attempts.

   **Resolve:** commit the evidence snapshot, complete judgement, and closure atomically, or version the judgement and supersede incomplete readings against a defined cutoff. Add a retry test that delivers a newer failure between attempts.

   Confidence: high.

3. **`packages/api/src/observe.ts:196`, `packages/api/src/observe.ts:214` — unclear — medium — a concurrent delivery may be recorded before closure yet omitted from the judgement.**

   The run’s observations are read at line 196. Several awaited operations follow before judgement and persistence. A failure delivered during that interval can be stored against the run while the judgement still uses the earlier success-only array. The later read of observations beside the runs does not refresh the run’s observations.

   Intake serializes its own deliveries, but the shown `NightlyJobs.run` and `signal` paths expose no common serialization with observation closure. Thus the likely result is a working plan signal and a counted deploy failure, both before the recorded close.

   **Resolve:** establish an atomic cutoff shared by delivery persistence and closure, or verify that the observation set has not changed before committing the judgement. Exercise the interleaving with a barrier after the initial observation read.

   Confidence: medium. The server wiring and remainder of `walkHistory` are not shown; an outer lock spanning both operations could prevent this.

4. **`packages/conformance/src/registry/deploy-signals.ts:572` — factually wrong — medium — the new assertion collection does not establish all the properties its titles claim.**

   These are **static mutation predictions for each individual assertion**, not executed mutation-test results. Some mutations could be caught by other assertions or unit tests.

   | Assertion | Realistic mutation that would leave it passing while breaking its named property | What would resolve the gap |
   |---|---|---|
   | `I7.deploy-status-extracts-its-fields-only` | Log `deployment_status.target_url` during extraction. The captured bodies used inside `written()` have empty target URLs. Other tests supply a nonempty target URL but do not check their output. Arbitrary delivery text would reach a log. | Put distinct nonempty markers in every excluded field; capture output across accepted and refused cases. |
   | `I4.deploy-status-needs-its-grant` | Move body consumption before subscription lookup, then still return 404 without recording a decision. The test sends a complete small body and observes only status and records; it cannot establish that no bytes were read. | Use an instrumented body reader, or an unfinished streaming request whose headers alone must receive refusal. |
   | `I5.deploy-status-state-is-closed` | Swap `failure` and `error` in `recordSignal`. The assertion compares the **sorted set** of three recorded states, which remains unchanged. Neither state was recorded “as itself.” | Assert each delivery’s deployment ID and corresponding recorded state together. |
   | `I7.deploy-status-starts-nothing` | Move the candidate-budget refusal ahead of signal routing. Its budget is one, but it never fills that budget with a candidate; three signals still encounter a candidate count of zero. | Seed a candidate that exhausts the budget before delivering a signal. |
   | `I2.deploy-signal-attributed-by-commit` | Replace exact SHA matching with abbreviated-prefix matching. Its two merges and stray commit do not deliberately collide, so attribution still appears correct. | Supply distinct recorded commits with a shared prefix and assert full identity matching. |
   | `I5.plan-environment-needs-a-subscription` | Validate only the first entry of each plan list. Every environment-admission example here has one entry per list, so an ungranted second entry would escape without failing this assertion. | Place ungranted environments after granted checks and environments in both lists. |
   | `I5.plan-deploy-missing-is-not-working` | Remove the environment comparison in `decidingDeploy`. The “missing” scenario supplies another commit’s success, but supplies no success for another environment on the merge commit despite its comment mentioning one. | Deliver a granted staging success on the same merge commit while judging production. |
   | `I3.plan-deploy-judged-from-the-store` | Delete the drafted-plan hash comparison in `planOf`. This assertion seeds only a supplied plan, so the loss of the locked-draft protection is invisible. | Judge a drafted environment plan with conflicting workspace bytes and a deliberately mismatched draft/lock hash. |

   The relevant collection references are lines 572–576. The store-only assertion itself begins at line 541.

   The signature boundary is another substantial omission from these new assertions: their intake helper always supplies a valid signature. Removing Intake’s signature rejection would not be detected merely by verifying that the captured fixtures have valid signatures. Test unsigned, wrong-secret, and modified-body deliveries through the real route, with a positive control.

5. **`packages/conformance/src/registry/deploy-signals.ts:566` — factually wrong — low — the empty-result check passes when no environments are judged.**

   `empty.deploys.some(...)` is false for `[]`. Changing `judgePlan` to return no deploy judgements when its signal input is empty leaves this check passing, even though neither planned entry receives the required missing result.

   **Resolve:** assert the expected length and identities, then assert that both statuses are missing.

   This is a concrete vacuous check. I did not find a whole new assertion that is tautological regardless of the implementation.

6. **`packages/conformance/src/registry/deploy-signals.ts:575` — a tradeoff I would have made differently — low — harmless diagnostic changes can fail the admission assertion.**

   `ENVIRONMENT_NEEDS_A_SUBSCRIPTION` requires the message to contain the exact substring `"'staging'"`; its drafted-plan branch also requires exactly one reported problem. Changing the message to `environment staging is not subscribed`, or adding another accurate diagnostic, fails the assertion without weakening refusal.

   **Resolve:** assert the refusal code, structured path, and structured environment identity. Test presentation wording separately if it is a contractual interface.

   I cannot establish a harmless-change hang from the supplied code. The assertion harness and server shutdown implementation are absent.

The **store validator is weaker than its “whole” description**, although this is not an attacker-reachable bypass under your trust assumptions. At `packages/vault/src/local/vault.ts:167`, a deploy environment needs only to be a nonempty string. At line 188, a seen environment plan signal needs a valid deployment and state, but `status: 'working', state: 'failure'` still passes. These checks also do not themselves reject extra keys. Reusing the environment class and enforcing verdict/state consistency would make the store a stronger backstop against implementation mistakes. I would not claim that an attacker can invoke this API or replace the trusted Vault.

The TypeScript escape hatches have the same distinction. `isDeployRef` at `packages/api/src/observation-plan.ts:107` proves only ownership of a property, and `r as Deploy` at line 274 performs no runtime validation. Casts through `unknown`, structural typing, and declaration merging cannot establish authenticity or immutability. However, the attacker described here cannot insert such casts into the runtime process. The relevant protection is validation of JSON and stored records at runtime; I found no demonstrated route from a model-written plan to an executable TypeScript escape.

Several mechanisms are sound within the shown boundaries:

- `packages/triggers/src/github.ts:185` constructs a fresh fixed field object, requires agreement between environment fields, checks exact subscription membership, and sends final states through the schema. Descriptions, URLs, ref and payload are not copied.
- `packages/api/src/intake.ts:100` checks the signature before extraction, and the signal-only guard prevents a deploy event from falling through into candidate creation. The cryptographic implementation and HTTP body-reading boundary are not included, so I cannot certify those implementations.
- `packages/api/src/observe.ts:126` reads plans from admission or locked draft records; the drafted bytes are hashed against the lock before parsing. No workspace read appears in that path.
- `packages/api/src/observation-plan.ts:292` gives an absent deploy signal a missing verdict. Working requires a selected success.
- `packages/api/src/outcomes.ts:615` counts deploy failures separately, while the change-failure predicate remains based on rollbacks and failed checks.

A listed environment is **permission to accept evidence, not proof that evidence can arrive**. `ungrantedEnvironments` checks subscriptions and enabled kinds; it does not establish that a webhook exists, the host secret resolves, or a closure job is scheduled. A configuration can therefore satisfy admission while providing no operational observation. That does not create working evidence—the missing path remains important—but capability wording should distinguish authorization from operational readiness.

The adversarial framing is appropriate for authenticity, ordering, persistence, and isolation. It needs one qualification: because the deploying platform’s reported state is attacker-controlled, a signed `success` proves that GitHub relayed that report, not that an environment actually worked. The code can enforce the former; this unit cannot independently prove the latter.

I found no demonstrated path in the shown runtime that produces an environment’s working verdict with **no selected signed success**, or that carries arbitrary excluded body text into a record or prompt. The concrete problems are that an older success can defeat a newer failure, and that an incomplete or concurrent observation can preserve a verdict that no longer reflects the evidence available before closure.