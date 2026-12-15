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