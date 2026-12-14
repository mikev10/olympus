# External review of R109, gemini, 2026-12-12

The Gemini family's review of R109 (an error late in admission leaves no base
behind, and a removal that fails is not silent), taken from the committed
prompt and bundle. Its findings are triaged, with the Codex family's, in
`2026-12-12-R109-late-admission-triage.md`.

## Source

- **Reviewer:** `gemini-4-neon-medium` (the manifest's `modelReported`).
  Family: gemini. Google's Antigravity CLI (agy 1.5.28), signed in to the
  maintainer's subscription, running `gemini-4-neon-medium` as an agent with
  no tools and every action denied, in a scratch home that was empty and a
  scratch work folder holding only the agent definition; the pre-run listing
  is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and
  `invocation.streamFaults` is an empty list. `modelReported` is the name the
  CLI's own stream gave, checked against the model asked for, and not a name
  Google's API service reported. Ingestion: 42,589 input tokens against a
  floor of 28,649; echo verified. Outcome `counted`. Nothing billed.
- **Cross-family agreement:** gemini-1 was raised by Codex too (codex-1 for
  the discard and its marker, codex-2 for the start-up removal); gemini-3 by
  codex-5; gemini-4's first bullet by codex-7; gemini-5's first bullet
  overlaps codex-4. gemini-2, gemini-6, gemini-4's second and third bullets
  and gemini-5's second and third were raised by Gemini alone.
- **Date:** 2026-12-12
- **Bundle:** `2026-12-12-R109-late-admission-review-bundle.txt`, SHA-256
  `0abf2cba44e9dda30b190da032009a51f3cbe00b80851e103f061f50a220f373` (the
  manifest's `bundleSha256`), base `80207e1` (`reviewed/R104`), head
  `eb08702` (the unit's tip when shipped, PR #442). It held every changed
  file under `packages/`, the README and the changeset, new files in full and
  modified ones as function-context diffs; `docs/decisions/`, `docs/reviews/`,
  `docs/plan/` and `pnpm-lock.yaml` were excluded by construction. Prompt:
  `2026-12-12-R109-late-admission-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated "Prior context: none.
  Lookups performed: none." A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 and 3 are answered by the six numbered
  findings; items 2, 4, 6 and 7 in its "Additional Checklist Items" section
  (the framing judged largely right, with the ownership protocol of an
  unlocked store named as the deeper question, and a crash between base and
  record named as the adjacent failure). Item 5 got no explicit answer.
- **Citations:** line numbers are positions in the bundle, not the
  repository; each was located by its construct during triage.

---

80207e1
eb08702
packages/conformance/src/registry/ratchet.ts
ca0deac55ad4a4efe2762df045a97312

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/workspace.ts:464-476`, `packages/api/src/workspace.ts:514-530` — factually wrong — high**
   - **Issue (TOCTOU and unanchored identity capture allow `discardRun` or `removeDiscarded` to delete an in-flight or admitted run's directory under the same `runId`):**
     - **In `takeMarked` (`workspace.ts:525-527`):** `sameIdentity` is checked once against `dir` and `basePath`, and then `renamedAside(dir, ...)` retries `rename(dir, aside)` up to 5 times with `100 + 200 + 300 + 400 = 1000 ms` of sleeps (`workspace.ts:354-376`). Even on attempt 1, `lstat` + `rename` is a TOCTOU race; with the 1-second retry loop, if the original directory is held on attempt 1, then released and removed by hand while another process admits a new run under the same `runId`, a subsequent retry renames the **new in-flight or admitted run's directory** into `.discarded/`, and `removeDiscarded` (`workspace.ts:506-511`) immediately deletes it.
     - **In `discardRun` / `markLeft` (`workspace.ts:439-450`, `464-476`):** `discardRun` never captures the identity of the directory/base that *this* admission created. If `renamedAside` hits `EBUSY` and sleeps during retries while the original directory is removed by hand and another process starts a new admission under the same `runId`:
       1. a subsequent retry inside `discardRun` immediately renames and deletes the new admission's directory; or
       2. if all 5 retries fail, `markLeft` (`workspace.ts:441-442`) stats the **new** run's directory and base and writes a `DiscardMark` matching the new run's exact `(dev, ino, birthtime)`, causing `removeDiscarded` at next start-up to delete the new admitted run's directory.
   - **Resolution:** Record the directory and base identity (or a per-attempt random nonce) when `snapshotBase` creates the base and pass it into `discardRun`, so `markLeft` never records a newly created directory. In `takeMarked`, never sleep and retry `rename` on `<store>/<runId>` without re-verifying identity before each attempt; to eliminate the remaining microsecond TOCTOU against concurrent processes reusing the same `runId`, either lock per `runId` or stage uncommitted bases under a per-attempt unique directory rather than `<store>/<runId>`.

2. **`packages/api/src/workspace.ts:395-408` — factually wrong — high**
   - **Issue (`identityOf` / `sameIdentity` fails open when `birthtimeNs` is `0n` or coarse-grained under inode reuse):**
     - `identityOf` stores `birthtime: String(facts.birthtimeNs)` without checking whether the filesystem actually supports birth time. On Linux filesystems where `STATX_BTIME` is unavailable (e.g., NFS, certain overlayfs/FUSE mounts, older kernels/filesystems), `facts.birthtimeNs` is `0n`, so `sameIdentity` compares `"0" === "0"` and degrades to `(dev, ino)` alone. Even on ext4 with `statx`, Linux kernel timestamps use coarse ticks (~1–4 ms). If a person removes `<store>/<runId>` by hand and a new admission recreates `<store>/<runId>` and `<store>/<runId>/base` within the same tick (or on a zero-birthtime filesystem) and the filesystem reuses the freed inodes (common on ext4/XFS), `sameIdentity` returns `true` and `removeDiscarded` deletes the new run's directory. (Confidence: high on the `0n` fail-open behavior; medium on how frequently both `dir` and `base` inodes are reused together in practice — verify on target Linux ext4/overlayfs hosts.)
   - **Resolution:** Treat `birthtimeNs === 0n` as non-distinguishing rather than matching, or better, write a per-attempt random UUID marker file inside the base at `snapshotBase` time and verify that nonce in `takeMarked` alongside `(dev, ino)`.

3. **`packages/api/src/workspace.ts:531` — factually wrong — medium**
   - **Issue (`rm(markPath, { force: true })` is outside `try/catch`, crashing `removeDiscarded` and `server.listen()`):**
     - In `takeMarked`, `await rm(markPath, { force: true })` is outside the `try/catch` block and does not use `removed()`'s retry options. If removing the `.json` mark file throws (e.g., `EBUSY` from a Windows AV/indexer or `EACCES` on `.discarded/`), `takeMarked` rejects, aborting `removeDiscarded` before it processes remaining marks or removes any `.discarded/` copies, and causing `createApiServer().listen()` (`packages/api/src/http/server.ts:909`) to reject and fail to start.
   - **Resolution:** Remove `markPath` via `removed(markPath)` and, if it fails, return `{ directory: markPath, reason, retried: 'at-host-start' }` so `removeDiscarded` finishes the rest of `.discarded/` and never throws.

4. **`packages/conformance/src/registry/late-admission.ts:130-145`, `198-202`, `298-312` — a tradeoff I would have made differently — medium**
   - **Issue (Harmless host conditions that make the registry assertions fail or hang, incentivizing weakening them):**
     - **2-second wall-clock budget in `markCandidateExpired` (`late-admission.ts:135`):** `recordedAt = Date.now() - window + 2_000`. If `plain(rig)` plus the first half of `admitRun` (up to `candidateFor` in `run.ts:1542`) takes >2 s on a slow or loaded CI host (especially Windows), `candidateFor` refuses the candidate as expired before `snapshotBase` is reached, `markCandidateExpired` is never called, and the assertion fails.
     - **120-second hang in `thrownAndLeft` (`late-admission.ts:298-309`):** `await atRecord` is not raced against `inFlight` settling. If `admitRun(withVault(req, held))` refuses or throws before reaching `recordAdmission`, the test hangs until the 120 s timeout instead of failing immediately with the actual outcome/error.
     - **Fail-open hold probe on Windows (`late-admission.ts:198-202`):** `probe = join(dir, '..', '..', `${basename(dir)}.held-probe`)` renames into the parent of `store.root`, and `.then(..., () => true)` treats *any* rename error (e.g., `EACCES` on `../..` or `EXDEV`) as proof the directory is held. Also note that on POSIX, running as `root` (e.g., default Docker CI container) fails at line 212 (intentionally fail-closed, but a common host environment where tests get skipped).
   - **Resolution:** Give `markCandidateExpired` a wider margin (or control the clock) before the `readiness` pause; race `atRecord` with `inFlight`; probe into `store.root` (`join(dir, '..', ...)`) and verify the error code is `EBUSY`/`EPERM`/`EACCES`.

5. **`packages/conformance/src/registry/late-admission.ts:163`, `218-260`, `262-322` — unclear — medium**
   - **Issue (Realistic code changes that break claimed properties while all assertions still pass):**
     - **Deleting start-up failure logging (`packages/api/src/http/server.ts:909`):** Both `refusedAndLeft` and `thrownAndLeft` release the hold *before* calling `startService`, so `removeDiscarded` always returns `[]` and `options.log` is never invoked. Changing `server.ts:909` to `await removeDiscarded(components.workspaces);` (silently dropping start-up removal failures) leaves every test and registry assertion green.
     - **Leaving `.discarded/` copies on disk (`late-admission.ts:163`):** `lateWrite` only checks `gone(runDirOf(rig, rig.runId))`, not that `.discarded/` is absent or empty. If `discardRun` moved the directory into `.discarded/` and returned `null` without removing the copy, `ADMISSION_LEAVES_NO_BASE_WHEN_A_VAULT_WRITE_THROWS` still passes.
     - **Unexercised paths in the registry:** Non-Vault throws while `custody.held` is true (`readinessAt`, `likelyCost`, non-`BaseRefusal` `snapshotBase` errors) and the "rename succeeded, `rm(aside)` failed" path are not covered by `late-admission.ts` (the latter is only tested via mocked `fs/promises` in `discard.test.ts`).
   - **Resolution:** In `A_FAILED_DISCARD_IS_NAMED_AND_REMOVED_AT_HOST_START`, call `startService` once while `dir` is *still* held and assert `lines` contains the directory, reason, and retry guidance before releasing and confirming removal on the second start. In `lateWrite`, also assert `.discarded/` is absent or empty.

6. **`packages/api/src/http/server.ts:73-84` — factually wrong — low**
   - **Issue (`leftLine` does not strip control characters, and detaches `attemptLine`'s JSDoc):**
     - `leftLine` (`server.ts:79-82`) interpolates `left.directory` and `left.reason` raw, unlike `attemptLine` directly below it (`server.ts:86`), so newlines or control characters in an error message or malformed `.json` filename break the one-line-per-directory format.
     - `leftLine` was inserted between `attemptLine`'s JSDoc comment (`server.ts:73-77`) and `export function attemptLine` (`server.ts:84`).
   - **Resolution:** Move `leftLine` above `attemptLine`'s JSDoc and strip control characters (`[\u0000-\u001f\u007f]+`) from `left.directory` and `left.reason`.

---

### Additional Checklist Items

- **Tautological checks:** None of the core assertions in `late-admission.ts` or `discard.test.ts` are strictly tautological (each exercises real code and checks concrete postconditions), aside from `startService`'s `lines` array never being asserted on and `hold()`'s Windows probe treating any `rename` error as a hold (Findings 4 & 5).
- **Language-specific escape hatches:** No unsafe casts in `run.ts` or `server.ts`. In `workspace.ts`, `value as Record<string, unknown>` (`422, 428`) is guarded by `typeof value === 'object' && value !== null` and property type checks, and `mark.runId as RunId` (`522`) is guarded by `RUN_DIRECTORY.test(v.runId)`. Test-only casts (`(error as NodeJS.ErrnoException).code` in `late-admission.ts:69` and `discard.test.ts:67`, Proxy function casts in `late-admission.ts:42,304,308`, `as unknown` in `discard.test.ts:105,118,157`) do not weaken production guarantees.
- **Mechanisms assessed as sound:**
  - **Custody flag and `withoutBase` (`packages/api/src/run.ts:1462-1482`, `1606-1755`):** Every refusal path after `snapshotBase` routes through `withoutBase` (clearing `custody.held` before `discardRun`), every `fromBase` call returns immediately on `!ok`, `BaseExists` leaves `custody.held` false so an existing base is untouched, `custody.held` is cleared right after `vault.recordAdmission`, and any throw while `custody.held` is true discards and preserves the original error (directly or via `RunNotDiscarded`).
  - **`RunNotDiscarded` and `LeftBehind` reporting (`run.ts:1283-1293`, `server.ts:646,821`):** `discardRun` never throws, refusals preserve their own fields with `leftBehind` beside them, and `RunNotDiscarded` preserves `error`, `cause`, and message prefix.
  - **Path-traversal and symlink handling (`workspace.ts:418,397,490,502,507`):** `RUN_DIRECTORY` blocks `..`, path separators, and dot-prefixed names like `.discarded`; `identityOf` uses `lstat` + `isDirectory()`; `removeDiscarded` uses `Dirent` (`isFile()`/`isDirectory()`) and never follows symlinks.
  - **Vault isolation in `removeDiscarded`:** Reads and writes no Vault.
- **Assessment of the framing:** The adversarial framing is largely right and directly surfaces Findings 1 and 2. The deeper question it exposes is **what ownership protocol governs concurrent writers to an unlocked workspace store**: assuming no lock while allowing another process to reuse the same `runId` is fundamentally at odds with path-based `lstat` + retried `rename` on `<store>/<runId>`. Separately, if the process crashes (SIGKILL/OOM) between `snapshotBase` and `recordAdmission`, neither `discardRun` nor `markLeft` runs, leaving an unrecorded base on disk permanently; that is outside R109's throw/refusal scope, but is the adjacent failure mode for the same invariant.
