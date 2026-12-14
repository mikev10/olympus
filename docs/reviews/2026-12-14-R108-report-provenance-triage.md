# Triage of R108's external reviews, 2026-12-14

Both families counted, on bundle `3093537d…977141` (base `9a6d66e7`
`reviewed/R109`, head `f92adc45`). No rerun.

| | codex | gemini |
|---|---|---|
| Findings | 6 | 7, of which gemini-5 makes two points and gemini-7 three |
| Holds, fixed | 4 (codex-2, -3, -5, -6) | 7 points (gemini-1, -2, -5a, -5b, -6, -7b, -7c) |
| Holds, recorded with an owner | 2 (codex-1, codex-4) | 0 |
| Holds in part, not fixed | 0 | 1 point (gemini-7a) |
| Does not hold | 0 | 2 (gemini-3, gemini-4) |

Raised by both families: four defects (codex-2 = gemini-1, codex-3 =
gemini-5a, codex-6 = gemini-5b, codex-5 = gemini-2). Every finding was
checked against the code by a fresh-context reader and by the author,
and each fix was shown failing on the old code before it was trusted.

| Finding | Restatement | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-2, gemini-1 | A shard can carry another shard's entry by naming one of its own files as the entry's module | both | holds | fixed, d428bd86 |
| codex-3, gemini-5a | The records-script check ignores a computed `import()` inside a function | both | holds | fixed, 52fe4f36 |
| codex-6, gemini-5b | The permissions check accepts a dropped permission or a dropped block | both | holds | fixed, 7e998bc3 |
| codex-5, gemini-2 | One kept report whose run GitHub deleted stops the records step and refuses every report | both | holds | fixed, 3749dcbe; the cache wedge recorded |
| gemini-6 | `fork` read from `head.repo.fork`, which says nothing about this repository | gemini | holds in part (only the summary's note uses it) | fixed, a0f46250 |
| gemini-7c | Deleting the meta-test's use of the records turns no entry red | gemini | holds | fixed, cc15ae6f |
| gemini-7b | The I8 fixture casts the shard list to two entries without checking | gemini | holds (fails closed, with an unclear error) | fixed within d428bd86 |
| codex-1 | Binding a report to its job does not show its assertions ran | codex | holds; D-R108-05 | recorded, owner R50 |
| codex-4 | The producer check reads the producing step's name, not its command | codex | holds; closes nothing | recorded, owner R50 |
| gemini-7a | `readJobRecordsFile` casts after checking only the outer shape | gemini | holds in part | not fixed |
| gemini-3 | Vitest's annotations can fill GitHub's 50-per-job cap and drop the report's notice | gemini | does not hold | none |
| gemini-4 | A report cached before R108 is restored on a matching key and refused | gemini | does not hold | none |

## Fixed

### codex-2, gemini-1: an entry relabelled as another file's

Checked: `localReconciler` compared the shard's assignment with
`c.test.module`, the report's own word, and `LocalAssertion` carries no
file; `reconcileExternalAssertion` does compare the module with the
registry's `assertion.file`. The construction (shard-1 carries an I3
entry, names `test/registry/I4.test.ts`) was written as a test and was
counted before the fix.

