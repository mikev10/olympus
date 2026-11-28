# Triage of R78's external reviews, 2026-11-28

Two reviews, both `counted` on their first run, no rerun: codex
(`gpt-6-astra`, 51,201 input tokens against a floor of 28,239) and gemini
(`gemini-3.1-pro-preview`, 40,804). Each reply's SHA-256 matched its
manifest's `replySha256` before its header was added.

**Counts.** codex raised 6: 3 hold, 2 hold in part, 1 holds only as a
description and not as a defect. gemini raised 3: 1 holds, 1 holds in part,
1 does not hold. Both families raised two of the same findings. Two fixes
were applied, two issues filed, one limit recorded.

Every finding was checked by a subagent with no context from this session,
given the claim and the file and not told who wrote the code, and then
against the code or a test here. Where the two disagreed, the code decided.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | Application test setup runs in the process that evaluates the registry and could rewrite the reports first | both | holds in part | known limit (D-R78-09), issue #298 |
| codex-2 | A paid step's credential is readable by the test code that step runs | codex | holds, present before the unit | rejected: out of scope, already recorded |
| codex-3, gemini-3 | The shard report's hash leaves out root files | both | holds | fixed, 05e38ce |
| codex-4 | A re-run that hits the cache never uploads the merge artifact | codex | holds, present before the unit | issue #299 |
| codex-5 | Local reconciliation is an option of the evaluation, off by default | codex | holds as a description; no bypass | rejected, with the reason |
| codex-6 | `local-check` excuses the registry-complete entry whatever it threw | codex | holds, in part present before the unit | fixed, 7528b4e |
| gemini-2 | Shell injection through the tree hash in `gh api` | gemini | does not hold | rejected |

## codex-1, gemini-1: application code runs where the reports are judged

**Checked.** Both vitest configurations name
`../sandbox/test/sweep-setup.ts` as `globalSetup`
(`packages/conformance/vitest.config.ts`, `vitest.config.entries.ts`), and
`.github/protected-paths.txt` does not list that file. In the registry job
the reports are downloaded before two vitest processes start.

**What holds.** A pull request that changed that setup file, or any
application module a registry entry imports, could rewrite a report on the
runner before `test/registry.test.ts` reads it. The reports are records, not
attestations.

**What does not.** gemini-1 calls it "a complete bypass" that turns CI green
with no test having run. The gate needs every shard job green, and those
jobs run the entries themselves, so a failed or absent entry still fails its
own job. What can be forged is the summary, and an entry in a file no shard
was given. It also needs code written to tamper, which the prompt's own
framing sets aside. And the larger half is not new: before this unit the
same setup file and the same imports ran in the one process that both ran
and judged every entry.

**Outcome.** Not fixed here. Each remedy is outside the unit: protecting
the setup file changes `.github/protected-paths.txt`, a gate path the unit
does not declare, and evaluating from a description that loads no
application code is a redesign of how the registry is written. Recorded as
D-R78-09 and filed as #298 with three options.

## codex-2: the credential and the test code beside it

**Checked.** `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` are set on the three
steps that run a paid suite and on no other step.

**Verdict.** Holds, and is what the project already records: a credential is
readable by whatever the task runs (D-P5-20), which is why CI's keys are
CI-only keys with a spend limit (D-A-CI-01). The unit moved these steps
without changing them, and what the paid suites are given is out of scope.
The reviewer says as much: it found no way for an unlabelled run to get the
key. Rejected as a finding against this unit.

## codex-3, gemini-3: the hash left out the repository root

**Checked.** `workspaceTreeHash` hashed workspace package directories and
nothing else. A test that changed a root `tsconfig.base.json` and expected
the hash to move failed against that code.

**Verdict.** Holds. The unit's own record named the gap as a limit
(D-R78-05) and was wrong to leave it: a type-level entry compiles under the
shared compiler configuration, the I10 entry scans `scripts/`, and other
entries read the shipped examples.

**Fix.** The hash now also covers the files at the repository root, every
root directory that is not a tool's, and `.github`. Options weighed: only
the named files (`tsconfig.base.json`, the lockfile), which leaves out
whatever an entry reads next; every tracked file, which needs git in the
kit and hashes nothing untracked; and this one. A root directory whose name
starts with a dot is left out, `.github` excepted, because a maintainer's
checkout holds whole worktrees under one. Commit 05e38ce.

## codex-4: the merge artifact after a cancelled run

**Checked.** In each paid job the cache is saved before the 30-day artifact
is uploaded, and the upload requires a cache miss. A run cancelled between
the two leaves a cache and no artifact; its re-run hits the cache and skips
the upload.

**Verdict.** Holds. It costs one paid run at the merge and cannot make
anything green. The conditions are the ones `v2` has; the unit moved them
unchanged, on purpose, because the paid path cannot be run before the
label. Filed as #299, with a stale comment the verifier found in
`packageTreeHash` on the same subject.

## codex-5: local reconciliation is an option

**Checked.** `evaluateRegistry` without `reconcileLocal` counts a local
entry as live. The reviewer infers that deleting the option from
`test/registry.test.ts` would go unnoticed. It would not: that file's test
for every local entry throws when the evaluation holds no verdict for it
(`test/registry.test.ts`, "the evaluation recorded no verdict from a shard
report"), so all 374 fail.

**Verdict.** The description is right and the reviewer says itself that it
is not a bypass of the CI job. The default was chosen and recorded
(D-R78-05): two registry entries evaluate the registry from inside a shard
and cannot wait for their own shard's report. Rejected.

## codex-6: what excuses the registry-complete entry

**Checked.** `classify` excused a failed `[I8.registry-complete]` test
whenever a paid entry was not run here and every problem line was
explained, without reading why the test failed. `v2` has the same rule for
the one file the entry ran in; the unit carried it to the entry's new file
and added an allowance for its shard line.

**Verdict.** Holds. A checkout only, since CI does not use the script, but
the script's purpose is to say that nothing else failed.

**Fix.** A test's failure message is read from the vitest report, and the
entry is excused only when it failed with its own "the registry is
incomplete" error where it ran, and as a shard-reported failure where the
registry read the report. Anything else it threw is a failure. Seen failing
first. Commit 7528b4e.

## gemini-2: injection through the tree hash

**Checked.** The hash reaches the `gh api` command as an environment
variable expanded inside a double-quoted string. Bash does not parse the
contents of an expanded variable again, so a quote inside the value cannot
end the string. The value is a SHA-256 hex digest printed by a script in
the repository, and a party who could change that script already runs code
in the job.

**Verdict.** Does not hold. Nothing changed.
