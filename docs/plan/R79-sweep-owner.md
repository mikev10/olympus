# R79 — The sweep keeps what a live owner still holds

**Unit:** R79 (M2, after the publish, maintainer)
**Depends on:** R77 Test runs are deterministic and leave nothing behind
**Blocks:** nothing by the dependency table. R32's view client is made through the same provider and carries whatever labels it puts on.

R77 gave every container and network the local provider makes an ownership
label, and a sweep that removes labelled ones once they have been dead for
thirty minutes. The label says which provider made an object and not which
process holds it, so the sweep takes age for proof that the owner is gone
([#284](https://github.com/mikev10/olympus/issues/284)).

This unit puts the owner on the object: the process that made it, and the
host that process runs on. The sweep asks whether that process is still
running, and keeps what a running owner holds at any age. Where it cannot
tell, the age stands as it does today. No answer removes anything sooner
than today, and none stops a running container. The unit also makes two
test files count only what they made, on every path
([#338](https://github.com/mikev10/olympus/issues/338), D-A-BL-13).

Written by the amendment A-R79-01 (`docs/decisions/R79.md`), drafted by the
nightly agent and checked against the code on `v2` at 4ac5df9. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
leaves one thing to the unit's start: whether a running container whose
owner is proved gone may be stopped, which is the last line of
[#260](https://github.com/mikev10/olympus/issues/260). "Where the unit
stops for the maintainer" says what this spec does with it and why.

---

## What the code holds, verified against it

Paths are under `packages/`.

| Input | Where it is | What it means here |
|---|---|---|
| The ownership label is one key and one constant value, `factory-sandbox.owner=local-docker-provider` | `sandbox/src/local/labels.ts:20-21`, `:24-26` | it names the provider, and nothing a sweep can test for life |
| A caller that names the ownership label's key is refused at `create` | `labels.ts:40` | the rule a second label of the provider's own follows |
| The provider builds its labels once, at `create`, and holds them for its life | `sandbox/src/local/provider.ts:465`, `:421`, `:443` | the process that called `create` is the owner, and one place names it |
| Every create site takes those labels: the sandbox, a probe, a browser, the proxy and its two networks, the relay and its networks | `provider.ts:597`, `:688`, `:723`, `:448`, `:453`; `sandbox/src/local/proxy.ts:323-330`; `sandbox/src/local/relay.ts:1341-1349`; `sandbox/src/local/docker.ts:339-340` | a label added where the labels are built reaches all of them |
| A provider's handles are a map in its own process | `provider.ts:422` | nothing adopts another process's containers, so what a dead owner made has no owner |
| The sweep finds by the label's key alone | `sandbox/src/local/sweep.ts:60-62`, `:108`, `:138` | objects made before this unit, and a fixture's, are still found |
| A container that is not `exited`, `dead` or `created` is kept as `live`; any other is held to the age and to nothing else | `sweep.ts:113-125` | where the owner is asked: after the state, before the age |
| A network with any container on it is kept as `in-use`; an empty one is held to the age | `sweep.ts:144-161` | the same place for a network |
| Removal is `docker rm` and `docker network rm` with no `--force` | `sweep.ts:126-127`, `:162-163` | unchanged by this unit |
| The age is thirty minutes on the daemon's clock | `sweep.ts:27`, `:97-101` | unchanged |
| The sweep reads a container's state, times and name as one line split on a bar | `sweep.ts:109-111`; a network's at `:139-141` | a value a host chose must not be joined into that line |
| Why an object was kept is one of four reasons | `sweep.ts:50` | a fifth says an owner holds it |
| A live run holds a stopped container on purpose: teardown stops the proxy, and the relay, and then reads its log | `proxy.ts:487-491`; `relay.ts:1516-1522` | the first of #284's two stalls |
| A live run holds an empty network for a moment: the networks are made before the container that joins them | `proxy.ts:323-330` | the second |
| The package already names a holder by host and process, and asks whether it runs | `sandbox/src/local/image.ts:225`, `:158-165`, `:208` | the precedent: `hostname()`, the process id, and signal 0, where a process this one may not signal is running |
| There, "not running" is used only to refuse sooner; a lock left behind is never taken over | `image.ts:188-189`, `:208-213` | an answer of "gone" has never been a licence to remove in this package |
| The sweep is called by one file, the tests' global setup, which prints what was removed and what could not be | `sandbox/test/sweep-setup.ts:12-19`; `git grep -n sweepLeftovers -- packages scripts` | no run of the line sweeps; an operator may call the export (`sandbox/src/index.ts:14`) |
| The host builds its provider with no labels of its own | `api/src/host/compose.ts:241-246` | a real run's objects carry the ownership label and no other |
| A provider is refused on an endpoint that is not a socket or a pipe of this machine | `sandbox/src/local/docker.ts:266-268`, `:313-318` | the daemon is local, and several hosts' worth of processes can still share it: run 4 below |
| A fixture's own containers carry the key with the value `conformance-fixture` | `conformance/src/registry/local-sandbox.ts:182-185` | they name no process, so they keep the age |
| The browser tests count by their own label and a name prefix, in three tests of twelve | `sandbox/test/browse.test.ts:95`, `:98-101`, `:261`, `:347`, `:354` | the nine others never count |
| Those nine include a refused host, a failed step, and a port nothing listens on | `browse.test.ts:264-333`, `:357` | what #338 calls the error paths |
| Every sandbox a browser test made is destroyed after the test | `browse.test.ts:244-247` | so a count made after `destroy` proves nothing about the call |
| The wait for a running browser container is 100 looks, 100 ms apart | `browse.test.ts:339-342` | no deadline on the clock |
| The probe tests list every container on the daemon named `probe-` | `sandbox/test/probe.test.ts:85-88` | whichever run made it |
| They already make their provider with a label of their own | `probe.test.ts:81-82`, `:101` | the label to count by is there |
| They wait for a running probe by 50 looks, 100 ms apart, twice | `probe.test.ts:143-146`, `:187` | the same wait the entry names in the browser tests |
| The sandbox's container sleeps in a loop with no end of its own | `provider.ts:48`, `:373` | "the wall-clock budget, not this number, is what ends the container" |
| The wall-clock budget is a timer in the provider's process | `provider.ts:631-640` | it ends with that process: run 3 below |
| Each paid suite's report is keyed on its package's tree and every workspace package it depends on | `scripts/driver-report-key.ts:1-4`; `.github/workflows/ci.yml:233`, `:382`, `:530` | a change under `packages/sandbox` changes all three keys: run 8 below |

## Run for this spec

On this host, Linux 6.18, Node 22.23.5, as root, against a Docker daemon
29.10.1 started in the container for these runs. Scratch files, not
committed. The package's tests ran against its pinned images, pulled by
digest through a registry mirror because Docker Hub refused an anonymous
pull; the scratch runs used an unpinned Alpine.

| | What was run | What it did |
|---|---|---|
| 1 | A live process makes a labelled network and a labelled container that has exited, waits four seconds, and `sweepLabelled` is called with an age of three | both removed, with the process that made them still running. This is #284's first gap with the age shortened, and what the unit's first test shows failing |
| 2 | `process.kill(pid, 0)` on a child, on the same id after the child is killed, and on that id once the kernel has given it to another process (`ns_last_pid`) | running; `ESRCH`; **running**, with a start time of 44866 ticks where the dead child's was 44855. A process id alone says a dead owner is alive |
| 3 | The same call on root's live process, made as uid 65534 | `EPERM`. A process the asker may not signal is running, as `image.ts:163` reads it |
| 4 | The same call on a live process, made from another pid namespace (`unshare --pid --fork --mount-proc`) | `ESRCH`, for a process that is running. The host name and the boot id read the same on both sides; only `/proc/self/ns/pid` differs. Seen from a neighbour's namespace, a live owner reads as no such process |
| 5 | A process provisions a `deny-all` sandbox with a budget of six seconds and starts a background command in it. Once left alive, once killed after one second | left alive: the container is gone by nine seconds. Killed: the container is running at 40 seconds and the command has written 41 lines. **The budget ends with its owner** |
| 6 | The same with an allowlist, killed, then a sweep of that label with no age to wait for | the sandbox and its proxy are running and both networks stand. The sweep keeps all four, as `live` and `in-use`, and removes nothing. They were removed by hand |
| 7 | A second label holding a host, a process id and a start, on a container and on a network | read back whole by `inspect`, and both objects still found by the first key alone |
| 8 | `node scripts/driver-report-key.ts` for the two drivers and `api`, before and after one line added to `sandbox/src/local/sweep.ts`, and to `sandbox/test/sweep.test.ts` | every key changed both times |
| 9 | `vitest run test/sweep.test.ts test/sweep-wiring.test.ts test/probe.test.ts`, then `test/browse.test.ts`, on `v2` | 28 passed; 41 passed. No probe container was left behind after `destroy` on this host |
| 10 | The probe tests again, with a container named `probe-a-neighbours` running on the daemon | 3 of 13 failed: two on their count, and one that inspected the neighbour's container as its own probe |
| 11 | The browser tests again, with `--rm` taken out of `browseRunArgs` so that no browser container removes itself. The edit was reverted | the three tests that count failed on their count, and the test of the argument list failed for the missing flag. The eight other tests whose call starts a browser passed, and twelve browser containers were left on the daemon |

## Where the entry and the code differ

- **"Such as the owning process and its host."** That is how the tag lock
  already names its holder. Runs 2 and 4 show what the two words need to
  hold: a process is an id and the time it started, or a reused id reads
  as the owner; and a host is more than its name, or a live owner in
  another pid namespace reads as gone.
- **#338 is closed and its work is not done.** It was closed on 2026-12-06
  when it joined this unit (D-A-BL-08), under the rule that a review
  finding is written into the unit that owns it. The browser tests on
  `v2` are as the issue describes them.
- **The probe tests have the browser tests' wait.** The entry names the
  100 looks in `browse.test.ts`. `probe.test.ts` waits the same way, by 50
  looks, in two tests. This spec has both files wait on a deadline.
- **What #260 still asks is larger than "containers that stay until they
  stop".** A sandbox's container never stops on its own, and its budget is
  a timer in its owner's process. A killed owner leaves a sandbox, its
  proxy and its relay running with no budget, until the daemon restarts
  (runs 5 and 6). That is a limit on a control and not on housekeeping,
  and this spec does not build its fix.
- **No real run sweeps.** The entry's "a shared local daemon" is a
  developer's, swept before each package's tests. Nothing in the host
  calls the sweep.

---

## Deliverables

- **Every object names the process that made it.** `create` adds a second
  label of the provider's own beside the ownership label, proposed as
  `factory-sandbox.owner-process`. Its value names the host the calling
  process runs on, that process's id, and when the process started. The
  first label keeps its key and its value. A caller's `labels` naming the
  new key is refused, as one naming the first is.
- **What a host and a start are** is fixed at the unit's start, by running
  on each platform the provider supports, and recorded. On Linux the host
  is its name, its boot id and the process's pid namespace, and the start
  is the kernel's own figure for the process; runs 2 and 4 read the last
  three from `/proc`. Whatever a platform uses, the owner reads its
  own start by the same means a sweep will later read it, so the two
  cannot differ by a rounding.
- **The sweep asks about the owner, and has three answers.** `alive`: the
  host is this one in every part, a process runs at that id, and where the
  platform lets a sweep read another process's start, the start is the
  label's. A process the sweep may not signal is running. `gone`: the host
  is this one in every part, and no process runs at that id, or one does
  with another start. `unknown`: anything else. No label, a label that
  does not read whole, another host, or a part of the host this platform
  cannot read for itself.
- **A live owner's object is kept at any age.** A container that is not
  running, and a network with nothing on it, are kept as `owned` where the
  answer is `alive`, before the age is looked at. The state and the
  membership are still read first, so a running container is `live` and a
  network with a member is `in-use`, as today.
- **Any other answer leaves the age as it is.** `gone` and `unknown` are
  held to the same thirty minutes, by the same clock, and removed by the
  same commands. Neither removes an object sooner than today.
- **The label is read so that no host name can break the reading.** The
  owner's text is not joined into the line the sweep splits on a bar. How
  it is read is the unit's choice; a host name holding a bar, a quote or a
  newline reads back whole or reads as `unknown`.
- **The report says what was asked.** Each object the sweep lists carries
  the owner's answer. A running container whose owner is `gone` is still
  kept as `live`, and the tests' setup prints one line for it, naming the
  container and the process that made it, so a person can remove it. The
  sweep removes none.
- **The browser tests count on every path** (#338). After each test whose
  call starts a browser, and before `destroy`, the suite's own label shows
  the sandbox's container and no other. The wait for a running browser
  container is held to a deadline on the clock.
- **The probe tests count only their own** (D-A-BL-13). `probeContainers`
  lists by the label the file's provider already carries, never by a name
  on the whole daemon, and the two waits are held to a deadline.

## Contract amendments

None. `KeptReason` gains `'owned'` and the report gains the owner's
answer, in `packages/sandbox/src/local/sweep.ts`, which is no contract
file and no protected path. `SandboxProvider`, `SandboxSpec` and
`LocalDockerOptions` stay as they are. A need for a change to a contract
file stops the unit.

## Where the unit stops for the maintainer

- **A running container whose owner is gone is named, and not stopped.**
  The entry leaves the choice to the start. Three routes were weighed.
  *Stop it on `gone`:* this is the only route that meets #260's second
  done-when as written, and the only one where a wrong answer costs a live
  run its sandbox. Run 4 is that wrong answer wherever a host is taken to
  be its name, and a host identity that is too coarse on a platform
  nothing here ran on gives it again. *Record the limit
  and close #260:* what would be recorded is run 5, a sandbox with no
  budget. *End each container at its own budget, without its owner:* this
  closes the gap where it starts and needs no proof that anyone is gone,
  and it changes what a sandbox runs, which is a unit of its own. This
  spec takes none of the three as a deliverable. It names such a container
  in the report, keeps "removing a running container" out of scope, and
  leaves #260 open for the unit an amendment places.
- **`gone` removes nothing sooner.** #284 says the sweep falls back to age
  "only where it cannot tell", which can be read as removing a dead
  owner's objects at once. This spec holds them to the age. The answer is
  only as good as the host's identity, the age costs thirty minutes of
  disk, and a rule under which no answer removes sooner cannot be made
  unsafe by a wrong one.
- **A probe container left behind after `destroy`.** If the unit finds the
  provider itself leaves one, that is a defect in what shipped. The unit
  stops and says so, and does not narrow the listing over it (the entry).
  Run 9 found none on this host.
- **A registry entry.** None is specified. R77 registered none for the
  sweep, which runs before a developer's tests and judges no run. One
  would be a file under `packages/conformance/`, a gate path this unit
  does not declare.
- **A platform where a sweep cannot read another process's start.** There
  a process at the owner's id is `alive`, and a reused id keeps an object
  until the process that took it ends. The same holds for one process
  whose start the sweep is not allowed to read. The unit records which
  platforms those are. It does not weaken `alive` anywhere the start can
  be read.

## Out of scope

- Stopping or removing a running container, on any answer.
- Removing anything sooner than the age, on any answer.
- A sandbox, a proxy or a relay that ends at its budget without its
  owner. Noticed here and not built.
- Anything unlabelled; matching by a name; images and build cache.
- A removal conditional on a finish time, which Docker does not offer. A
  container restarted and stopped between the sweep's look and its
  removal is closed only as far as the owner test closes it (the entry).
- The age, the daemon's clock, and how a container's age is read.
- Where the sweep runs, and that a sweep that cannot run does not stop the
  tests (D-R77-07).
- An owner on the containers a conformance fixture starts itself. They
  keep the age.
- Adopting or taking over another process's objects.
- A heartbeat, a lock file or a socket in place of the process itself.
- CI workflows. Runners start clean.

## Conformance

Each is a test in `packages/sandbox/test/`, shown failing first against
the code it replaces. Those that start a container need a Docker daemon
and are not skipped without one. As in `sweep.test.ts` today, each sweeps
under a label key of its own, so no case removes a neighbour's object.

- **A live owner's objects are kept at any age.** An exited container and
  an empty network labelled as this test's own process's, swept with no
  age to wait for, are kept as `owned`. On the old code both are removed,
  which is run 1.
- **A dead owner's objects wait the age and no less.** Labelled as a child
  process that has exited: kept as `fresh` with an hour's age, removed
  with none, and the answer in the report is `gone`.
- **A reused id is not the owner.** Where the start can be read, a label
  with this process's id and another start answers `gone`.
- **What cannot be established is `unknown`, and waits the age.** No owner
  label, as an object made before this unit; a value that is not whole;
  another host name; and on Linux another boot id and another pid
  namespace. Each is kept as `fresh` with an hour's age and removed with
  none.
- **A process that may not be signalled is running.** The owner test given
  `EPERM` answers `alive`.
- **A hostile host name.** An owner whose host name holds a bar, a quote
  and a newline reads back whole or as `unknown`, and the container's
  state, times and name are still read right.
- **The provider names its owner.** Every container and network of a
  provision carries the new label naming the test's process, beside the
  first, and the sweep at its real age keeps them. A probe and a browser
  container carry it too.
- **A caller may not name the owner's key.** `create` with it in `labels`
  is refused at the `labels` layer.
- **A killed owner, end to end.** A child process provisions an allowlist
  sandbox and is killed. Its running containers are kept as `live` with
  the answer `gone`, its networks as `in-use`, and the setup's line names
  each running container. Nothing is removed, and the test removes what it
  made.
- **The browser tests' own proof.** With `--rm` taken out of
  `browseRunArgs` for one run, each of the eleven tests whose call starts
  a browser fails on its count; on `v2` three do and eight pass (run 11).
  The edit is reverted and the run is in the record.
- **The probe tests' own proof.** With a container named `probe-` of
  another's running on the daemon, `probe.test.ts` passes; on `v2` three
  of thirteen fail (run 10).
- `sweep.test.ts`, `sweep-wiring.test.ts`, `probe.test.ts` and
  `browse.test.ts` as they stand pass unloosened. Where one asserts a
  label's value or a reason, it is changed to say what the object now
  carries, and none is deleted.

## Done when

- every case above is present and passes with a Docker daemon:
  `pnpm --filter @olympus-ai/sandbox test`
- each case that changes behaviour was seen failing on the old code, and
  `docs/decisions/R79.md` says what failed and how
- what a host and a start are on each supported platform is in
  `docs/decisions/R79.md`, with the run it was read from, and a platform
  nothing was run on is named as one
- `git grep -nE "i < (50|100)" -- packages/sandbox/test/browse.test.ts packages/sandbox/test/probe.test.ts`
  prints nothing
- `git grep -n "'name=probe-'" -- packages/sandbox/test/probe.test.ts`
  prints nothing, or prints a line that also filters by the file's label
- `git diff --name-only origin/v2...HEAD` matches nothing in
  `.github/protected-paths.txt`
- [#284](https://github.com/mikev10/olympus/issues/284) is closed by the
  unit's merge. [#260](https://github.com/mikev10/olympus/issues/260) is
  not: its last line goes to the unit an amendment places for it, and the
  merge says so on the issue
- every sentence in `README.md`, `CONTRIBUTING.md` and `docs/plan/` the
  unit makes false is corrected, and the pull request names each or says
  why none needed it (`CLAUDE.md`, working rule 7)
- `@olympus-ai/sandbox` has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass,
  and `node scripts/local-check.ts full` once
- `git ls-files -- .plan/` prints nothing

**Gate paths:** none. The unit changes `packages/sandbox/src/local/` and
`packages/sandbox/test/`, and no file `.github/protected-paths.txt`
matches. A change anywhere under `packages/sandbox` changes the key of all
three paid reports (run 8), so the merge needs a paid run of each, which
is the maintainer's.

**Invariants.** I5 is the one this unit leans on, in the direction R77
set for the sweep: what it cannot establish it keeps, and no answer about
an owner removes an object sooner. I8: each rule above has a test that
fails when the rule is deleted, and the two test files are shown to fail
for a container they did not count. I10: the new label's key holds no
Greek name. I1 to I4, I6, I7 and I9 are untouched: the unit grants
nothing, reads no payload, and changes nothing in `core`.

**Known limits, stated now.** A running container whose owner is gone
still runs, with no budget, until a person or a daemon restart ends it;
the report names it. A live owner that failed to remove an object keeps
it until that owner ends, where today the age would take it; `destroy`
already throws the removal that failed (`provider.ts:843-844`). An object
made before this unit, and a fixture's, has no owner and waits the age.
Where a platform gives a sweep no start to read, a reused id reads as the
owner. And #284's second gap stays for an object whose owner is not
`alive`: a container restarted and stopped between the sweep's look and
its removal is removed on the age it had at the look. Only its owner
could restart it. A dead owner cannot, and the provider's one `docker
start` is the first start of a container it has just created
(`docker.ts:191-192`): nothing starts one that has stopped.
