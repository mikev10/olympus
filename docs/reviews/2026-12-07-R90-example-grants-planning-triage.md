# Triage of the external reviews of R90, 2026-12-07

Two reviews, both `counted`, no rerun. Codex (gpt-6-astra): 78,799 input
tokens against a floor of 49,891. Gemini (gemini-4-neon, API, flex tier
after one HTTP 503): 70,701 against the same floor. Each reply's SHA-256
matched its manifest's `replySha256` before its header was added.

The range ran from `reviewed/R62` and carried three tooling changes beside
the unit, so nine of the fifteen findings are about tooling R90 did not
write.

**Counts.** Codex, 5 findings: 3 hold, 2 hold in part, 0 do not hold.
Gemini, 10 findings: 6 hold, 3 hold in part, 1 does not hold. Three
findings were raised by both families (codex-1/gemini-1, codex-2/gemini-2,
codex-5/gemini-5), and codex-3 and gemini-4 are two halves of one gap.
Applied on the unit branch: 5 findings, in 2 fixes. Recorded with an owner
outside the unit: 9. Rejected: 1, and parts of 2 others.

How each was verified: the unit's findings by building the reviewer's
construction and running the assertion against it; the tooling findings by
a subagent with fresh context, given each claim and the files and not told
who wrote them, whose answers are cited below as "read".

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-3 | The assertion does not hold the egress of `builder`, the role a planner seats tasks under | codex | holds | fixed (D-R90-07) |
| gemini-4 | The assertion does not hold the planner's and critic's tools, budget, ceiling or grants; the cost check is only "higher" | gemini | holds | fixed (D-R90-07) |
| codex-5, gemini-5 | The control deletes a line of text, so the same grant in block YAML breaks it | both | holds; codex-5's second part (a budget regex in `init.test.ts`) holds and is not changed | fixed (D-R90-07); second part rejected |
| gemini-6 | `init` says the second family makes drafting independent, and the plan critic is not among its seats | gemini | holds | fixed (D-R90-08) |
| gemini-10 | `plan-critic` is granted `Write` and `**` though its role says it changes nothing | gemini | does not hold as a widening | rejected |
| codex-1, gemini-1 | A review kept from the command-line route is never checked for which model answered | both | holds | tooling, not this unit |
| codex-2, gemini-2 | That route's parser reads missing or unfamiliar activity records as "no tools used" | both | holds in part | tooling, not this unit |
| codex-4 | After a timed-out flex request the printed cost covers only the request that answered | codex (a note in gemini's) | holds in part | tooling, not this unit |
| gemini-3 | Merging several ids does not require the second pull request's checks to have run on the `v2` the first merge made | gemini | holds in part: not new with several ids | tooling, not this unit |
| gemini-7 | An `AGY_BIN` that names no file is turned into a skip, and the paid call goes ahead | gemini | holds | tooling, not this unit |
| gemini-8 | `run-review` still says Gemini runs no local tool | gemini | holds | tooling, not this unit |
| gemini-9 | The command-line route has no output limit and reads no finish reason; its input ceiling rests on one measurement | gemini | holds | tooling, not this unit |

Also checked, from the prose of the replies: Gemini's remark that the two
role files are held only by `existsSync` does not hold. Admission compiles
the roles directory and answers `role-undefined` for a role the policy
names with no file (`packages/api/src/run.ts:856`), and the byte-for-byte
test holds their contents to the examples'.

## The unit's findings

### codex-3: the listed role's egress

Checked by setting the builder's egress to `[example.com]` in
`packages/api/setup/policy.yaml` and running the assertion: it passed. The
defect is as stated. The consequence is narrower than "a drafted task now
has network permission" suggests: the same edit gives every supplied graph's
build task the same reach, so it is a widening of the default, not of
planning. It is still the role the bound hands a planner, and the default
is this unit's. Fixed: every role `planning.roles` lists must have no
egress. After the fix the same edit fails with "lets a planner seat a task
under builder, whose egress is [\"example.com\"], not none".

### gemini-4: the planning seats' other fields

Checked by adding `Bash` to the planner's tools, and separately by raising
its `maxCostUsd` to 100: the assertion passed both times. Fixed by
comparing each seat's whole scope, apart from `stations`, with the drafting
seat of its kind, which is the choice D-R90-04 recorded. Both edits now
fail and name the differing scope. The reviewer's other route, a literal
per field and an exact dollar difference, was checked and not taken: the
comparison fixes the budgets from the policy side, and the number of
attempts `plan` allows is another unit's to change. The autonomy ceiling it
names is also held by `examples.test.ts`, which this unit extended to the
two seats.

### codex-5, gemini-5: the control and the file's spelling

Checked by writing the grant in block form: the assertion failed, loudly,
with "the policy without its planning key does not load". Fixed: the
control now starts the run under the loaded policy with `planning: null`,
which is what an absent key resolves to. The block form passes.

Codex's second part, that a regular expression in `init.test.ts` breaks if
a budget's fields are reordered, describes the test as it has stood since
R36b; this unit added one seat's name to its list. It fails loudly on a
reorder and never passes wrongly, and rewriting another unit's test is not
a review fix here. Not changed.

### gemini-6: the offer of a second family

Checked by reading what `init` writes and prints. The sentence stood, and
with planning granted it was untrue of a run that drafts its plan. The
record had chosen to narrow two phrases and leave the seats (D-R90-05);
the reviewer's reading shows that left the claim standing. Both remedies
were checked against the code, and adding the seat is the stronger for the
rule that a reviewer never shares its author's family. Fixed, with the
existing assertion and test changed first and seen failing (D-R90-08).
This reverses part of a recorded decision and changes which seats bill an
OpenAI account for a person who turns the second family on, so it is named
at the merge gate.

### gemini-10: the plan critic's `Write`

The grant is there and equals the spec critic's and the test critic's. It
widens nothing: a critic's tree is mounted read-only whatever its policy
scope says (`packages/api/src/drafting.ts:1103`, `mode: 'ro'`;
`packages/api/src/line.ts:1202`). What a critic is granted is also the
drafting seats' to decide and outside this unit. Rejected.

## The tooling findings

None is in R90's scope, and tooling changes reach `v2` through a pull
request of their own. Each is recorded in `docs/decisions/R90.md`
(D-R90-09) with that owner. Read results:

- **codex-1, gemini-1, holds.** `scripts/review-runner/agy.ts:219` takes
  any string for the model, or none; `scripts/run-external-review.ts:1355`
  stores it; `outcomeOf` (`scripts/review-runner/evidence.ts:178`) never
  reads it. The triage skill's line telling a triager to say the reported
  model "is the model asked for" (`.claude/skills/triage-review/SKILL.md:145`)
  states something nothing enforces.
- **codex-2, gemini-2, holds in part.** The parser skips unparseable lines
  and unfamiliar event names and requires no step records, so a stream of a
  start and a result reads as no tools. Within a step record it fails the
  other way: an unknown or missing step type counts as a tool. Gemini's
  reading of the test at `agy.test.ts:124` is not right about its purpose,
  and right that it shows the behaviour.
- **codex-4, holds in part.** A timed-out attempt is recorded in the
  manifest; the printed cost uses the answering request alone and nothing
  says it may be incomplete.
- **gemini-3, holds in part.** No condition requires a pull request's
  checks to have run on the current `v2`, for one id or several, so this is
  not new with the list. The list's own sentence promises more than the
  sections check, and section 1 runs before the first fetch.
- **gemini-7, gemini-8, gemini-9, hold.** As stated; for gemini-9 nothing
  looks for the client's truncation marker or a finish signal.

Neither family was reviewed through the command-line route, so none of
this bears on whether these two reviews count.
