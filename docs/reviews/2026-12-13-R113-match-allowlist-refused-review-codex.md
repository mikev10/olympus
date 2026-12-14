BASE: 28ef2ddf
HEAD: 6fc516d7
packages/conformance/src/registry/scan-reach.ts
8ffd9ebc8492db324ae18d2275afc1de

I had no prior project context and performed no lookups. This review uses the prompt’s bundle; I did not run tests or independently verify the SHA-256.

1. **packages/conformance/src/registry/scan-bytes.ts:192 — factually wrong — medium — The assertion does not establish its claimed matrix at all three admission points.**  
   Before nightly provisioning, it tests only the lowercase rule-level plural `match` configuration, followed by its targetless control. Top-level, singular, mixed-case, and explicit `secret` configurations never reach this part of the assertion.

   A concrete regression that survives this assertion: nightly admission validates configurations only when they contain custom `rules`. Its tested `match` configuration still gets refused, but this configuration bypasses that validation:

   ```toml
   [extend]
   useDefault = true

   [allowlist]
   regexTarget = "match"
   regexes = ['''skip''']
   ```

   That reopens whole-match filtering for default rules whose matches include attacker-chosen names. The manifest and policy-loader checks can remain correct, so their tests would not catch the nightly regression.

   **Resolution:** Run the complete refused/admitted matrix through each admission point, checking refusal details and provisioning independently. This is a confirmed coverage gap, not evidence that the current nightly implementation contains that regression.

2. **packages/conformance/src/registry/scan-bytes.ts:212 — a tradeoff I would have made differently — low — The vulnerability demonstration depends on the runtime continuing to accept an explicitly forbidden configuration.**  
   `scan()` invokes the runtime’s `scanTree`. Adding the same admission guard there as defense in depth would make `hidden.ok` false and fail this assertion, although protection improved. The exact comparisons at lines 214 and 217 also fail if the rig legitimately includes an additional finding under another rule, despite the intended `myco-token` behavior remaining correct.

   **Resolution:** Demonstrate the image’s allowlist semantics through a narrowly scoped raw-image helper, separate from runtime admission. Assert membership and absence for the two relevant path/rule pairs, permitting unrelated findings. Confidence: high for both dependencies; whether an additional finding occurs with this pinned image was not tested.

The shown `allowlistProblem` implementation is sound **for the tables supplied to it**: it examines singular and plural allowlists, checks folded-key collisions before targets, and prioritizes `line` over `match`. Missing and explicit `secret` targets pass this helper. The image comparison provides a meaningful positive control; it is not tautological. Visible scan errors, null findings, and unexpected empty results fail rather than pass. The guarded array cast supplies no attacker-accessible TypeScript escape hatch under the stated trust model.

I cannot establish exhaustive admission safety from this bundle: the bodies of `gitleaksRulesProblem`, `folded`, and `isTable`, and the three admission callers are absent. Consequently, rule traversal, parser equivalence, and refusal ordering across separate tables remain unverified. I found no concrete current admission bypass demonstrated by the supplied implementation.

The adversarial framing is appropriate for **supplied configuration admission**. It does not establish that adjacent text can never suppress a finding throughout the scanner: README.md:504 explicitly identifies a shipped default-rule match allowlist. That acknowledged boundary should remain distinct from the narrower capability this assertion proves.