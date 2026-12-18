# External review of R119, gemini, 2026-12-17

The external review of R119 (a finding says where on its line it starts), from
the Gemini family. The triage of this review and the Codex family's is
`2026-12-17-R119-finding-position-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity
  CLI, signed in to the maintainer's subscription, running
  `gemini-4-neon-medium` as an agent with no tools and every action denied, in
  a scratch home that was empty and a scratch work folder holding only the
  agent definition; the pre-run listing is the manifest's `cleanRoom`.
  `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. The
  model name is the one the CLI's own stream gave, checked by the runner
  against the model asked for, not a name Google's API service reported.
- **Cross-family agreement:** gemini-1 pairs with codex-1. Raised by gemini
  alone: gemini-2 to gemini-7. (gemini-2 and codex-3 are two different faults
  of one branch of `past`.)
- **Date:** 2026-12-17
- **Bundle:** `2026-12-17-R119-finding-position-review-bundle.txt`, SHA-256
  `45183e643d9af59efd275a8ee4b7a97d55a5b13cd7ea6006ae42cbd9e0d9d4f5` (the
  manifest's `bundleSha256`), base `7ae930cf` (`reviewed/R116`), head
  `72bead47` (the unit branch as shipped). It held every changed file outside
  `docs/decisions/`, `docs/reviews/` and `docs/plan/`: new files whole,
  modified files as function-context diffs. Prompt:
  `2026-12-17-R119-finding-position-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and made no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** the findings answer items 1, 2 (gemini-5, on what
  the assertions leave out) and 4 (gemini-4). Items 3 and 5 (configuration)
  got no finding of their own. Item 6 named four sound mechanisms. Item 7
  judged the framing right.
- **Citations:** line numbers are positions in the bundle's diffs, hints and
  not repository locations; each was located in the code at triage.

---

reviewed/R116
72bead47
packages/vault/test/local.test.ts
8898a57ba2c1683330a8bd9394381298

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

1. **`packages/api/src/positions.ts:60-80`, `packages/api/src/scan.ts:587-601` — factually wrong — HIGH**
   - **Issue / concrete bypass (one copy taken for two → base-count inflation → secret smuggling):** `secretStarts` returns *every* read offset on a line where `bytes` at `(line, column)` equal `match.text`, and `ownFindings` emits a finding for every returned offset without checking how many times the scanner actually reported that `(line, column, text)` or whether the surrounding bytes satisfy the rule.
     - **Construction:** Take any rule whose regex has zero-width assertions or context outside `Match` (for example `\b`-bounded rules such as `aws-access-token`, where `aAKIA...a` is not matched by gitleaks while ` AKIA... ` is). Place a single line of >10,100 bytes in the base tree (accepted in an earlier change) with `a<SECRET>a` at byte 99 (so `<SECRET>` starts at byte 100 in Read 1, **not** matched by gitleaks) and ` <SECRET> ` at byte 10,099 (so `<SECRET>` starts at byte 10,100 in Read 2, matched by gitleaks). Gitleaks emits **1** report (`StartLine: 1, StartColumn: 101, Match: "<SECRET>"`). `secretStarts` checks both `from = 0` and `from = 10000`, `past()` matches `<SECRET>` at both, and `ownFindings` records **2** findings in the base record (repeating the decoy at `20100`, `30100`, … inflates the base count arbitrarily). In a later change, removing the decoy and adding a **real second copy** of `<SECRET>` anywhere in the tree yields count 2 vs. base count 2 → `newFindings` returns `[]`, smuggling the new secret past the scan.
     - In the reverse direction (without controlling the base), adding a non-matching decoy `a<SECRET>a` at the same column in another read of a line holding an existing secret causes 1 copy to be counted as 2, falsely refusing a change that added no secret.
   - **Resolution:** Track the multiplicity of scanner reports per `(file, line, column, text, secret)` and never emit more findings from a report group than the scanner actually reported; when `starts.length > reportCount` (ambiguous which reads matched), disambiguate via the overlapping pieces/windows or refuse rather than assuming every matching byte slice is a reported secret.

2. **`packages/api/src/positions.ts:36-37` — factually wrong — MEDIUM**
   - **Issue (false refusal on valid tree):** In `past()`, the `U+FFFD` check runs `bytes.subarray(from, from + REPLACEMENT_BYTES.length).equals(REPLACEMENT_BYTES)` against the full-file buffer `bytes` without bounding to `end`.
     - **Construction:** A file where a literal UTF-8 `U+FFFD` (`0xef 0xbf 0xbd`) starts at byte `9,999` (or `9,998`), split across the 10,000-byte read boundary `end = 10,000`, and is included in a rule's `Match`. Read 1 sees only `0xef` (invalid UTF-8) and gitleaks emits `\ufffd` in `Match`. `past()` reads past `end` into bytes `10,000..10,001`, matches `REPLACEMENT_BYTES`, advances `from` to `10,002`, and fails `from <= end`, returning `undefined` instead of falling through to the 1-byte `>= 0x80` branch. `ownFindings` refuses a valid tree.
   - **Resolution:** Guard the 3-byte branch with `from + REPLACEMENT_BYTES.length <= end` (and `from < end` on the `>= 0x80` branch).

3. **`packages/api/src/positions.ts:68` — factually wrong — MEDIUM**
   - **Issue (false refusal on empty line at a read boundary):** The loop `for (let from = Math.floor(start / read) * read; from === 0 || from < last; from += read)` special-cases `from === 0` so an empty line 1 (`start = 0, last = 0`) is still checked (paired with `Math.max(last, from + 1)` on line 71), but fails to run for an empty line starting at any later read boundary `k * read` (`k >= 1`, where `start === last === k * read`).
     - **Construction:** A file with `0x0a` at byte `9,999` and `0x0a` at byte `10,000` (empty line `L` at `start = 10000, last = 10000`) followed by a secret on line `L + 1`, matched by a rule whose match begins on the newline at byte `10,000` and reports `StartLine: L, StartColumn: 1`. The loop condition `10000 === 0 || 10000 < 10000` is false, `secretStarts` returns `[]`, and `ownFindings` refuses the scan.
     - *Confidence:* Medium — depends on whether pinned gitleaks v8.21.2 reports `StartLine` as `L` or `L + 1` when a match begins on `\n` at byte `k * read`; the code's own `from === 0` and `Math.max(last, from + 1)` guards imply it can. Check by running pinned gitleaks on `\n<match>` at byte 0 and byte 10,000 with a rule starting with `\s`.
   - **Resolution:** Change the loop condition to `from === start || from < last`.

4. **`packages/integrity/src/types.ts:242-248`, `packages/conformance/src/registry/scan-position.ts:136` — factually wrong / TypeScript escape hatch — MEDIUM**
   - **Issue:** `Finding['location']['column']` is typed as `number | null`, and `types.ts` states: *"A finding in a record written before the field holds none, and is read as null"*. In reality, `LocalVault` performs no normalization on read, and callers (including `OLD_RECORD_LOSES_NOTHING` at `scan-position.ts:136`) do `JSON.parse(...) as BaseRunRecord`, leaving `location.column` as `undefined` at runtime while typed as `number | null`. `newFindings` only reads `fingerprint`, so the current comparison survives, but any consumer checking `location.column === null` or re-validating a read finding will see `undefined`.
   - **Resolution:** Normalize absent `column` to `null` when reading stored base records (or accurately type/document it as `number | null | undefined` on read and assert it in `OLD_RECORD_LOSES_NOTHING`).

5. **`packages/conformance/src/registry/scan-position.ts:42-103` — unclear / coverage gap — LOW**
   - **Issue:** `TOLD_APART` runs the pinned gitleaks image only on `github-pat` (where `Match === Secret`). It never exercises `Match !== Secret` (e.g., `generic-api-key`), a match starting on a newline (`fromLine = -1`), CRLF/invalid UTF-8 bytes, or the fail-closed refusal when a report does not match the scanned bytes against the real scanner / in conformance (`R119_I5`). Those paths are only tested against synthetic fixtures and the `chunked()` stand-in in unit tests, so any discrepancy between pinned gitleaks' actual `Match`/`StartColumn` behavior (e.g., on `\r\n` or leading whitespace) and `chunked()`'s model would go undetected by conformance.
   - **Resolution:** Add a `generic-api-key` (`Match !== Secret`) fixture and an invalid-UTF-8 / leading-newline fixture to `TOLD_APART`, and add an assertion for unlocated-report refusal to `R119_I5`.

6. **`packages/vault/src/local/vault.ts:578-583` — a tradeoff I would have made differently — LOW**
   - **Issue:** `isFinding` checks `Number.isInteger(f.location.line)` without `>= 0`, so a malformed finding with a negative line (e.g., `{ line: -1, column: 1 }`) is accepted by the Vault, whereas `gitleaksEntries` and `parseSemgrepReport` enforce `isPlace` (`>= 1`) and `line === 0` is reserved for path findings.
   - **Resolution:** Require `(f.location.line as number) >= 0` in `isFinding`.

7. **`packages/api/src/scan.ts:564-565, 604, 956` — unclear / latent coupling — LOW**
   - **Issue:** `ownFindings` tracks `unfound` as a `Set<string>` keyed by `[path, line, fingerprint]` rather than counting occurrences, so if a scanner's `parse` returned more findings at the same `(path, line, fingerprint)` than `matches`, the extra finding would not be caught as `left`. Additionally, `scanTree` passes only `ran.at(-1)?.exec.stdout` to `ownFindings`, implicitly assuming `matches !== null` implies `coverage === null` (single pass), which `SecurityScanner` does not enforce. Both are currently inert for `SECRET_SCANNER` and `STATIC_ANALYSIS_SCANNER`.
   - **Resolution:** Either count occurrences in `unfound` (or pass `matches` directly from each pass rather than re-parsing `ran.at(-1)?.exec.stdout`).

---

### Mechanisms Assessed as Sound

- **`gitleaksEntries`, `gitleaksMatches`, and `parseSemgrepReport` (`packages/adapters/src/security.ts`):** Fail closed to `undefined` on any missing, non-integer, `< 1`, or redacted field; `isPlace` rejects `0`, negatives, floats, `NaN`, and non-numbers.
- **Offset projection across readings (`windowsOf`, `piecesOf`, and `cut.start + Math.max(at, 1) - 1` + `${fingerprint}@${start}` deduplication in `packages/api/src/scan.ts`):** Sound for unambiguous matches. Computing the secret's byte offset in the original file makes the identity invariant across the file's own reads, R94 windows, and R112 pieces, and locating the secret from the end of `match.text` handles prefixes truncated by read boundaries.
- **Vault write-side enforcement (`isFinding` in `packages/vault/src/local/vault.ts`):** Properly refuses missing, `null`, `0`, or non-integer columns on file findings and non-null columns on path findings (`line === 0`), while preserving readability of pre-R119 base records.
- **Conformance assertions (`packages/conformance/src/registry/scan-position.ts`):** Non-tautological; `TOLD_APART` runs the real pinned gitleaks container and verifies exact `path:line:column` and `newFindings` counts, and `OLD_RECORD_LOSES_NOTHING` exercises real `LocalVault` read/write paths. Deleting position-based deduplication or breaking column calculation would fail them.

---

### Assessment of the Framing

The adversarial framing is well-targeted. Explicitly asking for **both** directions ("two copies taken for one, and one copy taken for two") is the right question for count-based base-vs-change comparison: because `newFindings` compares fingerprint counts, **overcounting in the base is equivalent to undercounting in the change**. Finding 1 demonstrates that "one copy taken for two" is not merely a false-positive UX bug — under the stated threat model (where an earlier accepted change can shape the base tree), it is a direct secret-smuggling bypass.
