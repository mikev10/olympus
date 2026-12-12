80207e1
655497a
packages/conformance/src/registry/scan-reach.ts
9f68281f9545561cc317af2a22fe8e26

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/scan.ts:186-190`, `packages/api/src/scan.ts:209-237` — factually wrong — high**
   - **Issue / bypass:** Any secret positioned across a 10,000-byte read boundary (in an unwindowed file) or a 9,999-byte window boundary (in a windowed file) passes the proof and is missed by the real scan without refusal.
     - *Unwindowed construction:* Create `plain.txt` with `'a'.repeat(9_980) + 'ghp_<36 chars>'`. The 40-byte token spans bytes `9,980..10,019`. In `proveEveryPath`, `layProof` appends `\n${text}${text}` after byte `10,020`, so gitleaks finds `PROOF_TOKEN` in read 1 and the proof passes. In the real scan, read 0 sees `'a'...ghp_<16 chars>` and read 1 sees `<20 chars>`; neither matches, and the scan passes clean.
     - *Windowed construction:* Create `bundle.dat` with `'PK\x03\x04' + 'a'.repeat(9_976) + 'ghp_<36 chars>'`. `windowsOf` cuts the file into non-overlapping chunks of `read - 1 = 9,999` bytes. Window 0 gets bytes `0..9,998` and window 1 gets bytes `9,999..end`, splitting the token in half. `proof-windows` passes on both windows, and the real scan reports nothing.
     - (`README.md:504-506` documents this as a known limitation, but the unit's threat model grants the party control over byte layout and does not exclude it.)
   - **Resolution:** Give `windowsOf` an overlap (e.g., 512–1,024 bytes, or split on newline boundaries when lines fit within `read`) and deduplicate findings in the overlap region; for unwindowed files larger than `read` bytes, either window them with overlap as well or run a shifted second pass so no secret can straddle a read boundary uninspected.

2. **`packages/adapters/src/security.ts:509-511`, `packages/api/src/scan.ts:338-340` — factually wrong — high**
   - **Issue / bypass:** `PROOF_TOKEN` is deterministic (`derivedText('secret-scan proof', ...)`) and `provedAt` only checks `f.fingerprint === proof.fingerprint` and `f.location.path`, not that the finding came from the appended tail. A file containing `PROOF_TOKEN` in its first 10,000 bytes followed by a binary magic header at byte 10,000 satisfies `proof-default` and `proof-pinned` even though gitleaks never reads past byte 10,000.
     - *Concrete construction:* Place `TOKEN=<PROOF_TOKEN>\n` + padding to 10,000 bytes, then `PK\x03\x04\n<REAL_SECRET>\n`. Gitleaks reads chunk 0, reports `PROOF_TOKEN` (satisfying `provedAt`), then hits `PK\x03\x04` at chunk 1 and stops without reading `<REAL_SECRET>` or the appended proof. The file is never moved or windowed. In the real scan, `<REAL_SECRET>` is never reported. (If `PROOF_TOKEN` was not already in the base commit at that path, `PROOF_TOKEN` itself would still fail the run; if the base commit already holds `PROOF_TOKEN` at that path, the baseline comparison ignores it and the change is accepted with `<REAL_SECRET>` undetected.)
   - **Resolution:** Generate a fresh random per-scan proof token rather than a deterministic constant, and/or verify in `provedAt` that the proof finding's `location.line` lies on the appended tail lines past the file's original line count.

3. **`packages/api/src/scan.ts:186-190`, `packages/api/src/scan.ts:402` — factually wrong — medium**
   - **Issue:** `layProof` uses `copyFile(from, path, constants.COPYFILE_EXCL)` (which preserves source mode bits) followed by `appendFile(path, ...)`. If a workspace file is read-only (`0o444` / `0o400`), `appendFile` throws an unhandled `EACCES` (outside root) instead of scanning or returning a structured refusal. Likewise, if a hidden or binary-prefixed file sits in a read-only directory (`0o555`), `rename(at(path), at(name))` at line 402 throws `EACCES`, and the `finally` cleanup `rm(scratch.dir, { recursive: true, force: true })` can also fail and leave `scratch.dir` behind.
   - **Resolution:** Make copied proof files writable (`chmod(path, 0o600)`) before `appendFile` (or write via stream/buffer rather than `copyFile`), and normalize owner-write permissions on `scratch.tree` directories/files after `copyScanned`.

4. **`packages/conformance/src/registry/scan-bytes.ts:30-112` — unclear — medium**
   - **Issue (conformance assertion gaps & brittleness):**
     - `READS_THE_BYTES` (`scan-bytes.ts:30-59`):
       - *Passes while broken:* Only tests the positive path (files that windowing recovers). It never tests the **refusal** path against the real gitleaks image (e.g., a file with `"ustar"` at offset 256 so that even after windowing, gitleaks still skips the window). Removing the post-windowing refusal check for windowed files would leave `READS_THE_BYTES` passing while unread windows are silently treated as clean. It also never tests a symlink whose target starts with binary magic bytes (requiring move + windowing) or a non-null pinned `config` (`rules !== first`).
       - *Fails on harmless change:* Adding overlapping windows without deduplicating identical findings would produce duplicate `path:line` entries and fail the exact array equality check.
     - `LINE_ALLOWLIST_REFUSED` (`scan-bytes.ts:61-112`):
       - *Passes while broken:* Tests `[allowlist]`, `[ALLOWLIST]`, and `[[rules.allowlists]]`, but omits top-level `[[allowlists]]` (plural), rule-level `[rules.allowlist]` (singular), uppercase value `regexTarget = "LINE"`, and duplicate-case keys inside an allowlist. Breaking any of those in `readsLines` leaves the assertion passing.
       - *Fails on harmless change:* Lines 105–110 call `scanTree` directly with the `line` config and assert `hidden.ok === true`. A harmless defense-in-depth change that also enforces `scanner.rulesProblem(rules)` inside `scanTree` would break this assertion. It is also brittle to prose changes in the refusal message (`includes('regexTarget = "line"')`) and to formatting changes on the `triggers:` line in `examples/policy.yaml`.
   - **Resolution:** Add a tar-header refusal case and a binary-prefixed symlink case to `READS_THE_BYTES`; cover `[[allowlists]]`, `[rules.allowlist]`, `"LINE"`, and duplicate-case allowlist keys in `LINE_ALLOWLIST_REFUSED`; and demonstrate the raw gitleaks hole by running the scanner directly rather than requiring `scanTree` to accept an invalid config.

5. **`packages/api/src/scan.ts:424`, `packages/api/src/scan.ts:651-654` — factually wrong — low**
   - **Issue:** In a windowed file, `placed.set(window, { path: own.path, lines: own.lines + before - 1 })` subtracts 1 to account for the prepended `\n`. If a custom pinned rule matches leading whitespace/newline (e.g., `\sMYCO-...`) at the start of line 1, gitleaks reports `StartLine: 1` (the prepended `\n`), and `f.location.line + own.lines` evaluates to `0` (an invalid 1-based line number). Also, line 653 constructs `{ path: own.path, line: f.location.line + own.lines }` without spreading `...f.location` (unlike line 642), which would silently drop any additional fields on `Finding['location']`.
   - **Resolution:** Clamp the mapped line with `Math.max(1, f.location.line + own.lines)` and spread `...f.location`.

6. **`packages/adapters/src/security.ts:181-189`, `packages/adapters/src/security.ts:219-221` — factually wrong — low**
   - **Issue:** `readsLines` returns `true` when `folded(list) === undefined`, so an allowlist with duplicate-case keys unrelated to `regexTarget` (e.g., `description` and `DESCRIPTION`) is refused with the misleading message `'hold an allowlist with \`regexTarget = "line"\`...'`. Additionally, `readsLines` unpacks `table.allowlists` when it is an array, but does not unpack `table.allowlist` if written as `[[allowlist]]` (low confidence on whether gitleaks 8.21.2 / viper accepts `[[allowlist]]` into its singular `Allowlist` struct — check by running the pinned image with `[[allowlist]]`).
   - **Resolution:** Return the existing duplicate-case-keys error when `folded(list) === undefined`, and unpack `table.allowlist` symmetrically with `table.allowlists`.

7. **`packages/api/src/scan.ts:186-190`, `packages/api/src/scan.ts:209-237` — a tradeoff I would have made differently — low**
   - **Issue:** `layProof` copies every file in the tree up to three times (`proof-default`, `proof-pinned`, `proof-windows`), and `windowsOf` explodes a large binary-prefixed file into `ceil(size / 9999)` individual files (e.g., 100 MB -> ~10,000 files), which are then copied again for `proof-windows`. This fails closed (timeout / disk exhaustion refuses the scan) rather than failing open, so it is not a bypass, but it makes the scan fragile to large legitimate binary files.
   - **Resolution:** Bound total proof/windowed bytes or file count with an explicit refusal, or only copy files that are still unproved in subsequent proof passes (`proof-pinned` / `proof-windows`) rather than re-copying the entire tree each time.

---

### Other Requested Checks

- **Language escape hatches:** None of concern in the diff. The only casts added are `(many as unknown[])` after `Array.isArray(many)` (`packages/adapters/src/security.ts:183`, safe widening from `any[]`) and `as const` tuple narrowing (`packages/api/src/scan.ts:374`).
- **Mechanisms assessed as sound:**
  - *Doubled proof token in `layProof` (`packages/api/src/scan.ts:189`):* Appending `\n${text}${text}` guarantees a 10,000-byte read boundary cannot split both copies of the proof token itself.
  - *Set-aside naming and collision avoidance (`packages/api/src/scan.ts:199`, `385-426`, `591-592`):* `link-NNNNNN`, `NNNNNN`, and `NNNNNN.MMMMMM` live under `SCAN_SET_ASIDE_DIR` with mutually disjoint names, `rootClash` refuses any workspace already containing `SCAN_SET_ASIDE_DIR` (case-insensitively), and `placed` preserves the original path even when a link-text file is subsequently moved and windowed.
  - *Link-target scanning (`packages/api/src/scan.ts:385-391`):* Reading symlink targets via `readlink(..., { encoding: 'buffer' })` handles dangling symlinks and binary-prefixed targets without following links, proves them through the same pipeline, and maps findings back to the link's own path.
  - *`windowsOf` empty/exact-multiple handling and multi-window line math (`packages/api/src/scan.ts:209-237`):* Produces one window for an empty file, avoids a trailing empty window for exact multiples of `read - 1`, and computes line offsets accurately for standard (non-leading-newline) matches.
  - *`nightly.ts` scripted scanner update (`packages/conformance/src/registry/nightly.ts:141`):* Switching from `=== proof.text` to `.includes(proof.text)` matches `layProof`'s new layout accurately.
- **Framing assessment:** The adversarial framing ("a party controlling workspace files, bytes, and links tries to get a secret past the scan without refusal") is the right question for a security gate, *except* that it is in direct tension with the design's explicit decision in `README.md:504-506` to accept chunk-boundary secret splitting. Because the attacker controls byte layout, padding a secret across byte 10,000 is far simpler than using PDF/ZIP/font magic bytes — so without overlapping windows across all files larger than `read`, the byte-type windowing closes the harder attack while leaving the easier one open.
