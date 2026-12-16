# External review of R95, gemini, 2026-12-16

The Gemini family's review of R95, how a security scan handles the file modes of the tree it scans. Its triage is `2026-12-16-R95-scan-copy-modes-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported.
- **Cross-family agreement:** gemini-2 pairs with codex-3, gemini-4 with codex-2, gemini-5 with codex-4, and the item 7 framing point (an unreadable workspace entry stops the copy) with codex-1. gemini-1 and gemini-3 were raised by Gemini alone.
- **Date:** 2026-12-16
- **Bundle:** `2026-12-16-R95-scan-copy-modes-review-bundle.txt`, SHA-256 `bfa4aff63f895698ef471f7b4c64b15fcf522844536baf6b339f4159391059e5` (the manifest's `bundleSha256`), base `a99a084c` (`reviewed/R108`), head `be8ee1fd` (the unit branch as shipped: the boundary record, the fix and its tests, and STATUS.md marking R95 done). It held the changeset, `packages/api/src/scan.ts` as a function-context diff, and both test files (one new in full, one as a diff); `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-12-16-R95-scan-copy-modes-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and performed no lookups. This is a self-report and not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 4, 6 and 7 were answered; item 5 (configuration satisfied without doing what it appears to) was not addressed under its own heading.
- **Citations:** line numbers refer to positions in the bundle's diffs, not the repository, and were treated as hints and located by construct.

---

a99a084c
be8ee1fd
packages/api/test/scan.test.ts
c7e08a73c0666cf6d1e723c99bfa500d

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/scan.ts:86-113` — unclear (conditional fail-open) — high** — `ownDirectories` only sets owner bits (`OWNED = 0o700`) on directories and explicitly leaves file modes untouched (`A file's mode is left`), assuming the scanner in the sandbox reads `scratch.tree` as the same UID that owns the copy. If the sandbox container's UID (`options.user.uid`, e.g., `1000` in `packages/api/test/scan-copy-refused.test.ts:59`, or a scanner image's non-root user) differs from the host runtime process UID:
   - **Concrete construction:** The attacker creates a directory `d` with mode `0o500` (or `0o700`) or a file `d/secret.js` with mode `0o400` (or `0o600`) containing a secret. The runtime (`copyScanned`, `ownDirectories`, `setAsideNamed`, `sourceIn`) runs as the host UID and succeeds (`ownDirectories` turns `0o500` into `0o700`, still unreadable to other UIDs). `proveEveryPath` then calls `layProof` (`scan.ts:513`), which writes fresh proof files/directories under `scratch/proof-*` (typically with default umask `0o755`/`0o644`), so the sandboxed scanner reads the proof tree and `proveEveryPath` **passes**. When the real scan runs over the read-only mount of `scratch.tree`, the scanner gets `EACCES` on `d` or `d/secret.js`. For a secret scanner (`scanner.scanned === null`), there is no post-scan file-coverage check, so a scanner that warns and skips unreadable paths returns a **clean** result.
   - **Confidence & what to check:** Medium confidence — this depends on whether `options.user.uid` can differ from `process.getuid()` in production and whether `layProof` creates files with default umask rather than copying modes. Check `layProof` and the production wiring of `options.user`.
   - **Resolution:** Either normalize copy permissions to be world-readable/searchable (`0o755` on directories, `| 0o444` on regular files) since `scratch.tree` is mounted read-only into an isolated sandbox, or ensure `layProof` mirrors the copy's modes so `proveEveryPath` fails closed if the scanner UID cannot read a file or directory.

2. **`packages/api/test/scan-copy-refused.test.ts:36` & `packages/api/test/scan.test.ts:597` — factually wrong — medium** — All four new tests are gated on `test.skipIf(!MODES_GOVERN)` where `MODES_GOVERN = process.platform !== 'win32' && process.getuid?.() !== 0`.
   - **Concrete issue:** In Docker/CI environments that run as root (`uid === 0`) or on Windows, all four tests silently skip and the suite reports green, violating the invariant that every capability claim maps to an executable assertion that fails when the capability is deleted. Moreover, `scan-copy-refused.test.ts:80-85` (refused `rm`) mocks `rm` to throw `EPERM` and does not depend on OS mode enforcement at all; and `scan-copy-refused.test.ts:65-78` (refused `chmod`) only needs `lstat` to observe `0o555` so `ownDirectories` calls `chmod`, which already works as root on Linux (the only part that requires non-root is verifying `removeScratch`'s fallback `ownDirectories` retry).
   - **Resolution:** Remove `skipIf(!MODES_GOVERN)` from the mocked `rm` test entirely; run the mocked `chmod` refusal assertion unconditionally on POSIX (even as root); and in CI, ensure the non-root Linux test job fails (rather than skips) if `MODES_GOVERN` is false.

3. **`packages/api/src/scan.ts:764,773,837-839` & `packages/api/src/scan.ts:101,110` — unclear / factually wrong — medium** — Several filesystem operations on `scratch.tree` do not go through `changing(...)` and will end the scan on a raw thrown error instead of a `CopyRefused` refusal:
   - `nameForLanguage` (`scan.ts:764`) and `renamed` (`scan.ts:773`) were not updated in this diff. **Concrete construction:** A workspace containing a source file with a 255-byte name (e.g., `a...a.mts`) causes `nameForLanguage` to rename it to a >255-byte name (`NAME_MAX` on Linux), throwing a raw `ENAMETOOLONG` unless those functions already catch and convert `rename` errors themselves (medium confidence — check the bodies of `nameForLanguage` and `renamed`, which are outside this diff).
   - `ownDirectories` (`scan.ts:101,110`) does not wrap `lstat(dir)` or `readdir(dir)` in `changing(...)`; in strict mode, a failure on either throws a raw error instead of `CopyRefused`, and in lenient mode (`removeScratch`), an `lstat`/`readdir` error on one subdirectory aborts the walk before `chmod`-ing sibling directories.
   - `scanNames` (`scan.ts:837-839`) catches `CopyRefused` (`scan.ts:853`) but does not wrap `mkdir(scratch.tree)` or `writeFile` for `NAMES_FILE` and `scanner.ownInTree` in `changing(...)`, unlike `scanTree:738`.
   - **Resolution:** Wrap `rename` inside `nameForLanguage`/`renamed`, `lstat`/`readdir` in `ownDirectories` (in strict mode, and catch/skip per-entry in lenient mode), and `scanNames`'s writes to `scratch.tree` in `changing(...)`.

4. **`packages/api/test/scan-copy-refused.test.ts:65-78` — factually wrong — medium** — Test coverage gaps allow realistic regressions that break the stated security properties while leaving all four tests passing:
   - **Symlink escape untested:** None of the four tests place a symlink pointing to a read-only directory outside the workspace into `tree`. Changing `entry.isDirectory()` in `ownDirectories` (`scan.ts:110`) to `stat(...).isDirectory()` — which would follow workspace symlinks and `chmod` arbitrary host directories outside `scratch.tree` — leaves all four tests passing.
   - **"Before any sandbox" not asserted:** `scan-copy-refused.test.ts:65` claims the refusal happens `before any sandbox`, but `scanLocked()` instantiates `new StubSandboxProvider()` inline and discards it; moving `ownDirectories` after a sandbox run still passes the test.
   - **Only `ownDirectories`'s `changing` call is exercised:** Deleting `changing(...)` from `setAsideNamed` (`scan.ts:159`), `windowsOf` (`scan.ts:343`), `proveEveryPath` (`scan.ts:524-526,537-538`), `scanner.ownInTree` (`scan.ts:738`), and the `CopyRefused` catch in `scanNames` (`scan.ts:852-854`) leaves all four tests passing.
   - **Resolution:** Add a test with a workspace symlink targeting a `0o555` directory outside `tree` asserting its mode remains `0o555` after `scanTree` and `removeScratch`; assert on a spy/counter that the sandbox provider's run/create method was called 0 times on `CopyRefused`; and add at least one test refusing a post-`ownDirectories` mutation (`rename` or `writeFile`) and one covering `scanNames`.

5. **`packages/api/test/scan-copy-refused.test.ts:20-34,72,84` — a tradeoff I would have made differently — low** — Brittle test coupling where harmless refactors fail the tests:
   - Exact message assertions (`scan-copy-refused.test.ts:72,84`) fail on any harmless rewording of the refusal/error prose.
   - `vi.mock('node:fs/promises')` (`scan-copy-refused.test.ts:20`) fails if `scan.ts` switches to default-import `fs.chmod`/`fs.rm` or `fileHandle.chmod` while preserving behavior.
   - **Resolution:** Assert on the structural parts of the reason (path `locked`, error code `EPERM`, absence of `root`) rather than the exact full sentence.

---

### Language Escape Hatches (Item 4)

None found in the production diff (`packages/api/src/scan.ts`). `codeOf` narrows `unknown` with runtime property/type checks (`scan.ts:55-58`), `changing<T>` uses no casts or `any`, and `CopyRefused` is caught via `instanceof` on a module-private `Error` subclass. (In `scan-copy-refused.test.ts:25,29`, the mock types `path` as `string` rather than `PathLike`, which is harmless given `scan.ts` only passes strings.)

---

### Mechanisms Assessed as Sound (Item 6)

- **Symlink safety in `ownDirectories` and `removeScratch` (`scan.ts:99-135`):** Using `readdir(dir, { withFileTypes: true })` and gating recursion on `entry.isDirectory()` ensures symbolic links to directories inside `scratch.tree` are never followed or `chmod`-ed (`Dirent.isDirectory()` is `false` for symlinks). Combined with `rm(..., { recursive: true, force: true })` (which does not follow symlinks), a workspace symlink cannot cause the runtime to `chmod` or delete anything outside `scratch.dir`. (Top-level `root` is runtime-owned `scratch.tree`/`scratch.dir`, not attacker-controlled.)
- **`CopyRefused` host-path redaction (`scan.ts:55-74`):** `relative(tree, path)` plus `codeOf(error)` ensures filesystem refusals in `scan.ts` report the in-tree relative path and `ErrnoException.code` without leaking host scratch paths.
- **`removeScratch` retry and loud failure (`scan.ts:122-135`):** Retrying `rm` after `ownDirectories(dir, false)` handles leftover read-only directories (including `scratch.dir` itself) and throws a named error rather than swallowing cleanup failure.

---

### Assessment of the Framing (Item 7)

The adversarial framing is mostly right and directly exposes the UID-mismatch / `0o700`+file-mode question and the missing symlink-escape test. However, the out-of-scope boundary ("modes of the person's own workspace, which the scan does not change; any other change to what a scan copies") leaves a gap in the "refusal rather than raw error" invariant: because the attacker controls the workspace's modes, setting a file or directory in the workspace to `0o000` (or a directory to `0o111`/`0o300`/`0o444`) makes `copyScanned` (`scan.ts:727`) throw a raw `EACCES` before `ownDirectories` runs. The right additional question to ask — without ever modifying the workspace's own modes — is: *should `copyScanned` failures (such as `EACCES` on an unreadable workspace file/directory or `ENAMETOOLONG`) also be translated into a refusal with a reason rather than an unhandled exception?*
