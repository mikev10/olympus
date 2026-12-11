# External review of R103, gemini, 2026-12-08

The Gemini family's review of R103 (admission bounds how many artifacts a request names and how many bytes it reads). Its findings are triaged, with the Codex review's, in `2026-12-08-R103-admission-bounds-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition; the pre-run listing is the manifest's `cleanRoom`. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported.
- **Cross-family agreement:** gemini-1 (a path named `draft` skipped for fields that cannot be drafted) is codex-3; gemini-2 (resource properties and several count and duplicate regressions unasserted) is codex-5; gemini-3 (the `'spec'` substring check) is codex-7; gemini-7 (the zero-file-id fallback misses case) pairs with codex-1 (the same fallback misses hard links). gemini-4, gemini-5 and gemini-6 were raised by Gemini alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R103-admission-bounds-review-bundle.txt`, SHA-256 `ee0350e29c00707bea63db03e687417b3df6e6472679255ab6acf5c8959ee5e3` (the manifest's `bundleSha256`), base `a776f30` (`reviewed/R97`), head `6c42765` (the unit branch's tip when R103 was shipped as #405). It held every changed file under `packages/`, the changeset and `README.md`, each new file in full and each modified one as a function-context diff; `docs/decisions/`, `docs/reviews/` and `docs/plan/` were excluded by construction. Prompt: `2026-12-08-R103-admission-bounds-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated none of either. This is a self-report and cannot be verified independently.
- **Coverage, and any gap:** items 1, 2 (the message check), 3 (the `draft` refusal with an empty problem list), 6 and 7 were answered. Item 4 (language escape hatches) was answered only through gemini-5 (prototype-inherited properties). Item 5 was not addressed separately.
- **Citations:** line numbers refer to positions in the bundle's diffs, not the repository; the triage located each cited construct by name.

---

a776f30
6c42765
packages/conformance/src/registry/i5.ts
6a8bbf689b3ac4a0581e91aa625eeefa

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

1. **packages/api/src/run.ts:617-627 (and packages/api/src/validate.ts:336, 339)** — factually wrong — **high** — **Naming a non-draftable single-file artifact `'draft'` silently drops it (fail open) or returns an empty refusal.**
   - `admitArtifacts` defines `parsed(at, path)` to skip any field where `path === 'draft'` and applies it to *all* seven single-file fields, whereas only `taskGraph` and `observationPlan` may be `'draft'`. In `artifactProblems`, `'draft'` is a valid non-empty workspace-relative path for the other five fields, so validation passes:
     - `specParts: { security: 'draft' }` or `{ questions: 'draft' }`: passes `artifactProblems`, is skipped by `parsed()`, and admission succeeds with `securityPart: null` / `questions: null` — silently dropping the supplied security part or questions without reading or refusing.
     - `specParts: { runRequirements: 'draft' }` alongside `acceptanceTests: 'draft'`: satisfies the `named.has('runRequirements')` check in `artifactProblems`, is skipped by `parsed()`, and admission succeeds with `requirements: null`.
     - `acceptanceManifest: 'draft'` alongside supplied `acceptanceTests`: passes `artifactProblems`, is skipped by `parsed()`, is uncounted by `artifactCount`'s `single()` (`validate.ts:336`), and admission silently treats `acceptanceManifest` as absent (`alone = true`).
     - `verificationManifest: 'draft'`: passes `artifactProblems`, is skipped by `parsed()`, hits `if (manifestFile === undefined ...)` at `run.ts:653`, and returns `{ ok: false, problems: [] }` — a refusal with an empty problem list.
   - **Resolution:** Only skip `'draft'` for the two fields that actually allow drafting (`taskGraph` and `observationPlan`), both in `admitArtifacts` (`run.ts:617-627`) and in `artifactCount` (`validate.ts:336, 339`).

2. **packages/conformance/src/registry/admission-bounds.ts:82-160 (and packages/api/test/admission.test.ts:265-305)** — unclear / a tradeoff I would have made differently — **medium** — **Memory, concurrency, early-stop, and streaming-overlay properties have no executable assertion, and several realistic regressions in the count and duplicate rules leave conformance passing.**
   - None of the three conformance assertions or unit tests fail if:
     - `ARTIFACT_READS_AT_ONCE = 4` is removed (reverting to unbounded `Promise.all` over 256 files);
     - `readArtifacts` keeps `result.bytes` for unparsed `spec`/`acceptanceTests` files (holding 16 MiB+ in memory);
     - `readArtifacts` removes the early-stop `total <= ARTIFACTS_MAX_BYTES` loop guard and reads 256 × 1 MiB before refusing;
     - `overlayArtifacts` reverts to buffering all admitted files in memory before calling `writeFiles`;
     - `artifactCount` drops `acceptanceManifest`, `observationPlan`, `specParts.runRequirements`, or `specParts.questions` (none of these four optional slots appear in `FIXTURE_FILES` or any count test);
     - `artifactProblems` deletes the early `return;` after reporting `too-many` (`validate.ts:270`) — in both `admission-bounds.ts:88` and `admission.test.ts:278`, all excess paths are syntactically valid and distinct (`absent-0.md`..`absent-4999.md`), so `artifactProblems` emits zero additional problems even without `return;`;
     - duplicate checking in `admitArtifacts` is restricted to `spec` and `acceptanceTests` alone, omitting single-file artifacts (only `admission.test.ts:304` checks `specParts.security`, none of the conformance cases in `admission-bounds.ts:127-133` do).
   - **Resolution:** Add a `too-many` test with >256 *invalid or duplicate* paths (e.g., `Array(300).fill('')`) to prove `artifactProblems` stops early and answers once; add a conformance duplicate case involving a single-file slot (e.g., `specParts.security` or `verificationManifest`); and add a `too-large` test with >16 MiB of files plus a late unreadable/missing file (or >20 files) to verify early stop, or explicitly record in the invariant registry which resource-bounding claims are structural rather than conformance-asserted.

3. **packages/conformance/src/registry/admission-bounds.ts:144** — factually wrong — **medium** — **Tautological message check in `ADMISSION_REFUSES_ONE_FILE_NAMED_TWICE`.**
   - Line 144 checks `if (!message.includes('spec')) throw new Error(...)` to verify that the refusal names the first occurrence of the duplicate. Because `entry.at` is `artifacts.spec[1]` or `artifacts.spec[2]` in cases 0, 2, 3, and 4 (and `entry.path` is `'./spec.md'` in case 1), `'spec'` is already present from the *second* name. In particular, for case 3 (`['spec.md', 'real/part.md', 'linked/part.md']`), the first name is `real/part.md`, not `spec.md`, so `message.includes('spec')` passes even if the error message omits the first name completely (e.g., `"artifacts.spec[2]: duplicate"`).
   - **Resolution:** Pass the expected first name (e.g., `'spec.md'` or `'real/part.md'`) in each tuple of `cases` and check that `message` includes that exact earlier path/location.

4. **packages/api/src/run.ts:1118-1140** — unclear (confidence: medium; caller of `overlayArtifacts` is not in the bundle) — **medium** — **Uncertain base cleanup if `writeFiles` throws mid-overlay.**
   - `overlayArtifacts` now calls `writeFiles(base, [{ path: artifact.path, bytes }])` incrementally on each file rather than once at the end. If a later `writeFiles` call throws (for example, `base` at the base commit contains a regular file `foo` while the caller's workspace replaced `foo` with a directory containing `foo/spec.md`, causing `ENOTDIR`/`EEXIST`, or disk-full `ENOSPC`), `overlayArtifacts` rejects instead of returning `problems`. The comment at `run.ts:1115` states only that "admission discards the base on any problem this returns."
   - **What to check:** Inspect the caller of `overlayArtifacts` in `packages/api/src/run.ts` to verify that `base` is discarded in a `try/catch` or `finally` on thrown exceptions as well as on non-empty `problems`.

5. **packages/api/src/run.ts:620-627 (and packages/api/src/validate.ts:314, 338)** — factually wrong — **low** — **Prototype-inherited `specParts` properties bypass `artifactCount` and `artifactProblems` on direct `admitRun`/`startRun` calls.**
   - `artifactCount` uses `Object.values(parts)` and `artifactProblems` uses `Object.keys(p)` (own enumerable properties only), while `admitArtifacts` reads `parts.security`, `parts.runRequirements`, and `parts.questions` via property lookup (`run.ts:625-627`). On a direct in-process call to `admitRun`/`startRun` passing `specParts: Object.create({ security: 'extra.json', runRequirements: 'req.json', questions: 'q.json' })` alongside 256 own artifacts, those 3 files are neither counted nor path-validated by `artifactProblems`, allowing 259 files to be read and admitted (still subject to `readWorkspaceFile`, `ARTIFACTS_MAX_BYTES`, and duplicate identity checks). Over HTTP JSON parsing, this is unreachable.
   - **Resolution:** In `admitArtifacts`, read `specParts` keys only when `Object.hasOwn(parts, key)`.

6. **packages/conformance/src/registry/admission-bounds.ts:28, 92, 111 (and packages/api/test/admission.test.ts:237)** — a tradeoff I would have made differently — **low** — **Brittle conformance assertions that break on harmless changes.**
   - **Prose coupling (`admission-bounds.ts:92, 111`):** Line 92 requires the `too-many` message to contain *both* `256` and `257` (the assertion title only specifies naming the bound), and line 111 requires `too-large` to contain the literal decimal `'16777216'`. Harmless rewordings (e.g., `"at most 256 files"` or `"16 MiB"`) break conformance.
   - **Hardcoded fixture inventory (`admission-bounds.ts:28`, `admission.test.ts:237`):** `FIXTURE_FILES` hardcodes the 5 files of `ARTIFACTS`. Any harmless addition of a file to the shared line fixture silently shifts the boundary tests off by one file / N bytes and causes false failures.
   - **Resolution:** Derive the baseline file list from `ARTIFACTS` dynamically instead of duplicating `FIXTURE_FILES`, and check error codes + bound presence without requiring exact decimal formatting or both count and bound in prose.

7. **packages/api/src/workspace-file.ts:74** — unclear (confidence: medium) — **low** — **`facts.ino === 0n` fallback uses `realpath` without case normalization on case-insensitive POSIX mounts.**
   - When `facts.ino === 0n`, `identity` falls back to `` `path:${file}` `` where `file` is `await realpath(...)`. On filesystems that report `ino === 0n` and ignore case (e.g., certain FUSE or CIFS/SMB mounts on Linux where POSIX `realpath` preserves the caller's casing), `spec.md` and `SPEC.MD` can produce distinct `path:` identities for the same file. (Standard NTFS, APFS, ext4, and Linux vfat/exfat report non-zero `ino`, so this only affects unusual mounts.)
   - **Resolution:** Accept as a documented filesystem limit, or note it explicitly alongside the `ino === 0n` fallback.

---

### Mechanisms Assessed as Sound (#6)

- **Count bound (`artifactCount` / `artifactProblems` in `packages/api/src/validate.ts:267-271, 334-340`):** For normal own-property JSON requests (modulo Finding 1 on `'draft'` and Finding 5 on prototypes), counting runs before any filesystem I/O and refuses with a single `too-many` problem.
- **Total byte bound (`readArtifacts` in `packages/api/src/run.ts:554-579`):** Summing `result.bytes.byteLength` across all named files and refusing when `total > ARTIFACTS_MAX_BYTES` reliably prevents any admitted request from exceeding 16 MiB. Bounding concurrency to `ARTIFACT_READS_AT_ONCE = 4` bounds open handles to 4 and bounds I/O overshoot before stopping to at most 4 MiB. Dropping `result.bytes` for `parsed: false` files immediately after `sha256` keeps in-memory retention bounded to the parsed single files (~7 MiB max raw bytes) plus 4 in-flight reads.
- **File identity (`readWorkspaceFile` in `packages/api/src/workspace-file.ts:61, 74` and `readArtifacts` in `packages/api/src/run.ts:582-598`):** Reading `dev` and `ino` as `bigint` from the open file handle (`handle.stat({ bigint: true })`) avoids `2^53` precision loss and reliably catches `./` spelling variants, symlinks, directory junctions, hard links, and case variants on standard filesystems (ext4, APFS, NTFS). Checking duplicates in deterministic `named` order after `Promise.all` avoids race-dependent error reporting.

---

### Assessment of the Framing (#7)

The adversarial framing is mostly right for this unit, with two gaps worth calling out:
1. **Unverifiable claim in the bundle:** The prompt asks how a refused request could leave a base behind and highlights "`overlayArtifacts` ... and its caller's discard of the base," but the caller (`admitRun` / `startRun`) is not included in the diff. Reviewing base-discard safety requires inspecting that caller's exception-handling path as well as its `problems` path (Finding 4).
2. **Mismatch between invariant #3 and the resource-bounding claims:** The prompt's third invariant requires every capability claim to map to an executable assertion that fails when deleted, yet the conformance suite only asserts the *policy limits* (256 files, 16 MiB, duplicates) and asserts nothing about the *operational bounds* (4 concurrent readers, dropping unparsed bytes, stopping reads early on `too-large`, streaming overlay). The right follow-up question for this codebase is which of those operational bounds belong in executable assertions vs. which are intentionally left as implementation choices.
