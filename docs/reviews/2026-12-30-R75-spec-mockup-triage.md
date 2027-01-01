# Triage of R75's external reviews, 2027-01-01

Reviews: `2026-12-30-R75-spec-mockup-review-codex.md` (gpt-6-sol, `counted`) and `2026-12-30-R75-spec-mockup-review-gemini.md` (gemini-4-neon, `counted`), both of bundle `2026-12-30-R75-spec-mockup-review-bundle.txt`, SHA-256 `68898edd23fe02e44160d87d469f724393fd4d25de7509c7125333b26d64d528`. Each reply matched its manifest's `replySha256` before its header was added. Gemini ran three times: twice `FAILED` with HTTP 402 before any model ran, since the prepaid balance was empty, and once `counted` after the maintainer topped it up.

Each finding was checked by a subagent with fresh context, given the finding's text and the cited files, and then against the code. What could be run was run.

## Counts

- codex: 7 findings. Holds: 0. Holds in part: 5 (codex-1, codex-2, codex-4, codex-5, codex-6). Does not hold: 1 (codex-3). Framing, no defect: 1 (codex-7).
- gemini: 9 findings. Holds: 5 (gemini-2, gemini-3, gemini-4, gemini-7, gemini-9). Holds in part: 4 (gemini-1, gemini-5, gemini-6, gemini-8).
- Raised by both, in whole or in part: 3 pairs (codex-2/gemini-4, codex-5/gemini-2, codex-6/gemini-5).
- Found at triage, raised by neither: 1.

## Table

| Finding | Restatement | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| gemini-1 | A draft file is read through links and special files on the host | gemini | holds in part: it needs a seat that can make a link, which the shipped policy's tools cannot | fixed, a8ce1ee1 |
| gemini-2, codex-5 (spec exit) | Approve, reject and standing at L2 under an `auto` cell are covered by no test | both | holds; codex's L3 case does not, since a drafted exit is never `auto` at L3 | fixed, a8ce1ee1 |
| gemini-3 | `transition` given no `mockupOwed` reads it as none owed | gemini | holds; both callers on the line pass it | fixed, a8ce1ee1 |
| gemini-4, codex-2 (width) | Wide characters run past the picture's edge | both | holds | fixed, a8ce1ee1 |
| codex-2 (direction) | Right-to-left letters are drawn in another order than stored | codex | holds in part: inside the label alone | rejected |
| gemini-5, codex-6 | The picture scanner misses a second root, a doubled attribute and text after the root; a newline between tags fails it | both | holds in part: an open bracket inside a text node was already refused | fixed, a8ce1ee1; the newline rejected |
| triage-1 | The scanner's attribute pattern has no digits, so it refuses the runtime's own `x1`, and no generated part draws one | neither | holds | fixed, a8ce1ee1 |
| gemini-7 | An undeclared key is whole and raw in a problem's `path` | gemini | holds, low | fixed, a8ce1ee1 |
| codex-5 (the rest) | An unknown kind, a malformed stray, drawing order, a wrong draft hash | codex | holds in part: the wrong hash is asserted by `I3.approval-binds-the-draft-hash` | fixed, a8ce1ee1, but for the hash |
| gemini-8 | The contract table is checked at three stations; a read at `build` is untested; a cast in the entry | gemini | holds in part | stations fixed, a8ce1ee1; the others rejected |
| codex-1 | The spec critic is given the mockup without the grant | codex | holds in part: it is what the spec states; two comments overstated | comments fixed, a8ce1ee1 |
| codex-4 | A build contract without the grant passes the table check | codex | holds in part: no such contract can reach the line | rejected |
| gemini-6 | Two assertions rest on prose | gemini | holds in part: the first does not, the second fails loudly | rejected |
| codex-3 | A label is escaped twice | codex | does not hold | rejected |
| codex-7, gemini-9 | The framing | both, differently | codex: as codex-1. gemini: entry types and agreement at the gate, which are gemini-1 and gemini-2 | answered there |

## Fixed

The fixes are one commit: five of them share `packages/conformance/src/registry/mockup.ts`, and splitting them would leave commits whose entries fail. Each was seen failing with what it names removed.

### gemini-1: what a drafter's workspace holds

Checked: `fileAt` is `readFile` and `sizeAt` is `stat`, and both follow links. The workspace is a bind mount with nothing between the container and the read, so a link made inside is there when the host reads. The shipped policy gives the spec drafter `Read` and `Write` and no command, and neither makes a link, so it takes an operator's wider grant or a harness that misbehaves. `origin/v2` reads the other parts the same way.

