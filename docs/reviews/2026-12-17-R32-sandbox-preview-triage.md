# Triage of the R32 external reviews, 2026-12-17

Both runs counted on the first attempt: codex (gpt-6-astra) with 9 findings,
gemini (gemini-4-neon) with 8. Each reply's SHA-256 matched its manifest before
its header was added.

| | Holds | Holds in part | Does not hold |
|---|---|---|---|
| codex | 5 | 4 | 0 |
| gemini | 4 | 4 | 0 |

Three mechanisms were raised by both. Every finding was read against the code
by a reader who had neither the author's account nor who wrote the code, and
run where it could be run. Every fix's test failed with the fix taken out.

| Finding | Restated | Both | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A page under `sandbox` alone still makes the viewer's browser ask other hosts | | Holds | Fixed, a3cd0e14 |
| codex-2 | A sandbox that could not be removed is recorded as closed | | Holds | Fixed, 92bd8b98 and a3cd0e14 |
| codex-3 | Reads queue without a bound, each adding ten seconds | yes | Holds | Fixed, 92bd8b98 |
| codex-4 | A dead sandbox is noticed only by a read | | Holds | Fixed, 92bd8b98 |
| codex-5 | An answer that arrives after a close is handed on | | Holds in part | Fixed, a3cd0e14 |
| codex-6 | No test reads while the opening is being written | yes | Holds | Test added, 545e61fc |
| codex-7 | A failed `docker inspect` reads as a container that is gone | | Holds in part | Fixed, 545e61fc |
| codex-8 | "One port and nothing else" says more than is enforced | | Holds in part | README; the id stands |
| codex-9 | The client's confinement is one exact string | yes | Holds in part | Rejected |
| gemini-1 | A read of a dead sandbox can answer 500, not 409 | | Holds in part | Fixed, 92bd8b98 |
| gemini-2 | Installed trees and `.git` are checked and never tested | | Holds | Tests added, a3cd0e14 and 545e61fc |
| gemini-3 | The ten-second bound is untested | yes | Holds | Test added, 92bd8b98 |
| gemini-4 | No backpressure and no cap on waiting reads | yes | Holds in part | Fixed with codex-3 |
| gemini-5 | The time-limit case could flake on a slow host | | Holds in part | Rejected |
| gemini-6 | As codex-9 | yes | Holds in part | Rejected |
| gemini-7 | As codex-6 | yes | Holds | Test added, 545e61fc |
| gemini-8 | Does anything read a view's records past the filter? | | Holds | Record corrected |

## codex-1

Run in the repository's pinned Chrome with a page naming an image, a style's
background and a frame on another host, and an image at `/readiness` on this
one. Under `sandbox` all four were requested. `/readiness` runs a scan, so a
page could also spend the host's time with the viewer's token, where a
browser adds it. Under `sandbox; default-src <the view's path> data:
'unsafe-inline'` none was, and the page's own style and image loaded. The
script and the `refresh` tag did nothing under either. `'self'` was rejected:
it still lets the page ask the API's other routes. What is left is a link the
person follows, which the README says.

## codex-2

`#destroy` turned a failure into success and `#finish` then wrote
`preview-closed`, against the comment above it. Now nothing is recorded as
closed until the sandbox is gone, and the removal is tried again. The
provider refused a second `destroy` and dropped a failure to remove the
client; both are changed. Where nothing failed, `destroy` behaves as before.

## codex-3, gemini-3, gemini-4

Confirmed by reading: the timer began when the client sent a read, so the
Nth waited N times ten seconds, and nothing capped N. Each read now has ten
seconds from when it is asked, and 32 wait at most. Gemini's consequence, a
client killed for memory, was not shown, and one body at a time removes the
question.

## codex-4

Confirmed, and the registry's own case read after the kill, which hid it. A
`docker wait` now ends the view. The case no longer reads.

## codex-5

The missing check is real. The consequence is smaller than stated: the read
was authenticated and began before the close. It is refused now, and the
closing's count no longer depends on when it lands.

## codex-6, gemini-7

Setting the view before its record is written passed everything. A vault that
holds the write now stands between the two, and a read in between must answer
409 with nothing forwarded.

## codex-7

The absence checks now read `docker ps --all`, which fails when the daemon
does. The claim that a leaked client is never looked for did not hold: the
listing includes stopped containers.

## codex-8

The client connects to one port. What the server on it fetches from inside its
own sandbox is its own doing, and the assertion's title says "by no path,
header, or request target a caller can send". The id is the spec's and stays.
The README now states the limit.

## codex-9, gemini-6

True that another unprivileged user or an added option would fail the
comparison. Rejected: that string is the client's whole confinement, a change
to it should be looked at by a person, and the fix when one is meant is one
line. Looser matching would let a weakening through beside a hardening. That
Docker might write the option differently was not shown.

## gemini-1

The gap is real in the code: the refusal could be thrown before the view's
end had settled. Whether it happens was not shown. The provider now waits for
the end before it refuses.

## gemini-2

Both hold. A run over an installed dependency is now viewed, which shows that
the check accepts a real one, and is refused once a file inside it changes. A
file planted under `.git` is a case of its own.

## gemini-5

The sandbox has 20 seconds and needs about 3. If starting took all of it the
open would fail, loudly. It passed in the full run with another session's
containers on the same machine. A longer limit is time added to every run of a
registry that runs in sequence.

## gemini-8

`telemetry.ts` reads through the filter, as `report.ts` and `outcomes.ts` do,
and every reader in `line.ts` and `run.ts` picks its causes by name. The
nightly review reads every decision, a view's included, as typed fields.
D-R32-06 did not say so; D-R32-11 does.

## The framing

Codex asks for transport, browser and lifecycle to be judged apart, and its
first, second and fourth findings show why. Gemini asks what happens when a
browser adds the token to every request to the API's address. The fetch limit
closes the part the page controls, and the README now says to add the header
under the view's path alone. A separate origin or a token that can only read
one view belongs with the unit that builds a client; no open unit does, and
the spec leaves every client out.
