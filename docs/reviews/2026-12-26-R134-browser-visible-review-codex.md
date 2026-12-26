# External review of R134, codex, 2026-12-26

The OpenAI family's review of R134, what a browser observation's `visible` promises: the redefined `visible`, the new `hidden`, the in-browser reading, the reader, the comparison, and the registry entry `I5.browser-visible-and-hidden-fail-closed`. Its triage, with Gemini's, is in `2026-12-26-R134-browser-visible-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run (Codex CLI 0.155.1) under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (text read before the scroll) was raised by gemini as gemini-6; codex-2 (no assertion of the no-answer path) as gemini-7.3; codex-3 (no fixture forging the reading in the page's world) as gemini-7.2; codex-4 (no exclusive hold on paid runs and the spend ledger) as gemini's process item 2. codex-5 and codex-6 were raised by codex alone.
- **Date:** 2026-12-26
- **Bundle:** `2026-12-26-R134-browser-visible-review-bundle.txt`, SHA-256 `ddfd2881774cf1d59ba7b0fb724d527bdf9a6d8a5f2622940cd7d6c2af88dac0` (the manifest's `bundleSha256`), base `0ce28755` (`reviewed/R11`), head `71edbf19` (the unit branch after the full local check was recorded). It held every changed file but `docs/decisions/`, `docs/reviews/`, `docs/plan/`, the lockfile and changelogs: R134's code, tests and changeset, and the merged session-coordination tooling change (D-TOOLING-43) in `.claude/skills/`, `CLAUDE.md` and `CONTRIBUTING.md`. Prompt: `2026-12-26-R134-browser-visible-review-prompt.txt`.
- **Prior context and lookups:** the reviewer says it had none and made none, and that local filesystem access was refused; a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3 (as a missing assertion), 5 (codex-5), 6 and 7 answered; items 2 and 4 answered as "none found".
- **Citations:** line numbers are positions on the new side of the bundle's diffs, not repository lines; each was located by construct before it was checked.

---

BASE: 0ce28755
HEAD: 71edbf19
packages/sandbox/test/browse.test.ts
37bb03d5b2017a5e3b53399af964641c

I had no prior project context and performed no external lookups. I reviewed the inline bundle. Local filesystem access was rejected; I did not execute browser tests.

1. **packages/sandbox/src/local/browse-source.ts:353 — factually wrong — high — The report can combine content that was never visible with visibility of replacement content.**

   `DESCRIBE` reads text/value before `sight` scrolls and awaits an observer. The report retains that earlier content.

   Construction: put a labelled input below the viewport with value `Expected`. Its page-owned scroll handler synchronously changes its value to `Wrong`. The driver reads `Expected`, scrolls, then obtains an unobscured, fully intersecting box showing `Wrong`. The resulting observation reports `visible: true, value: "Expected"` and passes. The label remains unchanged, so target selection still works. The same construction applies to text selected by a stable role/name.

   Resolve by obtaining content and visibility as a coherent observation, detecting and refusing intervening changes. Add a scroll-triggered substitution fixture. Simply rereading content after the asynchronous observer introduces another ordering window.

   **Confidence:** high in the sequencing defect; verify event ordering with this fixture in the pinned browser.

2. **packages/conformance/src/registry/browser.ts:443 — factually wrong — medium — The entry does not assert refusal when the observer cannot answer.**

   All fixtures exercise ordinary observer delivery. Change the `read === null` fallback at `browse-source.ts:343` to `{ visible: false, hidden: true }`: these fixtures still pass whenever their callbacks arrive normally, but a timed-out or unavailable observation now satisfies `visible: false`.

   This is precisely a deletion of the fail-closed capability that the entry’s name claims to protect.

   Resolve with controlled tests for observer construction failure and absent delivery, checking both reported facts and both comparison directions. Include implied text and value expectations. Drive these failures from trusted test instrumentation, since page-world overrides should be ineffective.

3. **packages/conformance/src/registry/browser.ts:55 — factually wrong — medium — The fixtures do not protect the new reading against movement into the page’s main world.**

   The sight fixtures contain no scripts replacing `IntersectionObserver`, `checkVisibility`, timers, or scrolling. A refactor that executes the visibility-reading functions in the main world can leave every fixture passing. The existing `/forged` page attacks text getters, not these new capabilities.

   After that regression, a page can replace `IntersectionObserver` with one that returns a positive-area rectangle, ratio `1`, and `isVisible: true` for a covered element—or ratio `0` for a plainly visible one.

   Resolve with fixtures that install those replacements, demonstrate that the replacements affect page-world reads, and verify that driver observations remain truthful. **The current isolated-world implementation is a sound defense; the assertion does not protect its continued use for sight.**

4. **CLAUDE.md:65 — factually wrong — medium — The process promises serialization without acquiring exclusive ownership.**

   For the process change considered separately: two merge sessions can both inspect the open paid runs, both find none, and both start one. Sharing the ledger’s pathname does not make its read-total/write-reservation sequence atomic; near the spending limit, both sessions can independently authorize the remaining allowance.

   The amendment/tooling merge path in `open-prs` also permits a merge without explicitly checking another PR’s paid run, despite the global prohibition.

   Resolve with a shared atomic reservation covering paid-run authorization and merges, used by every relevant path, with explicit ownership and recovery rules. The process-review question is: **what operation grants exclusive ownership, rather than merely observing that nobody currently appears to hold it?**

5. **packages/adapters/src/browser.ts:241 — unclear — medium — Explicit `visible: false` overrides the stated implication of text/value.**

   The supplied framing says expected text or value implies `visible: true`. The implementation applies that implication only when `expected.visible === undefined`. Thus `{ visible: false, value: "Expected" }` passes for a hidden input containing that value. The updated tests deliberately preserve this exception.

   This is a contract discrepancy, not evidence that page code can change the locked expectation.

   Resolve by deciding which contract applies. If the implication is unconditional, reject contradictory expectations or require visibility for all text/value comparisons. If inspecting hidden content is intentional, qualify the framing explicitly.

6. **packages/conformance/src/registry/browser.ts:454 — a tradeoff I would have made differently — low — Diagnostic wording is coupled to conformance.**

   The checks here and at line 462 require lowercase substrings `visible` and `hidden`. A harmless change to diagnostics naming the tests `VISIBLE` and `HIDDEN` would fail the entry despite identical observations, verdicts, and equally clear explanations.

   Resolve with structured mismatch reasons identifying the test; test human-readable wording separately. This removes pressure to weaken behavioral assertions when only presentation changes.

The adversarial framing is appropriate: isolated JavaScript globals protect the measuring code, but the page still controls the live DOM between measurements. The first finding exploits that distinction without replacing any driver primitive.

Several mechanisms are sound within the shown boundary: isolated-world object resolution prevents ordinary main-world prototype replacement from forging these reads; observation exceptions produce failed steps and `not-reached`; the reader rejects contradictory visibility facts; and the comparison correctly makes “neither” fail both visibility expectations. The registry compares actual results against independently declared fixture outcomes—it is not tautological.

I found no demonstrated page-controlled TypeScript cast, declaration-merging, or generic-erasure escape. Nor did I find a shown exception or skipped-test path that currently converts failure into a pass. The timeout finding concerns a missing executable assertion against a concrete regression, not a claim that the present timeout fallback passes.