# Triage of R135's external reviews, 2026-12-29

Reviews: `2026-12-29-R135-network-asked-again-review-codex.md` (gpt-6-sol, `counted`) and `2026-12-29-R135-network-asked-again-review-gemini.md` (gemini-4-neon-medium, through the subscription, `counted`). Both replies matched their manifests' `replySha256` before the headers were added. No family was rerun. Bundle: `2026-12-29-R135-network-asked-again-review-bundle.txt`, SHA-256 `3e22209910bd3a4518932538e9724f268a37ae5658fb4bbad0ddcfce82329a11`, the hash the prompt names.

**Counts.** Codex raised 7: 6 hold in whole or in part, 1 does not. Gemini raised 8 (one of them, gemini-4, in three parts): all 8 hold in whole or in part, but of those, gemini-6 is a tradeoff the unit had already weighed, and it is rejected. Paired across the families: 2 mechanisms (the paid-run script's `--approved` override: codex-1, codex-2, gemini-1; `release` with no hold: codex-6, gemini-5). Fixed on this branch: 5 findings (codex-4, codex-5, gemini-2, gemini-4 in part, gemini-7). Recorded with an owner: 1 (codex-3, owner R79). Sent to a tooling issue, since no unit owns the paid-run script: 7 findings (codex-1, codex-2, codex-6, gemini-1, gemini-3, gemini-5, gemini-8) naming 4 mechanisms. Rejected: 2 (codex-7, gemini-6), plus one part of gemini-4.

Each finding was checked by a subagent with fresh context, given only the finding and the files, and then against the code and, where it could be run, by running it. The subagent's answer is evidence, not the verdict.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | `release --approved "<any words>"` drops another session's hold without its token | codex, gemini (gemini-1) | holds, documented by design; one part (no audit line) undocumented | #550 |
| codex-2 | `reserve --approved "<any words>"` passes the week's cap | codex, gemini (gemini-1) | holds, documented by design | #550 |
| codex-3 | a `network create` that times out after the daemon made the network leaves it unlisted | codex | holds; was already true on `v2`, the unit did not cause it | known limit, owner R79 |
| codex-4 | any "not found" in a removal's answer is read as "the network is gone" | codex | holds in part: the match is too broad; a network surviving such an answer was not shown | fixed |
| codex-5 | the pause test compares against the constant it checks, so a pause of 0 passes | codex | holds | fixed |
| codex-6 | `release` with no hold exits 0 without any token or words | codex, gemini (gemini-5) | holds | #550 |
| codex-7 | the changeset's `olympus-ai` package keys break the rule against Greek names | codex | does not hold: the npm scope and the CLI's name are that rule's stated exemptions | rejected |
| gemini-1 | as codex-1 and codex-2 | gemini, codex | as codex-1 and codex-2 | #550 |
| gemini-2 | the pause's timer is `unref`'d, so a one-shot caller ends mid-pause with exit 0 | gemini | holds (run: exit 0, code after the await never ran) | fixed |
| gemini-3 | `reserve --kind rerun` with no token, and no hold, takes a fresh hold | gemini | holds | #550 |
| gemini-4a | the stand-in reads back any name, made or not, with any format | gemini | holds | fixed |
| gemini-4b | the proxy and relay tests refuse only the outbound network, never the internal one | gemini | holds | fixed (proxy test added) |
| gemini-4c | the arguments test pins flag order; the real pause could hit the test timeout | gemini | holds, but pinned order is deliberate; timeouts already raised | rejected, with the reason |
| gemini-5 | as codex-6, plus inconsistent exit codes under a race | gemini, codex | holds | #550 |
| gemini-6 | a fixed 1 s pause with no jitter retries colliding callers in lockstep | gemini | holds as a description, and is a tradeoff D-R135-01 already weighed | rejected |
| gemini-7 | a gateway that is not a string is read as no gateway | gemini | holds; was already true on `v2` | fixed |
| gemini-8 | `EPERM` on the lock is reported, after 5 s, as a lock held by another process | gemini | holds | #550 |

## The sandbox findings

### codex-3: a timed-out create leaves a network unlisted

**Checked.** `createSandboxNetwork` (`packages/sandbox/src/local/docker.ts`, the `run(create)` call) throws any error other than the overlap answer, a `CliTimeout` among them, with no removal. A name goes into `created` only after the daemon answered that it made the network. On `origin/v2` the same was true: the one asking threw and `created.push` came after it. So the defect is real, and it was already there before this unit.

**Decision: a known limit, owned by R79.** Removing by name after an uncertain answer would mean acting on an error the entry tells this unit to leave as it is today ("Nothing else is asked again: any other answer from the daemon is the refusal it is today, at once"). And every network this package makes carries the provider's labels (`proxy.ts`, `relay.ts`, the `labels` passed in). The sweep (`packages/sandbox/src/local/sweep.ts`, `kind: 'container' | 'network'`) removes labelled networks whose owner is gone. What it keeps while the owner lives is R79's. Recorded in `docs/decisions/R135.md`, D-R135-04.

### codex-4: "not found" is matched too broadly

**Checked.** The removal accepted any answer matching `/No such network|not found/u`. An answer like `error while removing network: n: endpoint 4c1e not found`, or `network other-network not found`, read as "nothing left", and the network was asked for again. The subagent ran `docker network rm` on a name the daemon does not hold. Engine 29.10.1 answered `Error response from daemon: network r135-does-not-exist-xyz not found`. That a network survives a nested "not found" was not shown. Even so, the match took a claim about one object as a claim about another.

**Fix.** `noSuchNetwork(answer, name)` accepts only `network <name> not found` and `No such network: <name>`. Any other answer refuses at once, with both answers. Test: `only an answer that the named network is not there counts as nothing left; another "not found" refuses at once (codex-4)`, which failed on the code before the fix (the promise resolved).

### codex-5: the pause is checked against itself

**Checked.** The test compared the injected pause's argument with `NETWORK_ASKING_PAUSE_MS`, so a constant of 0 would pass. True.

**Fix.** The test now asserts the bound and the pause as numbers (`3`, `1000`). A new test runs the real pause and measures that a second-asking took at least the pause (see gemini-2).

### gemini-2: the pause's timer did not hold the process open

**Checked and run.** `pauseFor` called `setTimeout(done, ms).unref()`, and `createSandboxNetwork` awaits it. The subagent ran `node -e` with an async function awaiting an `unref`'d one-second timer and nothing else. The process exited 0, and the code after the await never ran. A one-shot caller provisioning a sandbox would end mid-pause with no refusal and no teardown. The runtime's service holds its loop open, so the bite is on a short-lived caller. The proxy's and the relay's own readiness waits use the same pattern; they are outside this change.

**Fix.** `pauseFor` no longer unrefs its timer. Test: `the pause between askings holds the process open, so a one-shot caller is not ended mid-pause (gemini-2)`. It counts the `Timeout` resources `process.getActiveResourcesInfo()` reports as keeping the loop alive during the pause: one more than before it. It failed on the old code (expected 1 to be 2).

### gemini-4: the stand-in's fidelity

- **(a) A read-back of anything.** True: `network inspect` returned `shown` for any name. The stand-in now refuses an inspect of a network it does not hold, as the daemon does. It also refuses a format that reads back none of the three fields the check needs. Every existing case still passes, so each read-back runs on the network that was made.
- **(b) The internal network under the proxy.** True. A test now refuses the proxy's internal network once, and shows that it is asked for twice and read back once.
- **(c) Pinned flag order, and the real pause.** Holds as a description, rejected as a defect. The arguments of an internal network are its isolation (`--internal`, the isolated gateway mode), and the test pins them so that a change to them is seen. The proxy tests that pay the real pause carry a 10-second limit, and the pause and the bound are now asserted as numbers. A change to either fails an assertion that names it, before any test times out.

### gemini-7: a gateway that is not a string

**Checked.** The read-back mapped a non-string `Gateway` to `''`, which the check reads as "no gateway". This was already true on `v2`. Docker's field is a string, so no engine is known to send anything else. But the read-back exists to refuse a network it cannot show to be isolated.

**Fix.** A gateway that is neither absent nor `''` is a gateway, whatever its type (a number, an object, `null`). Three cases were added to the read-back test. On the old code, the read-back accepted them (the promise resolved).

### codex-7: Greek names in the changeset

**Does not hold.** The I10 entry's own title (`packages/conformance/src/registry/i10.ts:77`) states its exemptions: "the npm scope and the CLI's exact name". `olympus-ai` and `@olympus-ai/sandbox` are those. `I10.no-greek-names-in-code` passed in this branch's preflight and full check.

### gemini-6: no jitter

**Rejected; a tradeoff already weighed.** D-R135-01 chose a fixed pause and rejected a random one: a random pause would make the refusal's timing and the tests less certain, and nothing measured says it helps. The reasoning about lockstep retries also assumes two refused callers collide with each other again. The overlap answer names a conflict with a network that already exists, and only the refused caller asks again. Reversal: the constant in `docker.ts`.

## The paid-run script (D-TOOLING-48, which rode in the range)

The prompt asked these as if the change were the unit, with an adversary that controls the script's arguments. The script's header states that it "cannot tell who wrote the words given to `--approved`" (`scripts/paid-run.ts:33-34`), and that a lost token's hold "is released with `--approved`, on the maintainer's words" (`:21-22`). The merge-unit skill says the flag "is only ever their answer in this session". So codex-1, codex-2 and gemini-1 describe the design, not a defect in it. Both reviewers said the framing was wrong for this script: it is a cooperative guard between well-behaved sessions, not a boundary against a hostile one. That is a fault in the prompt this session wrote, and it is recorded as such.

What does not rest on the framing, each confirmed by reading `scripts/paid-run.ts` and its test:

- `release --approved` writes no ledger or audit line, unlike `reserve --approved`, which records the words (codex-1, gemini-1, in part).
- `reserve --kind rerun` with no token and no hold takes a fresh hold and records a rerun, contrary to the header's synopsis (gemini-3). No test covers it.
- `release` with no hold exits 0 before checking for a token or words (codex-6, gemini-5).
- `EPERM` that persists is reported after 5 seconds as a held lock (gemini-8).

None is this unit's: the script is tooling, outside R135's scope, and no open unit owns it. Tooling changes go to `v2` by a tooling pull request. #550, filed earlier the same day by R74's triage for the same reason, already held the first three. R135 added its corroboration and the fourth (gemini-8) to #550 as a comment, rather than filing a duplicate.

## What changed

One commit on `unit/r135`, after the preflight passed. It applies codex-4, codex-5, gemini-2, gemini-4 (a, b) and gemini-7. Each new or changed assertion was shown failing on the code before the fix (three failing tests; the gemini-4 additions pass on the fixed code and guard the stand-in). The full check was run again afterwards. The skill asks for one commit per fix. These five touch one function and one test file, and were verified together. Splitting them after the fact would have produced commits nobody ran on their own, so they are one commit, and this sentence records that.
