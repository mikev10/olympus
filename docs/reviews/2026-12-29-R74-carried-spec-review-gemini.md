# External review of R74, gemini, 2026-12-29

The Google family's review of R74 (a run can start from a spec a person already approved) and of the D-TOOLING-48 paid-run hold change that rode in the range. Triage: `2026-12-29-R74-carried-spec-triage.md`.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini. A direct `generateContent` API call to `gemini-4-neon`, offering no tools; three flex-tier requests were refused with HTTP 503 and the fourth, at the standard tier, answered (the manifest's `invocation.attempts`). `cleanRoom` is `null` because an API call loads no local configuration.
- **Cross-family agreement:** raised by both: the held-to-the-lock entry not reaching the inner hash checks (gemini-1, codex-7), the unauthenticated `release --approved` (gemini-5, codex-1), the admission record read without a local hash check (gemini-6, codex-8), the moved-stack check over facts a base no longer derives (gemini-8, codex-2). Gemini alone: check eight untested (gemini-2), the nothing-carried entry seating no drafter (gemini-3), `reserve --kind rerun` without a token (gemini-4), duplicate lock entries (gemini-7), the registry's coupling to prose (gemini-9), resume-parse strictness (gemini-10).
- **Date:** 2026-12-29
- **Bundle:** `2026-12-29-R74-carried-spec-review-bundle.txt`, SHA-256 `261f64cb0165498949594dad67646813c470d781e744b657684e48887950a4c6` (the manifest's `bundleSha256`), base `reviewed/R50`, head `be01a2d4` (the unit branch after its lint fix, with v2's D-TOOLING-48 merged in). It held every new file whole and every modified file as a function-context diff, R74's code and tests and the tooling change `scripts/paid-run.ts` with its test and two skill documents; `docs/decisions/` and `docs/plan/STATUS.md` were left out by construction. Prompt: `2026-12-29-R74-carried-spec-review-prompt.txt`.
- **Citations:** line numbers are positions in the bundle, not the repository; each was located by its construct during triage.
- **Prior context and lookups:** the reviewer said it had no prior context and performed no lookups. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3, 6 and 7 answered; item 4 (language escape hatches) and item 5 (configuration) not addressed as such.

---

