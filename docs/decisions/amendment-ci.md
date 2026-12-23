# Decisions: ci (amendment)

## Amendment: CI gets a credential, and the order the gate needs

P5 shipped nine assertions that call a real model and refuse rather than skip
without a credential. CI had none, so `v2` went red the moment P5 merged. This
is the amendment WORKFLOW.md expects between a unit and the next one.

### D-A-CI-01: an Actions secret, not identity federation

- **Ambiguous:** the console offers workload identity federation, which lists GitHub Actions among its providers, and a short-lived token beats a long-lived secret on every axis that matters. It was the recommendation until it was checked.
- **Why it does not work here:** federation is detected by the Anthropic SDKs and the `ant` CLI, which read `ANTHROPIC_FEDERATION_RULE_ID` and friends and exchange a JWT. The thing that authenticates in this unit is neither — it is the Claude Code CLI running inside a container, whose own documentation says authentication is `ANTHROPIC_API_KEY` or an `apiKeyHelper` command. The driver then *refuses* a session whose reported `apiKeySource` is anything else, deliberately (D-P5-07): a credential the driver did not arrange is one it cannot account for.
- **Chosen:** `secrets.ANTHROPIC_API_KEY`, passed as an environment value to the two steps that need it.
- **What it would take to change later:** the CLI accepting a federated identity, the driver forwarding the federation variables through `ExecOptions.env`, and the `apiKeySource` check learning a second acceptable answer. Each is small; none can be assumed, and the first is not ours.
- **Use a separate key for CI, with a spend limit.** P5's own review established that the credential is readable by anything a task runs (D-P5-20). In CI that task is running model-generated commands on a machine nobody is watching, which is a worse place to hold a key than a laptop is. A key scoped to CI can be revoked without touching a developer's.
- **Reverse:** delete the two `env:` blocks. CI goes red again, honestly.

### D-A-CI-02: the driver's suite runs before the recursive test command

- **Problem:** a credential alone would not have fixed CI. From a cold checkout there is no run report, so conformance refuses all nine external assertions, and `pnpm test` aborts on that failure before it reaches the package whose suite writes the report. The command cannot repair itself — D-P5-23, met in the one place it actually bites.
- **Chosen:** an explicit step that runs the driver package's suite first, with a comment saying why it cannot be reordered away.
- **The cost, stated:** `pnpm test` then runs that suite a second time, so a CI run makes roughly eighteen model calls rather than nine. They are small calls on the cheapest model and the duplication buys the workflow staying the same four commands a contributor runs locally. A root script that owned the order would remove the waste and hide the constraint; that trade is worth making when a second package contributes external assertions, not before.
- **Reverse:** delete the step. CI fails from cold on every run.

### D-A-CI-03: the image's user is fixed, and a workspace owned by anyone else is read-only

