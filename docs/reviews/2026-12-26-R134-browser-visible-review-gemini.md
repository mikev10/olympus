# External review of R134, gemini, 2026-12-26

The Google family's review of R134, what a browser observation's `visible` promises: the redefined `visible`, the new `hidden`, the in-browser reading, the reader, the comparison, and the registry entry `I5.browser-visible-and-hidden-fail-closed`. Its triage, with Codex's, is in `2026-12-26-R134-browser-visible-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` (the `--model` the runner passed; the manifest's `modelRequested` is absent) as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`; `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked by the runner against the model asked for, and not a name Google's API service reported. Nothing was billed.
- **Cross-family agreement:** gemini-6 (text read before the scroll, first half) was raised by codex as codex-1; gemini-7.3 as codex-2; gemini-7.2 as codex-3; process item 2 (paid-run and ledger race) as codex-4. gemini-1 to gemini-5, gemini-6's second half, gemini-7.1, gemini-8, gemini-9 and process items 1, 3 and 4 were raised by gemini alone.
- **Date:** 2026-12-26
- **Bundle:** `2026-12-26-R134-browser-visible-review-bundle.txt`, SHA-256 `ddfd2881774cf1d59ba7b0fb724d527bdf9a6d8a5f2622940cd7d6c2af88dac0` (the manifest's `bundleSha256`), base `0ce28755` (`reviewed/R11`), head `71edbf19` (the unit branch after the full local check was recorded). It held every changed file but `docs/decisions/`, `docs/reviews/`, `docs/plan/`, the lockfile and changelogs: R134's code, tests and changeset, and the merged session-coordination tooling change (D-TOOLING-43) in `.claude/skills/`, `CLAUDE.md` and `CONTRIBUTING.md`. Prompt: `2026-12-26-R134-browser-visible-review-prompt.txt`.
- **Prior context and lookups:** the reviewer says none and none; a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 2 (gemini-7), 3, 4 (gemini-9), 5, 6 and 7 answered. Its four echo values were given without labels, on four lines, as asked.
- **Citations:** line numbers are positions on the new side of the bundle's diffs, not repository lines; each was located by construct before it was checked.

---

0ce28755
71edbf19
packages/sandbox/test/browse.test.ts
37bb03d5b2017a5e3b53399af964641c

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

#### 1. `packages/sandbox/src/local/browse-source.ts:122,336` — factually wrong — high
**`display: contents` reports `hidden: true` for a completely visible element (fails open on `visible: false`).**
`DESCRIBE` sets `drawn: this.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })`, and `sight()` immediately returns `{ visible: false, hidden: true }` whenever `!described.drawn`. Per CSSOM View, `checkVisibility()` returns `false` for any element that does not generate a box, including `display: contents`, even though its text and children are rendered normally on screen.
- **Concrete bypass:** `<p style="display: contents">Error: payment failed</p>`. `FIND` matches `<p>` via `innerText`, `DESCRIBE` returns `drawn: false`, and `sight()` returns `{ visible: false, hidden: true }`. An expectation of `{ visible: false }` passes while a person sees the text in plain sight.
- **Resolution:** Check `getComputedStyle(this).display === 'contents'` (or distinguish "no box because `display: contents`" from `display: none`) and report `{ visible: false, hidden: false }` (`neither`), failing closed instead of asserting `hidden: true`.

#### 2. `packages/sandbox/src/local/browse-source.ts:122,336-338,353-354` — factually wrong — high
**`content-visibility: auto` below the fold is checked before scrolling and reports `hidden: true` (fails open on `visible: false`, false failure on `visible: true`).**
`observe()` calls `DESCRIBE` (which runs `checkVisibility({ contentVisibilityAuto: true })`) *before* `sight()` calls `DOM.scrollIntoViewIfNeeded`. An element below the fold with `content-visibility: auto` (on itself or an ancestor) is skipped by rendering while off-screen, so `checkVisibility({ contentVisibilityAuto: true })` returns `false`, causing `sight()` to return `{ visible: false, hidden: true }` without ever scrolling to it.
- **Concrete bypass:** `<div style="height:3000px"></div><div style="content-visibility:auto"><p>Secret</p></div>`. A person scrolling down sees `Secret`, but `{ visible: false }` passes; conversely, a legitimate page using `content-visibility: auto` fails `{ text: 'Secret' }` with `observed: hidden`.
- **Resolution:** Run `DOM.scrollIntoViewIfNeeded` before `checkVisibility({ contentVisibilityAuto: true })` (or check `checkVisibility({ opacityProperty: true, visibilityProperty: true })` first, scroll if rendered, and re-check with `contentVisibilityAuto: true` after scrolling).

#### 3. `packages/sandbox/src/local/browse-source.ts:140-146,345` — factually wrong — high
**Opaque child or `::after`/`::before` pseudo-element covering the target reports `visible: true` (fails open on `visible: true` and `text`/`value`).**
IntersectionObserver v2 (`trackVisibility: true`) defines occlusion strictly as content *outside* the target's own subtree; descendants and pseudo-elements of the target never set `entry.isVisible = false`.
- **Concrete bypass:**
  ```html
  <p style="position:relative">Hello, Ada<span style="position:absolute;inset:0;background:white"></span></p>
  ```
  (or `p::after { content:""; position:absolute; inset:0; background:white }` with `<p style="position:relative">Hello, Ada</p>`). `FIND` matches `<p>` (the empty child/pseudo-element does not match `innerText`), `checkVisibility` is `true`, `ratio === 1`, and `entry.isVisible === true`. Both `{ visible: true }` and `{ text: 'Hello, Ada' }` pass while a person sees a solid white rectangle.
- **Resolution:** Either document this alongside the pixel-only limits (since IntersectionObserver v2 cannot detect intra-subtree occlusion) or inspect descendant/pseudo-element hit-testing / painting (e.g., checking whether child elements or `::before`/`::after` cover the target's rect, or falling back to `neither` when a positioned descendant/pseudo-element overlaps the target's text).

#### 4. `packages/sandbox/src/local/browse-source.ts:122,336` — factually wrong — high
**`visibility: hidden` container with `visibility: visible` children reports `hidden: true` (fails open on `visible: false`).**
`checkVisibility({ visibilityProperty: true })` checks the element's own computed `visibility`, returning `false` even when descendants override it with `visibility: visible` and paint inside the element's own box.
- **Concrete bypass:**
  ```html
  <div style="visibility:hidden">
    <span style="visibility:visible">Hello</span>
    <span style="visibility:visible">World</span>
  </div>
  ```
  `div.innerText` is `"Hello World"` while neither `<span>` matches it, so `FIND('text', 'Hello World')` returns `[div]`. `div.checkVisibility({ visibilityProperty: true })` returns `false`, so `sight()` returns `{ visible: false, hidden: true }`. `{ visible: false }` passes while `"Hello World"` is visibly rendered inside `div`'s box.
- **Resolution:** When `checkVisibility({ visibilityProperty: true })` is `false` due to `visibility: hidden` (rather than `display: none` or `opacity: 0`), check whether any descendant has `visibility: visible` (or `el.innerText.trim() !== ''` while `getComputedStyle(el).visibility === 'hidden'`); if so, return `neither` rather than `hidden: true`.

#### 5. `packages/sandbox/src/local/browse-source.ts:144-145,345` — factually wrong — high
**Self-clipped content (`overflow: hidden` on the element itself) or a `1px×1px` / sub-pixel box reports `visible: true` (fails open on `visible: true` and `text`/`value`).**
`IntersectionObserver` measures clipping by *ancestors* and the viewport, not whether the element's own `overflow: hidden` clips its own text/value, and `box.width > 0 && box.height > 0` accepts sub-pixel (`0.1px×0.1px`) or `1px×1px` boxes.
- **Concrete bypass:** `<p style="width:1px;height:1px;overflow:hidden">Hello, Ada</p>` (or `<p style="font-size:0;width:1px;height:1px">Hello, Ada</p>`, or `<p style="width:100px;height:20px;overflow:hidden"><span style="display:block;height:50px"></span>Hello, Ada</p>`, or `<input value="Hello, Ada" style="width:1px;height:1px">`). `checkVisibility` is `true`, `area` is `true`, `ratio === 1`, and `isVisible === true`. `{ text: 'Hello, Ada' }` / `{ value: 'Hello, Ada' }` and `{ visible: true }` pass while no readable text is shown. Note that `SIGHT_ROWS` catches ancestor clipping (`mostly-clipped`) and `clip: rect(0,0,0,0)` (`clip-rect`), but misses self-clipping.
- **Resolution:** If `overflow` clips (`hidden`/`clip`) and `scrollWidth > clientWidth` or `scrollHeight > clientHeight` (or `fontSize === 0` for a text expectation), report `neither` instead of `visible: true`, and either require a minimum non-subpixel box or document self-overflow/font-size as part of the stated limit.

#### 6. `packages/sandbox/src/local/browse-source.ts:338-355` — factually wrong — medium
**TOCTOU split between `DESCRIBE` and `SIGHT`, plus scroll-event reactivity.**
`observe()` reads `text` and `value` in `DESCRIBE`, then calls `DOM.scrollIntoViewIfNeeded` (which fires a `scroll` event in the page's main world), then waits at least `100ms` (`delay: 100`) for `IntersectionObserver` in `SIGHT`.
- **Concrete bypass:**
  1. Place the element below the fold with fixed dimensions (`width: 100px; height: 20px`) and text `"Hello, Ada"`. In a `scroll` listener, set `el.textContent = ''`. `DESCRIBE` already captured `text: "Hello, Ada"`, while `SIGHT` sees the now-empty box as `visible: true`.
  2. Conversely, for `visible: false`: in a `scroll` listener, if no recent `isTrusted` `wheel`/`keydown`/`pointerdown` event occurred, immediately call `window.scrollTo(0, 0)`. `SIGHT` sees `ratio === 0` (`hidden: true`), while a real user scrolling sees the element.
- **Resolution:** Re-read `text`, `value`, and `drawn` *inside* the `IntersectionObserver` callback in `SIGHT` (atomic with the visibility reading) and verify they match `DESCRIBE` (failing closed to `neither` if they changed). The programmatic-scroll detection is harder to eliminate completely without real input scrolling, so document or accept it if out of scope.

#### 7. `packages/conformance/src/registry/browser.ts:44-85,432-467` — unclear / incomplete coverage — medium
**`I5.browser-visible-and-hidden-fail-closed` leaves realistic regressions undetected:**
1. **No partial-clipping fixtures near the `0` or `1` boundaries:** Every `neither` fixture with clipping has `intersectionRatio` around `0.20` (`mostly-clipped` ≈ 20/95, `taller-than-the-viewport` ≈ 600/3000). Changing `read.ratio === 1` to `read.ratio >= 0.5` (or `>= 0.25`) or changing `read.ratio === 0` to `read.ratio < 0.1` leaves all 31 fixtures passing while breaking the "whole box / none of its box" promise.
2. **No isolated-world tampering test for `SIGHT`/`checkVisibility`:** Unlike `/forged` for `innerText`, none of the 31 fixtures override `window.IntersectionObserver`, `Element.prototype.checkVisibility`, or `setTimeout` in the main world. Accidentally moving `SIGHT` out of the isolated world would leave the entry passing.
3. **No fail-closed timeout/error test:** `SIGHT` returning `null` (timeout or `IntersectionObserver` error) is never exercised by the registry entry; changing `read === null` to fail open would still pass.
- **Resolution:** Add a nearly-visible clipped fixture (e.g. `height: 95px` in a `90px` `overflow: hidden` parent, ratio ≈ 0.95) and a nearly-hidden clipped fixture (e.g. `height: 100px` in a `2px` `overflow: hidden` parent, ratio ≈ 0.02), both expected `neither`; add a `/forged`-style fixture that stubs `IntersectionObserver` and `checkVisibility` in the main world; and add a unit/conformance test for `SIGHT` timing out / throwing.

#### 8. `packages/conformance/src/registry/browser.ts:55-56,63,434-465` and `packages/sandbox/src/local/browse-source.ts:38` — a tradeoff I would have made differently — medium
**`I5.browser-visible-and-hidden-fail-closed` is both brittle to harmless improvements and expensive enough to invite weakening.**
1. **Pins known limitations as required outputs:** `indented-out` and `background-colour` are asserted to report `visible`, and `own-box-off-child-on` is asserted to report `hidden`. Any future improvement that makes the check stricter (e.g., pixel or text-bounds checks that reject white-on-white text) will *fail* this conformance entry.
2. **Triples browser runtime unnecessarily:** The entry runs all 31 pages through the browser **three separate times** (93 navigations + 93 `settle()` + 93 `IntersectionObserver(delay: 100)` calls, ~55s on a quiet host, requiring `timeoutMs: 300_000`), even though `compareBrowser` is pure and the observations are identical across `implied`, `shown`, and `gone`. Combined with the hardcoded `SIGHT_MS = 2000` (`browse-source.ts:38`), a busy CI runner or small increase in `QUIET_MS` can cause flaky `neither` results or sandbox/test timeouts, creating pressure to weaken the entry.
- **Resolution:** Run the 31-page browser scenario **once** to collect the `BrowseResult` (or run one `implied` scenario via `judged()` and apply `compareBrowser` directly to its `BrowseResult` for `visible: true` and `visible: false`), cutting runtime by ~3×. Move the "known limit" rows (`indented-out`, `background-colour`, `own-box-off-child-on`) out of the fail-closed assertion or assert only that they do not crash/claim `both`, rather than forbidding future fixes.

#### 9. `packages/sandbox/src/types.ts:381-391` and `packages/adapters/src/browser.ts:211-240` — a tradeoff I would have made differently — low
**TypeScript type permits the impossible `{ visible: true, hidden: true }` state.**
`BrowseObservation` models sight as two independent booleans (`visible: boolean; hidden: boolean`). While `readObservation` (`packages/sandbox/src/local/browse.ts:158`) rejects `{ visible: true, hidden: true }` at the JSON boundary, `compareObservation` trusts that invariant without checking it: if ever called with `{ visible: true, hidden: true }`, it would pass *both* `visible: true` and `visible: false`.
- **Resolution:** Either represent sight as a discriminated union / 3-state type (`sight: 'visible' | 'hidden' | 'neither'`, or a union of `{ visible: true; hidden: false } | { visible: false; hidden: true } | { visible: false; hidden: false }`), or guard `observed.visible && observed.hidden` inside `compareObservation`.

---

### Process Change Review (`.claude/skills/*`, `CLAUDE.md`, `CONTRIBUTING.md`)

If the parallel-work / draft-PR claim change had been the unit under review, here are the concrete places where two parties can both believe they hold the same work, or a step can act before a claim exists:

1. **`.claude/skills/start-unit/SKILL.md:36-70` vs `CONTRIBUTING.md:17-19` — Split claim channels:**
   `CONTRIBUTING.md` tells human contributors to claim work by *commenting on the issue*, while `start-unit` only checks `gh pr list` and `origin/unit/<id>`. A contributor who commented on an issue and an agent running `start-unit` will both believe they hold the unit.
2. **`.claude/skills/merge-unit/SKILL.md:107-118` — Race between adding `run-driver` and GitHub Actions queueing the workflow run:**
   "One paid run at a time" checks `gh pr list --label run-driver`, then `gh run list --branch <that branch> --limit 1`, and states *"A label left on a pull request whose run has ended holds nothing up."* Between Session A running `gh pr edit --add-label run-driver` and GitHub Actions creating the new `queued` run (seconds later), Session B sees the *previous* completed run, concludes nothing is in progress, and starts a second paid run or merges into `v2` (invalidating Session A's run). Additionally, two sessions checking `run-driver-ledger.jsonl` concurrently have no lock, so both can pass the `$8` cap check and spend past it.
3. **`.claude/skills/ship-unit/SKILL.md:116-135` — Acting without a claim:**
   Steps 4 and 5 include fallbacks (*"Where the unit has no branch yet, create it"* / *"Where the unit has no pull request, open one"*) that do not re-check for another session's open draft PR or remote branch, allowing a session that bypassed `start-unit` to open a duplicate PR for an already-claimed unit.
4. **`.claude/skills/open-prs/SKILL.md:40-44` & `CLAUDE.md:59` — Unenforced claim scope and naming:**
   `open-prs` only treats a draft as a claim if its branch matches `unit/*` or `amend/*`, and `start-unit`'s tie-breaker (`gh pr list --limit 200`) relies on matching by unit id/branch without handling fork PRs with non-standard branch names or specifying how amendments claim work before starting (since `start-unit` only covers units).

---

### Mechanisms Assessed as Sound

- **`readObservation` (`packages/sandbox/src/local/browse.ts:144-164`):** Strictly validates every field's type, rejects missing `hidden`, rejects `visible && hidden`, and rejects `matched !== 1` when either `visible` or `hidden` is true. Fails closed on any malformed container output.
- **`compareObservation` (`packages/adapters/src/browser.ts:217-252`):** Cleanly separates `visible: true` (requires `observed.visible`), `visible: false` (requires `observed.hidden`), and implied visibility for `text`/`value` (requires `observed.visible` unless `visible` is explicitly set). Any `neither` observation fails both `visible: true` and `visible: false`.
- **Isolated world execution (`packages/sandbox/src/local/browse-source.ts:251-265`):** Running `FIND`, `DESCRIBE`, and `SIGHT` inside `Page.createIsolatedWorld` prevents the page's main-world scripts from monkey-patching `IntersectionObserver`, `checkVisibility`, `getBoundingClientRect`, `innerText`, or `setTimeout`.
- **Timeout and error handling in `SIGHT` / `sight()` (`packages/sandbox/src/local/browse-source.ts:134-153,337-347`):** Exceptions in `DOM.scrollIntoViewIfNeeded` or `IntersectionObserver`, as well as `SIGHT_MS` timeouts, all resolve to `{ visible: false, hidden: false }` (`neither`), failing closed.

---

### Assessment of the Framing

The adversarial framing is **partially mismatched** to the mechanism's stated scope. Because pixel-level rendering (`color: white; background: white`, `text-indent: -9999px`) is explicitly out of scope, a genuinely deceptive party who controls CSS already has a one-line bypass that this layer does not attempt to stop. Framing the review solely around a deceptive adversary risks treating this as a hard security boundary when it is actually a **layout/compositing-level guardrail** against the "easiest path" and accidental UI defects.

The better question to pair with the adversarial one is: **which standard, real-world CSS patterns (`display: contents`, `content-visibility: auto`, self-`overflow: hidden`, `::after` overlays, `visibility: hidden` + visible child) cause the box-level model to fail *open* (asserting `visible` or `hidden` instead of `neither`)**, and **does the conformance entry verify the boundary without locking in current blind spots or creating CI-timeout pressure to weaken it?** Under both framings, findings 1–8 above are real defects worth fixing.
