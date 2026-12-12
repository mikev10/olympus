# External review of R104, codex, 2026-12-10

The Codex family's review of R104 (an error while admission reads the base is a refusal that leaves nothing behind), as the runner wrote it. The triage of both reviews is `2026-12-10-R104-admission-base-reads-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-2 (the registry entry covers the overlay alone) was raised by gemini too (gemini-2, its first part). codex-3 (tests bound to prose) matches gemini-3's harmless-change part. codex-4 (`existsIn` cannot throw but can fail open, and `discardRun` can reject) matches gemini-1 for the first half and gemini-4 in part for the second. codex-1 was raised by codex alone.
- **Date:** 2026-12-10
- **Bundle:** `2026-12-10-R104-admission-base-reads-review-bundle.txt`, SHA-256 `6cfdb7e84a46bf770f628c71f4a5a6b8f43cf4638363199ea121abf00a9d33cc` (the manifest's `bundleSha256`), base `c45c2a7` (`reviewed/R81`), head `fe38b9c` (the unit branch as shipped, with STATUS.md marking R104 done). It held every changed file outside `docs/decisions/`, `docs/reviews/`, `docs/plan/`, and `pnpm-lock.yaml`: the changeset, `packages/api/src/run.ts` as a function-context diff, the new package test, the new registry file, and the registry index. Prompt: `2026-12-10-R104-admission-base-reads-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project context and performed no external lookups, that a workspace listing was blocked, and that it ran no tests. This is a self-report and cannot be checked independently.
- **Coverage, and any gap:** items 1 to 4, 6 and 7 were answered (item 2: neither test is tautological; item 7: the framing is "partly right"). Item 5 (configuration satisfied without doing what it appears to do) got no answer of its own.
- **Citations:** line numbers are positions in the bundle's new-side hunks, not in the repository. They are hints to the construct, which the triage located by name.

---

reviewed/R81  
fe38b9c  
packages/conformance/src/registry/i5.ts  
9f8e5c1892acd6639bd9547b62916499

I had no prior project context and performed no external lookups. A workspace listing was blocked; this review uses the complete inline bundle. I did not run tests.

- **packages/api/test/admission-base-reads.test.ts:29 — a tradeoff I would have made differently — low — Fault injection tests exceptions crossing module boundaries, not incomplete reads inside those modules.** For example, changing dependency-tree traversal to catch a failed directory read and return the paths collected so far would leave these tests passing: the mock still throws before calling the real implementation in its fault case, while the healthy control encounters no filesystem error. The registry assertion also passes because its failures concern the overlay. This is a concrete coverage gap for the question’s *partly read* property, not evidence that the current traversal swallows errors. Add fault injection beneath the real readers, after some successful reads, and assert refusal and cleanup. Their implementations are absent, so current behavior remains unverified.

- **packages/conformance/src/registry/base-reads.ts:95 — a tradeoff I would have made differently — low — The registry assertion cannot establish the general base-read capability its identifier suggests.** Removing only the `fromBase` wrapper around the digest, install planning, suite binding, property binding, stack detection, or instruction read leaves this assertion passing. Neither overlay construction exercises those exceptions. The package test does cover these wrapper deletions, so this is not a demonstrated gap in their combined coverage. Resolve it by explicitly treating both suites as required evidence for the capability, or extending registry coverage. The supplied registry entry alone does not establish that the package tests are required by the conformance configuration.

- **packages/conformance/src/registry/base-reads.ts:100; packages/api/test/admission-base-reads.test.ts:148 — a tradeoff I would have made differently — low — Both tests bind correctness to particular prose.** A harmless change from “write the run’s artifacts” to “overlay admitted artifacts,” preserving the refusal category, failed operation, artifact path, original error, and cleanup, breaks both tests. The package test additionally requires the exact introductory sentence. Prefer a stable structured operation identifier, with separate checks that diagnostics retain the artifact and underlying error. I found no demonstrated harmless change that necessarily causes a hang.

The central exception mechanism is sound within its visible boundary. **`packages/api/src/run.ts:1263–1269`** invokes and awaits the callback inside `try`, catching both synchronous throws and rejected promises. It awaits cleanup before returning the refusal. Every visible wrapped call checks the discriminant before using its value. The overlay’s `named` wrapper preserves the original cause and adds the artifact path.

Those facts do **not** establish unconditional cleanup or complete reading. If `discardRun` rejects, its exception escapes at **`run.ts:1267`**; its implementation is absent. Likewise, `readBase` accepts every fulfilled result at **`run.ts:1265`**. It cannot distinguish a complete empty result from a reader that silently swallowed an error. The unwrapped drafts-directory check therefore needs inspection of `existsIn`: “cannot throw” does not prove “cannot fail open.” Its comment is insufficient evidence. These are unresolved boundaries, not confirmed attacker constructions.

Neither added test is tautological. The package test requires a successful control, observed reader calls, the injected error in a refusal, and absence of the base; unexpected `stat` errors propagate. Registry exceptions are rethrown rather than counted as success. However, its cleanup and no-spend checks delegate to `refusedBeforeAnySpend`, whose implementation is not supplied. I cannot certify those checks from this bundle.

The visible casts and generic types provide no demonstrated bypass: `as unknown` does not disable Vitest’s runtime matcher, and generic erasure does not bypass the actual exception handler. Malicious callbacks or coercion objects would require control of runtime code, excluded by the threat model.

The framing is partly right. Overlay collisions are genuine request-controlled constructions. For the remaining reads, the demonstrated concern is fault containment and regression coverage, not an established adversarial admission bypass. The sharper question is whether each trusted reader distinguishes absence from incomplete observation, and whether cleanup failure has an explicit ownership policy. No confirmed request-controlled admission or orphan-base exploit is established by the supplied source.