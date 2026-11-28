# External review of R47, codex, 2026-11-28

An external review of R47: the dependency audit for Python lockfiles in the nightly sweep, and the check that refuses a security scanner whose pinned rules hold no rule. It was triaged in `2026-11-28-R47-security-scanning-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** none. Both of this review's findings (codex-1, codex-2) were raised by codex alone; gemini reported no finding.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R47-security-scanning-review-bundle.txt`, SHA-256 `0f1c2b6013983571086a72805ef17ec38af21694a3dad1267580e143be1f0dd3`, base `d160cc7` (`reviewed/R60`), head `17f3fae` (the unit branch after `v2` was merged into it, before the review files were committed). It held 23 files: every new file in full and every modified file as a function-context diff. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-11-28-R47-security-scanning-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated no prior project context and no external lookups, and that a local directory listing it attempted was blocked. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** item 1 answered with one finding; item 5 with one; items 2 and 4 answered as nothing found; item 6 answered (the Python audit's isolation and refusals assessed as sound); item 7 answered (the framing is appropriate, with the remark that holding a rule is weaker than being unable to suppress findings). Item 3, anything that fails open, was not answered under its own heading.
- **Citations:** line numbers refer to positions in the bundle's diffs, not the repository. Each finding was located by the construct it describes.

---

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