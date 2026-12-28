# External review of R49, gemini, 2026-12-28

The Gemini family's review of R49, the store's history anchor and an evidence bundle's attempt, together with the two changes that rode in the range. The triage of both reviews is `2026-12-28-R49-store-history-triage.md`.

## Source

- **Reviewer:** gemini-4-neon, the `modelVersion` Google's API service reported. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools. `cleanRoom` is `null` because an API call loads no local configuration. The subscription route was not tried, because the payload was over 180,000 bytes. Three flex-tier requests ended with HTTP 503, and the standard-tier request answered. It took in 100,291 input tokens against a floor of 69,422, and echoed all four bundle markers.
- **Cross-family agreement:** gemini-1, gemini-2 and gemini-3 were raised by codex as well (codex-1, codex-2, codex-3). gemini-5 and gemini-8 overlap codex-5 and codex-6 on the paid-run hold. gemini-6 overlaps codex-8 on the torn last line and the symlink check. gemini-4, gemini-7, gemini-9 and gemini-10 are this family's alone.
- **Date:** 2026-12-28
- **Bundle:** `2026-12-28-R49-store-history-review-bundle.txt`, SHA-256 `4e6fadf351be9d77f5f98b8af13fe01dd70dca4730c6e99c4ba00a735cc0c8ba` (the manifest's `bundleSha256`), base `8351aeed` (`reviewed/R134`), head `c86d7c47` (the unit commit on `unit/r49`, with STATUS marked done). It held 30 sections: every new file in full and every modified file as a function-context diff, covering R49's code, tests and documents, and two changes that rode in the range: the paid-run hold tooling (#537) and the amendment that rewrote `CLAUDE.md` working rule 8 (#538). Eleven paths were left out by construction: `docs/decisions/` and `docs/plan/`. Prompt: `2026-12-28-R49-store-history-review-prompt.txt`.
- **Prior context and lookups:** it said "Prior context: none. Lookups performed: none." This is the reviewer's own report and cannot be checked independently.
- **Coverage, and any gap:** items 1, 3, 5 answered through findings 1–5 and 9; item 2 through gemini-6; item 6 in "Assessment of Sound Mechanisms"; item 7 in "Assessment of Framing". Item 4 (language escape hatches) has no answer.
- **Citations:** line numbers refer to positions in the bundle's new-side diff hunks, not to the repository. They are hints; each finding was located in the code at triage.

---

reviewed/R134
c86d7c47
scripts/test/paid-run.test.ts
6ba292cdae5709a9e6b42d2739653a53

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/nightly.ts:389` (and `:230-238`, `docs/guide/configuration.md:114-130`) — factually wrong — high**
   - **Bypass / Issue**: `#integrity` appends tonight's record to the history anchor whenever `anchor !== null && reading !== 'unreadable'`, even when the night was **refused** (`anchor-mismatch`, `store-unreadable`, `rates-unreadable`). This lets a party controlling the store bytes permanently re-anchor a rewritten or rolled-back store so that subsequent nights — and the operator's hand check — pass cleanly:
     - **Self-healing rewrite/rollback**: Night 1 (`R1`) is anchored. The party rewrites or rolls back the store. Night 2 (`R2`) detects `anchor-mismatch` (`outcome: 'refused'`), hashes the *forged* store into `R2.integrity.hashes`, writes `R2`, and **appends `{ date: Night 2, record: R2, previous: R1 }` to the anchor**. On Night 3, `anchor.latest()` returns `R2`, which is in the store and matches the forged store byte-for-byte. Night 3 completes as `outcome: { kind: 'completed' }`, `findings: []`, `comparedWith: { record: R2 }`, and appends `R3`. Both Night 3 and the hand check (`docs/guide/configuration.md:114-130`) pass cleanly (step 4 of the hand check even excuses `R1` being missing on Night 2 because `R2.findings` reported it missing).
     - **Laundering without `anchor-mismatch`**: Before Night 2, the party drops a symlink named `!x` in the store (causing `listObjects()` to throw immediately, leaving `hashes: {}`) or a malformed JSON file in `nightly/0000...0000.json` (causing `readNightly()` to throw, leaving `held = null` so `anchor-mismatch` is never raised). Night 2 records `store-unreadable` and **still appends `R2` to the anchor**. Before Night 3, the party removes the decoy file and rewrites the store. Night 3 compares against `R2`'s empty/forged `hashes` and completes as `completed` with zero findings.
   - **Resolution**: Do not append to the anchor when the integrity check was refused for any reason that invalidates the baseline or snapshot (`anchor-mismatch`, `anchor-unreadable`, `store-unreadable`, `rates-unreadable`, `baseline-unrecorded`). Only append when `refusals` is empty or contains solely `anchor-behind` (and `storeRead && ratesRead`). Update `REWRITTEN_STORE_IS_REFUSED` and `ROLLED_BACK_STORE_IS_REFUSED` to assert that the anchor was not advanced and that a subsequent night is still refused.

2. **`packages/api/src/nightly.ts:277` (with `packages/vault/src/local/vault.ts:1726-1740`) — factually wrong — high**
   - **Bypass / Issue**: When selecting the anchored baseline `prior`, `nightly.ts:277` matches `e.sha256 === anchored.record` against entries returned by `vault.readNightly()`. However, `LocalVault.readNightly()` populates `sha256` from the **filename** (`CONTENT_NAME.exec(name)?.[1]`), deliberately without recomputing `sha256(bytes)`. `nightly.ts` never checks that the file's bytes actually hash to `anchored.record` before trusting `prior.record.integrity.hashes` and `prior.record.integrity.rates`.
   - **Concrete bypass**: After Night 1 (`R1`) is anchored, the party rewrites runs/decisions in the store and overwrites the *contents* of `nightly/<R1>.json` (keeping the filename `<R1>.json`) with a forged integrity record whose `hashes` and `rates` match the rewritten store. On Night 2:
     - `readNightly()` returns `{ record: <forged>, sha256: R1 }`.
     - Line 277 matches `prior`, so **`anchor-mismatch` is not raised** and `outcome` is `{ kind: 'completed' }`.
     - Hash comparison (line 331) and rate comparison (line 369) run against the forged baseline, hiding every rewritten/deleted run and rate change.
     - Only a single `hash-mismatch` finding on `nightly/<R1>.json` is recorded (which does not refuse the night), and `R2` is appended to the anchor.
   - **Resolution**: Verify that `hashes[\`nightly/${anchored.record}.json\`] === anchored.record` (or hash the file bytes before accepting `prior`). If the file's bytes do not hash to `anchored.record`, reject `prior` (`prior = undefined`) and refuse the night as `anchor-mismatch`.

3. **`packages/api/src/nightly.ts:293-302` — factually wrong — high**
   - **Bypass / Issue**: When an anchor IS named (`anchor !== null`) and holds no entries yet (`entry === null`, `reading === 'no-entry'`), `#integrity` falls into the `else` branch (line 293), which selects `prior` from the store (`held?.filter((e) => e.record.date < date).at(-1)`) and skips the `anchor-behind` check. Line 301 only clears `prior` when `reading === 'unreadable'`, not when `reading === 'no-entry'`.
   - **Concrete bypass**:
     - If the process stops (or `anchor.append` fails) between `recordNightly` and `anchor.append` on the first night (`2026-11-02`), the anchor remains empty (`no-entry`). On the second night (`2026-11-03`), the job does not report `anchor-behind`, takes its baseline from the unanchored store record, and completes as `completed`.
     - If a party holding the store plants forged integrity records and firings before the first anchored night, the first anchored night takes the forged store record as its baseline instead of `comparedWith: 'none'` and fails to report `anchor-behind`.
   - **Resolution**: Change `else` at line 293 to `else if (anchor === null)`. When `anchor !== null && reading === 'no-entry'`, leave `prior = undefined` and report any integrity records in `held` as `anchor-behind`.

4. **`packages/api/src/host/config.ts:357-373` (and `packages/api/src/host/main.ts:124`) — factually wrong — medium**
   - **Bypass / Issue**: `anchorProblems()` resolves `paths.anchor` via `realpath()` and only checks whether the *resolved target* lies inside `FACTORY_VAULT_STORE`, `FACTORY_TREES`, or `FACTORY_REPOSITORY`. It does not check whether the configured path itself (or a symlink component along it) lies inside a guarded directory, and `main.ts:124` passes the un-resolved `config.historyAnchor` string to `new FileHistoryAnchor(config.historyAnchor)`.
   - **Concrete bypass**: If `FACTORY_HISTORY_ANCHOR` is a symlink located inside the store (e.g., `<store>/anchor.jsonl` -> `/outside/anchor.jsonl`), `anchorProblems()` resolves `realpath` to `/outside/anchor.jsonl` and accepts it. At runtime, `FileHistoryAnchor` opens `<store>/anchor.jsonl`. The party controlling `<store>` can replace that symlink with a forged anchor file inside `<store>`.
   - **Resolution**: Check both `resolve(paths.anchor)` (and the `realpath` of its parent directory) and `realpath(paths.anchor)` against `within(..., guarded)` / `within(guarded, ...)`, and pass the canonicalized path to `FileHistoryAnchor` and `hostVaultPaths`.

5. **`scripts/paid-run.ts:83-90,158-174` — factually wrong — medium**
   - **Bypass / Issue**:
     - On `reserve --kind rerun`, `const continues = kind === 'rerun' && held?.pr === pr;` is computed via a non-atomic `readHold(path)` and then skips `take()`. It does not check `held.for === 'a paid run'`, and holds no lock across the ledger sum-and-append.
     - **Concrete bypasses**:
       1. *Concurrent cap bypass / dual paid run*: Session A holds PR #6 and releases it just after Session B (`reserve --pr 6 --kind rerun`) reads the hold at line 158. Session C immediately takes the hold for PR #7 (`reserve --pr 7 --kind label`). Both Session B and Session C now read `week(ledger)` and append concurrently without mutual exclusion; at `$7.60` both see room under `$8.00`, both exit 0, and both start paid runs simultaneously.
       2. *Rerun during a merge hold*: If a merge holds PR #6 (`hold --pr 6`, `for: 'a merge'`), another session calling `reserve --pr 6 --kind rerun` sees `held?.pr === 6`, sets `continues = true`, and starts a paid run under a merge hold.
       3. *Fail-closed race on concurrent release*: `readHold()` checks `existsSync(path)` then calls `readFileSync(path)` (lines 84–85). If the hold is unlinked between those two calls (during `reserve` or inside `take()`'s `EEXIST` handler), `readFileSync` throws an uncaught `ENOENT` and exits `1` instead of taking the hold or exiting `3`.
   - **Resolution**: Catch `ENOENT` in `readHold()` (returning `undefined`). Require `held.for === 'a paid run'` for `rerun`, and serialize ledger read+append under a lock (or re-verify hold identity/inode) so a `rerun` cannot race with a `release` + new `reserve`.

6. **`packages/conformance/src/registry/store-history.ts:135-161,163-191,234-273,548-561` — factually wrong — medium**
   - **Issue (missing assertions for claimed capabilities)**:
     - **Tautological / untested Vault refusal**: The changeset and spec claim "the Vault refuses a bundle without [an `attempt`]", but no conformance entry or unit test in the bundle calls `LocalVault.writeEvidence` or `StubVault.writeEvidence` with a missing or invalid `attempt` (`undefined`, `'not-recorded'`, `0`, `1.5`). `BUNDLE_WITH_NO_ATTEMPT_IS_NOT_ADOPTED` bypasses `writeEvidence` by writing JSON directly to disk. Deleting `?? bundleAttemptProblem((b as { attempt?: unknown }).attempt)` from both Vault implementations leaves every test and conformance entry passing.
     - **Untested torn last line**: `UNREADABLE_ANCHOR_IS_REFUSED` tests `gone`, `not-an-entry`, and `broken-chain`, but not a last line missing `\n`. Removing the `!text.endsWith('\n')` check in `readAnchorEntries` leaves it passing.
     - **Untested symlink & non-file checks**: `HOST_REFUSES_AN_ANCHOR_INSIDE_WHAT_IT_GUARDS` never tests symlinks or an outside directory (`is not a file`). Removing `realpath()` and `stat().isFile()` from `anchorProblems` leaves it passing.
     - **Untested first-night failed append**: `STORE_AHEAD_IS_REPORTED` only fails the append on night 2, missing Finding 3 on night 1 (`no-entry`).
   - **Resolution**: Add executable assertions for each of the four cases above in `packages/conformance/src/registry/store-history.ts`.

7. **`CLAUDE.md:59` (Working rule 8) — unclear — medium**
   - **Issue**: Rule 8 lists specific acts (`v*` tag push, `npm` environment deployment approval, `npm publish/unpublish/dist-tag/deprecate/access/owner`, GitHub release create/edit/delete) and adds "and never does the same by any other command, tool, setting or workflow." Because "the same" scopes back to the listed acts, several publishing acts and changes to who may publish remain outside the literal wording:
     1. **Non-`v*` release tags**: This repository uses pnpm workspaces + changesets (`.changeset/r49-store-history.md`), whose package release tags take the form `<pkg>@<version>` (not `v*`), as well as deleting or force-updating existing `v*` tags.
     2. **Changes to who may publish / publish gates**: `npm token` (create/revoke), `npm org` / `npm team`, npm Trusted Publishers (OIDC), modifying GitHub's `npm` environment protection rules or required reviewers, editing publish workflow triggers/permissions, or managing `NPM_TOKEN` secrets.
     3. **Triggering/re-running a publish workflow** (`gh workflow run`, `gh run rerun`) without pushing a tag, and **publishing non-npm artifacts** (e.g., `docker push` to GHCR/Docker Hub).
   - **Resolution**: Explicitly forbid pushing, moving, or deleting any release tag (`v*` or `*@*`), triggering or re-running any publish/release workflow, modifying publish workflows/environment protection rules/secrets/tokens/OIDC trusted publishers (`npm token`, `npm org`, `npm team`), and publishing to any registry (npm, container registries, etc.).

8. **`scripts/paid-run.ts:44,76,136-142` (and `.claude/skills/merge-unit/SKILL.md:270`) — a tradeoff I would have made differently — low**
   - **Issue**:
     - **Stale hold blocks forever with no liveness diagnostics**: `Hold` records only `{ pr, unit, at, for }` (no PID, worktree, or TTL). A crashed session leaves `paid-run-hold.json` blocking all other sessions indefinitely until manual intervention, and gives the maintainer no PID/worktree to verify whether a session is still live.
     - **TOCTOU in `release`**: Lines 136–142 read the hold, check `held.pr === pr`, and call `unlinkSync(path)`; if another PR releases and re-acquires in between, `unlinkSync` deletes the new holder's lock.
     - **Silent ignore of unrecognized `kind`**: `week()` (line 76) silently skips any line whose `kind` is not `'label'` or `'rerun'`, so a mistyped `kind` (e.g., `'Label'`) understates spend instead of failing closed.
     - **Skill ambiguity**: `merge-unit/SKILL.md:270` checks "`status` names this pull request" before merging, which also holds if a *different* session holds the same PR (in tension with line 151).
   - **Resolution**: Record `pid` and `worktree` in `Hold`, validate `kind` against an explicit allowlist of non-counted kinds (e.g., `['benchmark']`) rather than ignoring arbitrary strings, and note in `merge-unit/SKILL.md:270` that the hold must be one *this* session took.

9. **`packages/api/src/nightly.ts:288,295-301` — unclear — low**
   - **Issue**:
     - Line 288 filters `anchor-behind` with `e.record.date > anchored.date && e.record.date < date`. Since tonight's record has not been written yet when `#integrity` runs, a forged or clock-skewed record in the store dated `>= date` is silently excluded from `anchor-behind`.
     - When `reading === 'unreadable'`, the `else` branch (lines 295–300) still runs the store-based `baseline-unrecorded` check and emits store findings/refusals before line 301 clears `prior`.
   - **Resolution**: Drop `&& e.record.date < date` at line 288, and gate the `else` branch on `anchor === null` (as in Finding 3).

10. **`packages/api/test/history-anchor.test.ts:57-61` — a tradeoff I would have made differently — low**
    - **Issue**: The test creates `-store`, `-anchor.jsonl`, and `-policy.yaml` as siblings of `workspace` (`join(workspace, '..', ...)`), while `afterEach` only removes `workspace`, leaking 3 files/directories in `os.tmpdir()` per run.
    - **Resolution**: Create those paths inside a single temporary parent directory and remove that parent in `afterEach`.

---

### Assessment of Sound Mechanisms (Question 6)

- **`FileHistoryAnchor` (`packages/vault/src/local/anchor.ts`)**: Opening with `O_WRONLY | O_APPEND` without `O_CREAT` ensures a missing file is never silently recreated empty and works under append-only attributes (`chattr +a`). `readAnchorEntries` strictly validates exact keys, field formats, `collectedBy: 'runtime'`, per-schedule `previous` chaining, and rejects torn last lines lacking a trailing newline.
- **Evidence bundle `attempt` tracking and adoption (`packages/api/src/line.ts`, `packages/vault/src/local/vault.ts`, `packages/vault/src/stub/vault.ts`)**: Taking `attempt` from the build call's usage record (`attemptsOf(ctx.state, task).starts`), normalizing pre-R49 bundles to `'not-recorded'` on read, requiring `bundle.attempt === attemptsOf(ctx.state, task).starts` in `storedBundle`, and refusing non-positive/non-integer/`'not-recorded'` writes in `bundleAttemptProblem` soundly prevent cross-attempt or legacy bundle adoption across crashes and replays (subject to the framing note below).
- **Sandbox mount-layer exclusion (`packages/api/src/host/compose.ts` `hostVaultPaths`)**: Passing `historyAnchor` in `vaultPaths` to `LocalDockerProvider` prevents sandboxes from mounting the anchor file or its parent directory, backed by `HISTORY_ANCHOR_IS_NOT_MOUNTABLE`.
- **Atomic hold creation (`scripts/paid-run.ts` `take()`)**: Writing a complete JSON payload to a unique `wx` temp file before `linkSync`ing it to `paid-run-hold.json` prevents partial-read races and guarantees at most one concurrent `label`/`hold` winner on local filesystems (modulo Finding 5).

---

### Assessment of Framing (Question 7)

- For the **history anchor**, the adversarial framing ("party controls the store's bytes and when the process stops, but not the anchor file") is the right question and directly exposed Findings 1, 2, 3, and 4.
- For **evidence-bundle adoption on resume**, the store-byte-control framing is mismatched: a party who controls the store's bytes can trivially rewrite `attempt` in the stored bundle (and its order entry) or rewrite `attempts[taskId].starts` in run state, because the anchor runs nightly and nothing authenticates mid-run store bytes. The right adversarial question for bundle adoption is: *"Controlling only model outputs and when the process crashes/restarts (not the store's bytes), how can a resumed task adopt a bundle written by an earlier attempt or a legacy bundle?"* Under that question, the mechanism itself is sound, though missing the conformance assertion in Finding 6.