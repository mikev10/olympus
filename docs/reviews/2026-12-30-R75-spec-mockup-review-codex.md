# External review of R75, codex, 2026-12-30

The Codex family's review of R75, a drafted mockup the runtime draws. The triage of both reviews is `2026-12-30-R75-spec-mockup-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** the width half of codex-2 is gemini-4; part of codex-5 is gemini-2; the newline half of codex-6 is in gemini-5. codex-1, codex-3, codex-4 and codex-7 are this family's alone. Its findings carry no numbers; the triage numbers them in the order they appear.
- **Date:** 2026-12-30
- **Bundle:** `2026-12-30-R75-spec-mockup-review-bundle.txt`, SHA-256 `68898edd23fe02e44160d87d469f724393fd4d25de7509c7125333b26d64d528` (the manifest's `bundleSha256`), base `c924e752` (`reviewed/R49`), head `87e6f191` (the unit on `unit/r75` after its second full run). It held every new file in full and every modified file as a diff showing each changed function whole. Prompt: `2026-12-30-R75-spec-mockup-review-prompt.txt`.
- **Prior context and lookups:** it said it had none, made no external lookup, and that a local filename lookup was blocked. This is the reviewer's own report and cannot be checked independently.
- **Coverage, and any gap:** every numbered item has some answer. Item 7 is the closing paragraph (codex-7).
- **Citations:** line numbers refer to positions in the bundle, not the repository. They are hints; each finding was located in the code at triage.

---

BASE: reviewed/R49  
HEAD: 87e6f191  
packages/vault/src/types.ts  
402a450f7c3ae65d67f4b7bb90633378

Prior context: none. Lookups: no external lookups; a local filename lookup was blocked. This review uses the complete bundle in the prompt.

- **[packages/api/src/drafting.ts:1130](packages/api/src/drafting.ts:1130), [1152](packages/api/src/drafting.ts:1152) — factually wrong — high.** The spec critic receives `renderDraft(record)` and every recorded file is written into its tree. When a mockup was requested, both include `mockup.json`, despite the critic having no `mockup` grant. Thus “builder alone” is false. Either explicitly grant the spec critic access and narrow the invariant, or remove the mockup from both channels and revise how the critic assesses it.

- **[packages/api/src/mockup.ts:175](packages/api/src/mockup.ts:175), [257](packages/api/src/mockup.ts:257) — factually wrong — medium.** Escaping format characters does not prevent visual reordering by ordinary right-to-left letters. A Hebrew or Arabic label with punctuation can be drawn in a different visual order from its stored text. The width estimate also assumes every code point advances 7.5 pixels; a 200-character CJK label can extend beyond the SVG viewport, hiding its end when opened. Use a rendering scheme that preserves reading order and gives every label enough visible space; test the opened picture, not just its SVG source.

- **[packages/api/src/mockup.ts:254](packages/api/src/mockup.ts:254), [256](packages/api/src/mockup.ts:256) — factually wrong — low.** `line` calls `visibleText` to measure a label, then `textLine` calls it again to render it. A control character represented as `\u{202e}` is displayed with two backslashes, unlike the CLI’s one-backslash representation, and the measured width is too small. Apply visibility conversion once, then escape that result for XML.

- **[packages/core/src/station/contracts.ts:370](packages/core/src/station/contracts.ts:370) — unclear — low.** `contractTableProblems` forbids `mockup` outside build, but accepts a build contract with no `mockup` grant. That configuration passes validation while silently dropping the builder’s offered mockup. Require exactly the intended grant at build if the table check is meant to enforce delivery.

**Registry coverage.** These are realistic mutations that leave the named entry passing while its stated property breaks:

| Entry | Passing mutation and broken property |
|---|---|
| `I7.mockup-picture-is-the-runtimes` | Draw the labels in reverse order, while retaining each full string and the permitted tags. Its scanner and substring checks pass; the picture misrepresents element order. |
| `I5.mockup-asked-for-is-owed` | Accept an undeclared *kind* such as `iframe`. Its cases test an extra key, not that kind; the closed shape is broken. |
| `I4.mockup-not-asked-for-is-discarded` | Validate an unasked stray mockup before discarding it. Its valid stray still passes; a malformed unasked file now affects the run. |
| `I3.approved-mockup-is-locked-with-the-spec` | Make approval accept a wrong draft hash. The entry approves only the correct hash, so it remains green while hash-bound approval is broken. |
| `I4.mockup-reaches-the-builder-alone` | No mutation is needed: the spec critic already receives the mockup. This entry checks later seats but omits that critic. |
| `I5.mockup-holds-the-spec-exit-for-a-person` | Apply the mockup escalation only through L2. The entry exercises the real line at L1 and a direct transition at L2; an L3 auto exit can pass. |

**[packages/conformance/src/registry/mockup.ts:1](packages/conformance/src/registry/mockup.ts:1) — unclear — medium.** The entry titles claim broader coverage than these observations establish. Add the omitted cases, especially wrong-hash approval, the spec critic, and a real L3 line exit. A harmless formatting change that inserts a newline between SVG tags would also fail the `I7` scanner’s control-character check, although that whitespace does not change the picture. I found no assertion that passes because a test is skipped, an empty result is accepted, or an exception is swallowed.

The closed JSON shape checks, byte limit in `readMockup`, fixed SVG tag and attribute construction, XML escaping, draft digest, and lock inclusion appear sound against script or external-reference injection under the stated control model. The casts after `parseMockup`’s runtime checks do not themselves create a bypass; the CLI’s `isDraftView` predicate trusts a syntactically shaped API response, but the attacker here does not control the runtime server.

The framing needs one correction: a spec critic cannot both inspect the complete draft against the mockup rubric and be treated as a seat that must never receive the mockup. The useful isolation question is which **post-spec** seats may receive it, with the spec critic’s access stated explicitly.