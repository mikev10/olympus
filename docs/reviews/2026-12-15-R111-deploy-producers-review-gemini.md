# External review of R111, gemini, 2026-12-15

The external review of R111 (a deploy status names who posted it, and a subscription lists the producers it lets through), from the Gemini family. Triaged in `2026-12-15-R111-deploy-producers-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools; three requests at the flex tier ended with HTTP 503 and the fourth, at the standard tier, answered (the manifest's `invocation.attempts`). `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** gemini-3 pairs with codex-3; gemini-4 pairs with codex-4; its answer to item 7 (a listed producer's credentials reachable by a workflow) pairs with codex-1. gemini-1, gemini-2, gemini-5, gemini-6, gemini-7 and gemini-8 were raised by Gemini alone.
- **Date:** 2026-12-15
- **Bundle: `2026-12-15-R111-deploy-producers-review-bundle.txt`, SHA-256 `e12cdc123fc299cd3fa218f280216fb5f9b4d0f09f241fc778d55948ba6b1cb1` (the manifest's `bundleSha256`), base `9a6d66e7` (`reviewed/R109`), head `d97e7ab9` (the branch tip when R111 shipped, before review). It held every changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`, new files whole and modified files as function-context diffs; the range also carried the docs-only amendment A-R11-01, none of whose files are in the bundle. Prompt: `2026-12-15-R111-deploy-producers-review-prompt.txt`.**
- **Prior context and lookups:** the reviewer said none and none. That is a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 to 5 are answered through its eight findings, none of which reports a construction that records a status from an unlisted producer today; item 6 is answered (mechanisms assessed as sound); item 7 is answered at length. Item 4 (language escape hatches) is answered only inside item 6, as "no TypeScript escape hatches were introduced in production code".
- **Citations:** line numbers are positions in the bundle's new-side diffs, not in the repository, and were treated as hints.

---

9a6d66e7
d97e7ab9
packages/vault/test/local.test.ts
debea30aaa4f1163c122fcef62d26b7d

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/conformance/src/registry/deploy-signals.ts:712-809` — unclear (assertion coverage gap) — medium**
   - **Concrete issue:** No conformance assertion exercises `extractGithub` (or the intake rig) with `producers: []`. `I3.deploy-status-from-a-listed-producer` passes only non-empty `producers` lists (`[CAPTURED_POSTER]`, `[WORKFLOW_AS_PRODUCER]`, `['app:mikev10']`, `['app:vercel']`), `I5.deploy-status-producer-read-or-refused` passes a 5-element list (`wide`), and `I4.deploy-status-lists-its-producers` calls only `validatePolicyDocument`. If someone changed `packages/triggers/src/github.ts:225` to `if (subscription.producers.length > 0 && !subscription.producers.includes(producer))` — the classic "empty allowlist means allow all" fail-open bug — every R111 and R30 assertion would still pass.
   - **What would resolve it:** Add a case in `I3.deploy-status-from-a-listed-producer` (or `I4.deploy-status-lists-its-producers`) calling `extractGithub(listing([]), ...)` on a captured delivery and asserting `outcome === 'ignored'`.

2. **`packages/core/src/policy/validation.ts:741` & `packages/core/src/trigger/schemas.ts:150,180` — a tradeoff I would have made differently (case-sensitivity mismatch with GitHub identities) — medium**
   - **Concrete issue:** `PRODUCER_CLASS` admits uppercase ASCII letters (`[A-Za-z0-9]`), while `validateSubscription` checks `producers.includes(WORKFLOW_PRODUCER)` and `new Set(producers).size !== producers.length` case-sensitively, and `extractGithub` checks `subscription.producers.includes(producer)` case-sensitively.
     - `app:GitHub-Actions` passes `validatePolicyDocument` despite the rule that the workflow app cannot be listed. Today it does not match `github-actions[bot]` at extraction time because `extractGithub` is also case-sensitive, so this is not an immediate bypass — **but** a realistic future fix to make producer matching case-insensitive (matching GitHub's own case-insensitive login/slug semantics) without updating `validateSubscription` would immediately allow `app:GitHub-Actions` to bypass the ban.
     - Conversely, `app:Vercel` or `user:Mikev10` (wrong casing of a real GitHub login) validates cleanly and silently ignores every real delivery, and `['user:Mikev10', 'user:mikev10']` bypasses the duplicate-producer check.
   - **What would resolve it:** Restrict `app:<slug>` to lowercase `[a-z0-9]` (GitHub App slugs are lowercase), and either normalize `producer` and `subscription.producers` to lowercase at both validation and extraction, or compare case-insensitively in `validateSubscription` (for both `WORKFLOW_PRODUCER` and duplicates) and document the exact-case requirement for `user:<login>`.

3. **`packages/conformance/src/registry/deploy-signals.ts:712-842` & `packages/vault/src/local/vault.ts:175-178` & `packages/api/src/observe.ts:88-92` — unclear (conformance registry does not cover store or `recordSignal` refusal) — medium**
   - **Concrete issue:** Deleting the `STORED_PRODUCER` check in `LocalVault.recordObservation` (`packages/vault/src/local/vault.ts:177`) or removing `checkFields('deploy-status', fields)` in `recordSignal` (`packages/api/src/observe.ts:88`) leaves all three R111 conformance assertions passing, because every R111 conformance assertion enters through `extractGithub` / `rig.deliver` (which refuses malformed creators before `recordSignal` or `LocalVault` is reached). The store's refusal is only covered by the package unit test in `packages/vault/test/local.test.ts:1035-1038`, and `recordSignal` has no direct malformed-producer test in this diff.
   - **What would resolve it:** If the conformance registry is meant to be the executable map for every capability claim in `.changeset/r111-deploy-producers.md` ("the store refuses a `deploy` record without one"), add a direct `vault.recordObservation` / `recordSignal` refusal check to `R111_I5`.

4. **`packages/conformance/src/registry/deploy-signals.ts:726-727` — a tradeoff I would have made differently (harmless hardening breaks the assertion) — low**
   - **Concrete issue:** `LISTED_PRODUCER` asserts that `extractGithub(listing(['app:github-actions']), workflow, ...)` returns `ok: true` with `extracted.producer === 'app:github-actions'`. A harmless — in fact stronger — defense-in-depth change that makes `extractGithub`, `checkFields`, or `LocalVault` refuse `app:github-actions` unconditionally (so an unvalidated subscription can never admit a workflow's own status) would fail `I3.deploy-status-from-a-listed-producer`.
   - **What would resolve it:** Decide whether `extractGithub` is intentionally allowed to extract `app:github-actions` when explicitly listed; if defense-in-depth is desired later, test `producerOf` directly or assert that `extractGithub` refuses/ignores `app:github-actions` regardless of the subscription list.

5. **`packages/conformance/src/registry/deploy-signals.ts:787` — a tradeoff I would have made differently (order-sensitive check on an unordered set) — low**
   - **Concrete issue:** `LISTS_ITS_PRODUCERS` asserts `JSON.stringify(kept?.producers) !== JSON.stringify([CAPTURED_POSTER, 'app:vercel'])`. A harmless change in `validateSubscription` that sorts or canonicalizes `producers` would fail this assertion even though producer allowlists have set semantics.
   - **What would resolve it:** Compare as sorted arrays or sets (after asserting length equality).

6. **`packages/conformance/src/registry/deploy-signals.ts:816` — unclear (non-final state ordering untested) — low**
   - **Concrete issue:** `PRODUCER_READ_OR_REFUSED` constructs every malformed-creator case from `workflow` (`state: 'success'`). If someone moved the `DEPLOY_STATES_NOT_FINAL` check (`packages/triggers/src/github.ts:228`) ahead of `producerOf` (`line 221`), a non-final status with a malformed creator would be `ignored` instead of `refused:schema`, and all assertions would still pass. (This does not violate I3 since non-final states record nothing, only the I5 refusal-vs-ignore boundary.)
   - **What would resolve it:** Include one malformed-creator case built from the captured `in_progress` delivery in `docs/proof/r111/deliveries.json` and assert `refused:schema`.

7. **`packages/core/src/trigger/schemas.ts:150,180` — a tradeoff I would have made differently (untested regex duplication and EMU incompatibility) — low**
   - **Concrete issue:**
     - `CHAR_CLASSES['deploy-producer']` (line 150) and `PRODUCER_CLASS` (line 180) are two separate regex literals in the same file. `packages/vault/test/local.test.ts:1021-1025` checks `STORED_PRODUCER` against `PRODUCER_CLASS`, but nothing checks `CHAR_CLASSES['deploy-producer']` against `PRODUCER_CLASS`. Defining `CHAR_CLASSES['deploy-producer']` from `PRODUCER_CLASS` (or vice versa) eliminates that drift vector.
     - `PRODUCER_CLASS` excludes `_`, which rejects GitHub Enterprise Managed User (EMU) logins (`user_shortcode`). This fails closed (safe), but is a false refusal if an EMU account is ever listed or posts a status.
   - **What would resolve it:** Reuse one regex constant for `CHAR_CLASSES['deploy-producer']` and `PRODUCER_CLASS`. (Only widen for `_` if EMU accounts are in scope.)

8. **`docs/proof/r111/deliveries.json` & `packages/conformance/src/registry/deploy-signals.ts:765` — unclear (fixture fidelity for third-party GitHub Apps) — low**
   - **Concrete issue:** `deliveries.json` contains real GitHub-signed deliveries for `github-actions[bot]` (`Bot`) and `mikev10` (`User`), but no real delivery from a third-party GitHub App. The `vercel[bot]` platform fixture in `LISTED_PRODUCER` (line 765) is synthesized by overwriting `creator.login` and `creator.type` on the workflow delivery (leaving `github-actions[bot]`'s `id` and URLs in `creator`), and the `performed_via_github_app` fixture (line 769) is also synthetic. Confidence that third-party GitHub Apps use `{ login: '<slug>[bot]', type: 'Bot' }` is high because `github-actions[bot]` is itself a GitHub App bot in the captured payload (`html_url: "https://github.com/apps/github-actions"`), but it is not directly captured from a non-Actions app.
   - **What would resolve it:** If stronger fixture proof is wanted, capture one real delivery from a second GitHub App; otherwise the current evidence is reasonable and honestly documented.

---

### Mechanisms Assessed as Sound

- **`producerOf` and `extractGithub` (`packages/triggers/src/github.ts:79-96, 209-236`):**
  - Correctly distinguishes `type === 'Bot'` (requiring trailing `[bot]` via `/^(.+)\[bot\]$/u`) from `type === 'User'`, refusing `null`, non-objects, non-string `login`, `Organization`/`Mannequin`/unknown `type`, bots missing `[bot]`, users containing `[bot]`, and anything failing `PRODUCER_CLASS`.
  - Correctly reads `deployment_status.creator` rather than `deployment.creator` or `body.sender`, and ignores `performed_via_github_app` (preventing a user posting through an OAuth/app flow from being read as the app).
  - Checks `PRODUCER_CLASS.test(producer)` before `subscription.producers.includes(producer)`, so a malformed creator on a granted environment is refused as `refused:schema` rather than silently ignored as unlisted.
  - Checks `subscription.producers.includes(producer)` before `state`, so unlisted producers cannot record signals or trigger schema errors with arbitrary states.
- **`validateSubscription` (`packages/core/src/policy/validation.ts:703-749`):**
  - Default-deny when `producers` is absent (`[]`), refuses empty/missing `producers` on `deploy-status`, refuses non-empty `producers` on all other kinds, and refuses `app:github-actions`.
- **`recordSignal` (`packages/api/src/observe.ts:86-92`) and `LocalVault.recordObservation` (`packages/vault/src/local/vault.ts:151, 175-178`):**
  - Both re-validate the `deploy` signal with `producer` required and held to `PRODUCER_CLASS` / `STORED_PRODUCER` before writing; no TypeScript escape hatches (`any`, unsound casts, or weak type predicates) were introduced in production code.
- **R111 conformance assertions (`packages/conformance/src/registry/deploy-signals.ts`):**
  - Non-tautological: they verify GitHub's HMAC-SHA256 signatures on the captured bytes, verify `withCreator` leaves `body.sender` untouched (so reading `sender` instead of `deployment_status.creator` fails), and include positive controls alongside refusals.

---

### Assessment of the Framing (Question 7)

The framing is right for what webhook extraction can verify, **but it stops short of the real bypass of I3 ("an agent may not be judged by an artifact it can write") for repositories that deploy via GitHub Actions.**

Banning `app:github-actions` only blocks workflows using the default `GITHUB_TOKEN`. In practice, repositories that deploy from GitHub Actions — especially once `app:github-actions` is rejected by policy — often mint a dedicated GitHub App or machine-user PAT and store its key/token in repository Actions secrets, then list that app or user in `producers`. If a change can add or edit `.github/workflows/*.yml` and that workflow can read the repository secret, the workflow can post `deployment_status` with `state: "success"` using that secret. GitHub will sign the delivery with the listed app or user as `creator` (and `workflow_run: null`), making it byte-for-byte indistinguishable from an external deployment platform.

A second, narrower version of the same gap is a listed producer that subscribes to `deployment` events and posts `deployment_status` on deployments created by `github-actions[bot]`, since `extractGithub` intentionally ignores `deployment.creator`.

**What to ask instead (in addition to the current question):** *What prevents a repository workflow controlled by the change from accessing any listed producer's credentials (e.g., via repo-level Actions secrets) or triggering a listed producer to post `success` on a workflow-created deployment?* Because the signed `deployment_status` webhook body cannot answer that, I3 for deployments depends on an operational boundary outside R111: every listed producer must hold credentials unreachable from repository workflows (e.g., an external CD platform like Vercel, or credentials gated behind protected environments/external approvals that an unmerged or unreviewed workflow change cannot reach). That assumption should be stated explicitly wherever `producers` is documented or configured.