# Triage of the external reviews of R65, 2026-11-28

Two reviews, both `counted` on their first run; neither family was rerun.

- **codex** (gpt-6-astra): 4 findings. 4 hold. 0 do not hold.
- **gemini** (gemini-4-neon): 8 findings. 4 hold, 3 hold in part, 1 does not
  hold.
- **Raised by both families:** 3 (codex-1 with gemini-1, codex-2 with
  gemini-2, codex-4 with gemini-3).
- **Outcome:** 8 fixed on the unit branch, 2 recorded as known limits, 2
  rejected in the part that did not hold. Nothing needed a contract change, a
  gate path the unit had not declared, or work past the out-of-scope list.

Each finding was checked against the code by a reader with no part in writing
it, given the finding's text and the files it cites; three were also run.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | An endpoint path that answers without a credential passes any key, and the key then reads as checked | both | holds | fixed, 36bee14 |
| codex-2, gemini-2 | A bare 400 is taken as the Codex key's acceptance, whatever sent it | both | holds; the oversized-key construction does not | fixed, 1b1c315; the quota case is a known limit |
| codex-3 | A key pasted into `keyCheckPath` is printed in the refusal | codex | holds | fixed, 3ba39d3 |
| codex-4, gemini-3 | That the executable prints the unchecked notice is asserted by matching source text | both | holds | fixed, e2ca8dd |
| gemini-4 | A key holding CR or LF is printed through the error's message | gemini | does not hold | rejected |
| gemini-5 | The paid test's "does not print the key" looks for a key the check was never given | gemini | holds | fixed, 3587f4d |
| gemini-6 | An optional `keyCheckPath` lets a rejected key start; the local-upstream notice misleads | gemini | holds in part: the notice | notice fixed, 3ba39d3; the optional field rejected |
| gemini-7 | `probeEndpointKey` builds its URL unguarded and trusts its caller for the origin | gemini | holds in part: no retargeting is possible; the guard was the caller's | fixed, 36bee14 |
| gemini-8 | The empty-body assertion passes for `[]`, `123`, `true` | gemini | holds | fixed, 1b1c315 |
| item 7, both | An answer the provider controls cannot prove a later model call is accepted | both | holds, as a limit of any such check | known limit, D-R65-10 |

## codex-1, gemini-1: a path that answers anybody

**Checked.** `probeEndpointKey` sent one `GET` with the key and accepted any
2xx. With `keyCheckPath` naming a path the endpoint answers without a
credential, a rejected key was accepted and `checkStartup` returned no notice,
so the key read as checked. Confirmed by reading; the operator's declaration
was all that said the path asks for a key.

**Options.** (a) Leave it and say so in the README. (b) Send a made-up key
first and require a refusal. (c) Send a request with no credential first and
require a 401 or 403. (a) leaves "checked" resting on a sentence. (b) depends
on what a provider does with a key of the wrong shape, which varies, and adds
a failed sign-in to every start. (c) is the same method and path, spends
nothing, and has a second effect worth having: the key is never sent to a
path that did not ask for one.

**Changed.** (c). The first request carries no credential; anything but a 401
or 403 refuses, naming the path and what to do. The assertion failed against
the old probe with "start-up asked the endpoint 1 times, not twice", and now
covers six statuses an open path might give and that the key is not sent to
any of them. A path that needs some credential and accepts any is still
passed; that is recorded in D-R65-10.

## codex-2, gemini-2: a bare 400

**Checked.** `probeCodexKey` accepted the status 400 and discarded the body.
Confirmed by reading. gemini's construction, an oversized key refused with a
400 by something in front of the provider, was run on 2026-11-28 with made-up
keys of 20 KB and 70 KB: both were answered 500, not 400, so that
construction does not produce an acceptance today. The defect stands without
it: nothing tied the 400 to the provider's own refusal.

