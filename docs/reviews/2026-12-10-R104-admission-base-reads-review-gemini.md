# External review of R104, gemini, 2026-12-10

The Gemini family's review of R104 (an error while admission reads the base is a refusal that leaves nothing behind), as the runner wrote it. The triage of both reviews is `2026-12-10-R104-admission-base-reads-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, ran the model requested (`gemini-4-neon-medium`, in the recorded argv) as an agent with no tools and every action denied. It ran in a scratch home that was empty and a scratch work folder holding only the agent definition; the pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for. It is not a name Google's API service reported.
- **Cross-family agreement:** gemini-1 (`existsIn` fails open) matches codex-4's first half. gemini-2's first part (the registry covers only the overlay) matches codex-2. gemini-3's harmless-change part (prose) matches codex-3. gemini-4 matches codex-4's `discardRun` half in part. gemini-2's other parts, the rest of gemini-3, and gemini-5 were raised by gemini alone.
- **Date:** 2026-12-10
- **Bundle:** `2026-12-10-R104-admission-base-reads-review-bundle.txt`, SHA-256 `6cfdb7e84a46bf770f628c71f4a5a6b8f43cf4638363199ea121abf00a9d33cc` (the manifest's `bundleSha256`), base `c45c2a7` (`reviewed/R81`), head `fe38b9c` (the unit branch as shipped, with STATUS.md marking R104 done). It held every changed file outside `docs/decisions/`, `docs/reviews/`, `docs/plan/`, and `pnpm-lock.yaml`: the changeset, `packages/api/src/run.ts` as a function-context diff, the new package test, the new registry file, and the registry index. Prompt: `2026-12-10-R104-admission-base-reads-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said "Prior context: none. Lookups performed: none." This is a self-report and cannot be checked independently.
- **Coverage, and any gap:** items 1 to 4, 6 and 7 were answered (item 7: the framing is "only half the right question"). Item 5 got no answer of its own. Item 2 (tautological checks) is answered only through gemini-2's claim about the `named` check.
- **Citations:** line numbers are positions in the bundle's new-side hunks, not in the repository. They are hints to the construct, which the triage located by name.

---

reviewed/R81
fe38b9c
packages/conformance/src/registry/i5.ts
9f8e5c1892acd6639bd9547b62916499

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/run.ts:1567-1572` — factually wrong — high**
   - **Issue / bypass:** `existsIn(basePath(workspaces, req.runId), `${DRAFT_DIR}/${req.runId}`)` is left unwrapped on the comment's claim that `existsIn` "answers false for any path it cannot look at, so it cannot throw." That creates a fail-open/leak dilemma:
     - If `existsIn` swallows all errors and returns `false`, it **fails open**: an attacker-controlled base commit holding a regular file at `${DRAFT_DIR}` (causing `ENOTDIR` when looking up `${DRAFT_DIR}/${req.runId}`) or a symlink loop (`ELOOP`, if `snapshotBase` permits symlinks) causes `existsIn` to return `false` and **admit the run** over a base whose draft path cannot be used, deferring failure until after admission and spend.
     - Conversely, if `existsIn` only swallows `ENOENT`, then `ENOTDIR`/`ELOOP`/`EACCES` will throw unwrapped and leave the base on disk.
   - **Confidence:** Medium-high — `existsIn` and `snapshotBase` are not in the bundle. Check `existsIn`'s catch block to see which error codes it maps to `false`, and check whether `snapshotBase` rejects symlinks.
   - **Resolution:** Have `existsIn` (or a strict variant) return `false` only on `ENOENT`, throw on all other errors (`ENOTDIR`, `ELOOP`, `EACCES`, `EIO`), and wrap the call in `fromBase` (and apply the same strictness to the workspace check at `packages/api/src/run.ts:1465`).

2. **`packages/conformance/src/registry/base-reads.ts:1-11, 33-73, 96` — factually wrong — medium**
   - **Issue / bypass:**
     - *Uncovered reads:* The file asserts that only `overlayArtifacts` throws on a base the runtime wrote itself, so the conformance assertion only exercises `overlayArtifacts`. Deleting `fromBase` from any of the other 7 base reads (`dependencyTrees`, `treeDigest`, `planInstall`, `suiteBindingProblems`, `propertyAdmissionProblems`, `adapterSetOf`, `readRepoInstructions`) leaves `I5.admission-refuses-a-base-it-cannot-read` passing. The premise itself is suspect: an attacker-controlled commit can place a **directory** at paths those reads open as files (e.g., `package.json`, lockfiles, `CLAUDE.md`/`AGENTS.md`, or test files -> `EISDIR`), or symlinks/loops if `snapshotBase` allows them, triggering throws without any host fault.
     - *Partially tautological `named()` check and possible zero coverage of `writeFiles`:* Line 96 checks `!message.includes(c.spec)`. Node.js `fs` errors (`EISDIR`, `ENOTDIR`) already include the full file path in `error.message`, so deleting `named()` (`packages/api/src/run.ts:1168-1174`) from `hashAt` still passes the `directory` case. Furthermore, in the `parent` case (`notes` is a file, spec is `notes/spec.md`), `hashAt(base, 'notes/spec.md')` runs before `writeFiles` (`packages/api/src/run.ts:1175, 1183`). If `hashAt` only catches `ENOENT` and rethrows `ENOTDIR`, then `parent` throws in `hashAt` and **never reaches `writeFiles`** — meaning neither `base-reads.ts` nor `admission-base-reads.test.ts` (which does not mock `writeFiles`) exercises `writeFiles` throwing.
   - **Confidence:** Medium — depends on whether `hashAt` treats `ENOTDIR` as `null` and whether the other 7 readers guard against `EISDIR`/symlinks. Check `hashAt` in `packages/api/src/workspace.ts` and the file readers in `planInstall`, `readRepoInstructions`, `adapterSetOf`, `verification.ts`, and `property.ts`.
   - **Resolution:** Add real-commit conformance cases for non-overlay reads where a commit tree can trigger a throw (e.g., a directory at `package.json` or repo instruction files), assert the `named` prefix format (e.g., `${c.spec}: `) rather than bare substring inclusion, and add a `writeFiles` fault case to `admission-base-reads.test.ts`.

3. **`packages/api/test/admission-base-reads.test.ts:37-42, 55-68, 90-99, 135-140` — a tradeoff I would have made differently — medium**
   - **Issue:**
     - *Realistic changes that leave the test passing while violating the property:*
       1. Adding a new base read in `admission` without `fromBase` — `READS` is a hardcoded list of 8 mocked functions, so the control and fault tests still pass.
       2. Moving `writeFiles` outside `fromBase` or removing `named()` from `writeFiles` — `../src/workspace.js` only mocks `hashAt` and `treeDigest`.
       3. Internal error-swallowing inside a mocked reader — lines 37–38 note that `suiteBindingProblems` and `propertyAdmissionProblems` call `buildAdapterSet` without `staticAnalysis` and "answer `null` on a throw of their own." If a `null` adapter set ever silently skips binding when checks are present, `readBase` never sees a throw and this test passes. (Uncertain without `verification.ts` and `property.ts`; check that `null` always refuses when checks exist.)
     - *Harmless changes that break the test (encouraging weakening):*
       1. Rewording any of the 8 prose `what` strings in `packages/api/src/run.ts` breaks `admission-base-reads.test.ts:139` (and `base-reads.ts:96`).
       2. Refactoring `adapterSetOf` so `args[1]` no longer has own/inherited key `'staticAnalysis'`, or having `suiteBindingProblems`/`propertyAdmissionProblems` pass `{ staticAnalysis: undefined }` (`'staticAnalysis' in args[1]` is `true`, firing the fault in the wrong read).
       3. Moving or renaming any of the mocked internal modules (`../src/workspace.js`, `../src/verification.js`, `../src/property.js`).
   - **Resolution:** Mock `adapterSetOf` directly rather than sniffing `'staticAnalysis' in args[1]` on `buildAdapterSet`, add `writeFiles` to the `../src/workspace.js` mock, and match on a structured read identifier/code instead of exact prose sentences.

4. **`packages/api/src/run.ts:1532-1726` — a tradeoff I would have made differently — low**
   - **Issue:** Cleanup of the base after `snapshotBase` is repeated manually on each refusal branch instead of being scoped to the post-snapshot lifetime. If any later Vault call throws (outside attacker control under this threat model, since Vault is trusted, but still leaving an unowned base on disk):
     - `packages/api/src/run.ts:1691`: `await vault.markCandidateExpired(...)` runs *before* `await discardRun(workspaces, req.runId)` on line 1692 (contrast line 1681, which discards before `likelyCost`).
     - `packages/api/src/run.ts:1695, 1701, 1706-1708`: throws from `markCandidateAdmitted`, `recordDecision`, `draftingRecords`, `recordAdmission`, or `commitRunState` skip `discardRun`.
   - **Resolution:** Wrap everything from `snapshotBase` through `commitRunState` in a single `let committed = false; try { ... committed = true; } finally { if (!committed) await discardRun(workspaces, req.runId); }` guard, keeping `fromBase` focused on converting base-read throws into `invalid-request` refusals.

5. **`packages/api/test/admission-base-reads.test.ts:121` — unclear — low**
   - **Issue:** `(error as NodeJS.ErrnoException).code === 'ENOENT'` casts an `unknown` catch binding without verifying `error !== null && typeof error === 'object'`. (Test-only, minor.)
   - **Resolution:** Guard with `error instanceof Error && 'code' in error && error.code === 'ENOENT'`.

---

### Mechanisms Assessed as Sound

- **`readBase` (`packages/api/src/run.ts:1263-1271`):** Catches both synchronous and asynchronous throws from `read()`, awaits `discardRun` before returning, and returns a closed discriminated union (`BaseRead<T>`) so callers cannot use `value` without checking `ok`.
- **`overlayArtifacts` partial-write cleanup (`packages/api/src/run.ts:1157-1186`):** Whether a later artifact returns a `changed`/`differs-from-commit` problem or throws in `hashAt`/`writeFiles`, `admission` calls `discardRun` before returning, so partial writes to the base are discarded.
- **`propertyAdmissionProblems` gating (`packages/api/src/run.ts:1588-1596`):** Skipping property reads when `unbound.length > 0` cannot admit a run because line 1594 immediately discards the base and returns the refusal.
- **Control cases and registry wiring (`packages/conformance/src/registry/i5.ts:55, 128`, `base-reads.ts:33-43`, `admission-base-reads.test.ts:128-132`):** Both test suites include positive controls verifying that valid bases are still admitted, preventing a trivial "always refuse" implementation from passing.

---

### Assessment of the Framing

The adversarial framing ("how could a party make a read throw at an uncovered point") is only half the right question for this code:

1. **Silent fail-open inside readers is a bigger threat than uncaught throws.** `readBase` only sees exceptions. Against an adversary who controls the commit tree, the easier way to get a run admitted over a base that was not fully read is a reader that catches filesystem errors internally and returns `false`, `[]`, or `null` (as `existsIn` does at `run.ts:1569`, and as `admission-base-reads.test.ts:37-38` notes `suiteBindingProblems`/`propertyAdmissionProblems` do around `buildAdapterSet`). The right question to ask alongside this review is: *for each of the 9 base reads and `snapshotBase`, what does it return on `EISDIR`, `ENOTDIR`, `ELOOP`, and symlinks?*
2. **The "no base left on disk" invariant is better enforced structurally than per-read.** Asking which individual read was forgotten assumes cleanup belongs inside each read wrapper. A single post-snapshot `try / finally` cleanup guard in `admission` would enforce the "no unowned base" invariant across all current and future reads (and Vault writes) by construction, leaving `readBase` solely responsible for refusal formatting.