Changed: `entryFileOf(id)` names the file that runs an entry, from the id
(an invariant's own file, or the claims file), and the reconciler refuses a
report naming any other file, with or without an assignment. Chosen over
passing the owner through the `LocalReconciler` signature: the evaluation
already holds every id to its owner's prefix, so the id carries the same
fact without touching every call site. The I8 entry
`I8.registry-refuses-entry-outside-its-shard` now builds both forgeries
(the other shard's file, and its own file) and fails, with a message, when
the workflow gives fewer than two shards an invariant's file (gemini-7b).
With the new check disabled the entry failed: "shard shard-1's report
carried I5.other, an entry of test/registry/I5.test.ts, … reported from
test/registry/I4.test.ts, and it was counted". The kit fixture that put
every invariant's entry in `I4.test.ts` now names each entry's own file.

### codex-3, gemini-5a: computed imports in the records script

Checked: `loadsOf` reported a non-literal `import()` only at load;
`recordsScriptProblems` reused it. The reviewers' example passed the check
before the fix. Changed: the records script is checked with every computed
import refused wherever it stands. The evaluation's closure check keeps its
at-load rule, which no finding questioned.

### codex-6, gemini-5b: the permissions check, both ways

Checked: the loop ran over the listed permissions only. Dropping
`checks: read` or the whole block passed before the fix. Changed: each of
the three reads is required, and a job listing none is named as taking the
workflow's.

### codex-5, gemini-2: a run GitHub no longer has

Checked: `readJobRecords` read every named run with no handling, and
`main`'s request threw on any non-2xx, so a deleted earlier run left no
records file and every report was refused as `records-missing`. Changed: a
404 or 410 for an earlier run is kept in the records as `unavailable`, and
only the report naming it is refused, `producer-unbound`, saying its suite
must run again. This run missing, or any other answer, still stops the
step. Not changed: codex-5's suggestion to treat such a report as a cache
miss before the paid job skips its suite. It needs a records lookup before
each paid job's cache restore, for a case GitHub's retention makes rare;
the refusal now says how to clear it (delete the cache entry, or change the
package). Recorded in D-R108-09.

### gemini-6: whether a run is a fork's

Checked: `isFork` read the event's `head.repo.fork`. This repository is not
a fork (`gh repo view --json isFork` is false), so no wrong note has been
printed, and nothing but the summary's note reads the field; `verifyProvenance`
uses each run's `sameRepository`. Changed anyway, because the note would be
wrong on a repository that is a fork: the field now comes from this run's
own record.

### gemini-7c: the meta-test's wiring

Checked: removing `ciEvidence` from `test/registry.test.ts` left every new
check unused and every entry green. Changed:
`I8.registry-refuses-report-another-job-handed-over` reads the meta-test
as text and requires the CI evidence to be built from the records and given
to both reconcilers. With `localReconciler(ci?.local ?? {})` replaced by
`localReconciler({})` the entry failed, naming the line.

## Recorded, not fixed

- **codex-1** holds: a job that runs the change can write the report its
  step hands over. That is D-R108-05, stated in the summary, and owned by
  R50 (a report written where the change cannot reach). Not a defect of
  this unit's binding.
- **codex-4** holds as described: the check reads the producing step's
  name. Reading its command closes nothing: the command runs the package's
  own test script and vitest configuration, which the change writes, and
  replacing the command means editing `ci.yml`, a gate path the maintainer
  labels. D-R108-05's limit; owner R50.
- **gemini-7a** holds in part: `readJobRecordsFile` checks the version and
  the runs list before its cast. The file is written by the registry job's
  own step after every download, from a script that imports only Node's
  modules, and a malformed nested value throws in `verifyProvenance` rather
  than binding anything. Not changed.

## Did not hold

- **gemini-3**: every producing job's vitest configuration sets `reporters`
  explicitly (`vitest.config.entries.ts`: verbose and the shard reporter;
  each driver's and the paid line's: default and the kit's reporter), so
  Vitest adds no GitHub Actions reporter and failing tests write no
  annotations. The record step writes one notice. If the cap were ever
  reached, the report would be refused (`hand-over-unbound`), not counted.
- **gemini-4**: `scripts/driver-report-key.ts` hashes each paid package
  with every workspace package it depends on, and each depends on
  `@olympus-ai/conformance`. R108 changes that package, so every paid cache
  key changes and no pre-R108 report is restored.

## A regression the codex-5 fix brought, found by CI

The pull request's run on `aefb0658` refused every report as
`records-missing`: the records step stopped with
`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. The error class added in 3749dcbe
declared its fields as constructor parameter properties, which Node's type
stripping refuses, and CI runs the script with plain `node`. Vitest compiles
the file, so no local test saw it; the registry failed closed, as it should.
Fixed in a31e7ddb: plain fields, and a kit test that loads the script under
plain node, shown failing first. Run against the pull request's own run
with a real token, the script then wrote the records: one run, 15 jobs.

## Acceptance after the fixes

Each fix passed `node scripts/local-check.ts preflight` with the entries it
touches named before its commit. `node scripts/local-check.ts full` on
20f2551e: every step passed but two, the same two as D-R108-08. The
conformance step names 29 entries as not run here, each needing CI's paid
suites. The api package failed `test/cost-bound.test.ts` at its 5-second
limit (5081 ms) under this host's parallel lanes; that file passed alone (4
of 4), R108 changes no file under `packages/api`, and CI's `package tests`
passed on the same head. The pull request's run on 20f2551e: the records
step wrote one run's 14 jobs, 492 of 493 local entries counted on them (the
other is `I8.registry-complete`, which needs the paid reports), and every
refusal is a paid suite's, whose producing step did not run without the
`run-driver` label.
