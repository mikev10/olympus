# External review of R96, gemini, 2026-12-07

The gemini review of R96 (a refused webhook delivery is answered before its connection closes), reproduced below exactly as the runner wrote it. The triage of both reviews is in `2026-12-07-R96-refusal-answered-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini.
  Run on the Google subscription through the Antigravity CLI (`agy`, the manifest's `invocation.kind` `agent`), asking for `gemini-4-neon-medium` with the `reviewer` agent. Its settings deny every tool (commands, file reads and writes, URLs, MCP). It ran under a scratch home, and the manifest's `cleanRoom` lists the working directory as holding only the agent's definition. No API call was billed.
- **Cross-family agreement:** gemini-1 is codex-2, gemini-2 is codex-1, and gemini-5 is codex-3. gemini-3, gemini-4, gemini-6 and gemini-7 were raised by Gemini alone.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R96-refusal-answered-review-bundle.txt`, SHA-256 `c631e8290cd68ef26c43763b7ac96deee0ad77c8a993cd437c3d26dc198076e0`, base `628b793` (`reviewed/R85`), head `dce0ee5` (R96's branch after `v2` was merged in). It held the changeset, the decision record `docs/decisions/R96.md`, `packages/api/src/http/server.ts` as a diff with function context, and the two changed registry files. Excluded: `docs/plan/` and earlier reviews. Prompt: `2026-12-07-R96-refusal-answered-review-prompt.txt`.
- **Prior context and lookups:** It reported no prior context and no lookups. This is the reviewer's own report and can't be checked independently.
- **Coverage, and any gap:** Items 1–4 and 6–7 were answered in findings and in an 'Additional Requested Assessments' section. Item 5 (configuration) was not addressed separately.
- **Citations:** line numbers are positions in the bundle's new-side diff, not in the repository. They are hints, and each finding was located by its function.

---

628b793
dce0ee5
packages/conformance/src/registry/triggers.ts
99aae55c5cdfcdeedb6f033ec0b5fc5c

**Prior context / lookups:** None. No prior context was held and no lookups were performed.

---

### Findings

1. **`packages/api/src/http/server.ts:280-304` — factually wrong — high**
   - **Issue:** `discard(req, res)` enforces a byte bound (`REFUSED_DRAIN_BYTES`, 4 MiB) but **no time bound** before that byte count is reached. `linger()` and its `REFUSED_LINGER_MS` (2 s) timer only start once `seen > REFUSED_DRAIN_BYTES`.
   - **Concrete bypass:** A sender opens connections and sends either:
     - `POST /events/<known>` with `Content-Length: 1048577` (or `100000000`, well past `REFUSED_DRAIN_BYTES`) and sends 0 body bytes, or
     - `POST /events/<unknown>` with `Content-Length: 4194304` (or `Transfer-Encoding: chunked`) and sends 0 body bytes (or trickles bytes slowly without crossing 4 MiB).
     `deliver` answers `413`/`404` and calls `discard(req, res)`. Because `seen` stays `<= REFUSED_DRAIN_BYTES`, `linger()` is never called, `req` stays in-progress (so `keepAliveTimeout` does not apply), and the socket is held open until Node's default `server.requestTimeout` (300 s — 150× `REFUSED_LINGER_MS`). `I5.delivery-refusal-answered-before-close` still passes.
   - **Resolution:** Start a drain deadline timer in `discard(req, res)` immediately (not only after `seen > REFUSED_DRAIN_BYTES`), cancelling it on `req`'s `'end'`/`'close'` and triggering `linger()` (or destroying the socket after `res` finishes) if the body does not finish within the bound. Also trigger `linger()` immediately after `res` finishes when a declared `Content-Length` already exceeds `REFUSED_DRAIN_BYTES`, rather than waiting for 4 MiB to actually arrive.

2. **`packages/conformance/src/registry/triggers.ts:518-533` — factually wrong — high**
   - **Issue:** The "past the drain bound" check in `I5.delivery-refusal-answered-before-close` is tautological with respect to the server enforcing the drain and linger bounds: it calls `past.socket.end()` (line 528) *before* awaiting `past.closed()` (line 529).
   - **Concrete bypass:** Remove `REFUSED_DRAIN_BYTES`, `REFUSED_LINGER_MS`, and `linger()` from `discard(req, res)` entirely so the server drains unboundedly and keeps the connection open forever. In Case 3, the client writes `huge` bytes, reads `413`, and then initiates the close itself via `past.socket.end()`; Node's `http.Server` responds with FIN on the idle keep-alive socket, `past.closed()` returns `{ ended: 'end', ... }`, and the assertion passes. Similarly, removing the 2 s timer in `linger()` (never destroying a socket when the client refuses to send FIN) also passes.
   - **Resolution:** Wait for the server's `'end'` (FIN) *before* calling `past.socket.end()` to prove the server actually ended its side past `REFUSED_DRAIN_BYTES`. Add a second case where a sender past `REFUSED_DRAIN_BYTES` deliberately does *not* call `socket.end()` and verify that the server closes/destroys the socket within a bounded window around `REFUSED_LINGER_MS`.

3. **`packages/api/src/http/server.ts:283-295, 657, 662, 668` — factually wrong — high**
   - **Issue:** Past `REFUSED_DRAIN_BYTES`, `send()` writes a keep-alive `413`/`404` response (no `Connection: close`) and `linger()` then half-closes only the server's write side (`socket.end()`) while leaving the socket readable to Node's HTTP parser.
   - **Concrete bypass:**
     1. **Unanswered follow-up request (and silent state mutation):** A sender sends Request 1 (`POST /events/<known>`, `Content-Length: REFUSED_DRAIN_BYTES + 1`) followed immediately (pipelined, or sent as soon as the keep-alive `413` arrives and before the server's FIN is processed) by Request 2 (e.g., a valid signed `POST /events/<known>`). Byte `REFUSED_DRAIN_BYTES + 1` triggers `linger()` -> `socket.end()`, setting `socket.writableEnded = true`. Request 1 then emits `'end'`, and because the socket is still readable, Node's HTTP parser parses Request 2 and invokes `route(req2, res2)`. `deliver` can record a candidate or refusal count in the Vault, then `send(res2, ...)` fails to deliver any response over the already-ended write side — a silent drop.
     2. **Keep-alive/FIN race:** Because the server advertises keep-alive and then sends FIN, a keep-alive client pool can see a closed socket in place of or immediately after the status (this is the 1-in-100 failure on 32 MiB bodies already recorded in `docs/decisions/R96.md:61-65`).
   - **Resolution:** Once `linger()` is entered, detach/stop HTTP request parsing on the socket (e.g., stop processing further requests on `req.socket` after the current `req` ends, or pause/drain raw socket bytes directly after `req` ends and destroy on `req` `'end'` / `socket` `'end'` / timer) so no second HTTP request can be dispatched on a half-closed socket.

4. **`packages/api/src/http/server.ts:315-350, 650` — factually wrong — medium**
   - **Issue:** Replacing `for await (const chunk of req)` with raw `req.on('data')`/`req.once('end' | 'error' | 'close')` listeners in `readCapped` drops Node's built-in checks for streams that are already ended, errored, or destroyed. Because `deliver` awaits `loadPolicyFile(options.policyFile)` (line 650) before calling `readCapped` (line 659), `req` can close or error before `readCapped` attaches its listeners.
   - **Concrete bypass:** A sender opens `POST /events/<known>` with headers and immediately resets/closes the TCP connection while `loadPolicyFile` is reading the policy file from disk. `req` emits `'close'` (setting `req.destroyed = true`) before `readCapped` runs; `readCapped` then registers listeners that will never fire, returning a Promise that never settles and leaking the pending `deliver` invocation.
   - **Resolution:** At the top of the `new Promise` executor in `readCapped`, guard against pre-settled stream states: if `req.errored` reject with `req.errored`; if `req.destroyed` reject with the premature-close error; if `req.readableEnded` resolve `Buffer.alloc(0)`.

5. **`packages/conformance/src/registry/triggers.ts:462-552` — factually wrong — medium**
   - **Issue:** `I5.delivery-refusal-answered-before-close` only tests known-subscription `413` refusals (and a 1-byte unsigned `401`). It never tests the unknown-subscription (`404`, `server.ts:657`) refusal path, even though that is the second "refused unread" call site of `discard(req, res)`.
   - **Concrete bypass:** Regressing `packages/api/src/http/server.ts:657` back to `req.destroy()` or the old `MAX_DELIVERY_BYTES` cap passes `I5.delivery-refusal-answered-before-close` completely. (Separately, the `503` refusal at `server.ts:652` when policy fails to load does not call `discard(req, res)` at all and relies on Node's default `resOnFinish` behaviour — medium/low depending on what `sendError` does, which is outside the diff.)
   - **Resolution:** Add a case in `I5.delivery-refusal-answered-before-close` sending an oversized body to an unknown subscription (`/events/unknown`) and asserting `404` followed by a working next request on the same connection.

6. **`packages/api/src/http/server.ts:284, 296-303` — unclear — low**
   - **Issue:** Two defensive gaps in `discard(req, res)`:
     1. `linger()` dereferences `req.socket` without checking for `null` or `socket.destroyed`. If `req.socket` is already destroyed when `res` emits `'finish'`, `socket.once('close', ...)` will not fire (leaving the unref'd timer for 2 s); if `req.socket` is ever `null`, `linger()` throws an uncaught `TypeError` inside the `'finish'` listener.
     2. `discard` attaches `req.on('data', ...)` without an `'error'` listener after `readCapped` removed its own in `settle()`.
   - **Confidence & verification:** Medium-low confidence that either crashes under Node 24's `http.Server` (Node's `abortIncoming` typically emits `'aborted'` and calls `req.destroy()` without an error, and `req.socket` usually remains non-null until close). Verify by sending a malformed chunked body (`ZZZZ\r\n`) and a TCP RST mid-drain after `413` on Node 24.
   - **Resolution:** Guard `if (socket === null || socket.destroyed) return;` in `linger()` and attach `req.on('error', () => {})` in `discard`.

7. **`packages/conformance/src/registry/triggers.ts:421-434` — unclear — low**
   - **Issue:** `rawConnection.answer()` checks `if (ended !== null) return ended;` but does not check `gone`. If the socket ever emits `'close'` without a preceding `'end'` or `'error'`, `answer()` loops and awaits `waitForMore()` forever until the 120 s assertion timeout.
   - **Resolution:** Add `if (gone) return { ended: 'end', detail: 'closed' };` right after `if (ended !== null) return ended;`.

---

### Additional Requested Assessments

- **Language escape hatches (Q4):** No unsafe TypeScript escape hatches were introduced in the diff. The `(chunk: Buffer)` annotations in `discard` (`server.ts:296`) and `readCapped` (`server.ts:324`) rely on `req.setEncoding` never being called on `IncomingMessage`, which holds here. The `error as { cause?: ... }` cast in `triggers.ts:540` is only for error formatting inside a `catch` that unconditionally throws.
- **Mechanisms assessed as sound (Q6):**
  - `readCapped`'s byte accounting (`server.ts:324-332`): checks `length > cap` before pushing `chunk`, removes listeners in `settle()`, and pauses `req` instead of destroying it. On a live stream, it neither buffers past `MAX_DELIVERY_BYTES` nor tears down the socket.
  - `deliver`'s refusal ordering (`server.ts:649-669`): policy load -> subscription lookup -> `readCapped` -> `intake.deliver`. Refused bodies are never parsed or recorded, and refusals are counted before discarding/answering.
  - Cases 1 and 2 of `I5.delivery-refusal-answered-before-close` (`triggers.ts:488-516`): sending `MAX + 1` declared and mid-body chunked (before `0\r\n\r\n`) and then proving a follow-up request on the same socket gets `401` are non-tautological and genuinely catch both the `discard` and `for await` regressions.
- **Framing assessment (Q7):** The adversarial framing is half-right and half-misaligned, and that misalignment shows up in the code and tests. A network sender does not *attack* the server by trying to make *itself* receive a TCP reset — ensuring a refused sender receives its status is a **reliability / regression** property against legitimate clients (`undici`/`fetch`, webhook senders, keep-alive pools). The genuinely **adversarial** property on this surface is **resource exhaustion** (holding sockets/time/memory via slow-loris, stalled bodies, or pipelining). Focusing on the first led to strong tests for fast senders within `REFUSED_DRAIN_BYTES`, while leaving the actual adversarial DoS surface (stalled drains below `REFUSED_DRAIN_BYTES` and untested server-side closing past `REFUSED_DRAIN_BYTES`) open. I would ask two separate questions: (1) *Reliability:* does every refusal path (404, 413, 503) and framing deliver its status cleanly without desynchronizing keep-alive? (2) *Adversarial:* what is the maximum socket lifetime, memory, and CPU an unauthenticated sender can hold by controlling timing and framing rather than just byte count?
