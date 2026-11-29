Prior context: none. Lookups: none. Reviewed only the supplied bundle; no tests executed.

BASE: reviewed/R78  
HEAD: f7beb08  
scripts/run-external-review.ts  
1257857ba164ba8d67fe0253a1bcaf68

1. **packages/vault/src/local/vault.ts:975 (`LocalVault.#storeInOrder` and `#inOrder`) — factually wrong — high — A process stop can permanently hide a stored attempt.**

   Stop after `createExclusive(file, bytes)` stores an evidence bundle but before `rename(claim, place)` assigns its number. Its pending marker survives. `#inOrder` excludes objects that have a pending marker but no numbered place, so `readEvidence` returns neither that bundle nor any indication that evidence is missing.

   Outcomes drops the attempt, and resume’s `unreferencedEvidence` cannot find it. Resume reruns its checks; a later passing execution can become the only counted attempt despite the earlier failed bundle remaining on disk. No store tampering is necessary.

   **Resolve:** expose pending evidence as unjudged, or reconcile interrupted writes before returning a complete listing. Add a crash test *inside* `writeEvidence`, between object storage and placement; the supplied adoption test interrupts only after that operation completes. **Confidence: high.**

2. **packages/api/src/redaction.ts:26 — factually wrong — high — A credential-shaped filename can bypass redaction even after detection.**

   `redactText` returns every string matching `/^[0-9a-f]{64}$/` unchanged. That exemption applies to arbitrary strings, including paths, rather than specifically to reference hashes.

   With a declared scanner rule that matches a hexadecimal credential, create a root file whose entire name is that 64-character lowercase hexadecimal credential. The name scan detects it and fails the gate, but the evidence bundle’s `diff[].path` passes through the digest exemption and stores the credential verbatim. This requires no replacement scanner: a legitimate configured rule suffices.

   **Resolve:** preserve hashes according to their structural fields, not their textual appearance. Add an end-to-end case with a secret-bearing filename that also matches `DIGEST`. **Confidence: high.**

3. **packages/api/src/line.ts:1822 (`verify`, including its `storedBundle` adoption path) — factually wrong — high — Adoption is bound to task and content, but not to the attempt that produced the evidence.**

   A concrete sequence:

   - Attempt A writes a passing bundle; stop before its state commit.
   - Change the task workspace to B before resuming. A’s bundle fails the diff comparison, so the resume runs B’s checks and commits a failure.
   - The next build produces A’s content again. Stop before verification.
   - Resume again. The original A bundle is still unreferenced, so it reenters `adoptable`. Its task, diff, base, and base-record hashes match, and the runtime adopts its old results without running this new attempt’s checks.

   Deleting a hash from the in-memory `adoptable` set does not persist its consumption. For a time-sensitive or nondeterministic check, the reused pass can disagree with the check this later attempt would produce. Even for deterministic checks, the evidence and attempt accounting refer to the wrong execution.

   **Resolve:** record a durable attempt identity in evidence and require it to match the interrupted verification being resumed. Persist rejection or consumption of obsolete orphan bundles. Test multiple stops across different iterations, including returning to an earlier diff. **Confidence: high on cross-attempt reuse; the verdict difference depends on the check.**

The following mechanisms appear sound within narrower boundaries:

- The latest-decision readers now take the last matching entry without consulting wall-clock timestamps. This fixes backward-clock selection **for decisions the listing exposes**.
- Name scanning refuses a missing `secrets` capability, an unsuccessful scanner exit, or an unreadable report. Those cases do not become clean scans.
- Egress closing is awaited only after every connection decision has been written. Once an opening is recorded, interruption during connection recording leaves a visible unclosed bracket.
- Unjudged attempts that reach outcomes are explicitly excluded from the safety-rate numerator and denominator.

The runtime assertion at **scripts/review-runner/test/evidence.test.ts:132** is tautological: assigning `plain` to `branded` and checking equality cannot establish branding enforcement. The accompanying `@ts-expect-error` can establish a compile-time property **if this file is type-checked**; the supplied bundle does not establish that execution path. This is an **unclear, low-severity** verification gap, resolved by confirming that compilation checks the directive.

I found no concrete adversarial bypass through TypeScript casts, generic erasure, or module augmentation under the stated boundary: the attacker cannot execute code inside the runtime. The casts shown are not themselves evidence of an accessible attack.

The framing is appropriate. The most consequential extension is to test interruption at **every durable write boundary**, including inside Vault operations, and across **multiple resumes**. The supplied crash assertions mostly exercise completed operations followed by one interruption; that misses both the hidden pending bundle and the later reuse of an obsolete one.