**Changed.** A 400 is an acceptance only when its body, read to at most 8 KB
and never printed, is JSON whose `error.code` is `missing_required_parameter`
and whose `error.param` is `model`: the body both real keys were given on
2026-11-28 (D-R65-07). Any other 400 is a key that could not be checked. This
reverses C9 in D-R65-07, which chose the status alone. The assertion failed
against the old probe with "the host would start although the Codex provider
answered 400 with the body \"\"", and covers eight bodies that are not the
provider's.

**Not changed.** gemini's further case, a key on an account with no credit
passing the check, is the limit D-R65-07 already records: out of scope, and
the first run finds it.

## codex-3: a key in the wrong field

**Checked.** `parseEndpointFile` put `JSON.stringify(keyCheckPath)` in its
refusal, which `checkStartup` lists and the host prints. Confirmed.

**Changed.** The refusal no longer shows the value and says why. The registry
assertion and a unit test place the key in the field and require that it is
not in the refusal. The driver's own configuration check prints refused values
of its fields the same way; that predates this unit and is not changed here.

## codex-4, gemini-3: the notice asserted from source text

**Checked.** The assertion read `main.ts` and looked for the loop's text.
Confirmed: a commented-out loop, an emptied write, or unreachable code all
kept it passing. D-R65-06 had recorded this as a choice and rejected the
alternative as costly; both families independently called it insufficient.

**Changed.** `I9.packaged-host-runs` already starts the installed host. The
host it starts now holds an endpoint key with no declared check, and the
assertion requires the notice on stderr before the listening line, without
the key in it. With the loop deleted from `main.ts` that assertion fails. The
source-text check is removed.

## gemini-4: a key with a line break

**Checked, and run.** `failure()` returns an error's `cause.code` or its
`name`, never its message. With a key holding CR and LF, `fetch` throws a
`TypeError` whose message does hold the header value, and the refusal reads
"could not be reached (TypeError)": the key is not printed. **Does not hold.**
The wording is inexact for that case, since nothing was sent; the host still
refuses, naming the variable. Not changed.

## gemini-5: the paid test's redaction check

**Checked.** Both paid tests passed a made-up key to the check and then
required the real key's absence. Confirmed.

**Changed.** Each now requires the absence of the key it gave, and of its
first eight characters. The earlier test of the model key is in the same file
and had the same line; it is tightened with it, and the check it tests is
untouched.

## gemini-6: the optional field, and the local notice

**The optional field: rejected.** The unit's entry requires it: "A file that
names none is accepted and reported as unchecked at start-up, never as
checked." An endpoint with no request known to spend nothing has nothing to
declare. Surfacing the unchecked state through the API is a reasonable
addition and is not in this unit's deliverables.

**The notice: holds.** A keyed endpoint on a local upstream cannot declare a
check and was told only that its file "names no keyCheckPath". It now has its
own line, saying the upstream is local.

## gemini-7: the URL built in the check

**Checked.** No upstream the driver's check accepts, joined to a path the
host's grammar accepts, yields a URL on another origin: the driver requires
`new URL(value).origin === value` over https, and the path grammar admits no
`@`, `?`, `#`, `%`, `:` or dot segment. So no retargeting through the host.
What held was the smaller part: the function is exported and guarded nothing
itself.

**Changed.** The check now parses its URL in a guard and refuses, sending
nothing, unless it is https, on the given origin, and unchanged by parsing.
Five such inputs are asserted.

## gemini-8: the empty-body assertion

**Checked.** `Object.keys(... as object).length` is zero for `[]`, `123`,
`true` and `""`. Confirmed.

**Changed.** The assertion requires the body to be exactly `{}`.

## Item 7, both families: the framing

Both said that a party controlling the provider's answers can make any such
check pass, so the check cannot prove the property the prompt asked about.
That is right, and it bounds what this unit claims: start-up shows that the
provider the key belongs to answered as it answers an accepted key, on the
day it was asked. gemini added that the sharper questions were whether an
unchecked key can read as checked and whether the assertions run the host,
which its findings 1 and 3 then answered. Recorded in D-R65-10.

## The bundle

`2026-11-28-R65-startup-keys-review-bundle.txt` is committed beside this
file, and its SHA-256 is the one in the prompt's first paragraph.
