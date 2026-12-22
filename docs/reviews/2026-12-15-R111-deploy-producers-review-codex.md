# External review of R111, codex, 2026-12-15

The external review of R111 (a deploy status names who posted it, and a subscription lists the producers it lets through), from the Codex family. Triaged in `2026-12-15-R111-deploy-producers-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (credentials a workflow can reach) was raised by Gemini too, in its answer to item 7; codex-3 pairs with gemini-3 (the store's refusal not held by the registry); codex-4 pairs with gemini-4 (the assertion that accepts the workflow's app). codex-2 was raised by Codex alone.
- **Date:** 2026-12-15
- **Bundle: `2026-12-15-R111-deploy-producers-review-bundle.txt`, SHA-256 `e12cdc123fc299cd3fa218f280216fb5f9b4d0f09f241fc778d55948ba6b1cb1` (the manifest's `bundleSha256`), base `9a6d66e7` (`reviewed/R109`), head `d97e7ab9` (the branch tip when R111 shipped, before review). It held every changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`, new files whole and modified files as function-context diffs; the range also carried the docs-only amendment A-R11-01, none of whose files are in the bundle. Prompt: `2026-12-15-R111-deploy-producers-review-prompt.txt`.**
- **Prior context and lookups:** the reviewer said it had no prior project context and performed no external lookups. That is a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 4 and 5 are answered within its four findings and its closing paragraphs (no tautology or fail-open path found; the casts shown give no escape hatch); item 6 is answered (the mechanisms it assessed as sound); item 7 is answered (a second question, whether the change can exercise a listed producer's authority).
- **Citations:** line numbers are positions in the bundle's new-side diffs, not in the repository, and were treated as hints.

---

BASE: 9a6d66e7  
HEAD: d97e7ab9  
packages/vault/test/local.test.ts  
debea30aaa4f1163c122fcef62d26b7d

I had no prior project context and performed no external lookups. This review uses the supplied bundle; I did not run the project’s tests. Locations below use new-side line numbers.

1. **packages/core/src/policy/types.ts:177 — unclear — high — Listing a producer does not establish that the change cannot act as it.**

   A concrete configuration is `producers: ['user:release-owner']` with that account’s deployment-write token available to repository workflows. A changed workflow uses that token to post `success` for the merge commit and `production`. GitHub identifies the status creator as `release-owner`; extraction, membership checking, schema validation and storage all succeed. The same construction applies to an allowed app whose credentials are available to the workflow.

   This requires an existing credential-access arrangement; the bundle does not establish that any particular installation has one. It does, however, show that excluding `app:github-actions` alone cannot establish the stated artifact-independence invariant. The observation can be correctly attributed and still be writable by the change being judged.

   **Resolution:** Make producer independence an explicit prerequisite: allowed credentials and the authority to request their deployment attestations must be inaccessible to editable workflows. Either enforce that boundary or scope the capability claim to authenticating and filtering the reporting identity. Confidence is high in the conditional construction; deployment configuration would resolve whether it is currently reachable.

2. **packages/conformance/src/registry/deploy-signals.ts:730 — factually wrong — medium — The negative cases do not prove exact producer membership.**

   Every well-formed unlisted-producer example also crosses identity namespaces: the workflow app against a user-only list, or a user against an app-only list. Consequently, replacing exact membership with namespace membership would leave these examples passing:

   ```ts
   subscription.producers.some(
     allowed => allowed.split(':')[0] === producer.split(':')[0]
   )
   ```

   That mutation admits `app:github-actions` under `['app:vercel']`, and any deployment-writing user under `['user:mikev10']`. The malformed-creator tests still refuse at the preceding validation checks. The changed R30 positive fixtures use the listed person and do not distinguish this mutation either.

   **Resolution:** Add end-to-end cases for an unlisted app against a different allowed app, and an unlisted user against a different allowed user. In particular, replay the captured workflow success against `['app:vercel']` and assert that no observation is written. Require this namespace-only mutant to fail.

3. **packages/vault/test/local.test.ts:1020 — factually wrong — medium — Regex equality does not prove enforcement, and the store tests omit the producer length boundary.**

   The equality assertion establishes that two exported regexes have identical source and flags. It does not establish that `signalProblem` uses that regex.

   For example, retain `STORED_PRODUCER` unchanged but replace its use in the store with the same character grammar without the 100-character limit. The equality test passes, as do the shown missing-prefix, bot-suffix and whitespace rejection tests. The store now accepts an oversized producer. Upstream extraction would still reject such a webhook, so this is a surviving mutation of the store’s promised boundary, not a demonstrated external bypass of the current intake.

   Conversely, expressing the store regex with equivalent syntax—such as `(?:user|app)` instead of `(?:app|user)`—fails the equality test despite preserving its accepted language.

   **Resolution:** Exercise `recordObservation` directly with valid boundary-length producers and oversized producers in both namespaces. Use behavioral checks to establish enforcement; treat source equality only as a deliberate maintenance constraint. Confidence is high for the shown tests.

4. **packages/conformance/src/registry/deploy-signals.ts:726 — a tradeoff I would have made differently — low — The assertion requires acceptance under a configuration policy explicitly forbids.**

   `asApp` deliberately supplies `['app:github-actions']` directly to the extractor and requires successful extraction. Adding an extractor-level refusal for that producer would strengthen defense in depth without rejecting any policy-valid deployment subscription, yet this assertion would fail.

   **Resolution:** Test bot-name derivation independently, or use an allowed synthetic app for successful extraction. Keep the captured workflow delivery as a rejection test against a valid app-only policy. This avoids coupling the security assertion to acceptance of an invalid configuration.

The central mechanism is otherwise sound within the stated trusted-runtime boundary. `producerOf` reads the **status** creator, preserves the `app:`/`user:` distinction, and rejects unknown creator types. The subsequent class check and exact membership comparison prevent a different signed identity from borrowing an allowed producer merely through descriptions, URLs, deployment ownership or state. Environment filtering precedes producer parsing; producer filtering precedes state interpretation. Ignored deliveries therefore do not become successful deploy observations. `recordSignal` revalidates the extracted schema, and the store checks producer presence and grammar.

I found no demonstrated tautological R111 assertion or local exception-to-pass path. `capturedR111` and `postedBy` fail on unreadable/malformed captures, missing matching deliveries or signature mismatch; their exceptions are not caught as success in the shown code. The registry runner and several unchanged helpers are absent, so their overall skip/error handling cannot be assessed from this bundle.

The casts shown do not provide the webhook adversary a TypeScript escape hatch. They erase compiler checks but do not replace the runtime creator, schema or membership checks. Calling `recordSignal` with fabricated typed fields, substituting a permissive Vault, or augmenting runtime modules would require control expressly excluded by the threat model.

The adversarial question is appropriate for **producer authorization**. For the stronger independence invariant, it needs a second question: **Can the proposed change exercise an allowed producer’s authority?** Correctly authenticating that producer cannot answer that question by itself.