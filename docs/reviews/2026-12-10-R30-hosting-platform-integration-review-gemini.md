# External review of R30, gemini, 2026-12-10

The external review of R30, hosting-platform integration: a deploy's result recorded as an observation, and a plan that may name an environment. Each finding is checked against the code in `2026-12-10-R30-hosting-platform-integration-triage.md`. Everything under the rule below is the reviewer's text as the runner wrote it.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools, answered at the flex tier. `cleanRoom` is `null` because an API call loads no local configuration. The subscription route was not tried: the payload was over the size it takes whole.
- **Cross-family agreement:** Codex raised gemini-1 too (codex-1), gemini-6 (in an unnumbered note), and three of the assertion gaps in gemini-4 (codex-4). Gemini alone raised gemini-2, gemini-3 and gemini-5.
- **Date:** 2026-12-10
- **Bundle:** `2026-12-10-R30-hosting-platform-integration-review-bundle.txt`, SHA-256 `7859e2d46005684bd9513ce2dc8e169ce008da4dd6bf182c047cf22e6dcad61f` (the manifest's `bundleSha256`), base `reviewed/R81`, head `b16baf4` (the unit as shipped, before any review fix). It held every new file in full and every modified file as a function-context diff, 33 sections. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were left out. Prompt: `2026-12-10-R30-hosting-platform-integration-review-prompt.txt`.
- **Prior context and lookups:** it stated none of either. A self-report; not independently verifiable.
- **Coverage, and any gap:** all seven items answered. Item 2: no tautological assertion found. Item 7 proposes a sharper question, which is gemini-2 and gemini-1.
- **Citations:** line numbers are positions in the bundle's diffs, not the repository. Each was treated as a hint to the function it names.

---

reviewed/R81
b16baf4
packages/vault/src/types.ts
b0b2ba58b3a99d5a8615bff3e0908e67

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/observation-plan.ts:279-282` — factually wrong — medium**
   - **Issue (fail-open on delivery-order tie-break):** `decidingDeploy` orders deploy signals by `signal.at.at`, then `BigInt(signal.deployment)`, then `recordedAt`, and only prefers non-success over success when `order === 0`. GitHub's `deployment_status.created_at` has 1-second resolution (as seen in `docs/proof/r30/deliveries.json`, e.g. `"2026-12-10T17:37:07Z"`), whereas `recordedAt` has millisecond precision and `Intake.deliver` processes deliveries serially. If two final statuses are created on the same deployment within the same second (e.g. `success` followed by `failure`), `signal.at.at` and `signal.deployment` are equal, so `recordedAt` (delivery arrival order) decides the winner and the `order === 0` failure-wins branch is never reached. Because the adversary (or normal webhook retries) controls delivery order, delivering `failure` before `success` gives `success` a later `recordedAt`, causing the environment to be judged `working` instead of `regressed`.
   - **Resolution:** Either drop `recordedAt` from the tie-breaker so equal `(signedAt, deployment)` always fails closed to non-success, or also extract `deployment_status.id` (monotonically increasing per status on GitHub) and use it as the tie-breaker before failing closed to non-success.

2. **`packages/core/src/trigger/schemas.ts:205-211`, `packages/triggers/src/github.ts:173-204`, `packages/vault/src/types.ts:612-614` — a tradeoff I would have made differently — medium**
   - **Issue (no producer identity pinning on deploy signals):** Unlike `CheckRef`, which requires an `app` slug because any app with write access can post a check run under any name, `deploy-status` and `DeployRef` do not extract or check the producing app (`deployment_status.performed_via_github_app` / `deployment.performed_via_github_app`). Any GitHub App, workflow (`GITHUB_TOKEN` with `deployments: write`), or user with repository write access can post a signed `deployment_status` with `environment: 'production'` and `state: 'success'` on the merge commit. That delivery passes HMAC verification and schema checks, records the change as `working` in `production`, and—if posted with a later timestamp—overrides a real hosting platform's `failure`.
   - **Resolution:** Extract `performed_via_github_app.slug` (or app id) as a typed field and allow subscriptions or `DeployRef` entries to pin the authorized deployer app, or explicitly treat `deployments: write` on repository workflows as a policy boundary that must be denied.

3. **`packages/core/src/policy/engine.ts:127` — unclear — medium (medium confidence)**
   - **Issue (potential runtime crash on omitted `environments`):** `validateSubscription` (`packages/core/src/policy/validation.ts:682-684`) treats `environments` as optional on non-`deploy-status` subscriptions so older policy files still validate. However, `cloneTriggers` calls `frozenCopy(s.environments)` without `?? []` (unlike `triggers.subscriptions ?? []` on the same line). If `StrictPolicyEngine.resolvePolicy` passes the caller's raw `PolicyDocument.triggers` to `cloneTriggers` rather than a normalized object returned by `validatePolicyDocument`, resolving a valid older policy that omits `environments` on a `ci-failure` or `issue` subscription will throw a `TypeError`. `NEEDS_ITS_GRANT` (`packages/conformance/src/registry/deploy-signals.ts:263-266`) only tests `validatePolicyDocument` on such a document, not `resolvePolicy`.
   - **What to check to resolve confidence:** Inspect `StrictPolicyEngine.resolvePolicy` in `packages/core/src/policy/engine.ts` (not included in the diff) to see whether `cloneTriggers` receives the raw input or the validated copy.
   - **Resolution:** Change `frozenCopy(s.environments)` to `frozenCopy(s.environments ?? [])` in `cloneTriggers` and exercise `resolvePolicy` on an omitted-`environments` subscription in `NEEDS_ITS_GRANT`.

4. **`packages/conformance/src/registry/deploy-signals.ts` — factually wrong (conformance coverage gaps & minor brittleness) — low**
   - **Realistic code changes that break the named property while all 8 assertions still pass:**
     - **Pre-merge (`beside`) signal join (`packages/api/src/observe.ts:210-211`):** Every assertion in `deploy-signals.ts` calls `seedMerge` *before* `rig.deliver`. Deleting the `beside` join in `observePlan` (passing only `already` to `judgePlan`) would lose deploy signals delivered before the merge was recorded, while all 8 assertions pass.
     - **Signed-time vs. deployment-id precedence (`deploy-signals.ts:478-479, 513-514`):** In both `r30-regressed-` and `r30-recovered-` (and in `packages/api/test/observation-plan.test.ts:57-59`), the later `at` timestamp also has the larger `deployment` id (`42 > 41`, `52 > 51`, `2 > 1`). Deleting the timestamp comparison in `decidingDeploy` and ordering by `deployment` id alone would leave every test passing.
     - **Cross-environment isolation in `decidingDeploy` (`deploy-signals.ts:451-452`):** The comment in `MISSING_IS_NOT_WORKING` says it checks another environment's success, but it only delivers a signal for another commit (`stray`) in `production` and never delivers a signal for another environment on commit `a`. Dropping `r.signal.environment !== environment` in `decidingDeploy` would still pass all conformance assertions (only unit test `observation-plan.test.ts:74` catches it).
     - **`enabled` gate in `ungrantedEnvironments` (`deploy-signals.ts:394`):** The `none` policy removes both `deploy-status` from `enabled` and `DEPLOYS` from `subscriptions`. Removing `if (triggers.enabled.includes('deploy-status'))` from `packages/api/src/observation-plan.ts:125` would still pass `ENVIRONMENT_NEEDS_A_SUBSCRIPTION`.
     - **Future-dated timestamps (`deploy-signals.ts:302`):** `STATE_IS_CLOSED` only tests a timestamp too far in the *past*; changing `Math.abs(now - signedAt) > maxAgeMs` to `now - signedAt > maxAgeMs` in `packages/triggers/src/github.ts:126` would still pass.
     - **Unlisted subscription body-read check (`deploy-signals.ts:222-227`):** `NEEDS_ITS_GRANT` asserts HTTP 404 and 0 trigger decisions on malformed JSON, which would still pass if the route read the body before rejecting with 404.
     - **Mixed check + deploy plan end-to-end:** No conformance assertion runs `walkHistory`/`observePlan` on a plan containing both a `CheckRef` and a `DeployRef`.
   - **Harmless changes that would make an assertion fail:**
     - `refusedNaming` (`deploy-signals.ts:380`) and the drafted-plan check (`deploy-signals.ts:424`) require the exact single-quoted substring `"'staging'"` / `"'production'"` in the human-readable error message; changing quote style or phrasing breaks `ENVIRONMENT_NEEDS_A_SUBSCRIPTION`.
     - `written()` (`deploy-signals.ts:133-150`) monkey-patches `process.stdout.write` and `process.stderr.write`; any unrelated log line containing `'node_id'` or `'api.github.com'` during `EXTRACTS_ITS_FIELDS_ONLY` would cause a false failure.
   - **Resolution:** Add a pre-merge (`beside`) delivery test, a smaller-id-with-later-timestamp test, a second-environment delivery on commit `a`, a disabled-kind-with-subscription test for `ungrantedEnvironments`, a future-timestamp test, and a mixed plan walk test; relax the quote-specific substring match on error messages.

5. **`packages/api/src/observation-plan.ts:279-281` — unclear — low**
   - **Issue (lexicographical `localeCompare` on timestamps):** `decidingDeploy` compares `signal.at.at` and `recordedAt` with `localeCompare`. While `recordSignal` normalizes timestamps via `Date.prototype.toISOString()`, `decidingDeploy` is an exported function whose own unit tests pass non-millisecond timestamps (`2026-12-10T10:00:01Z`). Mixed precision (`Z` vs `.000Z`) or timezone offsets (`+02:00`) sort incorrectly under `localeCompare`.
   - **Resolution:** Compare `Date.parse(candidate.signal.at.at) - Date.parse(best.signal.at.at)` (failing closed if either is `NaN`).

6. **`packages/vault/src/local/vault.ts:168-189` — unclear — low**
   - **Issue (asymmetric record validation in Vault):** `signalProblem` validates `deployment` against `DEPLOYMENT_ID`, but only checks that `environment` is a non-empty string (not `ENVIRONMENT_CLASS`) and does not check that a `plan-signal` with `status: 'working'` carries `state: 'success'` (or `status: 'regressed'` carries `failure`/`error`). Since only the trusted runtime writes to the Vault, this is defense-in-depth rather than an exploitable bypass.
   - **Resolution:** Validate `environment` against `ENVIRONMENT_CLASS` and check `status`/`state` agreement in `signalProblem`.

---

### Additional Requested Assessments

- **Tautological checks (Q2):** None of the assertions in `packages/conformance/src/registry/deploy-signals.ts` are tautological; each drives the real extractor, validator, API intake/observation path, and filesystem Vault with positive controls. The gaps are specific blind spots listed in Finding 4.
- **TypeScript escape hatches (Q4):** No `any`, no declaration merging, no module augmentation, and no unsafe casts in the new/changed production code. The single `as unknown as Uint8Array` cast remains confined to `packages/triggers/src/github.ts:116`; `r as Deploy` (`packages/api/src/observation-plan.ts:274`) is guarded by `r.signal.kind !== 'deploy'`; `isDeployRef` (`observation-plan.ts:108`) is sound over `CheckRef | DeployRef`.
- **Configuration satisfaction without effect (Q5):** A policy can list `environments: ['production']` while the webhook secret is unset/wrong or GitHub is never wired to send `deployment_status` events. In that case `works` fails closed to `missing` (never `working`), though `regressed` / `rollback` also stays `missing` (inherent to push-only webhooks). Similarly, a case mismatch (`Production` vs `production`) causes deliveries to be silently ignored as unlisted environments.
- **Mechanisms assessed as sound (Q6):**
  - *Extractor boundary (I7)* (`packages/triggers/src/github.ts:173-204`, `packages/core/src/trigger/schemas.ts:145-148, 205-211`): Only five byte-capped, whitespace-free fields leave the extractor, re-checked in `recordSignal` (`packages/api/src/observe.ts:88`). Free text (`description`, URLs, `payload`, `ref`, `task`, `creator`) cannot reach records, logs, or prompts.
  - *Signal-only routing* (`packages/core/src/policy/validation.ts:784-786`, `packages/api/src/intake.ts:124-131`): `deploy-status` is restricted to `observe-signal` in both validation and runtime (`SIGNAL_ONLY_KINDS`), so it never writes a candidate or starts a run even under an unvalidated policy.
  - *Default-deny environment grants* (`packages/core/src/policy/validation.ts:682-709`, `packages/api/src/observation-plan.ts:123-133`, `packages/api/src/run.ts:695-702`, `packages/api/src/drafting.ts:742-746`): Unlisted environments are ignored before state is read; `deploy-status` subscriptions must list at least one environment; supplied and drafted plans naming ungranted environments are refused before lock.
  - *Closed state set and missing-is-not-working* (`packages/triggers/src/github.ts:187-193`, `packages/api/src/observation-plan.ts:287-290`): Non-final states are ignored; unknown states (including `inactive`) are refused by schema; absent signals judge `missing`.
  - *Outcome isolation* (`packages/api/src/outcomes.ts:624-625, 718`): `deployFailures` is counted separately for closed changes before `window-closed` and alters no rate or `perRun` outcome.
- **Assessment of the framing (Q7):** The framing is right for I7 (payload isolation) and delivery-order robustness (which surfaced Finding 1), but slightly over-broad on the "get a merged change recorded as working" goal: if the adversary is assumed to control the environment name and state *within what GitHub would sign*, then without pinning the producing GitHub App (Finding 2), the adversary can simply have GitHub sign `{ environment: 'production', state: 'success' }`. The sharper question for this unit is: *who on GitHub is authorized to emit a deployment status for a granted environment, and how does the runtime resolve ambiguity when multiple statuses arrive within GitHub's 1-second timestamp granularity?*