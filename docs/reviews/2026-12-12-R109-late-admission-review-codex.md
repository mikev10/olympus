BASE: 80207e1
HEAD: eb08702
packages/conformance/src/registry/ratchet.ts
ca0deac55ad4a4efe2762df045a97312

I had no prior project context and performed no external lookups. This is a static review of the supplied bundle; I did not execute tests.

1. **packages/api/src/workspace.ts:470 — factually wrong — high — Discard can delete a replacement admission’s directory.**

   Admission A holds a base and pauses before its admission record. A person removes A’s directory; admission B starts under the same run id and creates its own base. When A subsequently fails, `discardRun` renames and removes whatever now occupies that path—B’s directory. B can already have completed admission. The custody boolean establishes that A once acquired a base, not that it owns the directory currently at that name.

   Rename retries enlarge this window. Likewise, `markLeft` at line 441 reads identities **after** cleanup fails: replacing A’s directory before those reads can cause it to record B’s genuine identities as a discard. Startup then deletes B even though its identity comparisons succeed.

   **Resolve:** Give custody an identity captured at acquisition, and coordinate admission, discard, and startup across processes with a per-run lock. Do not discover ownership from the path after failure. Test replacement while A remains active, including during rename retries and marker creation.

2. **packages/api/src/workspace.ts:525 — factually wrong — high — Startup’s identity check does not protect its subsequent rename.**

   Startup reads a valid marker and verifies the old directory and base. Before line 527 executes, a person removes that directory and another process creates a new admission under the same id. `renamedAside` moves the replacement into `.discarded`; the subsequent directory sweep deletes it.

   A particularly accessible window occurs when the first rename fails transiently: identity is checked once, but subsequent retries continue acting on the reusable pathname without checking ownership again.

   The existing replacement tests finish replacement **before** startup checks identity. They do not exercise this interleaving.

   **Resolve:** Serialize the ownership check and move against admissions in every process, using the same lifecycle coordination as discard. Rechecking immediately before rename alone still leaves a race. Add a deterministic test that replaces the directory between identity validation and rename.

3. **packages/conformance/src/registry/late-admission.ts:217 — factually wrong — medium — The Unix hold does not prevent renaming the run directory.**

   `chmod(dir, 0o500)` removes write permission on the directory itself. Renaming that directory depends on permissions on its parent directories, which remain writable here. Consequently, discard can successfully move it into `.discarded`, then fail to remove its contents.

   The release callback subsequently calls `chmod` on the original, now absent pathname and throws `ENOENT` from the test’s `finally`. Even without that exception, the assertion demands that `leftBehind.directory` equal the original run path, so it rejects this valid moved-aside failure.

   Running as root also makes the assertion fail explicitly. These are ordinary host configurations, not broken cleanup implementations.

   **Resolve:** Separate the rename-failure and removal-failure fixtures. Demonstrate the actual failed operation before relying on it; for Unix permission tests, use an appropriate parent-directory permission arrangement or an unprivileged helper. Restore permissions at the directory’s actual location.

4. **packages/api/src/http/server.ts:908 — factually wrong — medium — Omitting the logger silently discards startup cleanup failures.**

   With `options.log` absent, every `LeftBehind` returned by `removeDiscarded` is ignored, and the service proceeds to listen. A directory still held open therefore remains with no startup report, despite the claimed “never silent” behavior.

   **Resolve:** Provide a default reporting sink, require a logger, or expose unresolved cleanup through a mandatory startup result. Test startup with a persistent leftover and no supplied logger.

5. **packages/api/src/workspace.ts:531 — factually wrong — medium — Failure to remove a marker aborts cleanup instead of reporting a leftover.**

   The final `rm(markPath)` sits outside the catch and has no retry. On Windows, another process can hold that JSON file open in a way that permits reading but denies deletion. Startup can successfully move the recorded directory, then throw while removing its marker.

   That rejects `removeDiscarded`, bypasses the server’s per-leftover reporting, and prevents the later sweep from removing the moved directory or processing remaining copies.

   **Resolve:** Handle marker deletion through the bounded, reporting removal path; retain the failure in the returned results and continue processing independent leftovers. Add a marker-deletion fault test.

6. **packages/conformance/src/registry/late-admission.ts:110 — factually wrong — medium — The write-failure matrix does not establish coverage through all drafting writes.**

   `recordAdmission` is faulted only for a plain run. `recordRubric` is faulted on its first invocation because the proxy always throws for that method.

   A concrete mutation survives these tests: clear custody immediately after the first successful `recordRubric`. The rubric fault case throws before that clearing executes; the plain admission-record fault has no rubric. Nevertheless, a later rubric write or the admission-record write of a drafted run can then fail and leave its base behind. The package tests exercise workspace helpers and cannot detect this admission regression.

   **Resolve:** Fault each rubric invocation separately, and fault `recordAdmission` after successful intent and rubric recording. Assert that the expected preceding writes actually occurred.

7. **packages/conformance/src/registry/late-admission.ts:134 — factually wrong — medium — The expiry fixture has a two-second host-speed dependency.**

   The candidate is created with only two seconds remaining. A harmless scheduling pause or slow filesystem before admission’s initial candidate check can expire it early. Admission then never reaches the late `markCandidateExpired` write, so the assertion fails even when cleanup is correct.

   **Resolve:** Control the clock and advance it at the readiness boundary, or otherwise synchronize expiry with that boundary rather than allocating a small wall-clock preparation budget.

The central custody catch is sound for a stable, exclusively owned directory: it covers the shown pre-record writes, preserves the original thrown value when cleanup succeeds, and clears custody at the specified admission-record boundary. Moving a correctly owned directory to a unique aside path also isolates subsequent removal from normal run-id reuse. The identity checks correctly reject replacements that are already present when checked; their weakness is concurrency, not the compared fields.

I found no tautological check or demonstrated TypeScript escape hatch in the added mechanisms. The casts used after marker validation do not themselves bypass that validation, and arbitrary runtime code or malicious Vault implementations are outside the stated threat model. The new failure assertions check that the targeted write was reached and distinguish missing state from other read errors; they do not simply turn any exception into a pass.

The framing is appropriate, with one qualification: permanently held files make unconditional immediate deletion impossible. The enforceable property is accurate reporting and safe deferred cleanup. The missing protection here is ownership across overlapping admission lifetimes, especially when a run-id pathname is removed and reused.