# Triage of R106's external reviews, 2026-12-09

Two reviews of `2026-12-09-R106-task-id-alphabet-review-bundle.txt` (SHA-256
`256c7eab8e84fb5ff677ce2249737d01b3f45c5de872dc486d9da9c8648eaed7`), both
`counted`, one run each, no rerun:

- `2026-12-09-R106-task-id-alphabet-review-codex.md`: gpt-6-astra, 44,807
  input tokens against a floor of 22,790, echo verified. Reply SHA-256 matched
  its manifest's `replySha256` before the header was added.
- `2026-12-09-R106-task-id-alphabet-review-gemini.md`: gemini-4-neon-medium,
  through the Antigravity CLI on the subscription, nothing billed, 35,175 input
  tokens against a floor of 22,790, echo verified. Reply SHA-256 matched its
  manifest before the header was added.

**Counts.** Codex: 4 findings, 3 hold, 1 holds in part, 0 do not hold.
Gemini: 6 findings, 3 hold, 1 holds in part, 2 do not hold. Raised by both: 2
(codex-3 with gemini-3, codex-4 with gemini-2). Fixed: 6 commits covering 8
findings. Rejected: 2. Recorded with another unit: 0. Issues filed: 0.

Every finding was checked against the code by a separate agent given only the
finding and the files, and each fix that changes what an assertion covers was
shown failing against the old behaviour or the mutation the finding named
before it was committed.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-3, gemini-3 | A device-name refusal quotes the id, against the function's own comment | both | holds | fixed, 8687a4f |
| codex-4, gemini-2 | The planner text check is held to exact wording, and only the compiler's copy is read | both | holds in part | fixed, e414be6 |
| codex-1 | The security-seat assertion reads its expected id from the helper it tests | codex | holds | fixed, d0b3a91 |
| codex-2 | No id has a line break as its only bad character, so a rule matched line by line passes every test | codex | holds | fixed, b1eecce |
| gemini-1 | The registry names no separator, leading punctuation, capital or dotted device name, drafted `Review`, or hostile drafted role | gemini | holds | fixed, b767d4c |
| gemini-6 | The tests embed the direction override as a literal character | gemini | holds | fixed, 6d8b30a |
| gemini-4 | A role named for a Windows device could open a device when its file is read | gemini | does not hold | rejected |
| gemini-5 | Ids may end in a dot or name an `Object.prototype` member | gemini | does not hold | rejected |

The merge-unit skill's cap change, which rode in the range, was checked by both
families: codex found every statement of the cap at $8 and 20 runs right;
gemini agreed, and noted that adding 0.40 twenty times in floating point gives
a little over 8.00. That note is about how the skill's reader sums the ledger,
which is maintainer tooling and not this unit; recorded here and not acted on.

## codex-3, gemini-3: a device-name refusal quotes the id

**Checked.** `taskIdFault` in `packages/api/src/validate.ts` returned
`'<id>' begins with a name native Windows keeps for a device`. Its comment says
"in words that never quote it", and so does the changeset. Both families said,
and the check agreed, that the quoted text is inert there, since the alphabet
and the length have already held it.

**Changed.** The message no longer quotes the id. A unit test now asserts that
no device-name refusal contains the id; it failed against the old message. The
first version of the fix listed the device names in the message, which the new
test read as quoting `CON`; the list was dropped before the commit was pushed.

## codex-4, gemini-2: the planner text check

**Checked.** The registry entry read only `packages/compiler/roles/planner.md`.
`packages/api/test/init.test.ts` holds the examples' copy and the setup copy
equal to each other, and nothing tied either to the compiler's: the part of
gemini-2 about drift holds. The part about brittleness is a tradeoff, not a
defect: a check that the planner is told the rule has to read the planner's
words, and a rewording of that rule is a change that should meet the check.

**Changed.** The entry now holds both other copies byte for byte to the
compiler's (shown failing with one byte appended to the examples' copy), and
reads the length it looks for from `TASK_ID_MAX_LENGTH`, so the text cannot
state a length the rule does not hold. The wording check stays.

## codex-1: the security-seat assertion

**Checked.** Both the registry entry and the unit test compared the graph's
ids with `securitySeatId(longest)`. Made to return its argument, that helper
gives a seat with the review's own id, and both checks still passed.

**Changed.** Both now spell out `<longest>.security`, require every id the
graph holds to be distinct without case, and check the helper against the
spelled-out id. With the helper made to return its argument, both fail.

## codex-2: a line break as the only bad character

**Checked.** With an `m` flag added to `TASK_ID`, `safe\nnext` passed the rule,
and every negative id in the tests and the registry still failed it, because
each had another bad character on every line.

**Changed.** The unit tests now try a line feed, a carriage return, both, an
escape, a direction override and a line separator as the only bad character,
at the start, middle and end of an id and of a dependency; the registry entry
adds `hello\nnext`. With the `m` flag, the unit test and the registry entry
both fail.

## gemini-1: what the registry names

**Checked.** The unit tests named most of these cases; the registry entries did
not, and the registry is the executable claim. Each of the four mutations the
finding named (a `/` added to the alphabet, the first-character anchor replaced
by a dots-only exclusion, the device rule made case-sensitive, the device rule
applied to the whole id) and the drafted `review` compared as exact text left
every registry entry passing.

**Changed.** The id entry adds `hello/../x`, `hello\x`, `.hidden`, `-flag`,
`CON` and `nul.part`. The drafted entry's first draft also names `Review`, and
its second names a role holding the hostile text, whose retry is checked for
the code and for not quoting it. Each of the five mutations now fails a
registry entry. Resume is not asserted on its own: it reads the bytes
admission validated, through the same function (`packages/api/src/run.ts`,
the resume path), and a graph admitted before this change that the rule now
refuses stops the resume, as D-R106-01 records.

## gemini-6: a literal direction override in the tests

**Checked.** Five lines in `packages/api/test/task-ids.test.ts` and
`packages/conformance/src/registry/task-ids.ts` held U+202E as the character,
not the escape, which a reader of the source cannot see.

**Changed.** Each is written `‮`; a scan of the four changed source files
finds no bidirectional or control character left. The tests are unchanged in
what they assert.

## gemini-4: a role named for a device

**Does not hold.** A role is resolved only from the roles directory's listing:
`compileRoles` reads the directory and compiles each entry it lists
(`packages/compiler/src/compile.ts`), and admission matches a task's role
against the set of compiled roles (`admitRoles`, `packages/api/src/run.ts`).
No code opens `<roles>/<role>.md` from a task's role. A role named `con` is
refused as undefined unless a person put `con.md` in the roles directory,
which is trusted.

## gemini-5: trailing dots and prototype names

**Does not hold.** The finding itself says a trailing dot creates no collision
today: every path appends `.<iteration>` or `.security`. Every lookup by task
id into run state is guarded by `Object.hasOwn` (`packages/api/src/line.ts`,
`findings.ts`, `tamper.ts`, `packages/core/src/station/machine.ts`), and the
two that are not take the id from `Object.entries` of the same state, where it
is an own key. `__proto__` is refused by the first-character rule. Narrowing
the alphabet for a path that does not exist would refuse graphs for no
defect.
