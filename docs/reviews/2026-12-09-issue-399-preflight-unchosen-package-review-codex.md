# External review of issue-399, codex, 2026-12-09

The nightly cross-family review of PR #418 (closes #399), which moves preflight's entry-choosing decision into the exported function `chooseEntries` and names in its note each changed package for which no entry was chosen. The triage of both reviews is `2026-12-09-issue-399-preflight-unchosen-package-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 was raised by gemini too (gemini-1), codex-2 by gemini in part (gemini-6, its second point), and codex-5 by gemini (gemini-5). codex-3 and codex-4 were raised by codex alone.
- **Date:** 2026-12-09
- **Bundle:** `2026-12-09-issue-399-preflight-unchosen-package-review-bundle.txt`, SHA-256 `d74799d34b18121a95e5e1ba385e695b7d028740df692a149cfd19fe42af5220` (the manifest's `bundleSha256`), base `993e979` (the merge base of PR #418 with `v2`; this work has no `reviewed/` tag of its own, since it is a tooling fix with no unit), head `aeab7d1` (the tip of `agent/issue-399` as the nightly issue agent opened it). It held `scripts/local-check.ts` and `scripts/test/local-check.test.ts`, each as a function-context diff; nothing under `docs/decisions/`, `docs/reviews/`, or `docs/plan/` changed in the range, so nothing was excluded. Prompt: `2026-12-09-issue-399-preflight-unchosen-package-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior project context and performed no external lookups. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 3 and 5 answered through the numbered findings; item 2 answered ("no tautological assertion"); item 4 answered (the `as string[]` casts judged harmless); item 6 answered in its closing paragraph; item 7 answered (it qualifies the framing: the check is selective by design, so the question is equivalence and accurate disclosure).
- **Citations:** Line numbers are positions on the new side of the bundle's diffs, not located repository lines; each was resolved against the named construct during triage.

---

BASE: 993e979  
HEAD: aeab7d1  
scripts/test/local-check.test.ts  
58383c20bd4249f3991b476383d3c6a2

I had no prior project context and performed no external lookups. I reviewed the inline bundle. Local file access was blocked, so I did not execute tests or verify the file’s SHA-256.

1. **scripts/local-check.ts:694–698 — unclear — medium — the wiring is correct by inspection, but the supplied tests do not protect it.**  
   Replacing `ok: decided.ok` with `ok: true` would let an unplaced conformance change proceed without named ids. Removing `affected.push(...decided.affected)` would retain a note claiming entries were chosen while running only explicitly named and always-run ids. Every supplied assertion would remain unchanged because none exercises this wiring.

   Resolve with a small integration test using injected or mocked inputs and an execution spy: a refused decision must stop execution, and an accepted decision’s affected ids must reach the runner. This does not require real git or a real registry. Confidence: high for the supplied tests; unseen tests could provide coverage.

2. **scripts/test/local-check.test.ts:408–410 — unclear — medium — the refusal test does not protect the conformance-only case.**  
   Its refusing input always includes `named: [VAULT]`. Changing the condition at `scripts/local-check.ts:449` to require `named.length > 0` would pass every supplied test while allowing an unplaced, conformance-only change with no named ids. Similarly, adding `&& !reached` would permit `--reached` to bypass refusal without failing these tests.

   Add refusal cases with `named: []` and with `reached: true`, both without ids. These protect the existing rule; they do not expand it to the explicitly excluded unrelated-id case.

3. **scripts/local-check.ts:458 — unclear — medium — “NONE CHOSEN” can describe a package whose reaching entry was actually selected through a changed conformance file.**  
   Using the supplied fixture, change API and `src/registry/helpers/deeper.ts`, with `reached: false`. The conformance file selects `I5.install` through the second term at line 454. That entry reaches API. Nevertheless, the per-package calculation considers only each entry’s own text and reports `NONE CHOSEN for API`.

   This is an understatement, not a bypass, but conflicts with reading `unchosen` as packages for which no selected entry reaches the change. Resolve by defining the intended attribution: if it means actual selected coverage, intersect selected held ids with each package’s reaching entries; if it means selection specifically through the package-selection rule, say that in the note. Add this overlapping-selection case. Confidence: medium because “for a package” is ambiguous.

4. **scripts/local-check.ts:398–400 — factually wrong — low — the zero-selection explanation can deny a reference that exists.**  
   With only API changed in the supplied fixture and without `--reached`, `I5.install` reaches API through its helper, but no direct entry is selected. The note says “no registry file names” API even though `registry/helpers/deeper.ts` does. The appended omitted-entry count limits the coverage misunderstanding, but does not make the explanation true.

   Say that no entry was selected by the default selection rule, rather than claiming no file names the package. This wording predates the change; the new decision tests still omit this helper-only, zero-selection branch.

5. **scripts/test/local-check.test.ts:383, 393–400, 410 — a tradeoff I would have made differently — low — whole-string assertions couple policy protection to incidental wording.**  
   A harmless wording correction, punctuation change, or reordering of equally visible disclosures fails these tests. That creates pressure to replace strict assertions with weak ones.

   Keep exact assertions for `ok` and selected ids. Assert the required disclosures independently: uncovered package names, omitted-entry count, unplaced paths, and the named-id exception. Retain exact formatting tests only where formatting itself is intentional.

The core extraction looks sound within the supplied evidence: refusal precedes selection; default and reached selection retain their former expressions; and explicitly named or always-run entries are excluded from the omitted count. Filtering to held ids prevents an unlocatable id from falsely establishing package coverage, and the added computed-id test would catch removal of that filter. The per-package union appears equivalent to the former flattened dependent closure, although the implementation of `dependents` is not supplied. The `?? [pkg]` fallback has no direct test.

I found no tautological assertion in the shown tests. The `as string[]` casts annotate fixture arrays; they do not bypass runtime checks. No new `any`, type predicate, augmentation, or declaration-merging escape appears. Missing-file and exception handling cannot be established from these excerpts; the shown final runner does explicitly refuse absent required results. No newly introduced Greek mythological identifier is evident; the existing `@olympus-ai/...` namespace remains.

The adversarial framing needs one qualification: this is deliberately a selective check, not a guarantee that every defect-catching entry runs. Changing API and omitting `--reached` intentionally leaves `I5.install` unrun, with a disclosure. That conflicts with an absolute “missing check means refusal” requirement, but is explicitly preserved behavior here. The appropriate review question is whether selection and refusal remain equivalent, omissions are accurately disclosed, and tests detect mutations that break those properties.