# Triage of R96's external reviews, 2026-12-07

Two reviews, both `counted`: Codex (`gpt-6-astra`, 37,307 input tokens against a floor of 17,817) and Gemini (`gemini-4-neon-medium`, 27,287 against 17,817). There were no reruns. The first Gemini invocation was refused by the runner before sending, because it was started in the wrong checkout. Nothing was sent and nothing was written, so it is not an attempt.

**Counts.** Codex raised 4 findings: 3 hold and 1 holds in part. Gemini raised 7: 4 hold, 2 hold in part and 1 does not hold. Three findings were raised by both families, each pair describing the same mechanism. 10 of 11 led to a change; 1 was rejected.

Each finding was checked by running it where it could be run: against the built receiver in a harness, or as a mutation of the receiver under the registry entry. The rest were read by a fresh-context reader, which was given the finding text and the files and nothing else.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-2 | The past-the-bound case lets the client close, so the server's own bounds are never shown | both | holds (an unbounded `discard` passed the entry) | fixed |
| codex-2 / gemini-1 | No time bound on the drain below the byte bound | both | holds in part: a stalled body is ended by Node's idle timeout; a trickled one is not | fixed |
| codex-3 / gemini-5 | The no-subscription `discard` is untested | both | holds | fixed |
| gemini-3 | A request behind a past-the-bound body is dispatched on a half-closed socket | Gemini | holds (dispatched, body read, no answer) | fixed |
| gemini-4 | `readCapped` never settles if the request closed before it ran | Gemini | holds (never settled) | fixed |
| gemini-7 | The test's `answer()` ignores a close without end or error | Gemini | holds, low | fixed |
| codex-4 | The comment claims a guarantee the mechanism cannot give | Codex | holds in part: the mechanism is right, the comment overclaims | fixed (comment and record) |
| gemini-6 | No null check on `req.socket`, no `error` listener in `discard` | Gemini | does not hold | rejected |

## codex-1 / gemini-2: the past-the-bound case is not discriminating

**Checked:** `discard` was replaced by `req.resume()` alone, with no bound, no deadline and no linger, and the entry was run. **Found:** it passed, because the client called `end()` itself and the server's FIN followed. **Changed:** the past-the-bound case waits for the server's end with the client's side open. A new case uses a half-open client that never ends and keeps writing, and requires the socket to be gone within `REFUSED_LINGER_MS` + 5 s; with the linger timer removed, it fails at 7,060 ms. The unbounded mutation now fails the entry at the pipelined case. The past-the-bound case alone does not catch it, because a body that has ended is closed by Node's 5 s idle timeout within that case's window. Recorded in A-R96-04.

## codex-2 / gemini-1: no deadline below the byte bound

**Checked:** harness, 1.5 MB declared with 3 bytes sent, then nothing: still open at 6.0 s. Under the registry entry, with the deadline removed, the same stall was ended at 6,003 ms by Node's own idle timeout (`keepAliveTimeout`, 5 s, which starts once the answer is written). A body trickled at a byte every 500 ms resets that timeout and was still held at 17 s. **Verdict:** holds for a trickle and not for a stall. Gemini's "held until `requestTimeout` (300 s)" is wrong for a stall. **Changed:** a refusal-wide `REFUSED_DRAIN_MS` (10 s) lets the connection go. A declared length past the bound lets it go as soon as the answer is written, which was Gemini's second suggestion. With the deadline removed, the entry's trickled case fails.

## codex-3 / gemini-5: the no-subscription branch is untested

**Checked:** the fresh-context reader confirmed that every request in the entry goes to the configured subscription. **Changed:** a declared oversized body to `no-such-subscription` must answer 404 and keep the connection for a next request. Restoring a cut at the cap in that branch alone fails it with `ECONNRESET`. Gemini's aside about the 503 for an unloadable policy is outside this diff: it answers before any body is read. No change.

## gemini-3: dispatch on a half-closed connection

**Checked:** harness, a body of `REFUSED_DRAIN_BYTES + 1` followed on the same socket by a second request. Two requests were dispatched, the second body was read, and the client saw one answer. **Changed:** a connection the server ended after a refusal goes in a `WeakSet`, and a request arriving on one destroys the socket without being dispatched. The entry sends a signed, non-JSON delivery behind such a body from a half-open client, and requires no new trigger decision. Without the check, the mutation records one. Choosing between two fixes: Gemini also suggested pausing the raw socket after the request ends. That reaches into Node's parser, which the server does not own; refusing at dispatch is enforced at the one place a request becomes work.

## gemini-4: `readCapped` and a request already closed

**Checked:** harness, the route's await mimicked with a 300 ms delay and the client reset after 50 ms. `readCapped` neither settled nor rejected in 1.5 s. A-R96-02's event-based rewrite introduced this; the `for await` it replaced had no such gap. **Changed:** it rejects at once when `req.destroyed`. Harness after the fix: `readCapped rejected: server: a delivery closed its connection before its body was read`. No registry case: the stuck promise is internal and nothing a sender sees changes. The harness run is the evidence, recorded in A-R96-04.

## gemini-7: `answer()` and a bare close

**Checked:** the reader confirmed that `answer()` waits on `ended` only. **Changed:** it returns when `gone` is set. Low: a TCP close normally emits `end` or `error` first, but a hang until the 120 s timeout is a worse failure than a message.

## codex-4: what the mechanism can promise

**Checked:** the reader confirmed that `finish` marks local write completion only. **Verdict:** holds in part. The mechanism is the one intended; the comment said a sender could never be reset before reading its answer, and a sender that stops reading can be. **Changed:** the comment on `discard` and A-R96-04 now say that the connection's hold is bounded and a reset is made unlikely, not impossible.

## gemini-6: null socket and a missing `error` listener: rejected

**Checked:** harness, a reset during the drain after a 404. No uncaught exception on Node 24.19. `end()` and `destroy()` on a destroyed socket do not throw, and `req.socket` is not cleared during a request. **Verdict:** does not hold. No change.

## Process notes

- The fixes are one commit, not one per finding. They interleave in `discard` and in one registry entry, and each was shown by its own mutation in the table in A-R96-04 instead.
- The preflight ran once, over all of them, naming both entries.
