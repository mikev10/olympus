# Triage of R30's two external reviews, 2026-12-10

Reviews: `2026-12-10-R30-hosting-platform-integration-review-codex.md` (gpt-6-astra)
and `2026-12-10-R30-hosting-platform-integration-review-gemini.md` (gemini-4-neon).
Both runs counted on the first attempt; no family was rerun. Each reply's
SHA-256 equalled its manifest's `replySha256` before its header was added.

Every finding was checked against the code before anything changed. Seven
were sent, as quoted text and without the author's reasoning, to a checker
with fresh context; the rest were checked by reading the assertion each
names, and the ones that could be run were run.

## Counts

| | codex | gemini |
|---|---|---|
| Numbered findings | 6 | 6 |
| Hold | 3 | 3 |
| Hold in part | 2 | 2 |
| Do not hold | 0 | 1 |
| A tradeoff, rejected | 1 | 0 |

Raised by both families: the ordering of two statuses in one signed second
(codex-1, gemini-1); the store's record check (codex's unnumbered note,
gemini-6); and, inside the two lists of assertion gaps (codex-4, gemini-4),
the missing other-environment case, the body-read claim, and the message
match.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | Two statuses of one deployment in one signed second are ordered by arrival, so a success delivered after a failure wins | both | holds; "never reached" is overstated | fixed |
| codex-2 | A reading finished after a failed write mixes old and new evidence | codex | holds | #435, no open unit owns it |
| codex-3 | A delivery between the walk's read and the close is counted and not judged | codex | holds | #435 |
| gemini-2 | Nothing records who posted a status, so any writer of deployments can report success | gemini | holds | #436, an amendment |
| gemini-3 | Resolving a policy that omits `environments` throws | gemini | does not hold | none |
| gemini-5 | Times are compared as text | gemini | holds in part: no writer stores another spelling | fixed with codex-1 |
| gemini-6, codex note | The store checks a deploy record more loosely than the schema | both | holds, as a second check and not a bypass | fixed |
| codex-4, gemini-4 | Changes that would leave an assertion passing | both | hold in part: ten hold, five do not | ten strengthened |
| codex-5 | `some` over an empty list passes | codex | holds | fixed |
| codex-6, gemini-4 (brittleness) | An assertion matches a message's wording | both | a tradeoff | rejected |

## codex-1, gemini-1: arrival order decided between two statuses of one deployment

**Checked.** `decidingDeploy` ordered by signed time, then deployment id,
then `recordedAt`, and took the failure only on a full tie. GitHub's
`created_at` is to the second (the six captured bodies), and `recordedAt`
is the runtime's clock to the millisecond. A failure and a success of one
deployment in one signed second, delivered failure first, was judged
`working`. The unit test said so on purpose. Codex's "never reached" is
wrong: the tie branch was reached when both arrived in one millisecond.

**Options.** (a) Drop `recordedAt`: on equal signed time and deployment
the failure stands. (b) Read the status's own id as a sixth field and
order by it. (b) is exact, and changes the kind's field schema, which
A-R30-03 fixes at five: an amendment. (a) needs none and errs to the
failure. A deployment that fails and then succeeds within one second is
read `regressed` under (a); that is the conservative side of a case
nothing GitHub signs can settle.

**Changed.** (a). `decidingDeploy` no longer reads `recordedAt`. The unit
test was written first and failed on the old code (`expected 'success' to
be 'failure'`). `I5.plan-deploy-missing-is-not-working` gains the case
end to end: failure then success, one deployment, one second, two
recorded times, judged `regressed`. D-R30-03.

## codex-2, codex-3: the reading and the close are not one step

**Checked.** Both confirmed by the fresh-context check.
`observePlan` reads the run's observations once, skips any entry whose
`plan-signal` is already written, and writes each remaining one alone;
`walkHistory` closes the window afterwards. `Intake.deliver` records a
signal inside the intake's serial queue and the scheduled walk runs
outside it, so nothing excludes one from the other.

**Consequence, apart from the defect.** Neither makes a failure read as
`working` without a failed write or a race, and a rollback condition is
still recorded from the later evidence. One reading can disagree with
itself. The first case existed for checks before this unit, since R8b
chose "record only what is absent"; R30 gives it a second kind of
evidence.

**Not fixed here.** A fix is one cutoff shared by the reading, the count
and the close, or a way to replace a written signal. The store is
append-only and the walk's serialization is R8a's and R22's. That is past
a review fix. No open unit owns the observation walk (the open units in
`docs/plan/STATUS.md` were read for one), so it is issue #435, which says
why. Recommended: a unit of its own, placed by the amendment after merge.

## gemini-2: who posted the status is not recorded

**Checked.** Confirmed. The extractor reads no creator and the schema has
no field for one. The captured bodies carry `creator` and
`performed_via_github_app` (null in all six) inside the signed body.

**Why it matters.** A workflow in the repository can post a deployment
status with its own token, and a change can add a workflow. A plan that
names an environment can then be satisfied by something the change wrote.
A check is pinned to its app for this reason; an environment is not.

