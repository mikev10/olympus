# Triage of R119's external reviews, 2026-12-17

Two reviews, both `counted`: codex (gpt-6-astra, 58,003 input tokens against a
floor of 33,020) and gemini (gemini-4-neon-medium through the subscription,
50,828 against the same floor). No rerun. Bundle SHA-256
`45183e643d9af59efd275a8ee4b7a97d55a5b13cd7ea6006ae42cbd9e0d9d4f5`, the value
named in the prompt file. Both replies matched their manifests' `replySha256`
before their headers were prepended.

**Counts.** Codex raised 3: 1 holds, 2 hold in part, 0 do not hold. Gemini
raised 7: 4 hold, 1 holds in part, 2 do not hold. One defect was raised by
both families (codex-1 with gemini-1). Every finding was checked against the
code by one of two verifiers with fresh context, neither told who wrote the
code. The ones that turn on what gitleaks reports were then run on the pinned
image, and the two that predict a wrong count as unit tests.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-1 | One report is counted at every read that holds its text, though the rule matched in one | both | holds in part: the count is wrong; hiding a secret behind it needs a base that already held the text | fixed |
| codex-2 | Where a match holds the secret's text twice, the last copy is taken for the captured one, and two reports merge | codex | holds | fixed |
| codex-3 | U+FFFD in a report fits the bytes of a real character | codex | holds in part: as codex-1, the count and not the bypass | fixed |
| gemini-2 | A U+FFFD cut by the end of a read refuses a tree that should be read | gemini | holds | fixed |
| gemini-3 | An empty line at a read's first byte is never tried | gemini | does not hold: gitleaks never reports that line | rejected |
| gemini-4 | The type says an old record's column is read as null, and nothing makes it so | gemini | holds | fixed |
| gemini-5 | The assertion on the real image uses only a rule whose match is its secret | gemini | holds | fixed |
| gemini-6 | The Vault takes a finding at a negative line | gemini | holds; older than this unit | fixed |
| gemini-7 | `unfound` is a set, and only the last pass's report is read | gemini | does not hold for either scanner declared | rejected |

## codex-1 and gemini-1: a report that fits more places than it was given for

**Checked.** Run on the pinned image: under `\b(…)\b`, a token among dots at
byte 100 and the same token after a letter at byte 10,100 of one line. gitleaks
reports line 1, column 101, once; with both among dots it reports it twice.
`secretStarts` returned both places either way, and a unit test of the scan
counted two findings.

**The consequence is narrower than either reviewer says.** Both have the base
inflated by an earlier accepted change. That change adds a finding by the same
count, so it is refused when it is made. It takes a base that already held the
text. The count is wrong all the same, in both directions.

**Fixed.** The places are held to how many times the scanner gave the report,
and the scan is refused where they differ. Gemini's other suggestion, to emit
no more findings than reports, was rejected: it has to choose which places, and
a wrong choice splits or merges copies where a piece reports one too. Laying
each read as its own file was rejected in D-R119-08.

## codex-2: which copy in a match is the secret

**Checked.** Run on the pinned image with codex's rule: the pair at byte 4,990
is one report whose match holds both copies, and the piece's bytes report the
second alone. `lastIndexOf` put both at the second copy, and a unit test of the
scan counted one finding. It takes a rule that can match past its own secret to
another copy of it; whether a default rule can was not checked.

**Fixed.** Every copy in the match is kept, and two reports that may be of one
copy or of two refuse the scan. Codex asks for the capture's own offset, which
gitleaks' report does not hold. A lone report is still one finding, shown at
the last copy.

## codex-3 and gemini-2: bytes that are no character

**Checked.** Both are in `past`, in opposite directions. Run on the built code:
two U+FFFD fitted `C3 A9`, and a U+FFFD whose first byte was a read's last
fitted nothing, which refused the tree. Run on the pinned image: gitleaks
reports the first as `é` and the second as one U+FFFD. Codex-3's bypass rests
on an inflated base, as codex-1's does.

**Fixed.** The text is compared character by character as the scanner decodes
it, bounded by the read. Both cases are unit tests and are in the new
assertion on the real image.

## gemini-3: an empty line at a read's first byte

**Checked.** The loop does not try it, as the finding says. Gemini marked its
confidence medium and named the run that settles it, which was made: a newline
at byte 9,999, one at 10,000, then a token, under a rule that starts with `\s*`.
gitleaks reports the line after, at column 1, and so it does with the newline
at byte 0 and at 10,000 alone. That line starts past the read's first byte and
is found. A match cannot begin on the newline at 9,999 and run on, since the
read ends there. No report reaches the case, so nothing was changed.

## gemini-4: an old record's column

**Checked.** `readBaseRun` returns the record's bytes and the reader parses
them, so an old finding's `column` is absent, not null. Nothing in any
package's source reads `column` from a stored record.

**Fixed** in the comment on the type and in A-R119-01, which now say the field
is absent there and that whoever first reads it from a record must allow for
it. Making the field optional was rejected: a new finding could then leave its
place out unnoticed. Filling it in on read was rejected: evidence bundles are
read in more places than base records, and a reader of neither exists.

## gemini-5: what the assertion on the real image leaves out

**Checked.** It ran `github-pat` alone, whose match is its secret.

**Fixed** by a third assertion,
`I5.secret-scan-report-it-cannot-place-is-refused`, on the pinned image: a match
longer than its secret, one cut by a piece, one that begins on a newline, bytes
that are no character, a character cut by a read, and both refusals. It failed
on the code as shipped. A report whose text is nowhere in the bytes cannot be
had from the real scanner, so that refusal stays a unit test.

## gemini-6: a negative line

**Checked.** `isFinding` took any whole number for `line`, and did before this
unit. No code in the runtime makes such a finding.

**Fixed**, since the same line of the check now decides by `line` what
`column` may be: a finding is at line 0 or at a line from 1.

## gemini-7: the set, and the last pass

**Checked.** gitleaks is the only scanner that declares `matches`. Its findings
and its matches are one list, so neither can hold more than the other. It
declares no `coverage`, so it runs in one pass. Semgrep runs in two and
declares no `matches`, so its findings never reach this code. The finding says
itself that both are inert. A scanner that declared both would need this
looked at; there is none, and nothing was changed.

## The fixes, and how they were proved

- `5935700a`: codex-1, codex-2, codex-3, gemini-1, gemini-2 and gemini-5. One
  commit, since the first five rewrite one function and its caller, and the
  sixth is the assertion that holds them.
- `fe720755`: gemini-4 and gemini-6.

**The first commit was made before its preflight had passed.** The run had
failed and its result was misread. The failure was
`packages/api/test/cost-bound.test.ts` going past its 5-second limit, and it
stopped the run before any registry entry. A second run failed the same way.
The test takes about 3.5 seconds by itself on the fixed code, on the code as
shipped and on `v2`'s scan alike, so the fix did not slow it: it goes over
when the package's tests run beside other work on this machine. The limit was
not changed. Preflight then passed over both fixes together, with
`VITEST_MAX_WORKERS=6`, which runs every test with fewer at once. Nothing was
pushed before that.
