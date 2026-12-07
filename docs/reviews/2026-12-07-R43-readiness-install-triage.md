# Triage of the external reviews of R43, 2026-12-07

Two reviews counted: codex (gpt-6-astra) and gemini (gemini-4-neon). Neither run was rerun. Each reply's SHA-256 matched its manifest's `replySha256` before its header was added.

**Counts.** codex: 6 findings, 5 hold, 1 holds in part, 0 do not hold. gemini: 7 findings, 5 hold, 2 hold in part, 0 do not hold. Four mechanisms were raised by both families. Every finding was checked against the code by a reader with fresh context, and the four behaviour findings were then reproduced as failing tests before any fix.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1 | A build runs in a writable copy, so it can replace the installed tools later probes run | both | holds | fixed, `3bcd446` |
| codex-2, gemini-1 (step 5) | Node.js probes run after a refused install | both | holds in part | the harmful part fixed by `3bcd446`; gating rejected |
| codex-3, gemini-2 | Preflight misses entries a change affects indirectly, and reports nothing failed | both | holds, not this unit's code | issue #364 |
| codex-4 | Preflight drops a test title that lost its id | codex | holds, not this unit's code | issue #364 |
| codex-5, gemini-3 | The three assertions pass with their properties partly broken | both | holds | fixed, `511c380` and `45c62de` |
| gemini-4 | The assertions depend on live registries and on wording | gemini (codex-5 in part) | holds in part | wording part fixed in `511c380`; live registries kept |
| codex-6 | A failed teardown reads as a log with no refusal | codex | holds | fixed, `3bcd446` |
| gemini-5 | A regular file named `node_modules` makes the scan throw | gemini | holds | scan fixed, `3bcd446`; the line's install is issue #365 |
| gemini-6 | The install's teardown is unguarded, so a throw ends the scan | gemini | holds in part | fixed, `3bcd446` |
| gemini-7 | Preflight could read a stale shard report | gemini | holds in part, not this unit's code | issue #364 |

## codex-1, gemini-1: a build can replace the tools later probes run

**Checked.** `execute` in `packages/readiness/src/scan.ts` mounts the scan's copy writable for every probe but the secret scan, and nothing put the dependency trees back between probes. A test with a stand-in provider had the build write `node_modules/written-by-the-build` and delete what the install wrote; the next sandbox was provisioned over the build's file. The test failed on the code as shipped.

**Consequence.** As stated: `style.lint`, `style.format`, `style.typecheck` and the test probes could judge tools the repository wrote. This is separate from a forged runner report (#42), and it worked after a correct install.

**Fix.** Before each executed probe the copy's dependency trees are removed and what the install wrote is placed again from the install's own directory, which no probe mounts. Options checked: a read-only mount (a build must write its output, and test runners write caches), a fresh copy of the whole tree per probe (the same guarantee for the trees at many times the copying, and it would also discard build output a later probe may legitimately need), and this one. Chosen for closing the route by which an earlier probe changes what a later one executes from the dependency trees. **What it does not close:** a build can still write elsewhere in the copy, for example a config file a tool reads. That is the repository's own code judging itself, the limit #42 owns, and is recorded in D-R43-04.

## codex-2, gemini-1 step 5: Node.js probes run after a refused install

**Checked.** True: the Python branch gates `build.clean` on the install, the Node.js branch does not. `build.install` is an L0 probe, and `deriveCeiling` gives level 0 for any L0 probe that is not `supported`, so no later probe can raise the ceiling past a refused install.

**Decision.** The part that made a false claim, later probes passing on tools a build wrote, is closed by the fix above: with no install, the trees are emptied before every probe. Gating the Node.js build was rejected. A build that needs no dependency and exits 0 is a true observation of that commit; Python is gated only because there is no interpreter to run without the install. Turning real observations into "not run" would report less, and the ceiling is already held at L0.

## codex-3, codex-4, gemini-2, gemini-7: preflight selection

**Checked.** All confirmed in `scripts/local-check.ts`, except the stale-report half of gemini-7: the shard reporter clears its directory at the start of an entries run whenever the shard variable is unset, which is preflight's case unless the caller's environment sets it.

**Decision.** This code came into the range with v2 (#360, closing #289). It is session tooling, not R43, and no open unit owns it, so it is issue #364. The full run does not use this selection, and R43's acceptance rests on the full run.

## codex-5, gemini-3, gemini-4: the three assertions

**Checked.** Each named gap was confirmed: only root-level trees were planted; no assertion compared the provisioned allowlist with the grant; deleting `placeDependencyTrees` passed all three; I5 accepted `indeterminate` and never compared its hosts with the proxy's log; nothing exercised `readinessScanner`. One part does not hold as a gap: a deleted `--ignore-scripts` is caught by R34's entry in `registry/install.ts`, which runs the installer without it and sees the dependency's script run.

**Fix (`511c380`).** I3 now plants trees at the root and below it, requires the install's allowlist to equal the grant exactly, requires every sandbox after the install to hold what the install wrote and nothing the build wrote, and judges the build by its recorded exit, not by Node's wording. I5 requires `absent` and requires the evidence to equal, host for host, the refusals in the egress log the provider returned at teardown.

**Fix (`45c62de`).** A new api test drives `readinessScanner` with a real policy file: the install is granted the policy's hosts and no others, the same commit under the same policy is not scanned twice, and a changed grant is scanned again. Shown failing with the hosts hardcoded, and with the grant dropped from the cache key.

**Kept.** The assertions still install from the public registries. The property is that the real installer reaches a real registry only when granted, R34's entries do the same, and a local origin would test the proxy and not the installer's own hosts (uv's refusal names `files.pythonhosted.org`, which no stand-in would have told us). The refusal wording checks in I4 and I5 stay: the detail is what the operator reads, and naming the host there is the criterion.

## codex-6: a failed teardown reads as a log with no refusal

**Checked.** Reproduced: with a provider whose `destroy` rejects, `dev.cold-provision` came out `supported` with an empty refused list.

**Fix.** A teardown that fails leaves the probe `indeterminate`, naming the failure. A log that was never read is not a log with nothing in it.

## gemini-5: a regular file named as a dependency tree

**Checked.** Reproduced: the scan rejected with `EISDIR` and returned no report.

**Fix.** `build.install` is `absent`, saying what it wrote could not be placed, and the scan reports. Removing the file was the other option; it was rejected because `dependencyTrees` is shared with the line's install, and changing what the line removes from a workspace is not this unit's. The line's own handling is issue #365.

## gemini-6: the install's teardown is unguarded

**Checked.** The unguarded `destroy` in `runInstall` is real. The stated trigger is not: the provider's first `destroy` on a sandbox its wall clock ended returns normally. It throws when the container's removal, the meter read or the egress-log read fails.

**Fix.** The scan catches a throw from `runInstall` and reports `build.install` as `indeterminate`. `runInstall` still throws, which is what the line's caller expects.

## Acceptance after the fixes

`node scripts/local-check.ts full`: nothing failed here. 28 registry entries need CI's paid suites and were not run here.
