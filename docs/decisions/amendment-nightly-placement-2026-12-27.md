# Decisions: nightly-placement-2026-12-27 (amendment)

## Amendment: the backlog after ten days of CI on `v2`

### D-A-BL-41: #529 becomes R135, after the publish, with its cause sought first

Drafted by the nightly agent on 2026-12-27 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at e076fb3d
holds unit ids up to R134 and decision ids up to D-A-BL-40. No `amend/*`
pull request was open, and the five open pull requests (#463, #520, #525,
#527, #530) take no unit id and no D-A-BL id: their diffs were read. So
this one is 41, and the unit is R135.

- **Problem:** one open issue is named nowhere under `docs/plan/`. #529
  was filed on 2026-12-27 with the labels `bug` and `flaky-test`. A
  registry share failed on a push to `v2` that changed two documents,
  because the daemon refused a new network: `cannot create network …:
  conflicts with network …: networks have overlapping IPv4`. The egress
  allowlist could not be stood up, so the sandbox was refused. The issue
  says the cause is likely two `docker network create` calls at one
  moment, not proven, and that it had not been made on purpose. An issue
  with no owner is not triaged (`docs/plan/WORKFLOW.md`, "Issues: what
  stays open", rule 1). #383, the pinned merge queue, is not placed by
  rule.
- **Verified before deciding, on `v2` at e076fb3d:** (1) The sandbox
  package asks the daemon for a network in three places, and none names
  addresses: `packages/sandbox/src/local/docker.ts:340`
  (`createSandboxNetwork`, the internal network of a proxy or a relay),
  `packages/sandbox/src/local/proxy.ts:324` and
  `packages/sandbox/src/local/relay.ts:1342` (the two outbound networks).
  A search of every package's `src` for `network create` finds no fourth.
  (2) Each asks once. `run` throws on any exit code but 0
  (`proxy.ts:314-320`, `relay.ts:1329-1335`), and nothing in `docker.ts`
  asks again. (3) The proxy's failure becomes a refusal of the sandbox,
  with the daemon's words kept (`packages/sandbox/src/local/provider.ts:549-560`),
  and the relay's the same (`:580-587`). (4) What a caller makes of it:
  an install that did not run (`packages/adapters/src/dependency-install.ts:491`),
  a check that never started (`packages/api/src/line.ts:646`), a scan
  that did not run (`packages/api/src/scan.ts:506`), a nightly audit
  recorded as `audit-failed` (`packages/api/src/nightly.ts:493`), a
  review seat that was not seated (`packages/api/src/nightly-review.ts:370`),
  and a readiness probe that stopped (`packages/readiness/src/scan.ts:456`).
  (5) `createSandboxNetwork` takes the function that runs the daemon's
  command as an argument, and `packages/sandbox/test/relay.test.ts:613-624`
  already tests it with a stand-in for the daemon's answers. The two
  outbound networks are made by a line in `startProxy` and `startRelay`
  with no such seam. (6) The three files are not protected paths
  (`.github/protected-paths.txt:33` covers `types.ts` alone under a
  package's `src`). (7) Networks are removed at `proxy.ts:413`,
  `relay.ts:1430` and `packages/sandbox/src/local/sweep.ts:163`.
- **Verified before deciding, from GitHub's records:** the 300 most
  recent runs of the CI workflow, 2026-12-17T17:29Z to 2026-12-27T06:33Z,
  with every attempt's jobs. Seven were cancelled before a job started.
  The log of each of the 366 jobs that failed was read, leaving out the
  two jobs that only gather the others' results. (8) Three hold the
  refusal, and no other does: job 159661594895 (run 51652462546, a push
  to `v2` at f9a9c60a, 2026-12-24T19:25Z, `registry entries (shard-2)`,
  entry `I5.nightly-audit-after-an-error-asks-only-its-expected-requests`,
  the pnpm audit); job 159901242383 (run 51725201259, pull request #506,
  2026-12-25T04:33Z, the same share and entry, the npm audit); and job
  160864977782 (run 52027240128, a push to `v2` at e076fb3d,
  2026-12-26T23:48Z, `registry entries (shard-4)`, entry
  `I5.nightly-audit-asks-only-its-advisory-requests-by-path`, the pip
  audit), which is the one #529 reports. So the issue's "once" is three
  times. (9) The first of the three was never run again: the check
  `typecheck, lint, test, conformance` on f9a9c60a is still `failure`.
  (10) 1,038 jobs of the registry's shares ran to an end in those runs
  and 13 failed, three of them this way. (11) Each of the 13 failed jobs
  of the shares, and the one failed job of the sandbox package's tests,
  printed `server 29.4.2`, from 2026-12-18 to 2026-12-26, so the engine
  did not change when the refusals began.
  (12) Both entries run audits side by side, each with a sandbox, a proxy
  and two networks of its own: four at once
  (`packages/conformance/src/registry/audit-requests.ts:555-557`) and
  eight at once (`packages/conformance/src/registry/audit-errors.ts:33`,
  `:403`). The second entry merged on 2026-12-21 (24cd4c3d) and the first
  refusal was three days later. (13) In the third job the entry's error
  names the pip audit alone, so the other three auditors' audits, running
  beside it, were given their networks.
- **Run before deciding, in the container this was drafted in** (Linux
  6.18, two CPUs, a Docker daemon started for the purpose): three scripts
  that make and remove networks from several workers at once, as the
  product makes them (an internal network with the isolated gateway mode
  and an outbound bridge). The first makes and removes the two networks.
  The second puts a container on the first network and connects it to the
  second. The third adds what the two entries add: a container started
  on the default bridge that joins the outbound network under an alias
  and leaves it before the teardown. On the engine this container ships,
  29.10.2: 1,200 networks. On 29.4.2, from Docker's own static build:
  1,290 networks. Then the third job's entry itself, `pnpm exec vitest run
  --config vitest.config.entries.ts test/registry/I5.part-1.test.ts -t
  "nightly-audit-asks-only-its-advisory-requests-by-path"`, thirteen times
  on 29.4.2: thirteen passes, 103 to 118 s each. No refusal in any of it.
- **Measured:** `node scripts/driver-report-key.ts` for `packages/api`
  and the three drivers printed `6e8e0223…`, `ef42cb0a…`, `81917056…` and
  `a0dda74b…` on a clean tree, and `ef83feeb…`, `9acb2908…`, `caf98e72…`
  and `5090b7f5…` with one comment line added to
  `packages/sandbox/src/local/docker.ts`. The line was removed and is in
  no commit. A change under `packages/sandbox` moves every paid suite's
  key, so its merge needs a `run-driver` run.
- **Not verified:** the cause. Two fit what was seen. A daemon that hands
  a new network a range still held by a network it is removing; and an
  allocator that gives one range twice, a fault of which kind was fixed
  in the engine's 27.0 releases (moby pull request 48089, read on
  2026-12-27). Neither was shown, here or in the logs, which hold the
  daemon's one line and nothing of its own log. Whether the refused
  asking was for the internal network or the outbound one: both go
  through the same `run`, and the message is the same. Whether a refused
  asking leaves anything behind. Whether asking again is answered
  differently: point (13) suggests it, and does not show it. Whether a
  job that was cancelled had met the refusal first: 182 jobs of the
  shares were cancelled, and a cancelled job's log was not read.
- **Chosen:** a new unit, R135, M2, after the publish, depending on P10,
  P12 and R21, owning #529. It seeks the cause first, then has the three
  places ask again for this one error, a bounded number of times, and
  refuse as today after that. Its section holds what it delivers, its
  out-of-scope list, what it checks first and a done-when.
- **Why a unit and not `agent-ready`.** Two of the triage's own
  conditions fail. The cause is not found, so a fix cannot be shown to
  fix it: a test with a stand-in for the daemon shows that the code asks
  again, and nothing shows the daemon then answers otherwise. And the
  merge needs a paid run, by the keys above.
- **Why asking again, and not the other remedies.** It is the smallest
  change that keeps the refusal: the daemon is asked the same question
  and a sandbox with no allowlist still never runs. Addresses the runtime
  names itself would have to be chosen against every other network on a
  daemon the runtime does not own. One network made at a time holds
  inside one process, and the two entries' audits and an operator's runs
  are not always one process. Both are named in the section as what the
  unit stops for if asking again proves not to help.
- **Why the bound and the one error are fixed by the section.** A rule
  that asked again for any daemon error would turn a refusal into a wait
  (I5). The section holds the rule to this error, and has any other fail
  at once with one asking made, as an assertion.
- **Why M2, and after the publish.** Provisioning fails closed. Nothing
  runs without its allowlist and nothing is reported done that was not.
  It is in the published package all the same: a host that provisions
  several sandboxes at once can meet it, so each publish's release notes
  name #529 until the unit merges (`docs/plan/WORKFLOW.md`, "Issues: what
  stays open", rule 2). To take it before the next publish, move its
  clause in "The order to daily use".
- **Rejected:** (a) No unit, as #515 was answered by its evidence. #515
  had a second reading of the same job that explained it. This has three
  failures and no explanation. (b) #529 with R79. R79 is the sweep's
  owner test: what the sweep removes and when. It reads no answer to a
  `network create`. (c) #529 with R131 or R132, the two units made for
  CI's own faults. This fault is in the product's provisioning, and CI is
  where it was seen. (d) Fewer audits at once in the two entries. It
  would make CI green more often and leave an operator's refusal where it
  is, and it is a change under `packages/conformance/`, a protected path.
  (e) Running a failed entry again in CI. The issue rejects it, for the
  same reason. (f) Leaving #529 unplaced for the maintainer to decide.
  Nothing waits on a decision that the unit's first check does not make.
- **Reverse:** delete the backlog section, R135's section, its table row
  and the paragraph in "The order to daily use" that begins "R135 (a
  sandbox refused", delete this file and its row in
  `docs/decisions/README.md`, and run `node scripts/unit-status.ts write`.
- **The ids:** D-A-BL-41 and the unit id R135. Tonight's second
  amendment, `amend/r86-spec`, takes A-R86-01 and no id of these kinds.
  Both change `docs/plan/DECOMPOSITION.md`, `docs/plan/STATUS.md` and
  `docs/decisions/README.md`, each at its own rows. Whichever merges
  later needs `v2` merged in and `node scripts/unit-status.ts write` run
  again.
