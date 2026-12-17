# Triage of R112's external reviews, 2026-12-14

Reviews: `2026-12-14-R112-secret-across-a-read-review-codex.md` (gpt-6-astra,
`counted`) and `2026-12-14-R112-secret-across-a-read-review-gemini.md`
(gemini-4-neon-medium, through the subscription, `counted`). Each reply's
SHA-256 matched its manifest's `replySha256` before its header was
prepended. Neither family was rerun.

**Counts.** Codex raised 3 findings: 2 hold, 1 holds and is not taken (a
tradeoff). Gemini raised 5: 2 hold, 1 holds in part, 1 holds and is not
taken (fail-closed, recorded), 1 holds and is not taken (a tradeoff). None
did not hold. Three were raised by both families: codex-1 with gemini-2,
codex-2 with gemini-1 part 4, codex-3 with gemini-4. Every finding was
checked against the code by a fresh-context verifier and, where it could
be, by running it.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-2 | One long line holding a secret twice, one found only by the file's reads and one only by a piece, is reported once, so an added second copy is not a new finding | both | holds | known limit, issue #451; README and D-R112-03 wording corrected (gemini-2's part) |
| codex-2 / gemini-1.4 | No test is sensitive to a piece's bytes; an unread piece is never refused against the pinned image | both | holds | fixed: tar-mark piece refused in the registry entry |
| gemini-1.1-1.3 | The registry entry never exercises the dedupe, newline counting before a piece, or the 5,000-byte edge | gemini | holds in part: true of the entry, the api tests cover all three | fixed: each added to the entry against the pinned image |
| gemini-3 | A piece's leading newline can make a whitespace-led match report one secret at two lines, or a match the file does not hold | gemini | holds in part: real, and the extra finding fails closed | recorded (D-R112-05, D-R112-07); not changed |
| codex-3 / gemini-4 | Exact assertions on probe counts, piece names and the 5,001-byte negative make harmless restructuring fail | both | holds, a tradeoff | not taken |
| gemini-5 | The entry casts `JSON.parse` to `CheckResult` without checking `findings` is a list | gemini | holds, fails loudly already | fixed: checked to be a list |

## codex-1 / gemini-2: a second copy on one long line is masked

**Checked.** `ownFindings` (`packages/api/src/scan.ts`) keys a finding on
path, line and fingerprint and keeps, per key, the largest count any one
reading found. `newFindings` (`packages/adapters/src/security.ts:591`)
counts findings by fingerprint. The verifier confirmed both from the code.
Codex's construction: on a 20,000-byte line, one occurrence whole in the
file's second read and cut by the end of the piece across byte 10,000, and
an added occurrence across byte 10,000, whole only in that piece. Each
reading finds one, so one is reported, before and after the addition.

**Verdict:** holds. Gemini's part, that the README and D-R112-03 state the
condition too narrowly (the first occurrence need cross no boundary), holds
too. The consequence: a copy of a secret the base already holds, added on
the same line, is not a new finding. Before R112 the added copy was not
found at all, so this is not a regression, and the secret is already in
the base.

**Outcome.** The fix both reviewers name, a location finer than a line, is
a change to `Finding.location`, a contract type, so it is an amendment
first and not a review fix. No open unit owns a finding's location: filed
as #451. The README's "What these checks do not show" and D-R112-03 now
state the condition as it is, with the base comparison it defeats
(a2bbec6e).

## codex-2 / gemini-1 part 4: no byte-sensitive unread-piece test

**Checked.** The api test of an unread piece hides it by path
(`hiding` in `packages/api/test/scan.test.ts`); the registry entry had no
unread piece. A probe that laid seed-only files at the piece paths would
have passed every test.

**Verdict:** holds. **Fixed** (b2585c2a): the entry scans a text file
gitleaks reads whole whose piece across byte 10,000 holds `ustar` at the
piece's offset 257 (the file's 5,257), and requires the scan refused
naming the file. With the pieces' probe removed the entry fails: "a file
whose piece the scanner does not read was scanned".

## gemini-1 parts 1 to 3: the entry's coverage

**Checked.** The entry expected line 2 for every token, held no token in
both a read and a piece, and no long match. The verifier found the api
tests cover all three: the dedupe ("both", "edge", "twice"), lines through
newlines before a piece (lines 4 and 3), and the 5,000-byte edge.

**Verdict:** holds in part. **Fixed** (b2585c2a) all the same, since the
README's claim is the registry's to hold against the pinned image: ten
lines before every token; `notes/both.txt`, whole in the first read and in
the next piece, reported once; and, under pinned rules that match exactly
5,000 and 5,001 bytes, a 5,000-byte match starting on the piece's first
byte past its newline and one starting on the last byte before the
boundary are each reported, and a 5,001-byte match across the boundary is
not. Each was shown failing with its mechanism removed: the dedupe (both
reported twice), the newline count (lines 2 for 13 and 12), and a piece
cut to 100 bytes (only `high.txt` reported). The long rules are spelled
out: gitleaks 8.21.2 refused `(?:K{1000}){5}` ("invalid repeat count") and
reported nothing for a match of one character repeated, both run against
the pinned image.

## gemini-3: a piece's leading newline

**Checked.** A piece starts with the runtime's newline, and a finding on a
piece's first line is clamped to the line after it. The verifier confirmed
the mechanism and corrected its detail: a rule whose match may begin with
whitespace, matching a real newline before a secret, gives the file's own
read the line before the secret and the piece the secret's own line, so
one secret is reported twice.

**Verdict:** holds in part. The extra finding is the fail-closed side: a
finding reported, never one lost. Closing it by dropping a piece's
first-line matches would lose a match of exactly 5,000 bytes whose rule
takes optional leading whitespace, the stated limit at its edge. Recorded
in D-R112-05 and D-R112-07; not changed. R94's windows have the same edge.

## codex-3 / gemini-4: exact assertions

The api test lists every probe's tree exactly, as R94's did, and the limit
test requires the 5,001-byte match to stay unreported. Both are deliberate:
the listing is what shows each probe laid what it should, and the negative
pins that the README's limit is the one the code lays. A later, stronger
reading changes them on purpose. **Not taken.**

## gemini-5: the stored result's shape

`findings ?? []` failed closed already: an empty list fails the comparison.
**Fixed** anyway (b2585c2a): the entry checks `findings` is a list before
reading it.

## Framing (item 7)

Both reviewers called the question right and said it missed the base
comparison: whether an added occurrence stays distinguishable from one the
base holds. That is codex-1 / gemini-2, and #451.

## Acceptance after the fixes

`node scripts/local-check.ts preflight I5.secret-scan-reads-a-secret-across-a-read-boundary`
passed on the fixes (a first run timed out in `api`'s `cost-bound.test.ts`,
a known local timeout under parallel lanes; the rerun passed).
`node scripts/local-check.ts full` is rerun once after the last fix.
