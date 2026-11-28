# External review of R63, gemini, 2026-11-28

An external review of R63 (a run's locked artifacts held and verified in its
own base and never written into the working copy, and drafted acceptance tests
pushed with the change as a commit of their own), as the runner wrote it. What
was done about each finding is in `2026-11-28-R63-drafted-files-triage.md`.

## Source

- **Reviewer:** gemini-3.1-pro-preview. Family: gemini.
  A direct `generateContent` API call to `gemini-3.1-pro-preview`, offering no
  tools. `cleanRoom` is `null` because an API call loads no local
  configuration.
- **Cross-family agreement:** gemini-1, this review's one finding, was raised
  by Codex too, as codex-1. Gemini did not raise codex-2.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R63-drafted-files-review-bundle.txt`, SHA-256
  `381e8ac8bc9bfbcac9a6bf36e3aaef5c8f0f1b36a4599090a3f45f84ef62b848`, base
  `reviewed/R60`, head `db37bd1` (the unit branch after `v2` was merged into
  it, before any review fix). It held every changed file outside
  `docs/decisions/`, `docs/reviews/`, `docs/plan/`, and `pnpm-lock.yaml`: new
  files in full, modified files as diffs with each changed function whole.
  Prompt: `2026-11-28-R63-drafted-files-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and performed no lookups. That is its own report and cannot be checked.
- **Coverage, and any gap:** item 1 was answered with one finding, item 6
  with three mechanisms judged sound, and item 7 in one sentence (the framing
  is right). Items 2, 3, 4, and 5 were left empty: nothing was said about
  tautological checks, failing open, language escape hatches, or
  configuration. That silence clears none of them.
- **Citations:** line numbers refer to positions in the bundle's diffs, not
  to the repository, and were treated as hints to the function named.

BASE: reviewed/R60
HEAD: db37bd1
packages/vault/test/local.test.ts
9134e0dd1fb91a59c22a609c7ae4d45c

I had no prior context about this project, and I performed no lookups.

The framing in the prompt is excellent and focuses exactly on the right threat model. By examining the lifecycle of a draft from its approval to its locking, and then considering the effects of interruptions and resumes, a bypass was found in the clobber protection mechanism.

1. packages/api/src/drafting.ts:1068 — factually wrong — medium — The clobber check in `lockApproved` runs *after* `await vault.recordDraftLock(lock)` and the state commit. If an attacker controls an agent to output a draft that overwrites an untracked file in the base directory, and then stops the runtime process immediately after the state commit but before the clobber check, the run halts. On resume, `settleBase` finds the committed lock record and unconditionally writes the drafted file to the base directory because it is not yet in `held`. When `lockApproved` is re-entered, its clobber check compares the file in `base` against the draft. Since `settleBase` just overwrote it with the draft's bytes, the hashes match perfectly. The clobber check is bypassed without recording a tamper, the file is locked, and the build proceeds using the malicious file. (Note: Tracked files would later fail at `integrate` due to `baseMismatches`, and admitted/already-locked files would fail at `loadLine` or `vault.verifyLocks`, so this bypass is effectively limited to untracked, unadmitted files). Resolve it by performing the clobber check before committing the lock record and the state.

6. Mechanisms assessed as sound:
- **Test separation in pull requests**: The `integrate` logic pushes drafted tests as a standalone commit perfectly. By verifying `blobOf(req.tree, test.path)` against the locked hash and rejecting if `req.diff` modifies the test, it ensures the builder cannot tamper with the tests. Furthermore, using `req.diff` applied on top of the tests tree isolates the builder's changes seamlessly.
- **Lock re-verification**: The use of `baseMismatches` on tracked files and `vault.verifyLocks` in `resumeRun` ensures that any modifications made to locked or tracked files are strictly caught, failing closed before the PR can be opened. 
- **Workspace abstraction**: Shifting locked artifacts out of the person's working copy into the run's base path (`basePath(...)`) cleanly separates user-controlled workspace files from the immutable, runtime-controlled execution environment. Using an explicit check to refuse overlapping directories in `LocalVault` protects this boundary natively.