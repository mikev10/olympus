# Triage of the external reviews of R87, 2026-12-08

Two reviews, both counted on their first run, no rerun: Codex (`gpt-6-astra`, 5 findings) and Gemini (`gemini-4-neon-medium`, through the subscription route, 6 findings). Each reply's SHA-256 equalled its manifest's `replySha256` before its header was added.

**Counts.**

| Family | Findings | Holds | Holds in part | Does not hold |
|---|---|---|---|---|
| codex | 5 | 2 (codex-2, codex-5) | 2 (codex-1, codex-4) | 1 (codex-3) |
| gemini | 6 | 2 (gemini-5, gemini-6) | 2 (gemini-1, gemini-2) | 2 (gemini-3, gemini-4) |

Two mechanisms were raised by both families: what a refused run cannot see (codex-1, gemini-2) and the image check's tool list against its title (codex-5, gemini-5). Four fixes were applied, one limit recorded, and nothing was weakened.

How each was verified: the claims that predict what pnpm does were run in the pinned image through the real sandbox provider and its proxy, with the advisory host granted and refused. The claims about the code were read by a subagent with fresh context, given the claim and the files and not told who wrote either; its answers are quoted below as evidence and the verdicts are this record's.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| gemini-1 | A manifest's `packageManager` makes the pnpm audit fetch and run another pnpm, or count a clean report on that fetch | gemini | Holds in part: no bypass exists, the refused run did not cover it | Fixed: the refused run's pnpm target pins another pnpm |
| codex-1, gemini-2 | A refused run cannot see a request made after an answer, and a count cannot tell requests apart | both | Holds in part: true of the assertion, and no clean report can count because of it | Known limit, D-R87-04; title corrected |
| codex-2 | Removing an auditor removes its obligation; an empty list passes | codex | Holds | Fixed: the stacks must be exactly the four |
| codex-5, gemini-5 | The image check looks for three tools while its title claims no way to fetch a pnpm | both | Holds | Fixed: the title and the message say what is checked |
| gemini-6 | The scripted rig picks its audit image from `tree` and ignores `files` | gemini | Holds, no caller affected | Fixed |
| codex-3 | The image probe hashes a pnpm a nightly `PATH` change could differ from | codex | Does not hold | Rejected |
| codex-4 | Docker volume calls in `withPnpm` have no deadline and swallow cleanup errors | codex | Holds in part: true of code this unit did not change | Rejected for this unit; noted at the merge gate |
| gemini-3 | The image assertion is fragile to architecture, network, corepack's layout, and a minimal image | gemini | Does not hold as a defect | Rejected |
| gemini-4 | `package.json` `pnpm.*` settings reach the audit unfiltered; no explicit update-check setting | gemini | Does not hold | Rejected |

## gemini-1: a manifest that pins another pnpm

**Claim.** `package.json` is copied whole, pnpm manages its own version by default, so a `packageManager` naming another pnpm makes the audit fetch and run that pnpm from the advisory host, or lets a clean report over an empty lockfile count on the fetch's connection.

**Checked by running it**, in `ghcr.io/pnpm/pnpm` at the pinned digest, through `LocalDockerProvider`, with the audit's real arguments and environment:

| Manifest | Host granted | Host refused |
|---|---|---|
| no pin | 1 connection, advisory found | 1 refused, `ERR_PNPM_AUDIT_BAD_RESPONSE` |
| `packageManager: pnpm@12.3.3` | 1 connection, advisory found | 1 refused, same error |
| `packageManager: pnpm@10.0.0` | 1 connection | 1 refused, same error |
| `packageManager: pnpm@99.99.99` | 1 connection | 1 refused, same error |
| `devEngines.packageManager` with `onFail: download` | 1 connection, advisory found | 1 refused, same error |
| pin and an empty lockfile | 1 connection | 1 refused, same error: the advisory request is made even with nothing to ask about |

So with `--pm-on-fail=ignore`, which the invocation has carried since R84, no fetch happens and the image's pnpm runs. The bypass does not exist, and neither failure mode occurs.

The same runs **without** that argument: with the host refused, pnpm fails on `Failed to fetch metadata from https://registry.npmjs.org/pnpm`; with it granted and `pnpm@10.0.0` pinned, six connections and a report in pnpm 10's shape, so the manifest's pnpm was downloaded and run. The argument is what holds the property.

**What was missing.** The granted path was already asserted with a pin (`I5.nightly-pnpm-audit-finds-what-the-tree-says-to-ignore` pins `pnpm@10.18.3` and requires the pnpm 12 report). The refused-run assertion used a manifest with no pin, so the argument could be lost without it failing.

**Fix.** The refused run's pnpm target pins `pnpm@10.18.3`. Shown failing with the argument removed from `PNPM_AUDITOR.invocation`: `I5: the pnpm audit, its advisory host refused, was not refused by its own failed advisory request: ["audit-failed: the audit exited 1 without a whole report"]`. With the argument restored it passes.

Other fixes considered: stripping `packageManager` from the copied manifest (changes what the audit is given, and the argument already answers it); a setting that turns version management off (no such setting was verified in pnpm 12.3.4, which rejected `managePackageManagerVersions` as unrecognised when tried in a workspace file).

## codex-1, gemini-2: what a refused run cannot see

**Claim.** With every connection refused, a request a tool makes only after a successful answer is never attempted, so the assertion cannot find it; a count cannot tell an advisory retry from another request, so one could replace the other; and fixed counts invite updating the number.

