# External review of R112, gemini, 2026-12-14

The Gemini family's review of R112, a second reading of each file so a
secret across one of gitleaks' reads is reported. Triaged in
`2026-12-14-R112-secret-across-a-read-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity
  CLI, signed in to the maintainer's subscription, running
  `gemini-4-neon-medium` as an agent with no tools and every action denied,
  in a scratch home that was empty and a scratch work folder holding only
  the agent definition. The pre-run listing is the manifest's `cleanRoom`.
  `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. The
  model name is the one the CLI's own stream gave, checked against the
  model asked for, not a name Google's API service reported. 25,567 input
  tokens ingested against a floor of 16,097; all four bundle markers
  echoed. Nothing billed.
- **Cross-family agreement:** gemini-2 was raised by codex too, as codex-1;
  gemini-1 part 4 as codex-2; gemini-4 as codex-3. Gemini alone raised
  gemini-1 parts 1 to 3, gemini-3 and gemini-5.
- **Date:** 2026-12-14
- **Bundle:** `2026-12-14-R112-secret-across-a-read-review-bundle.txt`,
  SHA-256 `5e9678176bcc6083dd0944a450b839a0cc683379cbf33eec6ff56a490b9e7c9f`,
  base `reviewed/R31` (f2247ff), head `4f11f0c6` (the unit branch with
  STATUS.md marked). It held the changeset, the README diff, `scan.ts` and
  `scan.test.ts` as function-context diffs, the `i5.ts` diff and
  `scan-overlap.ts` in full; `docs/decisions/`, `docs/reviews/` and
  `docs/plan/` were excluded. Prompt:
  `2026-12-14-R112-secret-across-a-read-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had none and made
  none. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 4, 6 and 7 answered; items 3 (fails
  open) and 5 (configuration) were not addressed by name.
- **Citations:** line numbers are positions in the bundle's new side, not
  located in the repository.

reviewed/R31
4f11f0c6
packages/conformance/src/registry/scan-overlap.ts
987ec2f423a098e6b4efc6f792b568b9

**Prior context & lookups:** None. I had no prior context about this project and performed no lookups.

---

### Findings (ordered by severity)

1. **`packages/conformance/src/registry/scan-overlap.ts:30-64` — factually wrong — medium**
   - **Issue:** `I5.secret-scan-reads-a-secret-across-a-read-boundary` leaves four core parts of the R112 capability unexercised against the pinned gitleaks image, so realistic regressions leave the conformance assertion passing:
     1. **Cross-reading deduplication is never triggered.** The title claims *"and one inside a single read, reports each once"*, but `plain.txt` (line 49) is ~55 bytes and produces zero pieces (seen only in reading 0), while the other four files only place tokens *across* a boundary (seen only in reading 2). Deleting the cross-reading deduplication loop in `ownFindings` (`packages/api/src/scan.ts:443-456`) leaves this assertion passing.
     2. **Newline counting before a piece's start is never triggered.** `across()` (lines 24-27) puts the file's only `\n` immediately before the token, well *inside* the piece (`boundary - before - PREFIX.length - 1` > `piece start`). Every multi-read file therefore has `newlines === 0` before `start`, and every expected finding is on line 2 (line 51). Deleting the `while (counted < start)` loop in `piecesOf` (`packages/api/src/scan.ts:310-315`) leaves this assertion passing while breaking line mapping on any real multi-line file.
     3. **The 5,000-byte overlap guarantee is never tested.** All split tokens are ~40 bytes starting 7–30 bytes before the boundary. Shrinking `before` in `piecesOf` from `4,999` to `100` (missing any secret or rule context longer than 100 bytes across a boundary) leaves this assertion passing.
     4. **Piece-proof refusal (`proof-pieces`) is never tested against the real image.** Deleting `packages/api/src/scan.ts:588-593` leaves this assertion passing even though an unread piece (e.g. one with a tar header at offset 257 of the piece) would then fail open.
   - **Resolution:** In `scan-overlap.ts`, add multi-line prefixes before `start` (so expected lines differ and exceed 2), place a token inside a single read *of a multi-read file* (e.g. around byte 7,000) so it is matched by both reading 0 and reading 2, test a token near the edge of the 5,000-byte overlap (or with long rule context), and add a refusal check where a piece is unreadable by the pinned gitleaks (e.g. a tar header at offset `5001 + 256`).

2. **`packages/api/src/scan.ts:435-457` (and `README.md:544-547`) — factually wrong — medium**
   - **Issue (dedupe collapse & base-diff masking):** `ownFindings` deduplicates across readings by taking the maximum count per `(path, line, fingerprint)` seen in any single reading. If a single line over 5,000 bytes holds the same secret twice — once inside bytes `[0, 5000]` (reading 0 only, not in piece 0 `[5001, 15000)`) and once crossing byte `10,000` (reading 2 only, not in reading 0) — reading 0 sees count 1, reading 2 sees count 1, and `ownFindings` drops the second finding (`max(1, 1) = 1`). Because *"a finding the change adds fails the run; one the base already had does not"* (`README.md:549`), a base file that already contains secret `S` in the first 5,000 bytes of a long line masks a change that adds `S` across byte `10,000` on that same line.
     - Note also that `README.md:544-547` understates when this happens: it says *"one across a boundary of the file's reads and the other across a boundary of the pieces laid across them"*, whereas the first occurrence does not need to cross any boundary at all — anywhere in `[0, 5000]` (outside piece 0) collides with a second occurrence crossing `10,000`.
   - **Resolution:** Accurate cross-reading deduplication requires byte offsets (or columns) from the scanner so two occurrences at different offsets on the same line are not collapsed. If gitleaks's parsed `Finding` cannot carry a column/offset, update `README.md:544-547` to state the actual condition (two occurrences of the same secret on one line separated by more than one read's overlap, not only across piece boundaries).

3. **`packages/api/src/scan.ts:318` & `440-441` — factually wrong — low**
   - **Issue (line-number split & synthetic leading `\n` for whitespace-prefixed rules):** A piece prepends `\n` before `start` (`scan.ts:318`), and `ownFindings` maps a finding on line 1 of a piece (the runtime's newline) to line 2 (`Math.max(f.location.line, 2)`). For a rule whose match includes leading whitespace (such as `\s?SECRET`, which `scan.test.ts:495` explicitly models via `spaced = true`):
     - If byte `5,000` is `\n` (end of line 1) and `SECRET` starts at byte `5,001` (line 2), reading 0 matches `\nSECRET` starting on **line 1**, whereas reading 2 (piece 0 starting at `5,001`) matches `\nSECRET` on the piece's leading newline (line 1 of piece -> mapped to **line 2**). Because the two readings disagree on the line number (`1` vs `2`), `ownFindings` fails to deduplicate them and reports the single secret twice (once at line 1, once at line 2). If a harmless change appends bytes to a base file that was previously ≤ 10,000 bytes, creating piece 0 introduces a brand-new finding at line 2 for a pre-existing secret, failing a clean change.
     - Similarly, if byte `5,000` is non-whitespace (e.g. `xSECRET` on line 1), prepending `\n` at byte `5,001` synthesizes `\nSECRET`, which can trigger a false positive for rules requiring a leading whitespace or start-of-line boundary.
   - **Resolution:** This is a known consequence of prepending `\n` (inherited from R94's windows). At minimum, document it or test `spaced = true` in `scan.test.ts` at byte `5,001` so the behavior is explicit; fixing the duplicate-line report cleanly would require matching by column/offset or normalizing matches that start on the leading newline.

4. **`packages/api/test/scan.test.ts:529-530, 609-610, 629` — a tradeoff I would have made differently — low**
   - **Issue (brittle assertions on internal orchestration):** `scan.test.ts` asserts exact probe-round counts (`expect(trees).toHaveLength(5)` at line 529, `expect(trees).toHaveLength(3)` at line 609) and exact internal filenames under `SCAN_SET_ASIDE_DIR` (`000000`, `000000.000000`, `piece-000000` at lines 530 and 629). Harmless internal changes — such as combining `proof-windows` and `proof-pieces` into one probe or renaming set-aside files — fail these tests even when the security property holds, creating pressure to weaken or rewrite them.
   - **Resolution:** Assert the observable security outcomes (findings, paths, lines, absence of `SCAN_SET_ASIDE_DIR` in output, refusal on unread pieces) rather than exact probe counts and internal filenames, except in a single dedicated test if probe-round count is an explicit performance requirement.

5. **`packages/conformance/src/registry/scan-overlap.ts:55` — a tradeoff I would have made differently — low**
   - **Issue (language escape hatch):** `(JSON.parse(scanned.stored) as CheckResult).findings ?? []` casts `any` from `JSON.parse` to `CheckResult` without runtime validation and defaults a missing `findings` property to `[]`. Here it fails closed (an empty `ours` fails the comparison against the 5-item `expected`), so it is not a bypass, but it relies on the subsequent equality check rather than validating the parsed shape.
   - **Resolution:** Validate `Array.isArray(parsed.findings)` explicitly before filtering.

---

### Assessment of Mechanisms (Prompt Item 6)

- **Boundary math & piece geometry (`piecesOf`, `packages/api/src/scan.ts:290-325`):** **Sound.** With `read = 10,000`, `before = Math.floor((read - 1) / 2) = 4,999`, and `step` set to `10,000` (whole files) or `9,999` (windowed files), every piece covers `[boundary - 4999, min(size, boundary + 5000))` plus a 1-byte leading `\n` (≤ 10,000 bytes, one gitleaks read). Any match of ≤ 5,000 bytes crossing `boundary` lies wholly inside that piece; adjacent pieces are disjoint (`[5001, 15000)` and `[15001, 25000)` for whole files; `[5000, 14999)` and `[14999, 24998)` for windows); and every piece is at least 5,001 bytes long (exceeding `mimetype.Detect`'s 3,072-byte sniff window), so appending the proof tail in `layProof` cannot alter Read 1's MIME classification.
- **First-reading classification and piece proving (`proveEveryPath`, `packages/api/src/scan.ts:567-595`):** **Sound.** Every file in the tree is either proved whole (`step = proof.read`) or moved to `windowed` and proved in windows (`step = proof.read - 1`), never neither and never both; any unproved file or piece fails closed via `unprovedIn` (which checks both `unableToFind` and per-path proof coverage) naming the original path without leaking `SCAN_SET_ASIDE_DIR`. Note: confidence on `gitleaks` 8.21.2's exact chunking/MIME behavior relies on the prompt's specification and the pinned-image test rather than gitleaks's own source, which is not in the bundle.

### Framing Check (Prompt Item 7)

The adversarial framing (a single-tree bypass where a ≤ 5,000-byte secret goes unreported or a partial read passes as clean) is **mostly right** for this gate, and under that framing no direct single-tree bypass of the 5,000-byte overlap or fail-closed proof was found in `scan.ts`.

However, the framing misses the interaction with **base-vs-change finding diffing** (`README.md:549`). Because acceptance depends on subtracting base findings from change findings by `(path, line, fingerprint)`, the companion question to ask is: *"How can adding a second reading cause a change's finding to collide with a base finding (masking a newly added secret, as in Finding 2), or cause a pre-existing base secret to shift/duplicate its line number on a harmless edit (failing a clean change, as in Finding 3)?"*
