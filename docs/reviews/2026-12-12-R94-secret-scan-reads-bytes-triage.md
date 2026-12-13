# Triage of R94's two external reviews, 2026-12-12

Reviews: `2026-12-12-R94-secret-scan-reads-bytes-review-codex.md` (gpt-6-astra)
and `2026-12-12-R94-secret-scan-reads-bytes-review-gemini.md`
(gemini-4-neon-medium, through the subscription). Both runs counted on the
first attempt, and neither family was rerun. Before its header was added,
each reply's SHA-256 matched its manifest's `replySha256`.

Every finding was checked against the code before anything changed. Seven
of them were sent as quoted text, without the author's reasoning, to a
checker with fresh context. Where a finding could be run, it was run against
the pinned gitleaks image or with a unit test on the shipped code.

## Counts

| | codex | gemini |
|---|---|---|
| Numbered findings | 5 | 7 |
| Hold | 4 | 2 |
| Hold in part | 0 | 4 |
| Do not hold | 0 | 0 |
| A tradeoff, rejected | 1 | 1 |

Both families raised four findings:

- the seeded secret in a file's own bytes standing in for the proof (codex-1, gemini-2)
- windows splitting a secret that the scanner's own read held whole (codex-2, gemini-1)
- no case of a window the scanner still does not read (codex-3, gemini-4)
- the demonstration run through `scanTree` (codex-5, gemini-4)

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-2 | The seeded secret in a file's first read counts as the proof, so a file read no further is never windowed | both | holds; run on the pinned image | fixed |
| codex-2, gemini-1 (windows) | Cutting a file into windows splits a secret that the scanner's own first read held whole | both | holds | fixed |
| gemini-1 (reads) | A secret across a 10,000-byte read is missed | gemini | holds; the documented limit | known limit, #440 |
| codex-3, gemini-4 (refusal, pinned) | No case where a window stays unread, and no run under a pinned configuration | both | holds | strengthened |
| codex-4 | The sweep has no positive control for an allowlist that reads the secret | codex | holds | strengthened |
| gemini-3 | A read-only file throws while the proof is laid | gemini | holds in part: the copy holds; the rename in a read-only directory is R95's | fixed (copy); R95 (#376) |
| gemini-4 (other gaps) | Allowlist forms and a binary-prefixed link are not covered, and the assertions are brittle | gemini | holds in part | two forms added; the rest recorded |
| gemini-5 | A match on a window's leading newline maps to line 0, and the location is not spread | gemini | holds in part: line 0 occurs only under a pinned rule; the spread does not hold | fixed (line) |
| gemini-6 | A duplicate-case allowlist is refused with the line-target message, and `[[allowlist]]` is not unpacked | gemini | holds in part: the message holds; gitleaks will not load `[[allowlist]]` | fixed (message) |
| codex-5, gemini-4 (demonstration) | The demonstration needs `scanTree` to accept a line allowlist | both | a tradeoff | rejected |
| gemini-7 | The tree is copied up to three times, and windows multiply files | gemini | a tradeoff, failing closed | rejected |

## codex-1, gemini-2: the seeded secret in a file's own bytes

**Checked.** `provedAt` matched the proof's fingerprint, which is the rule
and the value. It did not check where in the file the finding sat.

**Run.** On the pinned image, a file holding `TOKEN=<seed>` on line 1,
padded to 10,000 bytes, then a zip's bytes, then the proof tail is reported
at `trap.txt:1` alone. gitleaks stops at the zip's bytes, but that line-1
finding still proved the path. The unit test
`a file that holds the seed in its own bytes ...` reproduces this: on the
shipped code the file is reported at line 1 only.

**Fix.** `layProof` now returns, for each file it wrote, the line on which
the runtime's own secret starts. `provedAt` counts only a finding on or past
that line. For a copy, that line is the file's newline count plus 2: the
file's own bytes end on line n+1, and the proof's leading newline closes that
line. For a seeded file it is line 1.

On the pinned image, a 299-newline file with the tail reports lines 301 and
302, which confirms the n+2 rule before anything relies on it.
`READS_THE_BYTES` now holds the trap file and expects
`trap.txt:1, trap.txt:3`.

**Rejected:** gemini-2's other option, a fresh random token for each scan.
The proof's fingerprint is part of the scanner's declaration, and the token
is derived so that no scan of the source reports it. The line check closes
the hole without changing either of those.

## codex-2, gemini-1: windows that split what the scanner's own read held

**Checked.** `windowsOf` cut a file into 9,999-byte pieces with no overlap,
then removed the file. Take a secret at bytes 9,960 to 9,999 with a zip's
bytes at 10,000. gitleaks' first read of the file reports that secret, but
the windows split it.

**Run.** The unit test `a secret the scanner reads whole before it stops ...`
gives `edge.dat:2` alone on the shipped code, where it should give lines 1
and 2.

