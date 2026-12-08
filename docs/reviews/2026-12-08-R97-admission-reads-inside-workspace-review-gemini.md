# External review of R97, gemini, 2026-12-08

An adversarial review of R97, admission reading a run's artifacts only from
inside the workspace, by a second model family working from the bundle alone.
The findings are weighed in `2026-12-08-R97-admission-reads-inside-workspace-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. The manifest's
  `invocation.kind` is `agent`: the review ran through the Antigravity CLI
  on the Google subscription, the model as an agent with no tools, in a
  scratch home and work folder listed in the manifest's `cleanRoom`. Nothing
  was billed.
- **Cross-family agreement:** gemini-1 (no bound across a request's files) is
  codex-3; gemini-2 (the pre-check's pipe case is not asserted) is codex-1;
  the message-text part of gemini-5 is codex-5; the overlay part of gemini-4
  is in codex's closing notes. gemini-3, gemini-6, gemini-7, and the rest of
  gemini-4 and gemini-5 were raised by this family alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R97-admission-reads-inside-workspace-review-bundle.txt`, SHA-256
  `14b2505fec1753349e8dd4f6fc4c63916035be0acfb9a62237a1455989d00fd2`, base
  `628b793` (`reviewed/R85`), head `85623ff` (the unit's tip when the
  bundle was built). Twelve changed files: each new file in full, each
  modified file as a diff showing every changed function whole. Excluded:
  `docs/decisions/`, `docs/reviews/`, `docs/plan/`. Prompt:
  `2026-12-08-R97-admission-reads-inside-workspace-review-prompt.txt`.
- **Prior context and lookups:** it reported none of either. This is its own
  account and cannot be checked independently.
- **Coverage, and any gap:** items 1, 2, 4, 6 and 7 are answered. Items 3
  (anything that fails open) and 5 (configuration satisfied without doing
  what it appears to do) have no answer of their own.
- **Citations:** line numbers are positions in the bundle's diffs, not in the
  repository. Each was treated as a hint and the construct it describes was
  read in the code.

---

reviewed/R85
85623ff
packages/conformance/src/registry/i5.ts
aa7f4b2f77bafedf95e5292f32416519

Prior context: none. Lookups performed: none.

---

### Findings

1. `packages/api/src/run.ts:537-545`, `packages/api/src/run.ts:1016-1037`, `packages/api/src/validate.ts:245-265` — factually wrong — high — **Per-file size cap does not bound request memory, open file descriptors, or base disk usage.** `validate.ts:254-265` places no limit on the number of entries in `req.artifacts.spec` or `req.artifacts.acceptanceTests`, and `seen.has(path)` at `validate.ts:251` deduplicates only by raw string spelling. With a single 1 MiB regular file `a.md` in the workspace, a request naming `spec: ['a.md', './a.md', '././a.md', ...]` (e.g., 2,000 entries) passes `workspacePathProblems` and `duplicate` checks. Even if `./` were normalized, the attacker controls the repo and can commit 2,000 tiny internal symlinks pointing to `a.md` (which `readWorkspaceFile` allows). `admitArtifacts` (`run.ts:540`) calls `Promise.all(paths.map(...))`, opening all 2,000 handles concurrently and holding 2,000 × 1 MiB (~2 GiB) of `Uint8Array` buffers in memory simultaneously—even though `admitArtifacts` never uses `spec`/`tests` `.bytes` after hashing them (`run.ts:533`, `run.ts:600`). `overlayArtifacts` (`run.ts:1018-1036`) then reads every entry again and accumulates all `bytes` in `files` before calling `writeFiles(base, files)`. — Enforce a maximum artifact count and a cumulative byte budget across a request; deduplicate by normalized/canonical path; read `spec`/`acceptanceTests` with bounded concurrency and drop `.bytes` in `admitArtifacts` once hashed.