Changed: every file a drafter wrote is read by `draftFileAt`, which takes only a regular file reached through no link (`regularFileIn`, already in the workspace module). Anything else is `missing`, and at `test-design` a drafted path that cannot be read is now a problem where it was passed over in silence. The reader the lock uses over the base is not changed. Options: the mockup alone, which leaves the same hole one line away in the same loop; or `O_NOFOLLOW` and a bounded read, which Windows does not have and which closes a race that is not there, since the sandbox is destroyed before the read. Seen failing: reading without the check, the linked case of `I5.mockup-asked-for-is-owed` does not go back.

### gemini-2, codex-5: the three sites beside the line

Checked: below L2 a drafted exit is a person's whatever the cell says, so no entry noticed the escalation removed from `approveStation`, `rejectDraft` or `standingOf`. gemini's remedy, an `auto` cell at L1, would not have noticed either. No stub run is admitted above L1 (D-R19-11).

Changed: `I5.mockup-holds-the-spec-exit-for-a-person` reads the run's own records with the admission's level as L2, and asserts the standing, the rejection and the approval, and that a run that asked for none stands open and takes no approval. Each of the three removed fails it by name.

### gemini-3: an absent answer

Checked: both callers that reach the exit pass the admission's value, so nothing was open. The neighbour fields read absent as not checked. Changed: over a drafted spec, an absent `mockupOwed` raises the exit. This replaces the first choice in `docs/decisions/R75.md`, whose reason (a run before the unit owes none) is met by the admission reader, which answers `false`. Seen failing in `station-machine.test.ts`.

### gemini-4, codex-2: characters wider than the estimate

Checked by drawing: 200 CJK characters gave a 1,660-pixel document and a line ending at 2,530 in a local browser. Changed: known wide scripts are given more room, and any line holding a character outside printable ASCII is fitted to its room with `textLength`, so its end is inside the document whatever face draws it. A wider estimate alone was rejected, since some single characters are many cells wide. The two attributes join the closed set; neither names anything outside the document. The committed picture is unchanged, byte for byte.

### gemini-5, codex-6, triage-1, codex-5, gemini-8: the entries

The scanner now refuses a second root, an attribute given twice, and any text outside a `text` element, and reads attribute names with digits; spoiled pictures assert that it does. Generated parts hold all four changes, and each string is looked for after the one before it. The owed cases gain an unknown kind and a link. The stray mockup of a run that did not ask is no longer a valid part. The contract table is checked at every station but `build`.

### gemini-7, codex-1

A key that is long or not a plain name is cut and quoted in the path as it is in the message. Sibling parts echo keys whole, as they did before this unit; only the drafter that wrote the key reads them back. The header of the registry file and a comment in `drafting.ts` now say "after the spec critic".

## Not changed

- **codex-3.** `line` passes the raw text on and uses the escaped text to measure alone. Drawn: a U+202E is written with one backslash, as `draft` writes it.
- **codex-1, the access itself.** `docs/plan/R75-spec-mockup.md:240` has the spec critic read the mockup with the rest of the draft. "The builder alone" is said of who is given it afterwards.
- **codex-2, direction.** Drawn in a browser, only the label's own letters reorder; the number, kind and change stay where they are. It is how those scripts are read, `draft` prints them the same way, and the spec asks that no string be unseen, not that a right-to-left one be drawn backwards.
- **codex-4.** The line uses the one built-in table, so losing the grant takes a source edit, and `I4.mockup-reaches-the-builder-alone` fails on it.
- **codex-5, wrong hash.** `I3.approval-binds-the-draft-hash` asserts it on the same code path, and this unit's entry asserts that the hash covers the mockup.
- **codex-6, a newline between tags.** The picture is compared byte for byte with a committed one, so layout is not free to change unnoticed in any case.
- **gemini-6.** The role's text does not travel in the fields the first assertion searches. A reworded attempt number in the second makes the entry fail, never pass.
- **gemini-8, the read at `build`.** The check above it in the same function already catches a base changed before `build`. The cast is on a test's own value.

## Seen, and already recorded

A drafter that writes no file at all ends the drive with an error from the Vault and not a draft sent back. `origin/v2` does the same, and `docs/decisions/R5a.md` records it.
