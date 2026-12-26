# R134 — What a browser observation's `visible` promises

**Unit:** R134 (M3, maintainer; opens with a contract amendment)
**Depends on:** R3 Behavioral breadth (browser)
**Blocks:** R76 (the line runs behavioral scenarios), which is the first unit where a run relies on `visible`.

A browser observation says whether an element is `visible`, and today that
means "rendered, with an area". It is true for an element that is clipped
away, covered by another, or off screen, so a page can serve the expected
text where nobody can see it ([#252](https://github.com/mikev10/olympus/issues/252), D-R3-16).
This unit fixes what `visible` promises, and adds `hidden`, so that
neither is true on a guess.

Drafted as part of R76's spec by the amendment A-R76-01
(`docs/decisions/R76.md`), by the nightly agent, and checked against the
code on `v2` at 6952576 on 2026-12-24. The maintainer moved it into a
unit of its own on that date, so R76 is one change and not two (A-R76-04).
The `DECOMPOSITION.md` entry is binding where this spec is silent.

---

## What the code holds, verified against it

| What | Where | What follows |
|---|---|---|
| `visible` is "rendered, with an area". The contract's comment promises no more | `sandbox/src/local/browse-source.ts:117-121`; `sandbox/src/types.ts:355-372` | true for an element clipped away, covered, or off screen (#252, D-R3-16) |
| `text` and `value` are held against a visible element unless the scenario names `visible` | `adapters/src/browser.ts:219-227` | every browser scenario that names a text relies on `visible` |
| A click lands on whatever is at the middle of the element, and a typed `fill` clicks first | `sandbox/src/local/browse-source.ts:297-304`, `:319-332` | steps already act where a person's would. The question #252 asks is about an observation |

The line numbers are those of 6952576. The unit reads the code again
before it relies on one.

## Run for this spec

Run 8 of R76's draft: for 40 elements, today's test, a hit test at the
element's middle, an `IntersectionObserver`'s ratio after the element is
scrolled to, and the same observer's `isVisible` with `trackVisibility`.
It was three pages opened in the Chromium the drafting container held
(159.0.8154.112, headless), and not in the image the runtime pins
(`sandbox/src/local/browse.ts:33`). No Docker daemon was there, so nothing
here was run in the pinned image, and no test of this unit exists yet.

Run 8, the rows that decide something. "Whole" is a ratio of 1, "none" a
ratio of 0.

| Element | Today | Hit test | Ratio | `isVisible` |
|---|---|---|---|---|
| plain text; a button; a field; text below the fold; text in an open dialog | true | true | whole | true |
| `clip-path: inset(100%)`; the `clip: rect(0,0,0,0)` pattern; inside a parent of no height that hides overflow | true | false | none | false |
| moved off screen (`left: -9999px`) | true | false | none | false |
| under an opaque element | true | false | whole | false |
| under a transparent element | true | false | whole | false |
| under an opaque element with `pointer-events: none` | true | **true** | whole | false |
| its own `pointer-events: none`, nothing over it | true | **false** | whole | true |
| `opacity: 0.01` | true | **true** | whole | false |
| half covered; a 4-pixel dot over it | true | true | whole | false |
| an ancestor rotated, filtered, or at `opacity: 0.99` | true | true | whole | false |
| an ancestor translated or with `will-change` | true | true | whole | true |
| most of it clipped by a parent that hides overflow | true | true | 0.21 | **true** |
| taller than the viewport | true | true | 0.24 | false |
| a box of no width whose text overflows and can be read | false | true | whole | false |
| its own box off screen, a child placed back on screen | true | false | none | false |
| text indented out of a box that hides overflow | true | true | whole | **true** |
| text in the background's colour | true | true | whole | **true** |
| `display: none`; `visibility: hidden`; `opacity: 0` on it or an ancestor | false | varies | varies | false |

## Deliverables

### What `visible` promises (A-R134-01)

As the maintainer confirmed (below). An observation of one element carries two
facts, and neither is true on a guess:

- `visible` is true only when the element is rendered with an area, as
  today, and, once the browser has scrolled to it, its whole box is inside
  the viewport and unclipped, with nothing drawn over any part of it and no
  effect applied to it or an ancestor that changes how it is drawn;
- `hidden` is true only when the element is not rendered, or has an area
  and none of its box is left once the page's clipping and the viewport
  are applied, with the browser scrolled to it;
- an element that is neither is one the browser cannot vouch for either
  way: partly covered or partly clipped, under an element however
  transparent, under an ancestor that is rotated, filtered or less than
  fully opaque, larger than the viewport, or without an area.

The comparison reads the fact that fails closed for what is expected. An
expectation of `visible: true`, and the implied one that `text` and
`value` carry, holds on `visible`. An expectation of `visible: false`
holds on `hidden`. An element that is neither fails both, and the mismatch
says which of the tests it did not pass. So a page cannot satisfy "the
text is shown" with text nobody can see, or "the link is not shown" with a
link under an effect.

The limit is stated in the contract's comment and in the guide: both facts
are about the element's own box as the browser composes the page. Text
that overflows a box of no area, text indented out of its box, text in the
background's colour, and a child placed outside its parent's box are
beyond them in both directions (run 8). Only pixels settle those, and
screenshots are out of scope, as R3 left them.

Fixtures hold each row of run 8's table to the meaning chosen, in the
pinned image. The observer run 8 used is the candidate, not a requirement:
the unit may use another probe that gives these answers on the fixtures,
and may not ship a meaning the fixtures do not hold. Steps do not change.
A click still lands on whatever is at the element's middle.

### The documents

The comment on `BrowseObservation` states both facts and their limit.
Where `docs/guide/` describes a browser observation, it says the same;
R76 writes the guide's text on scenario checks and names this meaning
there. `docs/plan/STATUS.md` is written by
`node scripts/unit-status.ts write --done R134`.

## Contract amendment, landed in this unit's pull request

| Id | File | Change |
|---|---|---|
| A-R134-01 | `packages/sandbox/src/types.ts` | `BrowseObservation`'s observed arm redefines `visible`, gains `hidden`, and its comment states both and their limit |

No other contract changes. `TaskResult` gains nothing (I2: the runtime
derives status, and no model reports it).

## The decision, confirmed

The maintainer confirmed this on 2026-12-24 (A-R76-04).

*Chosen:* the two facts above,
each true only where the browser itself reports it, with a third state
that fails an expectation either way. It never reads hidden content as
shown, on any row of run 8 a box-level test can tell. Its cost is
refusals: text under a consent banner's transparent backdrop, or inside
a rotated or filtered container, fails `visible: true` until the
scenario dismisses the banner or observes something else. A refusal a
person can read from the evidence is the safe outcome. *Otherwise (a):*
a hit test at the element's middle. It reads an element under an opaque
`pointer-events: none` layer as visible, which is the error #252
reports, and an element with its own `pointer-events: none` as hidden.
*Otherwise (b):* leave `visible` as it is, state in the guide that it
means rendered, and keep #252 open with no unit. Then the line relies
on a field known to be true for content nobody can see.

## Where the unit stops for the maintainer

- A fixture for `visible` or `hidden` gives another answer in the pinned
  image than run 8 gave, on a row the decision relies on.
- A need for a protected path beyond `packages/sandbox/src/types.ts` and
  `packages/conformance/`.

## Out of scope

- Running a scenario on the line. That is R76.
- Screenshots, and anything only pixels settle, as R3 left them.
- A change to steps. A click still lands on whatever is at the element's
  middle.

## Conformance

The entry fails when what it names is deleted. Its id is proposed and may
change where the registry's lists need it. It starts a container, so it
requires a Docker daemon and fails closed without one.

| Entry | What it shows |
|---|---|
| `I5.browser-visible-and-hidden-fail-closed` | each fixture of run 8's table gives the pair the spec states, in the pinned image; `visible: true` fails on every element that is not certainly visible, and `visible: false` on every one that is not certainly hidden, naming the test not passed |

## Done when

- `visible` and `hidden` mean what "The decision, confirmed" says, the
  fixtures hold each row of run 8's table to it in the pinned image, and
  #252 is closed by the unit's pull request.
- The entry in "Conformance" passes and is seen failing first with what it
  names removed.
- No sentence in `docs/guide/`, in `README.md`, in `CONTRIBUTING.md` or
  under `docs/plan/` is left false.
- `node scripts/unit-status.ts write --done R134` has been run, every
  package change has a changeset, and `pnpm typecheck`, `pnpm lint`,
  `pnpm test` and `pnpm conformance` pass. The paid suites are the
  maintainer's at the merge.

**Gate paths:** `packages/sandbox/src/types.ts` and
`packages/conformance/` are protected, so the pull request carries the
`gate-change` label and the squash body carries
`Gate-Change: acknowledged`.

**Invariants:** I5 is the subject: a check fails closed, so `visible` and
`hidden` are each false where the browser cannot vouch for them, and an
element that is neither fails an expectation either way. I8: the entry
above fails when the meaning is deleted.