- **Found by CI, not by the machine it was written on.** `I1.driver-executes-inside-the-sandbox` passed locally and failed on a GitHub runner with an empty workspace: the marker the task was asked to write never appeared. Nothing about the assertion was wrong — the task genuinely could not write.
- **Cause:** the image runs as its base's `node` user, uid 1000. A bind mount carries the host's ownership through unchanged, and a GitHub-hosted runner is uid 1001, so the workspace was owned by a user the container is not. The reasoning when `USER node` was chosen (D-P5-08's commit) was that 1000 "is the uid a checkout on an ordinary Linux host and on CI already belongs to". That is true of many hosts and false of the one that matters here.
- **Chosen now:** the test harness makes its temporary workspace world-writable before provisioning. That makes the fixture usable and changes nothing about what the assertion requires — the marker must still appear on the host carrying the *container's* hostname, which is the whole of the claim.
- **What is not fixed, and is the real limit:** a runtime that creates a workspace as a uid the image does not run as hands the agent a read-only workspace. The agent then fails to write for a reason nothing in the evidence explains, which is precisely the silent degrade I5 exists to prevent — it would look like a model that chose not to write. Closing it properly means the sandbox spec carrying the user a container runs as, so the provider can match the container to the workspace it was given. That is a contract change in `packages/sandbox`, not a driver change.
- **Why not run the container as root instead:** it removes the problem and removes the property the non-root user buys — a model that rewrites the CLI it is running under is currently refused by the filesystem rather than by trust.
- **Why not chmod in the driver:** the driver does not own the workspace. Something handed it a mount table; widening permissions on a caller's directory is not a driver's decision to make silently.
- **Reverse:** drop the `chmod` and the assertion fails on any host whose uid is not 1000.
- **Promoted to the ledger before P6 starts.** This entry began as prose, which is findable and not counted. `I5.workspace-is-writable-by-the-task` is now a pending registry entry owned by P6, and the I5 baseline rises from 5 to 6 to say so in the diff. The reason is D-P5-01's: a ledger only constrains the work if it is fixed before the work that would edit it, so an obligation written after P6 starts is a description of what P6 did rather than a claim on it.

### D-A-CI-04: the driver's model calls run once, and only for a tree they have not already proven

- **Problem:** CI spent API credit faster than the evidence it bought was worth. D-A-CI-02 accepted a second run of the driver suite inside `pnpm test`, eighteen model calls per CI run rather than nine, and every push to every pull request paid them again for bytes an earlier run had already proven. The credit ran out on 2026-09-24 and every run went red at the driver step.
- **Chosen, part one (087ebfb):** the `Test` step runs every package but the driver, and no longer receives the credential. The step before it already wrote the report; a second pass proved nothing the first did not.
- **Chosen, part two:** the report is cached under the hash the registry recomputes when it reconciles (`packageTreeHash`, over the driver and every workspace package it depends on). A run whose tree hashes the same restores the report and makes no model call; any other run calls the model and caches the report only if the step passed. `scripts/driver-report-key.ts` prints the hash by calling the kit's own function, so the key cannot drift from what the registry checks.
- **Why this is not a skip:** the registry's reconciliation is unchanged. A restored report is refused as `tree-changed` unless it describes the exact bytes being evaluated, and each assertion must still be recorded as passed in it. A wrong cache key costs a model run or a red build, never a green one. The log states when a report was reused and when it was generated.
- **What it gives up, stated:** a green run can now rest on model evidence produced by an earlier run of the same tree rather than by itself. The claim is unchanged — these bytes passed against a real model — but it is no longer "passed in this run". A model-side regression with no change to the tree is not caught until the tree next changes; nothing in CI caught it deliberately before either, since the tests pin behaviour, not the model.
- **Why not run on pushes to `v2` only:** the registry needs the report on every run, so a pull request that skipped the driver would fail from cold. And "only the last push of a pull request" is not an event GitHub can detect.
- **Reverse:** delete the three cache steps and the condition on the driver step.

### D-A-CI-05: a pull request calls the model only once it is labelled ready

- **Problem:** D-A-CI-04 runs the driver suite once per tree, but every push to a pull request is a new tree. A unit pushed ten times paid for ten runs, and only the last one's evidence is merged. D-P12-15's cost log measured a full run at about $0.17 and 139k tokens (2026-09-27), and 2026-09-25's 2.8M tokens on the key was about twenty of them.
- **Chosen:** on a pull request, the driver step runs only when the pull request carries the `run-driver` label, which the maintainer adds when it is ready to merge. Adding the label starts a run (`labeled` is a trigger). A report already cached for the tree is still reused, with or without the label. Pushes to `v2` are unchanged.
- **Why this is not a skip:** without the label and without a cached report, the registry step does not run, and a final step fails the job, naming the tree and the label. Every free step still runs, so an unready pull request gets its typecheck, lint, and test results, and never a green check. The registry's reconciliation is untouched.
- **What it gives up, stated:** a pull request's real-model evidence arrives only at the end, so a change that breaks the driver against the real model is found when the label is added rather than on the push that made it. Until then, the driver's tests that call no model (`driver.test.ts`) still run on every push, with no credential, and the full suite still gates the merge.
- **Reverse:** remove the label condition from the three steps and delete the final step.

### D-A-CI-06: a merge to v2 reuses its pull request's driver report

- **Problem:** GitHub scopes a cache to the ref that saved it, and a push to `v2` cannot see a pull request's cache. So the push that merges a pull request re-ran the whole driver suite for a tree its pull request had just proved, which is one paid run per unit that bought nothing. It was recorded as a candidate in P13's out-of-scope list.
- **Chosen:** a pull request run that executes the driver suite also uploads its report as an artifact named `driver-report-<tree hash>`, kept for 30 days. On a push with no cache hit, CI looks up an unexpired artifact of that name. The run that made it must belong to this repository, not a fork, because a fork's run executes the fork's own workflow file. If one is found, CI restores the report and skips the paid step. The existing cache step then saves the report under `v2`, where later pushes and pull requests can see it. The workflow gains `actions: read`.
- **Why the gate is not weakened:** the registry reconciles the report against the tree it evaluates, exactly as for a cached one, so a report for other bytes is refused as `tree-changed`. A missing or unmatched artifact runs the paid suite as before. A wrong lookup costs a model run or a red build, never a green one. The artifact's trust is the same as the cache's: it is written only by a run of this repository, after the suite passed.
- **Unverified until the first merge:** the lookup filters on the artifact API's `workflow_run.repository_id` and `head_repository_id`. No artifact existed to check them against. If either field is absent, the filter matches nothing and the merge pays, as before this change.
- **Reverse:** delete the `pr-report` and `Keep the driver report for the merge` steps, remove `steps.pr-report.outputs.found` from the paid step's condition, and drop `actions: read`.

### D-A-CI-07: the driver's paid suite is proven in CI, not before shipping

- **Problem:** `ship-unit` stopped on any failing check, and every unit's accept list ran `pnpm --filter @olympus-ai/driver-claude-code test` once, locally. The model credential now exists only as CI's Actions secret (the local key was revoked for spend), so that run refuses on a maintainer's machine before any model call. Any change under `packages/` leaves the driver's recorded report stale, so the registry reports every driver entry `tree-changed`, and no unit that touches `packages/` could ship. Found shipping P7.
- **Chosen:** the driver criterion is met by the pull request's `run-driver` job. Locally, `ship-unit` runs the recursive tests with the driver package excluded, and accepts a failure only when it is the stale report: failing tests are the driver's external registry entries or the two meta-tests that aggregate them, and every problem line they print names the driver's changed tree or a `driver.*` claim left `missing` by it. Any other failure stops the ship. The PR states the criterion as pending CI.
- **Corrected the same day:** the first wording accepted only a stale report (`has changed since its tests ran`). A fresh clone has no report, and a keyless run writes one recording its own refusal (`id-not-run`, `test-failed`), so the exception failed on any machine but the one that last held a key. It now accepts any reconciliation failure of the driver's external entries — every one names the package and cites `I8.external-assertion-execution-reconciled` — since no local driver report is evidence either way.
- **Why the gate is not weakened:** nothing merges on it. WORKFLOW step 7 merges only on green pull request checks, which run the paid suite under `run-driver` and the conformance registry against the fresh report. What moved is where the one paid run happens, not whether a merge needs it. The exception is scoped to failures a stale report produces, so a real regression anywhere else still stops the ship.
- **Reverse:** put a model credential back on the maintainer's machine and delete the exception from `ship-unit` step 2.

### D-A-CI-08: a review bundle may quote CLAUDE.md's reference to the planning directory

- **Problem:** CI refuses any tracked file that names a path under the maintainer-local planning directory, and exempts `CLAUDE.md`, which holds the rule itself. A unit that changes `CLAUDE.md` ships it in its review bundle, byte for byte, and bundles are tracked (`triage-review` step 8). P14's bundle did, and its pull request went red. The bundle cannot be edited: its SHA-256 in the review prompt is the record of what the reviewers were sent.
- **Chosen:** the check also exempts `docs/reviews/*-review-bundle.txt`.
- **Why the gate is not weakened:** a bundle holds only the contents of tracked files at a recorded commit, and each of those files is checked in its own right where it lives, so a reference anywhere but `CLAUDE.md` still fails at its source. The exemption covers a copy of what the check already allows, and nothing else.
- **Reverse:** drop the second pathspec, and have `review-request` leave `CLAUDE.md` out of bundles.

### D-A-CI-09: a second label runs part of the model tier, under a small cap

- **Problem:** R44b opens with a diagnostic: the critic arm alone, on two sound controls, at the `fast` tier, for about $3. The only paid benchmark workflow runs the whole corpus at `deep` on two models, up to $60 a labelling, and passes no selector. The one credential lives in Actions (D-A-CI-01, D-A-CI-07), so a small run had nowhere to happen but a key on the maintainer's machine, which D-A-CI-07 removed on purpose.
- **Chosen:** `benchmark-model.yml` gains a job, `model-part`, that runs only when the label `run-benchmark-part` is added. It runs the `fast` tier on corpus v2, three repetitions, held to the items and arms the pull request names in `docs/benchmark/part-run.json`, under a cap of $3 the workflow states. The result is kept as an artifact, as the whole run's is.
- **Why the request is a committed file:** it is reviewed with the pull request, and the result's name already says what ran. A labelling cannot carry arguments, and `workflow_dispatch` runs only a workflow on the default branch, which is frozen `main`.
- **Why the cap is the workflow's and not the request's:** the pull request chooses what is run; only the gate-path file chooses how much may be spent. Raising it is a change to this file, which is reviewed as one.
- **It refuses before it spends.** No request file, a request holding anything but lists of names, or a tree whose tier does not read the selectors: the job fails before the install. Without the selectors the same command would run the whole corpus.
- **What it does not change:** `run-benchmark` and its two caps; a push starts nothing; a fork's pull request is not run; adding either label is the authorization for that label's run alone, and a session asks the maintainer before adding one.
- **Rejected:** a key on the maintainer's machine (reverses D-A-CI-07, and that key leaked spend before); parameters read from the pull request's body (unreviewed text steering a paid run); widening `run-benchmark` with an optional request file (one label would then mean $60 or $3 depending on a file's presence).
- **Not verified here:** the job has not run. Its first run is R44b's diagnostic. The script that reads the request was run by hand on a valid request and on three malformed ones, and refused the three.
- **Reverse:** delete the job and the header's paragraph, and delete the label.

### D-A-CI-10: the small run's request names its corpus

- **Problem:** `model-part` fixed the corpus at v2. Its first run (47721245339) showed v2's test-drafting items cannot reach a critic (A-R44-03), and the corpus that can is v3.
- **Chosen:** `docs/benchmark/part-run.json` may hold `corpus`, a version such as `v3`; without it the run is v2's, as before. It is held to that shape before anything is installed. The cap is unchanged and still the workflow's.
- **Also:** the first run failed in its model step and kept nothing. The job now runs the critic arm's check that calls no model first, on the same corpus, so a bench or corpus that cannot reach a critic fails before any call is paid for.
- **Reverse:** restore the fixed `BENCHMARK_CORPUS: v2` and delete the step.

### D-A-CI-11: the benchmark labels say what they authorize, and each selector is checked

- **Problem:** found by both families reviewing R82, whose range carried this workflow (codex-1, codex-3, gemini-1, gemini-5; triage of 2026-12-06). Two things. The header said adding `run-benchmark-part` "is the authorization for that cap and no more", and the job's comment said the cap holds "whatever the pull request asks for". But each job checks out the pull request and runs its code with `ANTHROPIC_API_KEY`, and `BENCHMARK_CAP_USD` is read and enforced by that code. A pull request that changed the tier, by intent or by a bug, would not be held by it. And the part run's check that the tier can be held to a part looked for one string, `BENCHMARK_ITEMS`: a request naming only arms passed on a tree whose tier read items and not arms, and would have run every arm under the part's name.
- **Chosen, the words:** the header now says what a label authorizes: the pull request's code may use the credential, a cap holds only while that code keeps it, the diff under `packages/benchmark/` is read before labelling, and the bound no pull request can move is the spend limit on the credential at the provider.
- **Chosen, the check:** the request is read first, and each selector it names (`items`, `arms`) must be one the tier's source names (`BENCHMARK_ITEMS`, `BENCHMARK_ARMS`). A request for arms alone no longer needs the tier to read items. Run by hand on six requests: the two honest ones pass; arms asked of a tier that reads only items, items asked of a tier that reads neither, an unknown key, and an empty request are each refused before the install.
- **What this does not do:** it does not move the cap out of the pull request's reach. The check is still a mention in a source file, which refuses a tree that has never heard of a selector and proves nothing about one that ignores it. The same trust carries the `run-driver` label in `ci.yml`, whose budget is the relay's, in the pull request's tree.
- **Rejected:** a GitHub `environment:` with a required reviewer (the one reviewer is the maintainer who adds the label, so it asks the same person twice); running the tier from `v2` against the pull request's corpus (a second checkout and a contract between two trees, for a run whose point is usually the tier's own change); a resolved-plan step that prints what would run before spending (the right fix for the selector check, and the benchmark's to build: it needs a mode the tier does not have).
- **The maintainer's, outside the repository:** a monthly spend limit on the workspace that holds CI's key, set at the provider. It is the only bound here that pull-request code cannot change.
- **Not verified here:** the job has not run with this check. The script was extracted from the workflow file as committed and run under `bash` with `pipefail`.
- **Reverse:** restore the `grep` line and the two comments.

### D-A-CI-12: the registry's shares may run for 25 minutes

- **Problem:** #491. `registry entries (shard-2)` has a 15-minute limit and was cancelled at it on two of nine pushes to `v2` on 2026-12-21 (f7044727, 02bafb66). A cancelled share writes no report, so its entries count as not run and the gate check `typecheck, lint, test, conformance` fails. The release workflow refuses a tag whose commit's gate check is not `success`, so this could hold up `v5.0.0`. Rerunning the cancelled jobs passed both times.
- **Measured:** in run 50951971493, shard-2's tests took 703 s, of which `test/registry/I5.test.ts` took about 665 s; the other three shares took 144 s, 146 s and 227 s.
- **Chosen:** `timeout-minutes: 25` for the shares. Nothing else changes: the same files, the same shares, the same reports.
- **Rejected for now:** moving files between shares, which cannot help while one file is 95% of the time; splitting I5's entries across two files and two shares, which would bring the slowest share down to about six minutes but changes how an entry is bound to the one file allowed to report it (`entryFileOf`, `report-binding.ts`, the I8 entry that refuses an entry outside its shard). That is the lasting fix, left on #491.
- **Cost:** none while the shares pass; a hung share now takes ten minutes longer to fail.
- **Reverse:** set the limit back to 15.

### D-A-CI-13: the guard sees the path a renamed file left

- **Problem:** found while the review of R128 was triaged. The pull-request step of `protected-paths.yml` lists changed files with `git diff --name-only`, which detects renames and prints only the new name. A pull request that moves a file out of a protected path, such as `packages/conformance/i5.ts` to `src/i5.ts`, was reported as "No protected paths touched" and passed without the `gate-change` label.
- **Chosen:** `--no-renames`, so a move is listed as the file that left and the file that arrived.
- **Checked:** the step's script was extracted from the workflow file and run under `bash` against a scratch repository with this repository's `protected-paths.txt`. Before the change a move out with no label exits 0; after it, 1, and 0 with the label. A move in, an edit in place and a deletion exit 1 with no label, before and after. A move between two unprotected paths still exits 0.
- **Not changed:** the push step. It uses `git diff-tree`, which does not detect renames unless asked, and it listed both names in the same cases.
- **Known and left** (closed by D-A-CI-14)**:** two other gaps in the same step. A name git prints in quotes (one holding a character outside ASCII, a quote or a line break) does not match a pattern that starts with `^`, and a pattern `grep` cannot read is passed over as no match.
- **Reverse:** remove `--no-renames` and its comment.

### D-A-CI-14: the guard reads every name and refuses a pattern it cannot read

- **Problem:** the two gaps D-A-CI-13 left, in both steps of `protected-paths.yml`. Git prints a name in quotes when it holds a quote, a control character or a byte outside ASCII, so `packages/conformance/é.ts` began with `"` and matched no pattern that starts with `^`. And `grep -E "$pattern" || true` turned grep's error on a pattern it cannot read into "no match", so such a pattern protected nothing and nobody was told.
- **Chosen, the names:** `-z`, which never quotes. Control characters become `?`, so a name holding a line break stays on one line and cannot pass for two. `grep` runs with `LC_ALL=C` and `-a`, so a name that is not valid UTF-8 is matched as bytes.
- **Chosen, the patterns:** grep's exit 1 is no match; anything above it fails the check and prints the pattern.
- **Checked:** both steps were extracted from the workflow file and run in a Debian container (GNU grep 3.11) against a scratch repository, before and after. An accented name, a quote, a line break and an invalid byte, each in a file added under `packages/conformance/`, and a pattern with an unclosed bracket, all passed before and all fail after. A plain edit and a move out still fail; three changes to unprotected paths still pass. The same cases give the same results with the patterns R128 adds.
- **Rejected:** `-c core.quotePath=false`, which leaves a name holding a quote or a control character quoted.
- **Reverse:** restore the two `CHANGED` lines and the two `MATCH` lines.
