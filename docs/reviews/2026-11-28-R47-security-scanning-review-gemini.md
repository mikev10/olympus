# External review of R47, gemini, 2026-11-28

An external review of R47: the dependency audit for Python lockfiles in the nightly sweep, and the check that refuses a security scanner whose pinned rules hold no rule. It was triaged in `2026-11-28-R47-security-scanning-triage.md`.

## Source

- **Reviewer:** gemini-3.1-pro-preview. Family: gemini. A direct `generateContent` API call to `gemini-3.1-pro-preview`, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** none to pair. This review reported no finding; codex raised two (codex-1, codex-2) alone.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R47-security-scanning-review-bundle.txt`, SHA-256 `0f1c2b6013983571086a72805ef17ec38af21694a3dad1267580e143be1f0dd3`, base `d160cc7` (`reviewed/R60`), head `17f3fae` (the unit branch after `v2` was merged into it, before the review files were committed). It held 23 files: every new file in full and every modified file as a function-context diff. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-11-28-R47-security-scanning-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated no prior context and no lookups. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1 to 5 answered in one sentence as nothing found; item 6 answered at length (every mechanism assessed as sound); item 7 answered (the framing is right). A reply with no finding is recorded as that, and is not read as the code being cleared: the other family found a construction this one did not.
- **Citations:** the reply cites functions by name and no line numbers.

---

BASE: reviewed/R60
HEAD: 17f3fae
packages/vault/src/types.ts
25db9703a5106b5ef501348f316b0e6e

I hold no prior context about this project from earlier conversations or stored memory, and I have set aside any external knowledge. I did not search for the project or its author, nor did I perform any lookups.

The adversarial framing is exactly right for this code. Asking how a capable, motivated party could manipulate inputs (like lockfile syntax or rule definitions) to achieve a "nothing found" result is the correct way to evaluate security controls designed to operate on untrusted artifacts.

I assess the mechanisms added in this change as completely sound. I could not find any way to bypass the checks, no tautological tests, no fail-open conditions, and no unsafe language escape hatches. 

Here is why the mechanisms successfully hold against the stated threat model:

1. **Parser Desynchronization Defense (`osvParse`)**: The most likely attack vector against a third-party scanner is exploiting parser differentials—crafting a lockfile that the installer (`pip`/`uv`) parses as installing a vulnerable package, but OSV-scanner parses as benign or ignores entirely. The code neutralizes this by generating the definitive list of installed dependencies using the runtime's own installer (`pinned.packages`), then verifying that *every single package* the installer sees is present in OSV-scanner's parsed results (`read.has(...)`). If OSV-scanner misses a package, the parser loop fails closed (`return partial`), turning an attempted evasion into a definitive refusal (`audit-failed`).
2. **Sandbox Isolation and Configuration Suppression**: The Python audit rigidly restricts the sandbox file mounts to the lockfile alone (`files: Object.freeze(['uv.lock'])` / `['requirements.txt']`). Nothing else from the repository is mounted. Even if an attacker commits an `osv-scanner.toml` to ignore specific vulnerabilities, it never reaches the sandbox. Furthermore, passing `--config /dev/null` ensures the scanner will not look for or apply rogue configurations.
3. **Empty Rules Prevention (`rulesProblem`)**: `gitleaksRulesProblem` and `semgrepRulesProblem` strictly parse the configuration text using actual AST parsers (`smol-toml` and `yaml`) to ensure they contain at least one valid rule (or extend the default set). Because this structural check happens at policy load and manifest admission—before any scan sandbox is even provisioned—an attacker cannot pass a syntactically valid but functionally empty configuration (e.g., `rules: []`) to force a clean exit `0`. 
4. **Fail-Closed on Unlocated Findings**: If an attacker subtly breaks the lockfile syntax to evade line location in `uvLine` or `pipLine` (for instance, by appending trailing inline comments so the regex `$` boundary fails), the functions safely return `null`. This `null` line maps to a `{ none: 'unlocated' }` finding. The vulnerability is still appended to the nightly record's findings array; it is never silently dropped to yield a false "nothing found".
5. **Network Integrity**: The audit requires verifiable proof from the sandbox proxy that the exact policy-granted `advisoryHost` (`api.osv.dev`) was reached and not refused. If OSV-scanner encounters a network error, crashes, caches internally without fetching, or produces malformed JSON, the exit code and structure validations fail closed.