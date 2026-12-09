# External review of R93, codex, 2026-12-09

The external review of R93 (static analysis reads each source file under a name its language rule parses) by the OpenAI family. The companion triage is `2026-12-09-R93-static-analysis-names-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (an `env` operand picks the wrong language) is gemini-1; codex-2 (an extension and a first line of different languages) is gemini-3; codex-3 and codex-4 (the weekly cap's race and the label left on after a failure) are parts of gemini-5; codex-5 (the Python fixture parses as JavaScript) is the first part of gemini-4; codex-6 (refusal wording) is the third part of gemini-4. Codex raised nothing alone.
- **Date:** 2026-12-09
- **Bundle:** `2026-12-09-R93-static-analysis-names-review-bundle.txt`, SHA-256 `60fcbcf6be9c7c9dca47cbb2d72f4074b37743083321d53c41bf011ac3b93a60` (the manifest's `bundleSha256`), base `993e979` (`reviewed/R42`), head `583842b` (the R93 branch after `v2` was merged in). It held every changed file outside `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml`: R93's code, tests, assertions, README and changeset, plus the two changes that rode in the range, the `merge-unit` skill's weekly cap (#420) and `scripts/local-check.ts`'s preflight note (#418). Prompt: `2026-12-09-R93-static-analysis-names-review-prompt.txt`.
- **Prior context and lookups:** it said it had no prior project context and made no external lookups, and that local command execution was blocked. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3 and 5 are answered in its numbered findings; item 4 (language escape hatches) and item 6 (sound mechanisms) in its closing paragraphs; item 7 (framing) in its last paragraph. It said it could not judge `scripts/local-check.ts`'s choosing step, because the bundle did not hold the functions it calls.
- **Citations:** line numbers are positions in the bundle's new-side diffs, treated as hints and located by construct in the triage.

---

BASE: reviewed/R42
HEAD: 583842b
scripts/test/local-check.test.ts
2d2de267d8dfdd6faeab8ec1725cd75f

I had no prior project context and performed no external lookups. This review uses the complete inline bundle. Local command execution was blocked, so findings below are source analysis, not reproduced scanner runs.

1. **packages/adapters/src/security.ts:399 — factually wrong — high — An `env` option operand can select the wrong language.**  
   Consider an extensionless executable beginning:
   ```text
   #!/usr/bin/env -S -u node python3
   eval(input())
   ```
   `env` unsets the variable `node` and executes Python. `sourceInterpreter` instead returns `node`, so the runtime appends `.js`. The body also parses as JavaScript. With pinned Python rules prohibiting `eval` and a JavaScript rule checking something else, the JavaScript pass can list the file as scanned without reporting the Python violation. `uncovered` checks membership, not the actual interpreter.

   Resolve this by distinguishing option operands from the command, or refusing ambiguous interpreter declarations. Conservative “this is source” detection cannot safely double as language selection. Confidence: high in the construction; verify the final report with the pinned image.

2. **packages/api/src/scan.ts:408 — factually wrong — high — A recognized extension prevents checking a conflicting executable shebang.**  
   An executable `task.js` containing:
   ```text
   #!/usr/bin/python3
   eval(input())
   ```
   runs as Python when invoked directly. Here its first line is deliberately not read, and `semgrepParsedAs` preserves `.js`. Under the same pinned-rule construction above, JavaScript coverage satisfies the gate while the Python rule never judges it. This is within scope: the file has both a recognized extension and a supported shebang.

   Read the interpreter declaration even for recognized extensions. Refuse conflicting languages or require coverage under each applicable language. Confidence: high; confirm the scanner report with the pinned image.

3. **.claude/skills/merge-unit/SKILL.md:116 — factually wrong — medium — The budget check and reservation are not atomic, and the ledger is checkout-specific rather than maintainer-wide.**  
   At $7.60, two sessions can both read the total, both decide another $0.40 fits, then append and start runs: $8.40. Writing before dispatch does not prevent this race. Separately cloned repositories also resolve `git-common-dir` to separate ledgers, each permitted to start empty.

   Resolve this with a maintainer-wide ledger location and an exclusive lock covering the sum, limit check, and reservation. Independent clones must share that reservation mechanism.

4. **.claude/skills/merge-unit/SKILL.md:131 — factually wrong — medium — Failure leaves the paid-run trigger enabled.**  
   The failure instructions stop the skill; label removal occurs only after every newest check is green. Consequently, after a failed paid run, a corrective push can trigger another paid run without the prescribed budget check or ledger reservation. The document itself establishes that pushes with this label can start paid runs.

   Remove the label on failure and interruption as well as success. For a strict cap, enforce reservation where every paid run starts, including push-triggered runs.

5. **packages/conformance/src/registry/scan-named.ts:21 — factually wrong — medium — The assertion cannot distinguish Python coverage from JavaScript coverage.**  
   A realistic regression changing Python shebang renaming from `.py` to `.js` leaves `bin/tool` containing `eval(input())`, valid in both languages. Both supplied language rules report `eval`, and path remapping still produces `bin/tool`. The assertion can therefore pass while the Python script is judged under the wrong language.

   Use separate language-only cases and language-distinguishing fixtures. Include deceptive `env` operands and extension/shebang conflicts. Removing *all* renaming should fail this assertion; that does not establish that each language assignment is correct.

6. **packages/conformance/src/registry/scan-named.ts:67 — unclear — low — The assertion depends on diagnostic wording beyond the protected property.**  
   Replacing a refusal’s “ran no rule of its own language over” wording with “missing language coverage,” while retaining the scanner identity, original path, and refusal, breaks this assertion. The collision case similarly requires “already holds.”

   Prefer structured refusal codes and path fields, testing wording separately if it is an intentional interface. This is a harmless mutation that would make the assertion fail.

The visible rename mechanics are otherwise sound within the stated trust boundary: destination names are checked before mutations, comparisons include case folding, forward and reverse rename failures return refusals, and successful results map both findings and scanned paths through the same map. Partial renames do not visibly produce a clean result; cleanup runs in `finally`. I found no concrete wrong-path bypass in that mapping.

The changes to `scan-coverage.ts` strengthen the assertions by requiring findings at original paths. The new tests are not wholly tautological. Nor do the visible casts, `unknown` values, or readonly types supply an attacker-controlled runtime escape under your trusted-component assumptions.

For `local-check.ts`, the new note correctly identifies packages with no attributed selection **within its supplied dependency model**. However, the bundle does not include the implementations of `workspacePackages`, `changedPackages`, `affectedIds`, or `withReach`. Their completeness cannot be established from their callers and tests alone. I therefore cannot substantiate—or exclude—a branch construction that silently escapes that model. Resolving that requires those implementations, particularly handling deleted packages, removed dependencies, and import resolution.

The adversarial framing is appropriate. The central distinction is that **being listed by some language pass does not establish coverage by the language that executes the file**. For local preflight, the corresponding question is whether dependency discovery is complete; for paid CI, it is whether every trigger consumes an atomic budget reservation.