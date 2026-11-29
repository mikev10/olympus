# Triage of the external reviews of R41, 2026-11-29

Two counted reviews: `2026-11-28-R41-enforcement-record-review-codex.md` and
`2026-11-28-R41-enforcement-record-review-gemini.md`. Findings are cited by
family and number, as each reply numbers its own.

## Counts

| Family | Findings | Hold | Hold in part | Do not hold as a defect of this unit |
|---|---|---|---|---|
| codex | 4 | 2 | 1 | 1 |
| gemini | 5 | 4 | 1 | 0 |

One finding was raised by both families: the digest exemption in the
redaction (codex-2, gemini-1). Every other finding was raised by one.

**Runs.** Codex ran once and counted. Gemini ran three times against the
same bundle. The first two ended `FAILED`, cut off at `MAX_TOKENS` with no
reply (kept as `.attempt-1` and `.attempt-2`): `gemini-4-neon` spent its
whole output limit thinking. The maintainer chose to fix the runner and run
again; the fix reached `v2` as #317 (D-TOOLING-26), and the third run
counted. A third run is past the loop's one rerun and was made on that
choice.

**Verification.** Every finding was checked two ways before any change: by
a subagent with no knowledge of who wrote the code, given the claims as
quoted text and the files, and by a test constructing the case, run against
the code as reviewed. The subagent confirmed six claims and called two
partly right; no test disagreed with it.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A stop between a stored bundle and its place hides the attempt | codex | holds | fixed |
| codex-2, gemini-1 | A 64-hex credential used as a file name passes the digest exemption unredacted | both | holds | fixed |
| codex-3 | An unreferenced bundle can be adopted by a later attempt on a later resume | codex | holds in part | fixed in part; limit recorded |
| codex-4 (unnumbered) | A tooling test's runtime assertion is tautological | codex | does not hold as a defect | none |
| gemini-2 | Two byte-identical bundles collapse to one in the listing | gemini | holds | fixed |
| gemini-3 | `gateRecorded` undercounts a committed name-only failure | gemini | holds in part | fixed |
| gemini-4 | Approval waits are paired by `decidedAt` | gemini | holds | fixed |
| gemini-5 | A provider returning no log still gets a closing of zero | gemini | holds | fixed |

All fixes are in one commit, not one per finding: three of them change the
same function in `line.ts` and all share one test file. The commit names
each.

## codex-1: a stored bundle with no place is hidden

**Checked.** `LocalVault.#storeInOrder` marks, stores, then places.
`#inOrder` left out a record with a mark and no place, and `readEvidence`
returned only the rest. A test wrote a bundle's file and its mark with no
place, as a stopped writer leaves them: the listing held one bundle of two.

**Verdict: holds.** The rule is right for a decision, which takes effect
only once recorded. A bundle is evidence once stored.

**Changed.** `readEvidence` lists such a bundle last, and the next
`writeEvidence` places it before its own.
`I5.evidence-stored-and-not-placed-is-listed`.

## codex-2, gemini-1: the digest exemption

**Checked.** `redactText` returned any 64-hex string unchanged, in the
Vault's writes and in `scanChangedPaths`' own call. `test/redaction.test.ts`
failed three of five cases against the reviewed code.

**Verdict: holds.** The consequence is as stated: with a rule that matches
a hex credential, a root file named exactly for it was stored as it was.
gemini-1's padded variant holds for the same reason.

**Changed.** A digest is recognised by its field, `hash` or a name ending
`sha256`, never by shape. Chosen over a list of exempt paths per record
type, which would be the field-by-field list the unit decided against.

## codex-3: adoption is not bound to the attempt

**Checked.** `storedBundle` removed a spent hash from a set held in memory,
and `resumeRun` rebuilt that set from the Vault each time. A test put an
unreferenced bundle with passing results ahead of a committed failing one,
stopped the second build, and resumed: the reviewed code adopted it and the
task's own checks never ran.

**Verdict: holds in part.** The mechanism is as described. The reviewer's
own sequence needs the task's workspace changed between a stop and a
resume, which is outside what the stated party controls; a store written
before this unit, where a replay left such bundles behind, reaches the same
state without it.

**Changed.** A bundle written before one run state references for its task
is never adopted. `I2.bundle-older-than-a-committed-one-is-not-adopted`.

**Not changed.** An attempt identity in the bundle, which the reviewer
asks for, is a field on `EvidenceBundle`: a contract change this unit does
not declare. What is left open is an unreferenced bundle with nothing
committed after it, adopted by a later attempt over the same diff, base,
and base record. Recorded in D-R41-04 as a known limit. No open unit owns
evidence's identity today; see the report.

## codex-4: a tautological assertion in a tooling test

**Checked.** `scripts/review-runner/test/evidence.test.ts` asserts
`branded` equals `plain` beside a `@ts-expect-error`. `tsconfig.tooling.json`
includes `scripts/**/*.ts`, and `typecheck:tooling` runs in CI.

**Verdict: does not hold as a defect.** The compile-time property is
enforced, which is what the reviewer said would resolve it. The file is
tooling carried in the bundle's range and is not this unit's.

## gemini-2: identical bundles collapse

**Checked.** `#inOrder` de-duplicated placed hashes and the stub Vault did
not list a hash twice. A test wrote the committed bundle's own bytes again:
outcomes read one attempt.

**Verdict: holds.** It needs two byte-identical bundles, which takes every
check unstarted or equal timings; narrow, and real.

**Changed.** Evidence is listed once per write. Outcomes and
`unreferencedEvidence` compare by count.
`I2.identical-bundle-written-again-is-an-attempt`.

## gemini-3: `gateRecorded` and a name-only failure

**Checked.** `gateRecorded` derived each committed bundle's verdict with no
name findings. In the ordinary case the stored result holds the name
finding and `securityShortfall` fails it anyway; the undercount needs a
secret the base already held. A test of the two ordinary cases, a stop
before and after the gate's decision, passed against the reviewed code.

**Verdict: holds in part.** The narrow case is as described. The reviewer's
note that no entry exercised adopting a failed bundle was right.

**Changed.** A line-0 finding in a stored result is read as the name hit it
was. `I5.adopted-failure-has-one-gate-decision` covers the two ordinary
cases. The narrow case was reasoned and not run.

## gemini-4: approval waits paired by time

**Checked.** `deriveOutcomes` compared `decidedAt` strings to pair a
request with its grant. A test with a grant stamped a minute before its
request read the approval as open.

**Verdict: holds.** The unit's first record classed this as measuring a
wait and left it; the pairing is an ordering, and the unit's own rule
applies to it.

**Changed.** Paired by the order recorded. A negative difference keeps no
sample. `I2.approval-wait-pairs-in-recorded-order`.

## gemini-5: a closing of zero with no log

**Checked.** `recordEgress` wrote `egress-closed` with 0 for a provider
that returned no log. The sandbox contract says a provider that had a proxy
and cannot read it must throw, so only a provider that started none
reaches this.

**Verdict: holds**, as the tradeoff the reviewer called it. The unit chose
the closing so stub runs would not report a gap; a closing that claims a
count nobody read is the weaker choice.

**Changed.** No closing without a log, so the opening stays reported.
`I5.sandbox-opened-and-never-closed-is-reported` gains the case. D-R41-03,
choice 2, is reversed.

## Item 7, the framing

Both reviewers called the framing appropriate. Both added the same
extension: stops inside a durable write and across more than one resume,
and repeated identical failures. Three of the fixes above came from that
extension and not from the question as asked.
