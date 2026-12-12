BASE: 80207e1
HEAD: 655497a
packages/conformance/src/registry/scan-reach.ts
9f68281f9545561cc317af2a22fe8e26

No prior project context; no external lookups. This review uses the supplied bundle. Tests were not executed.

1. **packages/api/src/scan.ts:339 — factually wrong — high — An existing seed finding can impersonate the appended proof.**

   `provedAt` accepts the proof fingerprint anywhere in the file. It does not establish that the finding came from the appended suffix.

   Construct a file containing the runtime’s known proof token in its first read, pad to offset 10,000, then place ZIP magic followed by a different secret. Both proof scans report the early proof token, so the file stays unwindowed even though gitleaks stops before the secret.

   For an acceptance bypass, put that harmless proof token in the base version already. The change adds the unread tail; the actual scan reports only the pre-existing finding, which the stated baseline policy permits.

   **Resolve:** distinguish the appended witness from workspace-controlled occurrences—for example, require its expected position and use a fresh unpredictable witness. Add a regression with the known seed before a stopping boundary and another token after it. Confidence: high.

2. **packages/api/src/scan.ts:214 — factually wrong — high — Windowing can erase a finding that the original scanner would report.**

   The windows consume 9,999 original bytes without overlap. Construct:

   - 9,960 bytes of benign text.
   - A 40-byte GitHub PAT at offsets 9,960–9,999.
   - ZIP magic at offset 10,000, followed by benign content.

   Gitleaks’s original first 10,000-byte read contains the complete PAT and reports it. Its second read stops at ZIP magic, so it never reaches the appended proof. The runtime consequently moves and windows the file.

   The first window now contains only the PAT’s first 39 bytes; the second contains its final byte. Neither reports the PAT. The appended proofs remain detectable, allowing the transformed scan to return clean.

   This is stronger than the documented limitation concerning secrets already split across gitleaks reads: **the transformation splits a secret that originally fits in one read.**

   **Resolve:** retain original-scan findings and ensure the fallback preserves matches across its newly introduced boundaries. Overlap requires a justified bound on match length; arbitrary pinned expressions need a more general strategy or explicit refusal. Add this boundary regression. Confidence: high.

3. **packages/conformance/src/registry/scan-bytes.ts:42 — factually wrong — medium — The bytes assertion does not establish fail-closed behavior.**

   All fixtures are successfully recoverable, and the assertion checks their successful findings. Removing the final `unproved` refusal from `proveEveryPath` would leave these fixtures passing while allowing an unreached window to proceed.

   Likewise, deleting the final window proof would leave this assertion passing: its fixtures already become readable after windowing. Neither assertion exercises a window that remains unreadable.

   **Resolve:** add an actual pinned-scanner case whose windows still fail proof, require refusal naming the original file, and verify that the real-tree scan never runs. Exercise malformed and incomplete proof reports separately. Confidence: high.

4. **packages/conformance/src/registry/scan-bytes.ts:95 — factually wrong — medium — The nightly admission assertion lacks its advertised positive control.**

   The title claims that secret-target allowlists are admitted at every entry point. Manifest and YAML admission have that control; the direct nightly-policy path tests only rejection of `line`.

   A regression in nightly validation that rejects **every** allowlist using the existing line-allowlist refusal would still pass this assertion, despite rejecting legitimate configurations.

   **Resolve:** run the secret-target configuration through `withNightly`, require scanner provisioning, and verify its successful outcome. Confidence: high.

5. **packages/conformance/src/registry/scan-bytes.ts:108 — a tradeoff I would have made differently — low — A security improvement would break the demonstration test.**

   The assertion requires `scanTree` to accept a line-target allowlist so it can demonstrate suppression. Adding the same configuration validation directly to `scanTree` would strengthen enforcement but fail this assertion.

   **Resolve:** demonstrate gitleaks’s suppression through a direct scanner invocation, separate from runtime admission. Then runtime validation can be strengthened without breaking the demonstration.

The following mechanisms appear sound within the shown code:

- Reserved-root checking and exclusive creation protect generated names from straightforward workspace collisions.
- `Placed` preserves the original path when a link-text file is subsequently moved and windowed. Subtracting the injected newline and adding preceding original newlines gives the correct line offset for matches wholly inside a window.
- Empty files produce one window; exact multiples do not produce a spurious trailing window.
- `readsLines` inspects singular and plural allowlists at both shown scopes, folds key case, and rejects ambiguous case duplicates.

I found no tautological assertion or workspace-accessible TypeScript escape hatch in these changes. Filesystem exceptions propagate through cleanup; the shown code does not turn them into clean findings. Whether callers consistently convert those exceptions into explicit refusals cannot be established from this bundle.

The adversarial framing is appropriate. Its essential distinction is between **finding the proof token somewhere** and **proving traversal through the original bytes**, and between reading transformed bytes and preserving findings. The first two constructions violate those distinctions directly.