**Fix.** The file now stays in the copy, under its set-aside name, and is
scanned as gitleaks reads it. Its windows are laid beside it, and the
windows are what is proved. `ownFindings` maps each finding to the file's
own path and line. A window's finding that the file's own read also found,
at the same path, line and fingerprint, is reported once. The count is kept
per occurrence, so two real secrets on one line are not merged into one.

**Options weighed.** Overlapping windows (gemini-1) need a bound on how long
a match can be, and a pinned rule's expression has no such bound. Keeping
the file keeps everything gitleaks itself would report, with no bound
needed.

**What remains.** A secret split across two windows past the read where
gitleaks stops is still missed. So is a secret split across two of
gitleaks' own reads (gemini-1's unwindowed half). Both are #440, filed
before this review, and the README names both.

## codex-3, gemini-4: the refusal and the pinned configuration

**Checked.** The checker confirmed that every file in `READS_THE_BYTES`
ends up read. Removing the refusal of an unread window, or the windows'
proof, would leave the entry passing.

**Strengthened.** The entry now holds `pack.dat`: a zip's bytes first, then
a tar header at the original offset 256. The window's leading newline moves
that header to 257, which is the offset gitleaks' type check reads, so the
scan must be refused naming `pack.dat`. The whole tree is also scanned a
second time under the pinned `[extend] useDefault = true`, which runs the
pinned proof, and expects the same lines.

**Shown failing.** The refusal was removed from `proveEveryPath` and the
entry run on the pinned image (D-R94-06).

## codex-4: the sweep's positive control

**Checked.** For the nightly path, the entry fired only the line
configuration.

**Strengthened.** A sweep under the secret-target configuration must now
provision the gitleaks sandbox and must not be refused for its allowlist.

**Shown failing.** The entry was run against a `nightly.ts` that refuses
every allowlist (D-R94-06).

## gemini-3: a read-only file

**Run.** A test makes `locked.txt` mode 0444. On the shipped code it throws
`EPERM` from the proof copy on this host, and it is not refused.

**Fix.** `layProof` now streams each file into a new file of mode 0600 that
the runtime owns, counting newlines as it goes, so the copy's mode does not
matter.

**Owned elsewhere.** A file in a read-only directory fails at the rename
into `runtime-scan-set-aside` and at cleanup. That is the copy's
permissions, which R95 (#376) owns, and it is left there.

## gemini-4: the other gaps

- **Added:**
  - `[rules.allowlist]` as a single table, and `regexTarget = "LINE"`, to
    `LINE_ALLOWLIST_REFUSED`.
  - The duplicate-case allowlist is covered in `source.test.ts` with
    gemini-6's fix.
- **Not added: top-level `[[allowlists]]`.** The code refuses a line target
  there. Whether gitleaks 8.21.2 reads a top-level `allowlists` at all was
  not checked.
- **Not added: a link whose target text begins with a binary type.** Once
  written, the link's text is a file the runtime named. The same code that
  `READS_THE_BYTES` exercises with files proves it, moves it aside and
  windows it.
- **Does not hold now: brittleness to overlapping windows.** No overlap was
  added, and duplicates are removed.
- **Rejected: brittleness to message text and to `examples/policy.yaml`.**
  An assertion that the refusal names the cause is the point of the
  assertion (the R85 and R30 precedent).

## gemini-5: line 0

**Checked.** The checker found that no default rule can start a match on
the window's leading newline, which is an empty line. A pinned rule whose
expression may start on whitespace can.

**Run.** The unit test uses a stand-in rule `\s?(SEEDED-SECRET-…)` on a
window that starts with the secret. On the shipped code it gives line 0.

**Fix.** A window finding on line 1 is counted as being on the window's
first line of the file. This is a correct line, not a clamp to 1:
`own.lines + max(line, 2)` with the window's offset.

**Does not hold: the spread.** A finding's location holds only a path and a
line, so nothing is dropped.

## gemini-6: the duplicate-case message, and `[[allowlist]]`

**Fixed.** `allowlistProblem` reports an allowlist whose keys differ only in
case with the same reason as any other duplicate-case key. It no longer
reports it as a line target.

**Does not hold: `[[allowlist]]`.** On the pinned image, a configuration
with `[[allowlist]]` or `[[rules.allowlist]]` fails to load ("'Allowlist'
expected a map, got 'slice'"), so gitleaks itself refuses it.

## codex-5, gemini-4: the demonstration through `scanTree`

**Rejected.** The demonstration exists to show that the runtime's proof
passes while the line allowlist hides a token. That is why the refusal at
admission is needed. Running gitleaks directly would show only gitleaks'
behaviour, not that the proof cannot see the hole.

If `scanTree` ever refuses such rules itself, this assertion will fail and
point at the change, and the demonstration can then move to a direct
scanner run. To reverse: replace the last block of
`LINE_ALLOWLIST_REFUSED` with a direct run of the image.

## gemini-7: copies and windows

**Rejected.** The reviewer says this fails closed, and it does: a timeout or
a full disk refuses the scan.

The pinned proof must cover every path again, because pinned rules can hide
a path the default rules did not. The windows' probe could be limited to
the windows. That would save time but change no outcome, so it is left for
a measured need.
