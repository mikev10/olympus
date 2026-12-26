# Triage of R134's external reviews, 2026-12-26

Two reviews, both `counted`, on bundle `2026-12-26-R134-browser-visible-review-bundle.txt`
(SHA-256 `ddfd2881…dac0`, `reviewed/R11`..`71edbf19`): codex (gpt-6-astra, 49,663
input tokens against a floor of 26,963) and gemini (gemini-4-neon-medium through
the subscription, 39,987 against 26,963). No rerun. Each reply's SHA-256 matched
its manifest's `replySha256` before its header was prepended.

**Counts.** Codex: 6 findings; 3 hold (codex-4 of them belongs to tooling), 1
holds in part, 2 rejected (codex-5 does not hold as a defect; codex-6 is a
tradeoff). Gemini: 13 findings once its sub-items and gemini-6's two halves are counted, plus 4 process
items and a framing note; 8 hold, 4 hold in part, 1 rejected (gemini-8.1); of
the process items 3 hold and 1 holds in part, all belonging to tooling. Four
were raised by both families. None was taken
on a reviewer's word: the browser findings were each reproduced or refuted in
the pinned image (Chrome 158.0.8127.88), and the code and process findings were
checked by a fresh-context verifier against the files, then by reading.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-6 (first half) | text and value read before the scroll, sight after it: a scroll handler can swap the text | both | holds | fixed |
| gemini-1 | `display: contents` reads `hidden` while its text is shown | gemini | holds | fixed |
| gemini-4 | a `visibility: hidden` parent with shown children reads `hidden` | gemini | holds | fixed |
| gemini-2 | content skipped by `content-visibility: auto` reads `hidden` before it is scrolled to | gemini | holds in part | fixed; limit recorded |
| gemini-5 | content cut by the element's own box, or a 1px box, reads `visible` | gemini | holds in part | fixed for own overflow; limit recorded |
| gemini-3 | an element's own child or pseudo-element drawn over it reads `visible` | gemini | holds | limit, stated in the contract |
| codex-2 / gemini-7.3 | no assertion that an answer the browser did not give is neither | both | holds in part | fixed for the decision; limit recorded |
| codex-3 / gemini-7.2 | no fixture forges the reading in the page's own world | both | holds | fixed |
| gemini-7.1 | no fixture near a ratio of 0 or 1 | gemini | holds | fixed |
| gemini-8.2 | the entry runs the browser three times on identical steps | gemini | holds | fixed |
| gemini-9 | the comparison trusts that visible and hidden are never both | gemini | holds in part | fixed |
| gemini-6 (second half) | a page that scrolls itself away when the browser scrolls to it reads `hidden` | gemini | holds | limit recorded |
| gemini-8.1 | the fixtures pin the stated limits as required answers | gemini | does not hold as a defect | rejected |
| codex-5 | an explicit `visible: false` with a value passes on a hidden field | codex | does not hold as a defect | rejected |
| codex-6 | the entry reads the words "visible" and "hidden" in a mismatch | codex | tradeoff | rejected |
| codex-4 / gemini process 2 | no exclusive hold on a paid run or the spend ledger | both | holds | tooling, for the maintainer |
| gemini process 1 | a claim made by an issue comment is not seen by `start-unit` | gemini | holds in part | tooling, for the maintainer |
| gemini process 3 | `ship-unit`'s fallbacks open a branch or pull request without re-checking claims | gemini | holds | tooling, for the maintainer |
| gemini process 4 | `open-prs` reads only `unit/*` and `amend/*` drafts as claims, and its merge path does not check paid runs | gemini | holds | tooling, for the maintainer |

## The fixes

