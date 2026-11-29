# External review of R41, codex, 2026-11-28

A review of R41, which makes the enforcement record keep its order, be read whole, and hold no credential a file was named for. The triage is `2026-11-28-R41-enforcement-record-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini raised one of these too: codex-2, the digest exemption in the redaction (gemini-1). codex-1 (a stored bundle with no place is hidden), codex-3 (adoption across attempts), and the unnumbered note on a tooling test were raised by codex alone. The triage cites that note as codex-4.
- **Date:** 2026-11-28 (codex) and 2026-11-29 (gemini's counted run)
- **Bundle:** `2026-11-28-R41-enforcement-record-review-bundle.txt`, SHA-256 `f1bd24a7f1949cdd7c602a0ccd573fa00fe56620438026f9ae45d7b8c84587c3`, base `50dda4a` (`reviewed/R78`), head `f7beb08` (the unit branch when R41 was marked done). It held every new file in full and every modified file as a function-context diff, 36 sections, among them review-runner tooling that merged in the same range. `docs/decisions/`, `docs/reviews/`, `docs/plan/`, and `pnpm-lock.yaml` were excluded. Prompt: `2026-11-28-R41-enforcement-record-review-prompt.txt`.
- **Prior context and lookups:** it stated no prior context and no lookups, and that it executed no tests. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 and 3 are answered by the three numbered findings; item 2 by the note on the tooling test; item 4 by a paragraph finding no bypass; item 6 by the list of mechanisms it found sound; item 7 by its closing paragraph. Item 5 (configuration satisfied without doing what it appears to do) came back empty: the reply says nothing of it.
- **Citations:** line numbers refer to positions in the bundle's diffs, not to the repository. Each finding was located by the function it names.

---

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