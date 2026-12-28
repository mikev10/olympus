# External review of R137, gemini, 2026-12-28

Gemini's review of R137, which gives a nightly review seat's record the image its sandbox was started from, and of the tooling that rode in the range (`scripts/paid-run.ts`, four skills, one `CLAUDE.md` line). The triage of both reviews is `2026-12-28-R137-nightly-review-image-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI (agy 1.6.4), signed in to the maintainer's subscription, ran `gemini-4-neon-medium` as an agent with no tools and every action denied. It ran in a scratch home that was empty and a scratch work folder holding only the agent definition; the pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, not a name Google's API service reported. 53,614 input tokens against a floor of 35,501; all four bundle markers echoed. Nothing was billed.
- **Cross-family agreement:** gemini-1 and gemini-4 (the paid-run hold's rerun and release races) match codex-1 and codex-2; gemini-2 matches codex-4 and adds a case of its own; gemini-3 matches part of codex-6. gemini-5, gemini-6 and gemini-7 were raised by gemini alone.
- **Date:** 2026-12-28
- **Bundle:** `2026-12-28-R137-nightly-review-image-review-bundle.txt`, SHA-256 `a450ef7e90c6032fc0a4ac8beaabc660482e64de4be036c0adeb5ec6fd28b2d2`, base `8351aeed` (`reviewed/R134`), head `6b0d809a` (R137's branch with the unit marked done). It held 17 sections: R137's code and registry entries, its changeset, and the tooling and amendment changes merged since R134 (#537, #538). `docs/decisions/` and `docs/plan/` were left out and named in its header. Prompt: `2026-12-28-R137-nightly-review-image-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had none and made no lookups. This is a self-report and cannot be checked independently.
- **Coverage, and any gap:** items 1, 2, 3 and 5 are answered through the findings, item 4 (language escape hatches) in gemini-6, item 6 under "Mechanisms Assessed as Sound", and item 7 under "Assessment of the Framing".
- **Citations:** line numbers are positions in the bundle's files, and are treated as hints, not as located lines in the repository. The reply's links carry paths inside the reviewer's scratch folder, inserted by its tool, and are left as written.

---

reviewed/R134
6b0d809a
scripts/test/paid-run.test.ts
89fbc6bad2b4956f5ac641f57228f947

Prior context: none. Lookups performed: none.

---

### Findings