All in the in-browser reading (`packages/sandbox/src/local/browse-source.ts`),
a new decision function (`packages/sandbox/src/local/browse-sight.ts`,
`decideSight`, exported and carried into the browser program as its own
source), the comparison (`packages/adapters/src/browser.ts`), and the entry
(`packages/conformance/src/registry/browser.ts`). Each new fixture was run
against the reading as it stood before the fixes: it failed, naming
`no-box-of-its-own: hidden`, `hidden-parent-shown-children: hidden`,
`own-box-cuts-content: visible` and `skipped-until-scrolled-to: hidden`. With
`decideSight` changed to read no answer as hidden, the entry failed with "no
answer was read as hidden, not neither". With the fixes it passes, 41 rows in
26 seconds.

### codex-1 / gemini-6 (first half): text read where the element is seen

Reproduced as described: the old `observe` read text and value, then
scrolled, then read sight. Now `observe` scrolls, waits two frames
(`FRAMES`), reads text and value, then reads sight, and the sight reading
re-reads text and value inside the observer's answer: a change between the two
reads is neither (`same`). Fixture `swapped-when-scrolled-to`: a scroll
handler swaps the text, and the observation reports the swapped text, visible.
Rereading inside the answer, as codex-1 warned, leaves a window after the
answer; nothing read after it is reported.

### gemini-1, gemini-4: "not rendered" no longer covers what is shown

Reproduced: `checkVisibility()` is false for `display: contents` and for a
`visibility: hidden` parent whose children are `visibility: visible`, and both
read `hidden`. `hidden`'s first clause is now "nothing of it can be rendered":
not the element, not `display: contents`, and no element inside it passes
`checkVisibility` for display, visibility and opacity. Fixtures
`no-box-of-its-own` and `hidden-parent-shown-children`, both neither. The
fixture's text has no space between the spans, because a space in the hidden
parent is not rendered and the target would match nothing.

### gemini-2: content skipped off screen

Holds in part. Run in the pinned image, skipped content is in neither
`innerText` nor the accessibility tree, so a text or role target finds
nothing (matched 0), which the finding's construction assumed it would. A
label outside the skipped region does find its field, and that field read
`hidden` before the fix. Now "not rendered" ignores `content-visibility`
skipping, and the observation scrolls twice: the first scroll aims at the box
before its content is drawn, and in the pinned image left the field at the
viewport's edge (ratio 0.38). Fixture `skipped-until-scrolled-to`, visible.
**Limit:** a text or role target names nothing inside skipped content, so a
scenario expecting `matched: 0` holds there. That is how a target finds an
element, which this unit does not change (steps and targets are out of
scope); recorded in D-R134-09 for R76, which writes the guide's text on
scenario checks.

### gemini-5: content cut by its own box

Holds in part. Reproduced: `<p style="width:1px;height:1px;overflow:hidden">`
read `visible`. `visible` now also requires that an element that clips its
own overflow has no more content than its box (`scrollWidth`/`scrollHeight`
against `clientWidth`/`clientHeight`), form fields excepted, since a long
value in a short field is a normal field. Fixture `own-box-cuts-content`,
neither. **Limit:** a 1px field, and text drawn at no size (`font-size: 0`),
still read `visible`: what is drawn inside an unclipped box is pixels, which
the spec leaves out. Recorded in D-R134-09.

### gemini-3: the element's own descendants drawn over it

Reproduced: the observer's `isVisible` does not count the element's own
subtree, so a child or pseudo-element painted over its text reads `visible`.
A hit test would see a child but not a pseudo-element, and would read an
element with its own `pointer-events: none` as covered, which run 8's table
holds `visible`. The contract's comment now names it among the limits, beside
text in the background's colour, and fixture `own-child-over` holds it to
`visible` so the limit is stated in an executable form. Not fixed: only
pixels settle it, as the spec says of the rest.

### codex-2 / gemini-7.3: an answer the browser did not give

Holds in part. The decision that turns a reading into the two facts is now
`decideSight`, a function the entry calls: no reading, a reading cut short,
text changed once scrolled to, and a box that could not be scrolled to are
each asserted to be neither, and the mutation above shows the entry failing.
**Limit:** the in-page paths that produce no reading (the observer's timeout,
or its constructor throwing) are not driven by a fixture: the page cannot
reach the runner's world to cause them, so causing them would need a test
hook in the program, which is a second way into the observation. Recorded in
D-R134-09.

