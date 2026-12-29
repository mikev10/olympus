# External review of R118, codex, 2026-12-27

The OpenAI family's review of R118: the runtime's copy of gitleaks' `generic-api-key`, how it is added to a rule set, how the report is read, and the two registry entries that hold it. The range also carried `scripts/paid-run.ts` (#537) and a sentence of `CLAUDE.md` (#538). Its triage, with every finding's verdict, is `2026-12-27-R118-generic-secret-any-name-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 was raised by gemini as gemini-1, codex-3 as gemini-2, codex-6 as gemini-3, codex-7 as gemini-5, codex-9 as gemini-8. codex-2, codex-4, codex-5 and codex-8 were raised by codex alone. Its findings are not numbered; they are cited in the order it gives them.
- **Date:** 2026-12-27
- **Bundle:** `2026-12-27-R118-generic-secret-any-name-review-bundle.txt`, SHA-256 `78da6a6a7ae4970c0ef7173904703410aff640f2edf10d105f5209e269949759` (the manifest's `bundleSha256`), base `8351aeed` (`reviewed/R134`), head `26954110` (the unit branch after `v2` was merged in and the full local check passed). New files in full and modified files as function-context diffs; `docs/decisions/`, `docs/plan/` and `docs/reviews/` left out and named in its header. Prompt: `2026-12-27-R118-generic-secret-any-name-review-prompt.txt`.
- **Prior context and lookups:** the reviewer says it had no prior context and made no lookup, and that a local attempt to open the bundle file was blocked; a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2 (codex-8), 3, 4 (none found), 5, 6 and 7 answered.
- **Citations:** line numbers are positions in the bundle or on the new side of its diffs; each was located by construct before it was checked.

---

BASE: reviewed/R134  
HEAD: 26954110  
scripts/test/paid-run.test.ts  
5253c6eee68ec6be6c39cce0e7af0fd0

I had no prior project context. I performed no external or project lookup; a local attempt to inspect the bundle file was blocked, so this review uses the complete bundle in the prompt.

- `packages/adapters/src/secret-rules.ts:65` — **factually wrong, high, medium confidence** — The copy’s ID contains `generic`, which the code says makes gitleaks suppress its finding when a non-generic rule reports the same line. A change can put a distinct, valid GitHub token beside a generic secret under `public_key` on one line. If suppression is by line, `github-pat` reports the token while both generic rules omit the other value. The image test puts the values in separate files (`packages/conformance/src/registry/scan-generic.ts:75`). Resolve this with a pinned-image test containing both values on one line; if it reproduces, use a rule ID or reporting strategy that preserves both matches.

- `packages/adapters/src/security.ts:275` — **factually wrong, high** — Admission reserves the copy’s rule ID, but admits value-targeted allowlists. An operator could pin `[allowlist]` with `regexes` matching a class of real secret values while leaving the fixed proof value unmatched. Parsing and rewriting still add the copy, yet the admitted configuration suppresses its findings for that class. The image test exercises only one extended configuration (`packages/conformance/src/registry/scan-generic.ts:28`). Resolve by defining and enforcing which allowlists may suppress the mandatory rule, with a probe that exercises the relevant value class. This is an operator-error route, not control the change author has over the pinned TOML.

- `scripts/paid-run.ts:156` — **factually wrong, high** — A rerun treats *any* hold for the same PR as authority to continue. Two sessions can both reserve a rerun, read the same pre-append weekly total, append separate lines, and start paid runs past the cap. One can also continue under a hold taken for a merge. Resolve with a session-specific ownership token and exclusive serialization of every sum-and-append, including reruns.

- `scripts/paid-run.ts:131` — **factually wrong, high** — `release` checks only the PR number. A second session working on that PR can release the first session’s live hold; another PR can then take the hold while the first paid run or merge continues. Resolve by requiring the holder’s unguessable ownership token on release. The tests cover a *different* PR trying to release, not a second session on the same PR.

- `packages/conformance/src/registry/scan-generic.ts:84` — **unclear, medium** — The executable image check establishes the six isolated examples, not “any name, place or neighbour.” A change to same-line generic suppression could leave it passing while a generic secret goes unreported. Conversely, a harmless image change that makes the default rule also report `author_token` would fail its exact expected rule-ID list even though all values are reported. Resolve with combined-line cases and assertions about reported values, while checking rule IDs only where they are part of the contract.

- `packages/conformance/src/registry/scan-generic.ts:97` — **unclear, medium** — The field comparison reads the first matching text block emitted by `strings`, rather than asking gitleaks which configuration it actually runs. A changed image that retains an older embedded text block could pass while running different rules. A harmless change in binary layout or TOML formatting could instead fail or time out; the `awk` command still reads the binary after its output cutoff (`:124`). Resolve by obtaining the effective default configuration through a supported image interface, or by pairing the comparison with behavioral probes for the claimed fields. Confidence is medium; the pinned image’s binary layout would settle the first risk.

- `scripts/paid-run.ts:43` — **unclear, medium** — A hold records a PR and time, but no process or session identity. After a crash, `status` cannot distinguish an abandoned hold from a live one; the workflow requires a maintainer to decide. Resolve with a verifiable owner and a documented recovery procedure. The hard-link acquisition itself is an atomic single-winner mechanism for distinct PRs sharing this directory.

- `packages/api/test/scan.test.ts:318` — **factually wrong, low** — The expected written rules are calculated by calling the same `ownRules` function whose use the test is meant to verify. A regression that writes its returned text without an executable copy could still satisfy this expectation; the stand-in reads no rules. Assert an independently specified rule in the written TOML, and retain the pinned-image behavior test. The report-parser test in `packages/adapters/test/security.test.ts:134` is meaningful for the exact-match deduplication it exercises.

- `CLAUDE.md:63` — **unclear, low** — “Who may publish” does not name changing trusted-publisher bindings, publish credentials, or GitHub environment approvers. The catch-all wording may intend to cover them, but it gives sessions no concrete check for those acts. Name those permission changes explicitly.

The new paths shown here fail closed when rule injection returns `undefined`, and the shown report parsing rejects malformed or redacted entries. I found no cast, `any`, declaration-merging, module-augmentation, generic-erasure, or type-predicate escape in the changed mechanism that independently bypasses it. The framing is right for the scanner, but the useful adversarial question is broader than key names: ask whether **each regex-matching value survives same-line rule interactions and every admitted allowlist in the effective configuration**.