reviewed/R50
be01a2d4
scripts/test/paid-run.test.ts
0f33abfeb518455e10296fd1de468b29

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/conformance/src/registry/carried-spec.ts:264-273` — factually wrong — medium**
   `I5.carried-spec-is-held-to-the-lock` claims to verify that *"a draft record whose stored bytes were changed so a file no longer hashes to its entry"* is refused, but it modifies `objects/draft/<attempt.draft.hash>.json` on disk without updating `attempt.draft.hash`. As a result, `readCarriedSpec` (`packages/api/src/carried-spec.ts:119-121`) fails immediately at `hashed(vault, attempt.draft)` because the outer `DraftRecord` JSON no longer hashes to its `VaultRef`. The per-file hash check (`carried-spec.ts:129`) and `draftDigest(files) !== draftRef.sha256` (`carried-spec.ts:132`) are never exercised by this registry entry: deleting both lines leaves `I5.carried-spec-is-held-to-the-lock` passing. (Note: `packages/api/test/carried-spec.test.ts` covers line 129 via a mock vault, but nothing in either suite exercises `draftDigest(files) !== draftRef.sha256` on line 132.)
   **Resolution:** Add cases to `I5.carried-spec-is-held-to-the-lock` where the stored `DraftRecord` JSON still hashes to `attempt.draft.hash` (recorded via `vault.recordDraft`), while (a) one file's `base64` bytes do not hash to `file.sha256` and (b) `draftDigest(files)` does not match `lock.draft.sha256`.

2. **`packages/api/src/run.ts:1564,1652-1656` (and `packages/conformance/src/registry/carried-spec.ts:136-457`) — factually wrong — medium**
   Check 8 — refusing a carried spec when `.drafts/<runId>` already exists in the workspace (`run.ts:1564`) or in the base commit (`run.ts:1652-1656`) — has no executable assertion in the conformance registry or unit tests. Deleting `|| carried !== null` on `run.ts:1564` and removing `run.ts:1652-1656` leaves every test and registry entry passing. Without `run.ts:1652-1656`, a base commit that already holds extra files under `.drafts/<runId>/` (e.g., an extra instructions/spec file alongside the four carried files) would be admitted with those files left in the base beside the carried spec; without `run.ts:1564`, pre-existing workspace files under `.drafts/<runId>` are not refused. This violates the invariant that every capability claim maps to a registry entry that fails when the capability is deleted.
   **Resolution:** Add conformance cases (e.g., in `I5.carried-spec-needs-a-person-approved-lock`) where `.drafts/<B>` already exists in the workspace and where `.drafts/<B>` already exists in the base commit, asserting refusal with `code: 'exists'` and `leftNothing`.

3. **`packages/conformance/src/registry/carried-spec.ts:389-394` — factually wrong — medium**
   `I4.nothing-but-the-spec-is-carried` admits run B with supplied acceptance tests and a supplied task graph (`admitCarried(r, '${A}-b', A)`), so run B only seats `builder` and `reviewer` — it never invokes `testDrafter`, `testCritic`, `planner`, or `planCritic`. A realistic bug that leaks run A's intent, critic findings, or human rejection notes into any downstream drafting seat (the seats most likely to consume drafting context) leaves this registry entry passing.
   **Resolution:** Drive run B with `carriedArtifacts(A, 'draft')` (and optionally a drafted plan) in `I4.nothing-but-the-spec-is-carried`, and assert that `testDrafter` and `testCritic` received at least one request and none of the seats' requests contain `INTENT_MARK`, `CRITIC_MARK`, or `NOTES_MARK`.

4. **`scripts/paid-run.ts:229-231` — factually wrong — medium**
   `reserve --kind rerun` without `--token` is not rejected when no hold is present: `continues` is `kind === 'rerun' && values.token !== undefined` (`false`), so `take()` silently acquires a brand-new hold and prints a new `token: <uuid>`. This contradicts the documented CLI contract (`reserve --pr <n> --unit <id> --kind rerun --token <token>`) and creates a failure mode where a session attempting a rerun without a token (or after its hold was released) silently acquires a new hold without expecting a token in stdout, leaving an orphaned hold that blocks every other session until `--approved` is used. Conversely, `reserve --kind label --token <x>` silently ignores `--token`.
   **Resolution:** Exit `1` (usage error) if `kind === 'rerun'` is called without `--token` or `kind === 'label'` is called with `--token`.

5. **`scripts/paid-run.ts:202-210` — a tradeoff I would have made differently — medium**
   Two issues in `release`:
   - `release --pr <n> --approved "<words>"` accepts any non-empty string (acknowledged as unauthenticated in the file header) and **discards the words without recording them anywhere** (unlike `reserve --approved`, which records `note` in `run-driver-ledger.jsonl`). A session taking the easiest path can release another session's active hold using `--pr <n>` (printed by `status` and exit-3 errors) and `--approved "stale"` with zero audit trail.
   - `if (!existsSync(path)) { console.log('nothing was held'); return; }` (line 202) runs before `locked()` and before checking that either `--token` or `--approved` was provided, so `release --pr 6` with neither flag exits `0` when free instead of `1`, and can race with an in-flight `hold`/`reserve` currently holding `paid-run-lock`.
   **Resolution:** Require either `--token` or `--approved` on `release` (exit `1` if neither is given) before checking the file, perform the check inside `locked()`, and append an audit line (e.g., to the ledger or a sibling log) when `--approved` overrides a hold without its token.

6. **`packages/api/src/carried-spec.ts:86-93` — unclear — low**
   `readCarriedSpec` reads `lockRef` (line 108) and `attempt.draft` (line 119) through `hashed(vault, ref)` to verify `sha256(bytes) === ref.hash`, but reads `state.admission` (line 88) via bare `vault.read(state.admission)` with a comment stating *"its hash is checked by `read`"*. Because `Vault`'s implementation is not in this bundle, I cannot verify whether `vault.read` checks `ref.hash` internally (the mock vault in `packages/api/test/carried-spec.test.ts:69-72` does not, and if the real `vault.read` did, `hashed()` would be redundant). If `vault.read` does not verify `ref.hash`, a rewritten admission record in the store (e.g., clearing `template: 'bug-fix'` or changing `spec.source` from `'carried'` to `'drafted'`) would bypass checks 2 and 3.
   **Resolution:** Verify `Vault.read`, and regardless, read `state.admission` through `hashed(vault, state.admission)` for consistency and defense-in-depth, with a forged-admission test case.

7. **`packages/api/src/carried-spec.ts:133-137` — factually wrong — low**
   `sameFiles` checks `locked.length === files.length && bytesOf.size === files.length && locked.every((l) => ... && files.some((f) => f.path === l.path && f.sha256 === l.sha256))`. Because uniqueness is only checked on `files` (`bytesOf.size === files.length`) and not on `lock.files`, a malformed lock record with duplicate entries (e.g. `[A, A]`) would pass against `files = [A, B]`, admitting `B` even though `B` was not listed in `lock.files`. (Mitigated in practice by `draftDigest(files) === lock.draft.sha256` and the trusted Vault.)
   **Resolution:** Build a `Map` of `lock.files` (path -> sha256) and assert `lockedMap.size === files.length` and every `file` matches `lockedMap.get(file.path) === file.sha256`.

8. **`packages/api/src/carried-spec.ts:183-200` (`stackMovedProblems`) — a tradeoff I would have made differently — low**
   Check 9 delegates to `withStackFacts(file, facts)`, which leaves `file` untouched whenever `facts[fact]` is `null`. If a repository moves from a detected stack (e.g. `vitest` with `tests/`) to a base where `stackFacts(base)` derives `null` for `framework`, `testCommand`, or `testDirectory` (such as migrating to an unsupported test runner or removing the test directory), `stackMovedProblems` returns `[]` and admits the carried spec with stale `run-requirements.json` values. (`packages/api/test/carried-spec.test.ts:150-151` explicitly expects this, so it is intentional, but it fails open when a repo moves off a detected stack.)
   **Resolution:** Consider refusing when `run-requirements.json` holds a non-null `framework`/`testCommand`/`testDirectory` that the new base no longer derives, or document clearly that check 9 only catches moves between detected stacks.

9. **`packages/conformance/src/registry/carried-spec.ts:198-200,234-243,434` — a tradeoff I would have made differently — low**
   Several registry assertions couple to prose or internal naming (making harmless refactors fail) while omitting two small checks:
   - `I3.carried-spec-seats-no-drafter` (lines 198-200) passes `'spec'` and `'carried'` as the `from` parameter to `refusedAs`, asserting on prose substrings in refusal messages.
   - `I5.carried-spec-needs-a-person-approved-lock` (lines 238, 242) passes `A` for `'carrier'` and `'mockup.html'` for `'fifth'` to `refusedAs`, so it does not verify that those refusals name the requested earlier run (`id('carrier')` / `id('fifth')`). It also does not test a **new** bug-fix run attempting to carry a spec (`packages/api/src/run.ts:843`), or missing/unparseable parts in check 7 (only unit-tested).
   - `I2.carried-spec-names-its-source` (line 434) checks `reading.taskId.includes('spec-draft')`, coupling to task-id naming.
   **Resolution:** Assert on structured problem fields and the actual `from` run id rather than incidental prose substrings, and add a case for a new bug-fix run carrying a spec.

10. **`packages/api/src/run.ts:1925-1934` and `packages/api/src/carried-spec.ts:110` — unclear — low**
    In `recordArtifacts` (resume parsing), `carried` validates `lockSha256` against `/^[0-9a-f]{64}$/`, but only checks `typeof draft.sha256 === 'string'` (allowing empty or non-hex values) and `from !== ''` (not `RUN_ID`). Conversely, `readCarriedSpec` (`carried-spec.ts:110`) checks `Number.isInteger(lock.draft.attempt)` without `>= 1` or `isSafeInteger`, slightly looser than `recordArtifacts`.
    **Resolution:** Validate `draft.sha256` against `/^[0-9a-f]{64}$/` and `from` against `RUN_ID` in `recordArtifacts`, and `Number.isSafeInteger(lock.draft.attempt) && lock.draft.attempt >= 1` in `readCarriedSpec`.

---

### Mechanisms Assessed as Sound

- **Core hash-chain verification in `readCarriedSpec` (`packages/api/src/carried-spec.ts:75-169`)**: Reading `state -> lockRef -> attempt.draft -> files` from the Vault before snapshotting any base, enforcing `lock.approval.by === 'principal'`, verifying exact four-file membership (refusing extras like `mockup.html` and missing parts), and parsing all three JSON parts + UTF-8 non-empty `spec.md` is well-structured and fails closed on every check.
- **Vault-to-base overlay (`packages/api/src/run.ts:1199-1228,1666-1673`)**: Passing `carriedBytes` directly from `readCarriedSpec` into `overlayArtifacts` so carried files are never read from the workspace, while still checking `sha256(bytes) === artifact.sha256` and `hashAt(base, artifact.path)`, cleanly isolates the carried bytes from the working tree.
- **Admission & resume separation (`packages/api/src/run.ts:1951-1976`, `packages/vault/src/types.ts:669-678`)**: Recording `source: 'carried'` with `from`, `lockSha256`, `draft`, and `files`, using an exhaustive `switch` in `specFiles`, setting `drafted.spec = false` (so no spec drafter/critic is seated, no intent is accepted, and the `spec` exit uses the policy cell with no carried approvals), and decoupling resume from the earlier run's Vault records (proven by `I2.carried-spec-names-its-source` deleting run A's store directory) are sound.
- **Request validation (`packages/api/src/validate.ts:300-358`, `packages/api/src/http/server.ts:232-236`, `packages/cli/src/cli.ts:333-336`)**: Rejecting extra keys on `{ from }`, rejecting `specParts` alongside a carried spec, and rejecting `--spec-from` alongside `--spec` or `--draft-spec` are consistent across CLI, HTTP, and admission.
- **Atomic hold creation and mutex in `scripts/paid-run.ts:131-168`**: Writing the temp file before `linkSync` prevents partial reads on `status`/`check`, hashing the UUIDv4 token with SHA-256 before storing prevents a second session from reading the token out of `paid-run-hold.json`, and `locked()` serializes concurrent `reserve`/`hold`/`release` calls so concurrent reruns cannot race past the weekly cap.

---

### Assessment of the Framing (Item 7)

The adversarial framing for R74 is **partly misplaced** for the stated threat model:

- Because the party controls the `create` request and workspace files, they can already submit any arbitrary, unapproved spec bytes via `artifacts.spec: ['arbitrary.md']` (`--spec`), which skips drafting and enters the exact same `spec` exit policy cell as a carried spec. A motivated party trying to judge a run against unapproved bytes has no reason to attack `--spec-from` when `--spec` is wide open by design.
- The question that actually governs this unit's security value is **provenance integrity and accidental-misuse prevention**: (1) Can a run ever be recorded with `spec.source === 'carried'` (claiming human approval provenance from run A) when a person did not approve those exact bytes in run A? (2) Can a workspace or base-commit file collide with or silently accompany the carried spec at `.drafts/<runId>`? (3) Can any non-spec context from run A leak into any seat of run B — including downstream drafting seats?
- Similarly, for `scripts/paid-run.ts`, every session shares the same OS user, filesystem (`.claude/handoff/`), and `gh` credentials, and `release --approved` is unauthenticated. The right question for `paid-run.ts` is not defending against a hostile session, but **preventing cooperative/confused sessions taking the easiest path** from accidentally releasing a peer's hold without an audit trail, or silently acquiring an orphaned hold whose token they never captured (findings 4 and 5).