### codex-3 / gemini-7.2: a page that forges the reading in its own world

Fixture `forged-sight`: an element under an opaque layer, on a page that
replaces `IntersectionObserver`, `checkVisibility`, `getBoundingClientRect`,
`requestAnimationFrame` and `setTimeout` in its own world and writes its own
reading into its title. The entry checks the title says `page reads: visible`
(the replacements took) and that the observation is neither.

### gemini-7.1: no fixture near the boundaries

Fixtures `nearly-whole` (ratio 0.947 in the pinned image) and `nearly-none`
(0.02), both neither: a looser ratio test fails one of them.

### gemini-8.2: three browser runs

The entry runs the browser once, with the expectations the text and value
imply, then holds `visible: true` and `visible: false` to the same report
through the adapter's exported `compareBrowser`. Its declared clock stays
`timeoutMs: 300_000`.

### gemini-9: a report of both

The reader already refused it (`browse.ts`). The comparison now fails any
visibility expectation on an observation reported both, naming the field,
with a unit test.

## Limits recorded, not fixed

- gemini-6, second half: a page that scrolls itself away whenever the
  browser scrolls to the element reads `hidden`. The review's construction
  tells a person's scroll from the browser's by `isTrusted` input events, a
  page acting to deceive, which the review's threat model set aside; the
  observation now scrolls twice and still loses to a page that undoes each
  scroll. Recorded in D-R134-09.
- The three limits above (gemini-2's targets, gemini-5's unclipped content,
  the no-answer paths).

## Rejected

- **gemini-8.1.** The fixtures hold run 8's rows, the stated limits among
  them, to the meaning the maintainer confirmed (spec, "Done when"). A later
  unit that narrows a limit changes the fixture in the same change, which is
  what makes the change visible.
- **codex-5.** `{ visible: false, value: … }` holding on a hidden field is the
  documented rule from before this unit (`browser.ts`, "Unless `visible` is
  named, `text` and `value` are held against a visible element only"),
  confirmed by the verifier. The prompt's sentence that text "implies"
  `visible: true` was imprecise; the code and its comment are not.
- **codex-6.** The spec requires the mismatch to name the test not passed,
  and `ExpectationMismatch` carries only strings, so the entry reads the
  string. A change of the words is a change the entry should see.

## The process findings, for the maintainer

codex-4 and gemini's process items are about the session-coordination change
(D-TOOLING-43), merged to `v2` before this unit and in the bundle because the
range starts at `reviewed/R11`. The verifier confirmed: `merge-unit` decides
"one paid run at a time" from the newest run on a labelled branch, with no
wait for a run to queue and no lock on the run-driver ledger; `ship-unit`'s
fallbacks open a branch or pull request without re-checking claims;
`open-prs` treats only `unit/*` and `amend/*` drafts as claims and its merge
path does not check for a paid run in progress; and a claim made only by an
issue comment (the rule CONTRIBUTING.md gives for small fixes) is not seen by
`start-unit`. None is this unit's code. They are a tooling change, which a
session makes through a `tooling/<slug>` pull request. Recommended: one
tooling pull request that adds an atomic reservation to the ledger and a
re-check of claims at `ship-unit`'s fallbacks, and makes `open-prs` check for
a paid run before it merges.

## Checks after the fixes

One preflight covered the four fix commits together, since they were written
as one change to the reading and each later one builds on the first:
`node scripts/local-check.ts preflight I5.browser-visible-and-hidden-fail-closed`
passed, 400 of 540 entries run, on the tree that became 84ea1eca to 4107c2fb.
v2 then gained R46b (b73f58bd) and was merged in cleanly (e9521046). The full
check, `node scripts/local-check.ts full`, run once on that merge, reports
nothing failed: every package's tests pass, and the conformance suite fails only
the 29 entries that need CI's paid suites and the 3 aggregates that fail for
them alone, which the run names as not run here. The api `cost-bound` timeout
recorded in D-R134-08 did not recur.
