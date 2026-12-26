---
"olympus-ai": minor
"@olympus-ai/sandbox": minor
"@olympus-ai/adapters": minor
"@olympus-ai/conformance": patch
---

What a browser observation's `visible` promises (R134, #252). An `observe` step now reports two facts, each true only where the browser itself vouches for it once it has scrolled to the element: `visible`, the element rendered with its whole box on screen and unclipped, nothing drawn over any part of it and no effect on it or an ancestor that changes how it is drawn; and `hidden` (new), the element not rendered, or none of its box left once the page's clipping and the viewport are applied. An element that is neither, such as one partly covered, under a transparent layer, under a rotated, filtered or translucent ancestor, or larger than the viewport, fails both `visible: true` and `visible: false`, and so fails the `text` and `value` expectations that imply a visible element; the mismatch names the test not passed. The reader refuses an observation that claims both. Steps do not change: a click still lands on whatever is at the element's middle. A new registry entry, `I5.browser-visible-and-hidden-fail-closed`, holds each fixture of the spec's table to this meaning in the pinned browser image.
