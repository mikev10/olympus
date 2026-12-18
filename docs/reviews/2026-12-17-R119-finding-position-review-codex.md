# External review of R119, codex, 2026-12-17

The external review of R119 (a finding says where on its line it starts), from
the Codex family. The triage of this review and the Gemini family's is
`2026-12-17-R119-finding-position-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under
  a read-only sandbox, with recorded approval policy `never`, in an empty
  scratch working directory and a scratch config home holding only
  `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing
  of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 pairs with gemini-1. Raised by codex
  alone: codex-2 and codex-3. (codex-3 and gemini-2 are two different faults
  of one branch of `past`.)
- **Date:** 2026-12-17
- **Bundle:** `2026-12-17-R119-finding-position-review-bundle.txt`, SHA-256
  `45183e643d9af59efd275a8ee4b7a97d55a5b13cd7ea6006ae42cbd9e0d9d4f5` (the
  manifest's `bundleSha256`), base `7ae930cf` (`reviewed/R116`), head
  `72bead47` (the unit branch as shipped). It held every changed file outside
  `docs/decisions/`, `docs/reviews/` and `docs/plan/`: new files whole,
  modified files as function-context diffs. Prompt:
  `2026-12-17-R119-finding-position-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project
  context and made no external lookups, and that its environment blocked it
  from running anything. A self-report, not independently verifiable.
- **Coverage, and any gap:** the findings answer item 1. Items 2, 3, 4 and 6
  were answered in prose, item 4 with a cast the Vault's check survives. Item
  5 (configuration) was not answered. Item 7 judged the framing appropriate
  and added a question: whether a report identifies one match at all.
- **Citations:** line numbers are positions in the bundle's diffs, hints and
  not repository locations; each was located in the code at triage.

---

BASE: reviewed/R116
HEAD: 72bead47
packages/vault/test/local.test.ts
8898a57ba2c1683330a8bd9394381298

No prior project context; no external lookups. I reviewed the supplied text. Execution was blocked by the environment, so these are source-derived constructions, not scanner-tested reproductions.

The constructions below use fixed, runtime-selected custom rules extending the defaults, so the default proof token remains detectable. They require control only over tree contents, not scanner configuration.

1. **packages/api/src/positions.ts:75 — factually wrong — high — Matching bytes do not establish another occurrence of the rule.**

   `secretStarts` expands one report into every candidate containing its `Match` text, without establishing that the rule would match there. Regex boundaries can depend on bytes outside that text.

   Fix a rule to `\b(ZXQ123456789)\b`, capturing group 1. In one long line, put the token at byte offset 100 surrounded by spaces, and at offset 10,100 immediately preceded by `a`. The scanner reports the first; the second fails the word boundary. Nevertheless, reconstructing the first report finds identical text at both offsets and counts two findings.

   For the change, shift the nonmatching token one byte to offset 10,101, preserving its preceding `a`, and add a genuinely matching token in another file. The phantom disappears while the new finding replaces its count: baseline two, candidate two. The scanner’s actual matching occurrences increased from one to two, and the tree gained a physical copy. The previous report-counting implementation would count that increase.

   **Resolve:** obtain unambiguous positions from separately identified reads, or reproduce the full rule semantics and surrounding context before expanding a report. Add this baseline/candidate regression; the PAT-only fixtures in `scan-position.ts:61` do not exercise contextual boundaries.

2. **packages/api/src/positions.ts:62 — factually wrong — high — `lastIndexOf` can identify a different occurrence from the captured secret.**

   Fix a rule to `(ZXQ123456789)(?: end ZXQ123456789)?`, with secret group 1. In a normal text file longer than 10,000 bytes, place:

   ```text
   ZXQ123456789 end ZXQ123456789
   ```

   starting at zero-based offset 4,990. The second token starts at 5,007.

   The original read reports the entire match, with its secret captured at 4,990. `lastIndexOf` instead assigns it to 5,007. The overlapping piece beginning at original offset 5,001 contains the second token whole and reports that token independently. Its reconstructed position is also 5,007. `ownFindings` therefore merges two reports belonging to different copies.

   A baseline containing only the token at 5,007 counts one. Adding the token and separator at 4,990 still counts one. Both matches are well within the stated overlap limit.

   **Resolve:** preserve the actual capture offset from the scanner, or otherwise establish it unambiguously; choosing the first or last equal substring cannot generally recover a capture group. Add an integration test where the captured value repeats in the whole match and an overlapping read exposes the later copy independently.

3. **packages/api/src/positions.ts:37 — factually wrong — high — U+FFFD accepts bytes that are valid UTF-8, creating phantom findings of another secret.**

   `past` treats any byte at least `0x80` as an invalid byte. For example, two reported replacement characters match the bytes `C3 A9`, although those bytes encode the valid character `é` and would not be reported as two replacements.

   Fix a rule to `token=(..)` with secret group 1 and no entropy threshold. On one long line, place `token=` followed by `FF FF` at offset 100, and `token=` followed by `C3 A9 21` (`é!`) at offset 10,100. The first report contains secret `��`; the second contains secret `é!`. Reconstruction of the first nevertheless accepts the second location as another occurrence of `��`.

   Shift the valid-UTF-8 token one byte, keeping its contents, and add another actual `FF FF` token elsewhere. The fabricated baseline occurrence disappears and offsets the added real occurrence. The `��` fingerprint’s count remains unchanged.

   **Resolve:** validate UTF-8 using the scanner’s decoding semantics at the read boundary. Consume one byte for U+FFFD only when that byte actually decodes as an error; distinguish that case from literal `EF BF BD`. Extend the tests beyond invalid-byte examples to valid multibyte sequences that this branch currently accepts.

The following mechanisms are sound within the shown scope:

- `gitleaksEntries` rejects malformed entries instead of silently dropping them. The finding and match parsers share that validation.
- Deduplication by fingerprint and original-file offset is appropriate **once the offset is established correctly**.
- The Vault’s new runtime guard rejects omitted, null, fractional, and nonpositive columns for ordinary positive-line findings. A TypeScript cast does not bypass that guard.
- The two new assertions are not tautologies. The scan assertion checks explicit locations, multiplicity, overlapping reads, and baseline comparison. The legacy-record assertion checks preservation of two entries and rejection of malformed new writes. Neither establishes the reconstruction properties violated above.

I found no demonstrated exception-to-pass path, skipped-test bypass, or attacker-accessible TypeScript escape in the supplied changes. Scanner replacement, module augmentation inside the runtime, and malicious Vault implementations would exceed the stated threat model. The legacy assertion also does not prove the type comment’s promised normalization of an absent column to `null`; it checks counts, not that field.

The adversarial framing is appropriate. The central additional question is whether a scanner report uniquely identifies its match and captured-secret occurrence. These changes assume that matching text plus an ambiguous column supplies that identity; the constructions above show where it does not.