# External review of R96, codex, 2026-12-07

The codex review of R96 (a refused webhook delivery is answered before its connection closes), reproduced below exactly as the runner wrote it. The triage of both reviews is in `2026-12-07-R96-refusal-answered-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run (CLI 0.155.1) under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The manifest's `cleanRoom` holds the pre-run listing of both.
- **Cross-family agreement:** codex-1 is gemini-2, codex-2 is gemini-1, and codex-3 is gemini-5. codex-4 was raised by Codex alone.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R96-refusal-answered-review-bundle.txt`, SHA-256 `c631e8290cd68ef26c43763b7ac96deee0ad77c8a993cd437c3d26dc198076e0`, base `628b793` (`reviewed/R85`), head `dce0ee5` (R96's branch after `v2` was merged in). It held the changeset, the decision record `docs/decisions/R96.md`, `packages/api/src/http/server.ts` as a diff with function context, and the two changed registry files. Excluded: `docs/plan/` and earlier reviews. Prompt: `2026-12-07-R96-refusal-answered-review-prompt.txt`.
- **Prior context and lookups:** It reported no prior context and no lookups, and said it ran no tests. This is the reviewer's own report and can't be checked independently.
- **Coverage, and any gap:** Items 1–3 and 6–7 were answered in findings and closing prose. Item 4 (language escape hatches) and item 5 (configuration) were answered in a closing sentence with nothing found.
- **Citations:** line numbers are positions in the bundle's new-side diff, not in the repository. They are hints, and each finding was located by its function.

---

BASE: 628b793
HEAD: dce0ee5
packages/conformance/src/registry/triggers.ts
99aae55c5cdfcdeedb6f033ec0b5fc5c

I had no prior project context and performed no lookups. This review uses only the supplied bundle; I did not execute tests.

1. **packages/conformance/src/registry/triggers.ts:529 — factually wrong — medium — The past-bound case does not prove that the server enforces closure or its deadline.**

   After receiving 413, the client calls `past.socket.end()` and accepts an orderly close. A concrete receiver regression is to replace `discard` with only `req.resume()`: both within-bound cases retain their connections, while the past-bound case receives 413 and then closes because the client ends the connection. The fetch cases also pass. No drain limit or linger mechanism is necessary.

   Similarly, removing the two-second timer can pass because this client cooperates with closure. The 120-second assertion timeout does not establish a two-second server deadline.

   **Resolve:** Add a client with `allowHalfOpen: true`, keep its sending side open after receiving the response and server FIN, and independently observe server-side socket destruction within the specified deadline. Include mutations removing the threshold action and the timer. Confidence: high.

2. **packages/api/src/http/server.ts:288, 298–301 — factually wrong — medium — The refusal path has no elapsed-time bound until the byte threshold is crossed and the response finishes.**

   Send an unknown-subscription request with chunked encoding, one small chunk, and no terminating chunk. Alternatively, declare an oversized body but send only a few bytes. Once refused, `seen` stays below `REFUSED_DRAIN_BYTES`; no linger timer starts. The sender can stall or trickle bytes while retaining the connection beyond two seconds.

   This does **not** establish an infinite lifetime: underlying HTTP timeouts may eventually intervene. It does establish that the new mechanism supplies no deadline for this state. All assertion clients send promptly, so they miss it. The claim that the mechanism prevents a sender from holding the connection open is broader than its implementation.

   **Resolve:** Define and enforce a refusal-wide drain deadline, including stalled bodies, separately from the post-threshold linger. Test incomplete bodies both below and above the threshold. Confidence: high about the missing local deadline; actual maximum lifetime requires checking the deployed HTTP timeout behavior.

3. **packages/conformance/src/registry/triggers.ts:475, 494–528 — factually wrong — medium — The assertion leaves the unknown-subscription discard branch untested.**

   Every raw request targets `ISSUES`, the configured subscription. A regression that restores immediate destruction only in the `subscription === null` branch of `deliver` leaves this assertion passing, while an oversized request to an unknown subscription can again lose its refusal response.

   This matters because that branch refuses before `readCapped` and is a separate caller of `discard`. Testing oversized subscribed deliveries does not exercise it.

   **Resolve:** Repeat the connection-retention, threshold, and stalled-body cases against an unknown subscription, checking its actual refusal status. Confidence: high.

4. **packages/api/src/http/server.ts:275–278 — unclear — low — The claimed sender-observation guarantee exceeds what the mechanism can establish.**

   `res.writableFinished` and response `finish` establish local write completion, not that the sender has read the response. A sender can stop reading or reset its connection; a finite linger cannot guarantee delivery to every sender under the stated adversary. The decision record itself reports a remaining client failure, although that measurement was not independently verified here.

   **Resolve:** Specify the enforceable property: queue the complete refusal before initiating server closure, preserve within-bound connections, and release resources within explicit deadlines. Separately define supported client behavior and test whether those clients receive the status. Confidence: high.

The event-based `readCapped` is sound for the specific early-iterator-exit problem: it removes its listeners, pauses on overflow, and resolves without explicitly destroying the request. It stores only chunks whose cumulative length stays within the cap. End resolves; error and premature close reject. The route awaits counting, installs discard, then sends; discard waits for response completion before initiating its half-close.

The within-bound tests are meaningful: a subsequent 401 on the same raw connection demonstrates continued HTTP usability. They are not tautologies. The past-bound closure check is effectively non-discriminating about **who initiated closure**, as described above.

I found no relevant exception-to-pass path or network-accessible TypeScript escape hatch in the added code. The diagnostic cast and `satisfies` provide no runtime validation, but neither grants a sender authority. Missing imports and fixture-write failures propagate here. The assertion runner and intake implementation are not supplied, so their behavior cannot be established from this bundle.

The adversarial framing is useful for resource bounds and regression testing. Its universal promise that every refused sender receives a status needs the narrower transport contract described in finding 4.