**Verdict.** The first two are true of the assertion by construction, and D-R87-03 said so of the first. The consequence that matters does not follow, as codex-1 itself says: a report is counted only when the tool printed a whole report and a connection was let through, and a request made after the answer comes after the question was asked. No clean report can count without an advisory answer because of this. What it limits is the sentence "asks nothing else", which the run establishes for requests made before or without an answer.

**Outcome.** Known limit, recorded in D-R87-04. The assertion's title now ends "What a tool asks only after an answer is not seen by this run". Seeing every request needs request paths: in the proxy, which the unit's out-of-scope list excludes, or at a stand-in advisory server (gemini-2's proposal), which needs a certificate each of npm, pnpm and osv-scanner trusts and a name the sandbox resolves to it. That is a unit of its own and no open unit owns it; the report at the merge gate recommends an issue. The third part is a tradeoff: a count that moves with a tool upgrade is the point, since every connection to the advisory host has to be explained by a run.

## codex-2: the list under test decides what is tested

**Checked.** `audit-egress.ts` looped over `AUDITORS` and nothing compared it with the count table's keys; an empty list returned without running. The subagent confirmed it, and found the list fixed elsewhere only by a unit test in `packages/adapters` and by the set of advisory hosts in `scanning.ts`, not by a registry entry over the stacks.

**Fix.** The assertion requires the auditors' stacks to equal the table's keys, which also refuses a duplicate, before any run.

## codex-5, gemini-5: three tools, and a wider title

**Checked.** The title said the image "holds no way to fetch a pnpm"; the check is `for t in corepack npm node`. Confirmed by reading.

**Fix.** The title says "holds no corepack, npm or node", and the failure message no longer says the tool "can fetch a pnpm". The check itself is unchanged: it is a packaging requirement, and the network behaviour is what the refused run tests. gemini-5's second part, that the probe overrides the entrypoint, is answered by the refused run, which goes through the provider as the audit does.

## gemini-6: the rig's image choice ignored `files`

**Checked.** `withNightly` chose the scripted audit's image from `options.tree ?? NPM_TREE` while `checkout` writes `tree` and then `files`. Confirmed. The one caller that adds a lockfile through `files` adds a pnpm lockfile to an npm tree and is refused as an unsupported stack before any sandbox, so no assertion was wrong.

**Fix.** The choice reads the merged tree.

## codex-3: the probe and the nightly could resolve different pnpms

**Checked.** Neither the probe nor the nightly exec sets `PATH`; both take it from the image's own configuration, and it is the same image. The subagent found no mechanism by which the resolved pnpm differs. The reviewer marked the exploit as conditional on an image with two pnpms and a `PATH` change. The refused run executes the invocation as the nightly does. **Does not hold.** An absolute path in the invocation was considered and not taken: it ties the auditor to one image's layout for no property gained.

## codex-4: Docker calls without deadlines in `withPnpm`

**Checked.** True: `docker volume create` and `docker volume rm -f` there have no timeout, and cleanup errors are swallowed. `git diff reviewed/R97..HEAD` on that file shows this unit added the word `export` and nothing else. The consequence is a stalled test on a stalled Docker daemon, which stalls every real-path assertion alike; no assertion passes because of it. **Not this unit's code**, and a test-rig robustness matter, not a property of the audit. Not fixed here.

## gemini-3: fragility of the image assertion

**Checked, part by part.** Architecture: the audit image's digest is an index holding amd64 and arm64 (inspected when it was chosen), and the install's binary is fetched for the machine it runs on, so both sides hash the same platform's binary. Network: the assertion fetches pnpm as every install assertion does; a machine that cannot reach the registry fails them all, and fails closed. Corepack's layout and a minimal image: both would fail the assertion, closed, at a deliberate change of pin or image, which is when the comparison has to be looked at again. A hash constant in place of the fetch was considered and rejected: the deliverable is that the image's pnpm is the one the install's hashed package fetches, and a constant would be a third pin that can drift from both. **Does not hold as a defect.**

## gemini-4: manifest settings and the update check

**Checked by running it.** A manifest carrying `pnpm.auditConfig` with the advisory's GHSA and CVE ids: pnpm 12.3.4 still reported the advisory. The setting is not read from the manifest. The update check: the pinned pnpm makes exactly one connection on every run above, granted or refused; there is no second request to remove. A setting name to turn it off was not verified to exist, and one tried in a workspace file was rejected by pnpm as unrecognised. **Does not hold.**

## Sound mechanisms, as the reviewers assessed them

Recorded, not relied on: both families called sound the single-host allowlist with the requirement of a whole report and a let-through connection, the digest-pinned image in place of corepack, `--no-update-notifier`, the requirement of the tool's own account of its failed request, and the hash comparison.

## After the fixes

The fixes are two commits: `38ba0b2` (gemini-1, codex-2, codex-5, gemini-5) and
`450b349` (gemini-6). The known limit is D-R87-04 in `docs/decisions/R87.md`.

`node scripts/local-check.ts full` ran once on `450b349`. Typecheck and lint
passed. Every package's tests passed except one test in `@olympus-ai/api`,
`test/cost-bound.test.ts` ("every task spending every start it may..."), which
timed out at its 5-second limit. The unit does not touch that test or what it
runs: its only change under `packages/api` is two lines of
`src/nightly.ts`. Alone, the file passed three times in three, its four tests
taking about 4 seconds of the 5 allowed; the whole package then passed on a
rerun (488 passed, 5 skipped). The timeout is a test with one second of room on
a machine that was running the full registry beside it. It is reported here as
a failure of the first run, not as a pass.

The conformance package ran every entry it can run here. Not run here, and not
passed: the 29 entries that need CI's paid suites, and the 3 aggregate tests
that fail for them alone. Those run under the pull request's `run-driver`
label.
