# Triage of R104's external reviews, 2026-12-10

Two reviews, both `counted`, neither rerun: codex (gpt-6-astra, 34,426 input
tokens against a floor of 15,908) and gemini (gemini-4-neon-medium through the
subscription, 23,898 against 15,908). Both replies matched their manifests'
`replySha256` before their headers were prepended.

**Counts.** Codex raised 4 findings: 1 holds in part and was fixed (codex-4,
the `existsIn` half; its `discardRun` half holds and went to issue #431), 1
holds in part and was recorded (codex-2), and 2 were rejected (codex-1, which
describes no defect in the code, and codex-3, a tradeoff). Gemini raised 5: 1
holds and was fixed (gemini-1), 2 hold in part and their holding parts were
fixed (gemini-2, gemini-3), 1 holds in part and is outside the unit (gemini-4,
issue #431), and 1 holds with no consequence and was rejected (gemini-5). Parts
that did not hold: gemini-2's claim that a commit can make the other reads
throw, gemini-2's claim that `writeFiles` is never reached, and gemini-3's
claim that a null adapter fails open. Four mechanisms were raised by both
families.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| gemini-1 | The drafts-directory lookup reads a file at `.drafts` as no directory and admits the run | gemini, codex-4 | holds (run) | fixed, 0d533dc |
| codex-4 | `existsIn` "cannot throw" is not "cannot fail open"; `discardRun` can reject | codex; gemini-1, gemini-4 | holds | first half fixed with gemini-1; second half issue #431 |
| codex-2 | The registry entry exercises only the overlay | codex, gemini-2 | holds in part | recorded; no change |
| codex-3 | Both tests are bound to the prose naming each read | codex, gemini-3 | holds as a fact | rejected |
| gemini-2 | Other reads throw on commit shapes; the `named` check is tautological; `writeFiles` is never reached | gemini; first part with codex-2 | holds in part | prefix assertion strengthened, b9d8292 |
| gemini-3 | The package test misses new reads and `writeFiles`, and breaks on harmless changes | gemini; prose part with codex-3 | holds in part | `writeFiles` case added, b9d8292; rest rejected |
| gemini-4 | Vault throws late in admission skip `discardRun` | gemini; codex-4 in part | holds in part | outside scope; issue #431 |
| codex-1 | Fault injection at module boundaries cannot catch a reader that swallows a failed read | codex | the code has no such swallowing; tradeoff | rejected |
| gemini-5 | The test's `stat` catch casts `unknown` unguarded | gemini | holds, no consequence | rejected |

## gemini-1, with codex-4's first half

**Checked:** `existsIn` and `present` (`packages/api/src/workspace.ts`), and
the drafts check in `admitRun`. Then the case was run. `existsIn(d,
'.drafts/run1')`, with a file at `d/.drafts`, answered `false` on this host. A
link at `.drafts` to a directory holding `run1` answered `true`, but a link to
a directory without it answers `false`. A drafting run over a commit holding a
file at `.drafts` was **admitted** on the code before the fix (registry
assertion below, run against the old `run.ts`). The finding holds. It is not
an escaped throw but a failed lookup read as absence, which the unit's title
covers.

**Fix chosen:** a strict lookup, `entryIn`, beside `existsIn`. It answers
absent only on `ENOENT`, throws where a parent is a file or a link, and throws
on any other error. Admission calls it through `fromBase`, so a base holding a
file or a link at `.drafts` is refused as `unreadable`, naming the lookup.
Rejected alternative: mapping only non-`ENOENT` errors to throws. Windows
reports a path under a file as `ENOENT`, so on this host that version would
still have read the file as absence. Checking each parent's kind works the same
on every platform. `existsIn` itself is unchanged: its other callers want the
loose answer.

**Not applied:** gemini-1 asked for the same at the working-copy check
(`existsIn(req.workspace, …)`). That check guards a directory in the person's
working copy, which nothing writes to (drafts are never written into the
working copy), so a loose answer there admits nothing that could mix. Rejected.

**Assertion:** `I5.admission-refuses-a-base-where-drafts-cannot-go`, with a
control (nothing at `.drafts`, admitted), a file case and a link case, each
refused with no base left. Shown failing on the old `run.ts`: "a drafting run
over a base holding a file at .drafts was admitted".

## codex-4's second half, and gemini-4

**Checked:** a fresh-context read of `admitRun` and `discardRun`.
`markCandidateExpired` runs before `discardRun` in the expired-candidate
branch. `markCandidateAdmitted`, `recordDecision`, `draftingRecords` and
`recordAdmission` are not guarded. `commitRunState` runs after the record.
`discardRun` is `rm` with `force`, which still rejects on `EPERM`, `EBUSY` or
`EACCES`, possible on Windows. Both hold. None of these is a read of the base,
and a failed removal is what the out-of-scope list names: "removing directories
an earlier crash left behind". Not fixed here. No open unit owns either, so
issue #431 holds both for the amendment after the merge to place.

## codex-2, and gemini-2's first part

**Checked:** the registry entry's cases exercise the overlay alone, so deleting
another read's wrapper leaves it passing (true). The package test covers each
of those wrappers and fails with any one removed (shown before the fix: all
eight fault cases failed). gemini-2's premise was also checked: that a commit
could make the other reads throw with a directory where they expect a file. It
does not hold. `readRepoInstructions` refused directories at `CLAUDE.md`,
`AGENTS.md`, `.claude` and `.github` as `not-regular` without throwing (run),
`buildAdapterSet` answered on eleven malformed trees, and `planInstall` opens a
lockfile only after `stat` says it is a file. So no real-path construction
exists for the other reads.

**Outcome:** recorded, no change. The package test is executable, fails when
the capability is deleted, and runs in CI's api job and in `local-check full`,
so the rule that every capability claim has such an assertion is met. Counting
it in the registry as an external entry needs the api package's ordinary suite
to write a run report, and today only its paid config has the reporter
(`packages/api/vitest.config.paid.ts`). That is a CI and configuration change
outside this unit.

## gemini-2's other parts

- **The `named` check is tautological.** Holds in part. In the `directory`
  case the error text already holds the artifact's absolute path, so a bare
  `includes('spec.md')` passed without the overlay's `named` wrapper. In the
  `parent` case the error names only `notes`, so that case did catch it.
  **Fixed:** the assertion now requires the refusal to read `…over it:
  <artifact>: `, the wrapper's own prefix. Shown failing with `named` removed:
  the `directory` case refused with the message lacking the prefix.
- **`writeFiles` is never reached in the `parent` case.** Does not hold. Run:
  `hashAt(base, 'notes/spec.md')` with a file at `notes` returns `null`, and
  `writeFiles` then throws `EEXIST` from `mkdir`. The `parent` case reaches it.

## gemini-3

- **`writeFiles` is not mocked.** Holds. **Fixed:** a `writeFiles` fault case,
  and the control's list of reads now includes it. It fails on the code before
  the unit and passes after.
- **A new unwrapped read would not be caught.** Holds as a property of any test
  that lists what it covers. Rejected. Nothing short of a structural guard
  catches a read nobody has written yet, and that guard is rejected in
  D-R104-03 because it would also turn Vault errors into request refusals.
- **A null adapter from `suiteRunner` or `propertyAdapterOf` fails open.** Does
  not hold. `runnerMissing` refuses a suite check when the runner is null
  (`packages/api/src/verification.ts:155`), and `propertyAdmissionProblems`
  refuses a property check with no adapter as `unbound`.
- **Harmless changes break it (prose, the `staticAnalysis` key, module
  paths).** The prose part is codex-3, below. Moving the key or a module makes
  the test fail loudly: a fault fired in the wrong read gives a refusal naming
  another read, and the exact-message check fails. It does not pass quietly.
  Rejected.

## codex-3

**Checked:** both tests compare the read's name in the refusal. Rejected: the
entry's deliverable is a refusal that "names what could not be read", and that
name is what a person reads. A structured identifier would be a change to
`RequestProblem`, which every client reads, and the unit needs none (D-R104-04).

## codex-1

**Checked (fresh-context read):** `dependencyTrees` awaits `readdir` with no
catch. `walkTree` turns `lstat` and `readdir` failures into an `unsafe-path`
refusal, never a partial result. `treeDigest` adds no catch. No reader returns
a partial result today. The finding is a hypothetical future change inside the
readers, which this unit does not touch. Rejected.

## gemini-5

**Checked:** `stat` rejects with an `Error` that carries `code`; the same
pattern is in the R67 registry entry. No consequence. Rejected.

## Framing (item 7)

Both families said the question was partly wrong: the sharper risk is a reader
that answers "absent" for what it could not read, not one that throws. That
point produced the one real defect (gemini-1), and it is fixed for the read
where the code showed it. The remaining readers were checked for it under
codex-1 and gemini-3 and do not do it.

## Reruns and fixes

No family was rerun. Fixes, each preflighted before its commit: 0d533dc
(gemini-1), b9d8292 (gemini-2, gemini-3). Issue filed: #431.
