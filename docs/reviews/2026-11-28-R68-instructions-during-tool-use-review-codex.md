Prior context: none. Lookups: none; I reviewed the bundle supplied in the prompt.

BASE: reviewed/R78  
HEAD: 7bde679  
scripts/run-external-review.ts  
97384fc54f805a2ec749395ffa4e94b7

1. **packages/drivers/claude-code/test/invariants.test.ts:364 — unclear — medium — Reusing the baseline session can conceal instruction-loading regressions.**

   Both `sent()` calls use the same task and session ID (lines 369–384), while the control receives a fresh session ID (line 397).

   A concrete false-pass construction is a future CLI that ignores the instruction-exclusion setting during `Read`, but persists discovered instructions—including an empty discovery result—per session and directory. The baseline reads `nested/notes.txt` before the plants exist and caches “no instructions.” The planted run reuses that session and its cached result, producing identical requests. The fresh control discovers all four plants after its read and passes every control check.

   A later seat starting a fresh session over an already-planted workspace would nevertheless receive the instructions. This construction requires neither malicious harness code nor attacker control over the driver.

   **Resolution:** Run the baseline and planted cases with independently clean session state. Preserve comparable request bytes by reusing the session identifier only across isolated containers/configuration stores, or use distinct identifiers and narrowly normalize their documented request fields.

   **Confidence:** Medium. The false-pass construction follows from session reuse; whether the current harness already prevents it depends on lifecycle behavior omitted from the bundle. Check whether `runTask` recreates all CLI session storage between these calls. If it does, make that isolation an explicit requirement of this assertion.

The following mechanisms look sound within the supplied trust boundary:

- **Request equality, lines 385–387:** Equal lengths followed by positional comparison of every collected body detects changed content, additional requests, and ordering changes. It does not merely search for known plant tokens.
- **Positive control, lines 393–409:** It derives the command from the recorded invocation, checks the flag’s empty value, and requires every plant token after the read and none before it. Missing plants or a control that never exposes them cause failure.
- **Nonempty execution evidence, line 373:** Empty request collections cannot pass. The predicate at line 354 is weaker than structural validation—it checks three unrelated substrings—but I found no independent, concrete bypass of the entire assertion through that weakness under the stated attacker capabilities. Parsing and correlating a successful `tool_result` with the scripted call would strengthen the evidence.
- **Attribution guard, harness.ts:398–401:** Unattributed messages requests throw rather than silently disappearing from the comparison. Whether `sessionOf` correctly handles every relevant request cannot be assessed from its omitted implementation.

I found no demonstrated tautological check or TypeScript-specific escape hatch in the new assertion. The casts shown do not give a workspace author control over trusted harness values. The visible assertion does not convert exceptions into passes; test registration and skip behavior are outside the supplied implementation.

The Gemini changes consistently update the requested model and fixture expectations. Those fixtures establish internal consistency, not model availability, pricing accuracy, or supported output limits. I did not independently verify those external facts.

The adversarial framing is appropriate, with one distinction: this is a regression probe over a fixed fixture, not proof over every attacker-controlled workspace. The central question is whether a realistic CLI regression can preserve the probe’s observations while violating isolation in a fresh later-seat session. Session-state isolation is the unresolved part of that question here.