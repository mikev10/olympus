# External review of issue-385, codex, 2026-12-08

The cross-family review of PR #398 (closes #385), the change to the note preflight's entry-choosing step prints when it passes. The triage of both reviews is `2026-12-08-issue-385-preflight-choice-note-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-3 was raised by gemini too (gemini-4). codex-2 shares its mechanism with gemini-3, part (b) (the zero-chosen note misstates which entries run). codex-1 was raised by codex alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-issue-385-preflight-choice-note-review-bundle.txt`, SHA-256 `ae34d3dcb4dd01040ed21e70d4937cb74b5c111987ef149ce4cca3995418d97d` (the manifest's `bundleSha256`), base `628b793` (the merge base of PR #398 with `v2`; this work has no `reviewed/` tag of its own, since it is a tooling fix with no unit), head `b5ab532` (the tip of `agent/issue-385` as the nightly issue agent opened it). It held `scripts/local-check.ts` as a function-context diff and `scripts/test/local-check.test.ts` as a function-context diff; nothing under `docs/decisions/`, `docs/reviews/`, or `docs/plan/` changed in the range, so nothing was excluded. Prompt: `2026-12-08-issue-385-preflight-choice-note-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior project context and performed no lookups. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1 and 6 answered with findings and a list of sound mechanisms; item 2 answered within that list (the new assertions are judged not tautological); items 3, 4 and 5 answered together in one sentence ("no introduced fail-open error handling, type-system escape hatch, configuration bypass"); item 7 answered (it proposes distinguishing automatic selection, requested execution, and verified execution).
- **Citations:** Line numbers are positions on the new side of the bundle's diffs, not located repository lines; each was resolved against the named construct during triage.

---

BASE: 628b793  
HEAD: b5ab532  
scripts/test/local-check.test.ts  
9a4f5f6a48edbf5128b52044f01af544

I had no prior project context and performed no lookups. I reviewed the bundle supplied in the prompt; I did not run tests or independently verify the file hash.

**The change does not alter entry selection, execution, or the refusal condition in the shown code.** The issues below concern reporting, not a new way to pass unchecked.

1. **scripts/local-check.ts:388 — factually wrong — medium — explicitly requested entries can be reported as “NOT RUN HERE.”**  
   Construction: change a package reached indirectly by three entries, name all three IDs, and omit `--reached`. Those entries are absent from `affected`, so `left` remains three at line 639. Nevertheless, all three enter `wanted` at line 644 and are requested for execution. The note falsely reports that they were not run, encouraging contributors to disregard its warnings.

   This wording and counting problem already existed; the extraction preserves it. Resolve it by calculating remaining entries against the union of automatically chosen, explicitly named, and always-run IDs. Before execution, describe entries as scheduled or excluded rather than already run.

2. **scripts/local-check.ts:394 — factually wrong — medium — “no entry checked this change here” ignores relevant explicitly named entries.**  
   Construction: change a package mentioned only in an entry’s imported helper, name that entry, and omit `--reached`. Automatic direct selection can be empty while the named entry reaches the change and subsequently passes. The note still claims that no entry checked the change. The new test at **scripts/test/local-check.test.ts:307** fixes that wording as the expected result without supplying information about explicitly requested IDs.

   This is also inherited behavior. Resolve it by saying that **automatic selection chose no entries**, or by supplying the effective requested set and assessing its reach. `Choice` currently lacks enough information to distinguish these situations.

3. **scripts/test/local-check.test.ts:302 — factually wrong — low — new fixtures repeat a mythological name despite the stated naming invariant.**  
   Newly added strings use `@olympus-ai/...`, including the expected conformance name at line 313. Under the literal prohibition supplied for this review, these are violations. They follow an existing namespace rather than introducing a new naming scheme. Resolve the conflict by explicitly exempting the existing namespace or adopting compliant names.

The following mechanisms look sound within the supplied code:

- **Refusal is preserved:** lines 632–635 still refuse nonempty `unplaced` when no IDs were named, before building the passing note.
- **Unplaced files are preserved in the note:** line 389 formats every supplied element, and both return branches append it. Line 640 passes the actual `unplaced` array without filtering. I found no new branch that omits one.
- **Selection and execution are preserved:** `affected`, `left`, `wanted`, execution calls, and verdict handling are unchanged.
- **The new assertions are not tautological:** they call production functions and compare against independent expected values. However, they test formatting and small reachability examples, not the complete selection-to-execution connection. They would not catch the explicit-ID discrepancies above.

I found no introduced fail-open error handling, type-system escape hatch, configuration bypass, or concrete new overcoverage claim supported by this bundle. Unshown helper implementations prevent a broader fail-closed assessment.

The adversarial framing is useful for checking whether reporting hides excluded coverage. For this particular diff, the sharper question is whether the note distinguishes **automatic selection, requested execution, and verified execution**. Its principal demonstrated weakness is false underreporting that makes warnings less trustworthy.