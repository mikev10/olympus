# External review of R113, gemini, 2026-12-13

The Gemini family's review of R113 (a gitleaks allowlist with a `match` target is refused where rules are admitted). The triage of this review and the Codex one is in `2026-12-13-R113-match-allowlist-refused-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. It ran through Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied. It ran in a scratch home that was empty and a scratch work folder holding only the agent definition; the pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. The model name is the one the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported.
- **Cross-family agreement:** gemini-4 pairs with codex-2's first part, and gemini-6 with its second. gemini-1, gemini-2, gemini-3 and gemini-5 were raised by Gemini alone.
- **Date:** 2026-12-13
- **Bundle:** `2026-12-13-R113-match-allowlist-refused-review-bundle.txt`, SHA-256 `741261bbf7d14d579987b9c2d800a4780d643c97467293e7591570420059c59d` (the manifest's `bundleSha256`), base `28ef2ddf` (`reviewed/R94`), head `6fc516d7` (the unit branch after `v2` was merged in). It held the seven changed files outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`: the changeset, `README.md`, `security.ts` and its test, and three conformance registry files. Prompt: `2026-12-13-R113-match-allowlist-refused-review-prompt.txt`.
- **Prior context and lookups:** it says it had none and performed none. That is its own report, and it cannot be checked.
- **Coverage, and any gap:** items 1, 2 (none found), 3, 4 (none found), 5 and 6 are answered. Item 7 is answered in gemini-1, which proposes a different framing.
- **Citations:** line numbers are positions in the bundle, not in the repository, and are treated as hints.

---

28ef2ddf
6fc516d7
packages/conformance/src/registry/scan-reach.ts
8ffd9ebc8492db324ae18d2275afc1de

Prior context: none. Lookups performed: none.

---

### Findings

1. **Framing / Threat Model** (`README.md:504-510`, `packages/adapters/src/security.ts:187-200`) — **a tradeoff I would have made differently** — **medium**
   - **Issue:** The review framing assumes an adversarial party who *controls the gitleaks configuration* and tries to hide a secret by writing text next to it. Under that threat model, refusing `regexTarget = "match"` is not the binding constraint:
     1. Without supplying any custom allowlist at all, gitleaks 8.21.2's default `generic-api-key` rule already ships with a `regexTarget = "match"` allowlist (`README.md:504-510`), so writing `public_key = "..."` or `author_token = "..."` already hides any secret only `generic-api-key` would catch.
     2. A party who controls the gitleaks configuration can already admit a secret-target allowlist (`[allowlist]` with no `regexTarget`) that matches the secret's value (or everything except the seeded canary), or — *uncertain, medium confidence* — override a default rule's `id` in `[[rules]]` without `secretGroup` (making the whole match the "secret" so an admitted no-target allowlist reads the key name) or use `[extend] disabledRules`. Checking the rest of `gitleaksRulesProblem` (outside this diff) would confirm whether default-rule overrides and `disabledRules` are already refused.
   - **What to ask instead:** The realistic property this check actually protects is: *given a well-meaning repository or policy allowlist that an agent does not control, can text the agent writes beside a secret satisfy that allowlist?* Reframing the invariant around an untrusted change author against a trusted (or separately reviewed) config makes the purpose of R113 clear and highlights that the default `generic-api-key` allowlist is the same class of gap.

2. **`packages/adapters/src/security.ts:192-199`** — **a tradeoff I would have made differently** — **medium**
   - **Issue:** `allowlistProblem` uses a denylist (`targets.includes('line')`, `targets.includes('match')`) rather than an allowlist of permitted `regexTarget` values, and silently ignores non-string `regextarget` values (`typeof list?.regextarget === 'string' ? ... : undefined`). Any unrecognized string target (e.g., a typo or a new target if the pinned image is later bumped) or non-string value (e.g., `regexTarget = true`, `regexTarget = 1`, `regexTarget = ["match"]`) fails open and is admitted at all three admission points. (Low-to-medium risk on pinned 8.21.2 since gitleaks 8.21.2 only implements `line`, `match`, and default/`secret`, and `mapstructure` will reject array/table types at runtime, but it violates the fail-closed invariant.)
   - **Resolution:** After keeping the specific refusal messages for `'line'` and `'match'`, refuse any allowlist where `list.regextarget !== undefined` and `!(typeof list.regextarget === 'string' && (list.regextarget === '' || list.regextarget.toLowerCase() === 'secret'))`.

3. **`packages/conformance/src/registry/scan-bytes.ts:158-165` and `packages/adapters/test/source.test.ts:193-201`** — **unclear** — **medium**
   - **Issue:** Neither the conformance assertion nor the unit test covers **top-level `[[allowlists]]`** (the non-deprecated gitleaks 8.x plural syntax at the root table) or single-table `[allowlists]` / `[rules.allowlists]` (which `allowlistProblem` explicitly supports on `security.ts:189`). Top-level tests only use singular `[allowlist]` / `[ALLOWLIST]`, while plural `[[...]]` is only tested under `rules`. A realistic refactor that inspects `root.allowlist` at top level and `rule.allowlists` on rules would pass both `source.test.ts` and `I5.secret-scan-match-allowlist-is-refused` while admitting a top-level `[[allowlists]]` with `regexTarget = "match"` (which applies to all default rules).
   - **Resolution:** Add a top-level `[[allowlists]]` case (and a single-table `[allowlists]` case) to `refusedConfigs` in `scan-bytes.ts` and to the refusal loop in `source.test.ts`.

4. **`packages/conformance/src/registry/scan-bytes.ts:211-212`** — **a tradeoff I would have made differently** — **low**
   - **Issue:** The assertion calls the production `scan()` / `scanTree()` helper with the refused `match` configuration and asserts `if (!hidden.ok) throw ...`. That makes the assertion fail if a future defense-in-depth change enforces `gitleaksRulesProblem` inside `scanTree()` itself (so that no caller can execute a refused config). Weakening the assertion or removing the `scanTree()` guard would then become the easy path.
   - **Resolution:** Either invoke the pinned gitleaks container directly for the "proves the hole exists in 8.21.2" probe (decoupled from `scanTree()`'s admission guards), or pass an explicit test-only flag if `scanTree()` is ever hardened.

5. **`packages/conformance/src/registry/scan-bytes.ts:180-185`** — **a tradeoff I would have made differently** — **low**
   - **Issue:** The policy-load check reads `examples/policy.yaml` from disk and mutates it with `example.replace(/^triggers:\n/mu, block)`. Any harmless edit to `examples/policy.yaml` — adding a comment on `triggers:`, adding a `nightly:` block underneath it, or CRLF line endings — will break `I5.secret-scan-match-allowlist-is-refused` with a YAML error or missing-block error unrelated to R113.
   - **Resolution:** Construct a minimal valid policy YAML fixture directly in the test (or parse and serialize the example YAML) rather than string-splicing `examples/policy.yaml`.

6. **`packages/conformance/src/registry/scan-bytes.ts:213,216`** — **a tradeoff I would have made differently** — **low**
   - **Issue:** `JSON.stringify(hidden.by) !== JSON.stringify(['b.txt:myco-token'])` and `JSON.stringify(read.by) !== JSON.stringify(['a.txt:myco-token', 'b.txt:myco-token'])` assert exact equality over *all* findings, even though `[extend] useDefault = true` is active. A harmless image update whose default rules also flag `MYCO-123456789012` would fail the assertion even though `myco-token` behaved identically.
   - **Resolution:** Filter `hidden.by` / `read.by` to entries ending in `:myco-token` before comparing.

---

### Additional Checklist Notes

- **Tautological checks:** None found. Every refusal check in `source.test.ts` and `scan-bytes.ts` is paired with an admitted control (`none` and/or `regexTarget = "secret"`), and `withNightly` verifies both that no sandbox is provisioned on refusal and that a sandbox *is* provisioned on admission.
- **TypeScript escape hatches:** None in the changed code. The cast `many as unknown[]` at `packages/adapters/src/security.ts:189` narrows `Array.isArray`'s `any[]` to `unknown[]`, which is sound.
- **What is sound:**
  - `allowlistProblem` (`packages/adapters/src/security.ts:187-200`) correctly folds allowlist keys, refuses duplicate keys differing only in case (`TWO_CASES`) before inspecting `regextarget`, handles both `allowlist` and `allowlists` (array or single table), and case-folds `regexTarget` values before checking `line` and `match`.
  - `I5.secret-scan-match-allowlist-is-refused` (`packages/conformance/src/registry/scan-bytes.ts:146-221`) exercises all three admission points (manifest admission, policy YAML load, and pre-sandbox nightly sweep) with both refused and admitted configs, and proves against the pinned gitleaks 8.21.2 image that `regexTarget = "match"` hides `skip_myco` while omitting `regexTarget` reports both files.
  - The `by` projection added in `packages/conformance/src/registry/scan-reach.ts:71,86` is clean and deterministic.
