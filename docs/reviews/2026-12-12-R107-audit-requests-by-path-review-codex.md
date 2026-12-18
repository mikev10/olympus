# External review of R107, codex, 2026-12-12

The OpenAI family's review of R107, the assertion that holds every nightly auditor to its advisory requests by method and path against a stand-in advisory host. The triage of both reviews is `2026-12-12-R107-audit-requests-by-path-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run (Codex CLI 0.155.1) under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (a request that never completes is not recorded) was raised by gemini as gemini-1; codex-5 (the applied allowlist is not checked) by gemini-3, second half; codex-6 (the seed is keyed to the exact command) by gemini-5. codex-2, codex-3 and codex-4 were raised by codex alone.
- **Date:** 2026-12-12
- **Bundle:** `2026-12-12-R107-audit-requests-by-path-review-bundle.txt`, SHA-256 `bfde0772ac920707f02a6d8dc04392a902ffe290d000d6206b49505446ed94a8` (the manifest's `bundleSha256`), base `b1d0ae53` (`reviewed/R106`), head `d84bda7a` (the unit's tip when shipped, with R107 marked done). It held the changeset and the four changed files under `packages/conformance/src/registry/` (two new in full, two as function-context diffs); `docs/decisions/`, `docs/reviews/` and `docs/plan/` were excluded by construction, which also kept out the two documentation-only amendments (#439, #444) that ride in the range. Prompt: `2026-12-12-R107-audit-requests-by-path-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior project context and made no external lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3, 4, 5, 6 and 7 were answered; item 2 (tautological checks) was answered by implication in item 6, which assessed `judge` as not tautological. No item came back empty.
- **Citations:** line numbers refer to positions in the bundle's new side, not to the repository, and are treated as hints.

BASE: reviewed/R106  
HEAD: d84bda7a  
packages/conformance/src/registry/nightly.ts  
0fbfebc8dc0bc3bfdb82e8d05bf04236

No prior project context; no external lookups. I reviewed the inline bundle. These are source-level findings, without execution.

1. **packages/conformance/src/registry/audit-requests.ts:115 — factually wrong — high — Requests with unfinished bodies disappear from the observation.**  
   The stand-in logs inside `q.on('end')` at line 119. A changed auditor can send `POST /telemetry` through the advisory tunnel, write part of a chunked body, and abort it, while completing its normal audit separately. The HTTPS server receives the request headers and path, but never records the request. Its additional tunnel does not change the deduplicated host/verdict set at line 267. Clean and seeded runs can therefore pass despite the extra request. A fire-and-forget upload canceled at process exit is a plausible accidental instance.

   **Resolve:** Record method, path, and answer counter immediately in the request callback; track completion and abortion separately. Add a negative control with an aborted body. **Confidence: high.**

2. **packages/conformance/src/registry/audit-requests.ts:118 — factually wrong — high — Successful captured responses leave realistic alternate request paths untested.**  
   Every recognized request receives HTTP 200 at line 121. Consider an image change that retains today’s successful audit behavior but, after a bulk endpoint returns 429 or 503, posts to a legacy audit endpoint or sends diagnostic data to another path on the same host. Every run here—including both seeded runs—can pass, while the real host’s failure response triggers the prohibited request.

   The trimmed successful bodies also exercise only their particular response-dependent branches. Matching the hostname and trusting the certificate does not establish equivalent behavior for other responses from that hostname.

   **Resolve:** Exercise specified error, redirect, retry, and materially different response cases, and scope the claim to those scenarios. Under the stated control over arbitrary image behavior, a finite response fixture cannot establish the universal claim. **Confidence: high.**

3. **packages/conformance/src/registry/audit-requests.ts:214 — factually wrong — medium — The wrapper replaces product environment settings that can determine request behavior.**  
   `{ ...options?.env, ...TRUST_ENV }` unconditionally overwrites both CA variables. For example, a nightly change can supply a broken CA path, while an auditor’s failure handler makes an additional diagnostic request to its advisory host using a separate client with normal system trust. In production, certificate validation fails and the diagnostic path runs. Here, the wrapper repairs the CA configuration, the normal audit succeeds, and that request never occurs.

   This construction needs no explicit recognition of the test; ordinary TLS-failure handling suffices.

   **Resolve:** Explicitly validate product CA configuration before injecting test trust, and separately exercise relevant TLS-failure behavior. Treat CA substitution as a tested assumption rather than evidence that the product environment was exercised unchanged. **Confidence: high for the masking mechanism; the example requires the described failure handler.**

4. **packages/conformance/src/registry/audit-requests.ts:304 — factually wrong — medium — The seeded check does not require the seeded request to be the only unexpected request.**  
   `judge` emits one aggregate message per side. If a seeded run records both `GET /r107-seeded` and `GET /diagnostics` on the intended side, that single message matches `named`. `other` is empty, and the seeded run passes.

   A concrete trigger is a changed seed client that follows its seeded 404 with another diagnostic request. The clean audit remains unchanged, so it passes too. The check proves that a message mentions the seed, not that nothing else was wrong.

   **Resolve:** Compare structured request multisets: require exactly the expected requests plus exactly one explicitly defined seeded request, on the intended side. Alternatively, remove that one recorded seed and require the remainder to pass `judge`, while separately checking its phase and multiplicity. **Confidence: high.**

5. **packages/conformance/src/registry/audit-requests.ts:205 — factually wrong — medium — Observing only advisory-host connections does not verify an advisory-host-only grant.**  
   The wrapper checks the applied egress mode, but not the allowed host set. A nightly change that provisions an allowlist containing both the advisory host and an additional host passes this assertion as long as the exercised commands contact only the advisory host. Line 268 checks observed traffic, so an unused excess capability remains invisible.

   This violates the stated default-deny invariant even without an additional request during this run. It is distinct from requiring additional advisory sources.

   **Resolve:** Check the actual applied allowlist against the policy-authorized advisory host for each audit sandbox. Continue checking traffic separately. **Confidence: high; whether another assertion catches this is not established by the supplied code.**

6. **packages/conformance/src/registry/audit-requests.ts:215 — factually wrong — medium — Harmless command wrapping prevents seed injection.**  
   Seed placement depends on exact JSON equality with `auditor.invocation`. A nightly refactor that invokes the same tool through `sh -c`, `env`, or a timeout wrapper can preserve every audit request and report while making `audit` false. Neither seed executes; the seeded runs then fail because no seed violation is reported.

   This couples the negative control to command representation rather than the audit’s execution boundary, creating pressure to weaken the control after a harmless refactor.

   **Resolve:** Identify the audit sandbox and bracket its execution using an explicit lifecycle boundary. Also assert that seed injection actually occurred, so a missing injection produces a direct fixture error. **Confidence: high.**

The following mechanisms are sound within their stated boundaries:

- **`audit-requests.ts:290–293`:** Runtime equality checks reject missing, additional, and duplicate stack entries and mismatched host coverage. Shrinking `AUDITORS` alone does not pass.
- **`audit-requests.ts:239–247`:** For faithfully recorded requests, `judge` preserves multiplicity, rejects unexpected hosts, and compares post-answer requests without imposing order. It is not tautological.
- **`audit-requests.ts:113`:** Capturing the counter when the request callback starts avoids classifying a slow body using a later counter value. This measures the server’s response boundary, not when the client receives an answer.
- **`audit-requests.ts:146–148,206`:** Hostname SANs and Docker network aliases provide a concrete mechanism for retaining the requested hostname while substituting the server, assuming the trusted provider’s stated routing behavior.

I found no visible conversion of a primary execution exception, missing capability, or empty request result into a pass. The swallowed removal error at line 276 concerns cleanup. The imported assertion runner is not included, so its exception and timeout semantics cannot be verified here.

The casts at lines 185 and 230 do not themselves provide a bypass under the supplied trust model: the parsed log producer and provider wrapper are trusted. `readonly` is not runtime validation, but the enumeration checks are executable checks; declaration merging or generic erasure does not make those comparisons disappear.

The adversarial framing is useful for testing observation gaps, but too strong as a universal behavioral guarantee. This assertion can establish what the pinned tools requested for particular repositories, substituted trust settings, and supplied responses. It cannot establish what arbitrary changed tools will request for every real-host response. The appropriate additional question is whether those limitations are explicit and whether mutations at each observation boundary are reliably detected.