2. `packages/conformance/src/registry/admission-reads.ts:160-200` — factually wrong — medium — **Reverting `packages/api/src/security-precheck.ts` completely leaves all three conformance assertions passing (I8 gap).** Before R97, `security-precheck.ts` already had its own `pathProblems` and `readManifest` checking `empty`, absolute, drive-relative, `..`, `realpath`/`relative`, `isFile()`, and a 1 MiB limit; its behavioral defects were `open(file, 'r')` without `O_NONBLOCK` (hanging on a named pipe), a single `handle.read` call, and duplicated logic. `ADMISSION_AND_THE_PRE_CHECK_READ_A_MANIFEST_BY_ONE_RULE` (`refusals` at lines 176–179) never tests a named pipe against `securityPrecheck`, so deleting the `security-precheck.ts` change leaves all three assertions green while the pre-check hangs on a FIFO again. — Add a named-pipe case (on `process.platform !== 'win32'`, with a bounded timeout) to `ADMISSION_AND_THE_PRE_CHECK_READ_A_MANIFEST_BY_ONE_RULE`.

3. `packages/conformance/src/registry/admission-reads.ts:24-29`, `packages/api/test/workspace-file.test.ts:19-20` — unclear — medium — **A prefix-collision bug (`!file.startsWith(root)`) in `readWorkspaceFile` passes all three conformance assertions and all unit tests.** `outsideOf(rig)` puts `outside` at `join(dirname(rig.dirs.artifacts), 'outside')`, and `workspace-file.test.ts` uses `r97-workspace-*` vs `r97-outside-*`. Neither shares a string prefix with the workspace path, so replacing `relative(root, file)` (`workspace-file.ts:47-50`) with `!file.startsWith(root)` (missing the trailing separator) would leave all assertions and unit tests passing while admitting symlinks into a sibling directory named `<workspace>-other`. — Add a case where the outside directory shares the workspace's exact path prefix (e.g., `${rig.dirs.artifacts}-outside`).

4. `packages/api/src/run.ts:1021`, `packages/api/src/run.ts:548-555`, `packages/conformance/src/registry/admission-reads.ts:84-91` — unclear — low — **`overlayArtifacts` and four optional artifact slots have no conformance assertion coverage.** Reverting `overlayArtifacts` (`run.ts:1021`) back to `readFile(resolve(workspace, artifact.path))` leaves all three assertions passing because every refusal stops at `admitArtifacts`. Likewise, `cases` at `admission-reads.ts:84-91` omits `acceptanceManifest`, `observationPlan`, `specParts.runRequirements`, and `specParts.questions`; a refactor reading any of those four outside `readWorkspaceFile` would still pass all three assertions. — Add those four optional artifact paths to `cases` in `admission-reads.ts`, and add a unit test directly covering `overlayArtifacts` if that defense-in-depth check is meant to be regression-tested.

5. `packages/conformance/src/registry/admission-reads.ts:95,116,136,141-147,171` — a tradeoff I would have made differently — low — **Harmless changes or standard Windows environments can break or hang the conformance assertions.**
   - Lines 136, 142, and 147 assert on English substrings of `problem.message` (`'not a regular file'`, `String(WORKSPACE_FILE_MAX_BYTES)`, `String(WORKSPACE_FILE_MAX_BYTES + 1)`) because `WorkspaceFileRead` collapses non-regular-file, over-size, and I/O errors into one `code: 'unreadable'`. Any harmless rewording (e.g., `'1 MiB'` instead of `'1048576'`) fails the assertion.
   - Line 141 (`r97-pipe-`) has no local timeout, so deleting `O_NONBLOCK` hangs the conformance run rather than failing promptly.
   - Lines 95, 116, and 171 (and `admission.test.ts:216`, `workspace-file.test.ts:41,49`) create `'file'` symlinks, which throw `EPERM` on Windows unless running elevated or with Developer Mode enabled (unlike `'junction'`).
   — Introduce distinct refusal codes (e.g., `'not-regular-file'`, `'too-large'`) and assert on codes instead of prose; wrap the pipe test in a local timeout; and document or handle the Windows file-symlink privilege requirement explicitly without skipping junction checks.