**Not fixed here.** It needs a sixth field and a subscription key: the
field schema A-R30-03 fixed and a policy type, neither declared for this
change. Issue #436, with a proposal. Recommended: an amendment before
anyone relies on a deploy entry at `L2` or above.

## gemini-3: resolving a policy that omits `environments`

**Does not hold.** `validateSubscription` writes `environments: []` where
the key is absent and returns that copy (`validation.ts:682-684`, `:710`);
`resolvePolicy` clones the validated document, not the caller's
(`engine.ts:223`, `:232`). `frozenCopy(undefined)` would throw and cannot
be reached. Nothing changed.

## gemini-5: times compared as text

**Holds in part.** `recordSignal` writes both times with `toISOString`, so
every stored deploy record has one spelling. The store's own check admits
others. `decidingDeploy` now compares instants (`Date.parse`), in the same
change as codex-1, with a unit test of two spellings.

## gemini-6 and codex's note: the store's check of a deploy record

**Checked.** Confirmed: the environment was held only to being text, and
a `plan-signal` could say `working` beside `failure`. No path writes
either, since `recordSignal` checks the fields against the schema first.

**Changed.** `signalProblem` holds an environment to the schema's class in
both forms, and refuses a verdict on an environment that is not its
deployment's state. Tests first: three of the new refusals resolved on the
old code. Extra keys are not refused for any signal kind; that is the
store's rule for every record and not this unit's.

## codex-4, gemini-4: what would leave an assertion passing

Each was read against the assertion. Held, and strengthened:

| Assertion | Gap | Now |
|---|---|---|
| `I7.deploy-status-extracts-its-fields-only` | the captured bodies' URLs are empty, and output was watched only for them | a delivery with every unread field filled, recorded and refused, with records and output searched |
| `I5.deploy-status-state-is-closed` | the three states were compared as a sorted set | each delivery's state is matched to its own deployment and time |
| `I5.deploy-status-state-is-closed` | only a time behind the clock | a time ahead of it is refused too |
| `I7.deploy-status-starts-nothing` | the budget of one was never full | a candidate fills it, a second is refused, and the signals still pass |
| `I5.plan-environment-needs-a-subscription` | one entry per list | ungranted environments after a check and a granted one, in both lists |
| `I5.plan-environment-needs-a-subscription` | the kind's `enabled` gate | holds in part: the policy validator refuses such a policy, so admission never reaches the plan; the plan's own check is now called directly with the kind not enabled |
| `I5.plan-deploy-missing-is-not-working` | no other environment on the merge commit (both families) | a staging success on it, and production still missing |
| `I5.plan-deploy-missing-is-not-working` | the later status always had the larger id | the later status has the smaller id |
| `I3.plan-deploy-judged-from-the-store` | no delivery before the merge was recorded | one is judged from beside the runs |
| `I3.plan-deploy-judged-from-the-store` | no plan of a check and an environment walked | one is, each entry in its own form |

Did not hold, or not this unit's:

- **The unlisted id is refused "before its body is read"** (both). The
  assertion shows the body was not parsed or judged. It cannot show no
  byte was read, as both say. The route is R22's and unchanged, and
  `I4.delivery-refused-before-it-is-parsed` asserts it there. No change.
- **Prefix matching of a commit** (codex). Attribution is a lookup of the
  whole commit in a map of recorded merge commits. Not a realistic change.
- **The drafted plan's hash** (codex). `I3.locked-draft-is-the-bytes-read`
  and `I3.observe-plan-is-drafted-with-the-tests` own it.
- **The signature** (codex). `I4.delivery-refused-before-it-is-parsed` and
  `I4.webhook-secret-is-held-by-the-host` own the route's refusal of an
  unsigned or wrongly signed delivery, for every kind.
- **`written()` could catch an unrelated log line** (gemini). No such line
  exists; it would be a failure to read, not a false pass.

## What the fixes' own check found

The preflight over the fixes failed three entries. Two were the new cases themselves, written wrong: a trigger decision's source is the subscription's id, and a policy whose subscription's kind is not enabled is refused whole at admission. The third was real: the store's check first imported the class from `core`, and `I5.stale-commit-is-refused-under-contention` loads the store from source in a child process, where only type imports resolve. The class is now written out in the store, with a test that it equals the schema's. All three pass.

## codex-5: `some` over an empty list

**Holds.** The check now requires two judgements, each `missing`, with no
signal, for the named environment.

## codex-6, gemini-4: the message's wording

**Rejected.** The assertion's title says the refusal names the
environment, and the message is where it is named: a problem carries a
path, a code and a message, and no field for the environment. Matching
the path alone would let the name go. A change of wording that drops the
quotes fails the assertion, and is a one-line change to both.

## What was not asked back

- Codex and Gemini both note that a listed environment is permission to
  accept a signal and not proof one can arrive, and that a signed
  `success` proves GitHub relayed a report, not that the site works. Both
  are true and are the unit's stated limits: a signal is a delivery or it
  is nothing.
- Item 7. Codex: the framing is right, with that qualification. Gemini:
  the sharper question is who may post a status and how two in one second
  are ordered. Those are gemini-2 and codex-1.