1. **[scripts/paid-run.ts:159-174](file:///scripts/paid-run.ts#L159-L174) — factually wrong — high**
   - **Issue:** `reserve --kind rerun` skips `take()` whenever `readHold(path)?.pr === pr` (`continues = true`), creating two concrete races:
     1. *Two sessions hold it / pass the cap:* If PR #N holds the lock and `release --pr N` runs right after `readHold(path)` on line 159, the rerun proceeds with `continues = true` and reads/appends the ledger without holding any lock, racing with a newly admitted PR #M. Both can read `$7.60`, both compute `$8.00 <= $8.00`, both append (reaching `$8.40`), and both start paid runs concurrently. The same cap bypass occurs if two sessions run `reserve --pr N --kind rerun` concurrently while PR #N holds the lock.
     2. *Wrong hold kind:* `continues` does not check `held.for === 'a paid run'`, so a merge hold (`hold --pr N`) is accepted as a paid-run continuation without updating the hold's `for` field.
   - **Resolution:** Guard the ledger read-and-append with a short-lived exclusive lock file (via `linkSync`) even on `rerun`, verify `held.pr === pr && held.for === 'a paid run'` *inside* that critical section before writing, and fail if the hold was released in the interim.

2. **[packages/conformance/src/registry/units/R137.ts:70-136](file:///packages/conformance/src/registry/units/R137.ts#L70-L136) — factually wrong — medium**
   - **Issue:** `I2.nightly-review-names-its-harness-image` leaves two realistic regressions in `seatOnce` untested:
     1. *Driver-reported `harnessImage` is never tested:* `ScriptedDriver.runTask` returns a `TaskResult` with no `harnessImage` property. A change to `seatOnce` that does `harnessImage: (result as { harnessImage?: HarnessImage }).harnessImage ?? image` violates the core I2 claim ("never anything a driver says") while both `I2` and `I5` continue to pass.
     2. *Two post-provision return paths are never exercised:* `seatOnce` has five post-provision return paths, but `R137.ts` only tests `completed`, `!called.ok`, and teardown failure. It never triggers `result-unreadable` ([packages/api/src/nightly-review.ts:411](file:///packages/api/src/nightly-review.ts#L411)) or regrade refusal `!reported.ok` ([packages/api/src/nightly-review.ts:416](file:///packages/api/src/nightly-review.ts#L416)). Dropping `...read` or substituting `'no-sandbox'` on either path leaves `I2` and `I5` green.
   - **Resolution:** Have `ScriptedDriver` (or a subclass in `R137.ts`) return a spoofed `harnessImage` (e.g. a different valid content ID and `'no-sandbox'`) on `TaskResult` and assert the recorded image is still `IMAGE`; add cases in `I2` for an unreadable `TaskResult` and a same-family regrade refusal.

3. **[packages/conformance/src/registry/units/R137.ts:184-186](file:///packages/conformance/src/registry/units/R137.ts#L184-L186) — factually wrong — medium**
   - **Issue:** The legacy-record byte-immutability check in `I5.nightly-review-image-unnamed-is-refused` fails open:
     ```ts
     for await (const object of vault.listObjects()) {
       if (object.path === `nightly/${hash}.json` && createHash('sha256').update(object.bytes).digest('hex') !== hash) throw new Error(...);
     }
     ```
     If `vault.listObjects()` yields nothing or yields the file under a different path, the loop completes without throwing and the check passes vacuously.
   - **Resolution:** Track a `seen` boolean when `object.path === \`nightly/${hash}.json\`` and throw if `!seen` after the loop.

4. **[scripts/paid-run.ts:134-141](file:///scripts/paid-run.ts#L134-L141) — factually wrong — medium**
   - **Issue:** `release` does `readHold(path)` followed by `unlinkSync(path)` with no atomicity between the check and the delete. If PR #N's hold is released (e.g. duplicate `release --pr N`) and PR #M immediately takes the hold between lines 135 and 138, the second `release --pr N` unlinks PR #M's hold. A third session can then acquire the hold while PR #M believes it still holds it.
   - **Resolution:** Perform `release` under the same short-lived mutex as `reserve` (or rename `path` to a unique temp name first, verify `pr` on the renamed file, and re-link it back if it didn't match — though a mutex around `take`/`release`/`rerun` is cleaner and avoids re-link races).

5. **[.claude/skills/merge-unit/SKILL.md:112-113](file:///C:/Users/Mike/AppData/Local/Temp/factory-agy-scratch-JQTBT0/work/.claude/skills/merge-unit/SKILL.md#L112-L113) — unclear — medium**
   - **Issue:** Contradicts [merge-unit/SKILL.md:152-153](file:///C:/Users/Mike/AppData/Local/Temp/factory-agy-scratch-JQTBT0/work/.claude/skills/merge-unit/SKILL.md#L152-L153). Line 112 tells a session that finds `run-driver` already on the PR with differing trees to "remove it, bring the branch up to date the same way, release the hold, reserve again (below)", whereas line 152 says: "Where the hold names this same pull request and this session did not take it, another session may be merging it: stop and say so." Following line 112 lets a session release another session's hold for the same PR. In addition, the sequence in line 112 puts "release the hold" *after* bringing the branch up to date (which waits ~13 minutes for free jobs), holding the lock unnecessarily during the free-job wait.
   - **Resolution:** State at line 112 to check whether *this session* took the hold (stopping if another session holds it), remove the label and release the hold *before* pushing and waiting for free jobs, and then `reserve` again.

6. **[packages/vault/src/local/vault.ts:2205-2215](file:///packages/vault/src/local/vault.ts#L2205-L2215) — a tradeoff I would have made differently — low**
   - **Issue:** `nightlyReviewImageProblem` only rejects `harnessImage: null` when `review.usage !== null || review.egress !== null`. A `NightlyReview` with `harnessImage: null`, `usage: null`, `egress: null`, and a non-null `claim` or non-empty `findings` is accepted (and indeed [findings-http.ts:40](file:///packages/conformance/src/registry/findings-http.ts#L40), [findings-resolution.ts:197](file:///packages/conformance/src/registry/findings-resolution.ts#L197), and [findings.ts:107](file:///packages/conformance/src/registry/findings.ts#L107) construct exactly that). A `claim` or `findings` can only come from a model call, so if a future caller drops `usage`, `egress`, and `harnessImage` together, the Vault will store call output with `harnessImage: null`.
   - **Language-specific edge case (low):** `Object.hasOwn(review, 'harnessImage')` returns `true` for a non-enumerable own property, passing `nightlyReviewImageProblem`, after which `JSON.stringify` omits it so `readNightly()` reads it back as `'not-recorded'`. Also, `harnessImageProblem` does not reject extra properties on `{ id: ... }` (unlike `names()` in `R137.ts`).
   - **Resolution:** Decide whether `claim !== null || findings.length > 0` should also forbid `harnessImage: null` (updating those three test fixtures to use `'no-sandbox'` or a content ID if so). For the JS edge case, check `Object.prototype.propertyIsEnumerable.call(review, 'harnessImage')` or validate the post-serialization JSON.

7. **[CLAUDE.md:61](file:///CLAUDE.md#L61) — unclear — low**
   - **Issue:** Working rule 8's bold lead expands the rule to "every change to what is published or to who may publish it", but the catch-all clause narrows it to "and never does **the same** by any other command, tool, setting or workflow" — where "the same" refers back to the enumerated acts (`v*` tag, `npm` deployment approval, `npm publish/unpublish/dist-tag/deprecate/access/owner`, GitHub releases). Actions that change *who may publish* outside that list (e.g. editing GitHub `npm` environment protection rules/reviewers, OIDC trusted-publisher settings, `npm token`/`npm org`/`npm team`) are less unambiguously prohibited than the heading intends.
   - **Resolution:** Replace "never does the same by any other command, tool, setting or workflow" with "never makes any other change to published packages, releases, or publishing permissions by any command, tool, setting, or workflow".

---

### Mechanisms Assessed as Sound

- **`seatOnce` ([packages/api/src/nightly-review.ts:352-422](file:///packages/api/src/nightly-review.ts#L352-L422)):** Computes `image` strictly from `seatOptions.image`, refuses non-content-ID values (other than `'none'`) before `sandbox.provision`, never reads `harnessImage` from `TaskResult`, and attaches `harnessImage: image` on all five post-provision return paths (including teardown failure, where `usage` and `egress` are `null`).
- **`nightlyAsRead` ([packages/vault/src/local/vault.ts:2222-2227](file:///packages/vault/src/local/vault.ts#L2222-L2227), [packages/vault/src/stub/vault.ts:456](file:///packages/vault/src/stub/vault.ts#L456)):** Uses `Object.hasOwn(review, 'harnessImage')` to default legacy pre-R137 reviews to `'not-recorded'` on read without mutating stored bytes or content hashes.
- **Hard-link acquisition and fail-closed parsing in `scripts/paid-run.ts` ([scripts/paid-run.ts:65-108](file:///scripts/paid-run.ts#L65-L108)):** For distinct PRs calling `reserve --kind label` or `hold`, write-then-`linkSync` prevents two sessions from simultaneously acquiring the hold, and unreadable holds or malformed ledger lines fail closed with exit 1 (and clean up the hold on failure). A crashed holder fails closed (blocks until the maintainer inspects and releases), which is appropriate because a GitHub paid run can outlive a crashed local session.
- **Claiming and merge-hold workflow in `start-unit`, `ship-unit`, and `open-prs`:** Issue-comment claims are explicitly treated as untrusted data, lower-numbered draft PR tie-breaking is consistent across `start-unit` and `ship-unit`, and `open-prs` takes and releases the hold around each merge.

---

### Assessment of the Framing

For the R137 runtime change, the adversarial framing ("capable, motivated party controlling `TaskResult`, call failure/hang, and the tree") is mostly **not** where the real risk lives: because `seatOnce` never reads `harnessImage` from `TaskResult` or the tree, that adversary has no realistic path to forge `harnessImage` (and a hang either times out into `!called.ok` with `harnessImage` recorded, or kills the job before any record is written). The sharper questions for this code are:
1. **Regression resistance:** Whether `R137.ts` would actually catch a future refactor that reads `harnessImage` from `TaskResult` or drops it on `result-unreadable` / regrade-refusal paths (finding 2) — currently it would not.
2. **Sandbox-boundary trust:** `seatOnce` records the image string *requested* (`seatOptions.image`), and maps `'none'` to `'no-sandbox'`. Whether the sandbox provider actually executes the exact digest requested (and runs no image for `'none'`) is an unverified boundary assumption outside this unit's diff.
3. **Concurrency in `scripts/paid-run.ts`:** Here the adversarial/race framing is directly on target, and it exposes real TOCTOU races in `rerun` and `release` (findings 1 and 4) that the single-path concurrency test in `paid-run.test.ts` does not cover.