6. `packages/api/src/workspace-file.ts:48-50`, `packages/api/src/validate.ts:233-236` — a tradeoff I would have made differently — low — **The workspace root `.` is refused as an escaping symlink.** Passing `'.'` or `'./'` passes `workspacePathProblems`, yields `inside === ''`, and returns `code: 'escapes'` with the message `"is a link, or lies under one, that leads out of the workspace"`. It fails closed (no bypass), but misreports a directory as a symlink escape. — Return `unreadable('it is not a regular file')` when `inside === ''`.

7. `packages/api/src/validate.ts:246` vs `packages/api/src/security-precheck.ts:81` — unclear — low — **Possible whitespace-only path discrepancy between admission and pre-check.** `security-precheck.ts:81` checks `path.trim() === ''` and returns `empty`, whereas `validate.ts:246` checks `!isNonEmptyString(path)` (not shown in the bundle). If `isNonEmptyString` does not trim, a whitespace-only manifest path like `'   '` would be refused as `empty` by the pre-check and as `unreadable` by admission. Confidence: low; inspect `isNonEmptyString` in `packages/api/src/validate.ts` to resolve.

---

### Language-Specific Escape Hatches (Item 4)

No unsafe TypeScript escape hatches were found in the production changes. The only new cast in production code (`workspace-file.ts:25`, `(constants as { readonly O_NONBLOCK?: number }).O_NONBLOCK ?? 0`) narrows `O_NONBLOCK` to optional so Windows falls back to `0` rather than widening or bypassing a check. The `as` casts in `validate.ts:243,285` are guarded by runtime `typeof`/null checks and keep values typed as `unknown`.

---

### Mechanisms Assessed as Sound (Item 6)

- **Single-file confinement, file-type check, non-blocking open, and single-file size bound in `readWorkspaceFile` (`packages/api/src/workspace-file.ts:36-72`)**: Canonicalizing both `workspace` and `resolve(workspace, path)` via `realpath` and rejecting `inside === '' || inside === '..' || inside.startsWith(\`..\${sep}\`) || isAbsolute(inside)` soundly prevents symlink escapes (file or ancestor directory), sibling prefix collisions, and Windows cross-drive/UNC escapes. Opening with `O_RDONLY | (O_NONBLOCK ?? 0)` avoids blocking on FIFOs on POSIX; checking `handle.stat().isFile()` and `facts.size > WORKSPACE_FILE_MAX_BYTES` on the open handle before allocating `new Uint8Array(facts.size)` and looping `handle.read` with explicit offset bounds single-file memory and handles short reads. Errors fail closed to `unreadable`.
- **Spelled-path validation in `workspacePathProblems` (`packages/api/src/validate.ts:222-229`)**: Rejecting `posix.isAbsolute`, `win32.isAbsolute`, `/^[A-Za-z]:/u`, and `..` segments across both `/` and `\` soundly blocks absolute, root-relative, UNC, drive-relative, and traversal paths, and is shared by both admission and `securityPrecheck`.

---

### Assessment of the Framing (Item 7)

The adversarial framing is mostly right for single-file confinement and I8 assertion strength, but has two blind spots worth asking about alongside it:

1. **Single-file vs. whole-request resource bounding**: Asking how to make the service hold more than `WORKSPACE_FILE_MAX_BYTES` exposes that bounding each file to 1 MiB does not bound request memory, open FDs, or disk writes when `spec` and `acceptanceTests` are unbounded arrays read concurrently with `Promise.all`.
2. **Write-side handling of allowed internal symlinks**: Because internal symlinks (`alias.md` -> `real/spec.md`, `alias/spec.md`) are explicitly allowed on read, the next question to ask is how `overlayArtifacts`'s `hashAt(base, artifact.path)` and `writeFiles(base, files)` (not in this bundle) behave when `artifact.path` is a committed internal symlink or lies under a committed internal symlinked directory in `base`, or when two admitted paths resolve to the same canonical file.
