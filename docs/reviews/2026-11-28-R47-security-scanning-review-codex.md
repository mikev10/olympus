BASE: reviewed/R60  
HEAD: 17f3fae  
packages/vault/src/types.ts  
25db9703a5106b5ef501348f316b0e6e

No prior project context. No external lookups. I reviewed the inline bundle; a local directory-listing attempt was blocked. I did not execute tests or independently verify the attachment’s SHA-256.

1. **packages/adapters/src/security.ts:93 — factually wrong — high — A nonempty configuration can suppress every secret.**

   A manifest or policy can supply:

   ```toml
   [extend]
   useDefault = true

   [allowlist]
   regexes = ['''.*''']
   ```

   `gitleaksRulesProblem` accepts this through line 94. The default rules remain present, but the global allowlist suppresses their findings. A tree containing a matching secret can therefore produce a completed, empty scan. `--ignore-gitleaks-allow` addresses inline suppression; it does not remove configuration allowlists.

   This is distinct from the excluded case of rules targeting an absent language: existing rules recognize the secret, while the authored configuration exempts it.

   **Resolution:** enforce a runtime-controlled mandatory rules configuration and prevent authored configuration from suppressing it. Add a pinned-image regression that first detects a seeded secret, then verifies that this configuration cannot turn that detection into an accepted clean result. Confidence: high; that regression would confirm the exact pinned version’s behavior.

2. **packages/conformance/src/registry/scanning.ts:40 — unclear — medium — Nightly security permits omission of static analysis.**

   The `OSV` policy selects only `secret-scan`. The real nightly audit assertion uses that policy successfully. The shown nightly implementation iterates the selected scanners; it does not independently require both scanner kinds.

   Consequently, a Python repository can contain a Semgrep-detectable pattern while a policy selects only secret scanning and dependency auditing. Those selected checks can finish clean without static analysis running. The record accurately lists what ran, but the overall job does not enforce the framing’s promise that nightly security includes both scanners.

   **Resolution:** define the required nightly scanner set independently of the authored selection and refuse omissions. If selecting a subset is intentional, narrow the stated guarantee and distinguish partial coverage from a complete security sweep. Confidence: high about the selection behavior; the unclear part is whether both scanners are intended to be mandatory.

The Python audit’s visible isolation and refusal mechanisms are sound within the stated trust boundary: its declarations copy only the lockfile, use fixed arguments and a pinned image, and declare one advisory host. Host mismatch is rejected before audit provisioning. The parser checks package coverage against the installer’s reader, and the nightly caller refuses unreadable reports, execution failures, and successful-looking reports without recorded advisory-host contact. The imported installer readers and report-judging helper are not fully shown, so their implementation cannot be independently assessed here.

I found no demonstrated TypeScript escape hatch or tautological assertion in the new code. The `unknown[]` casts follow array checks, and the string predicate performs a runtime check. The real-image assertions exercise actual scanners; the scripted-provider assertions establish orchestration behavior, not scanner correctness.

The adversarial framing is appropriate, but **“contains a rule” is substantially weaker than “cannot suppress findings.”** With attacker-controlled manifest and policy text, rule presence alone cannot establish the broader security guarantee.