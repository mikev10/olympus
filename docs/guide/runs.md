# Running and following runs

What [Getting started](getting-started.md) leaves out: the other commands, where runs spend their time, what a run reads from your repository, and how to write a run's files by hand.

## The other commands

| Command | What it does |
|---|---|
| `cancel <run id>` | Stops a run. |
| `outcomes [--from <time>] [--to <time>]` | Safety and throughput rates over every run, each with its sample and bound. |
| `findings` | Every located review, critic, and nightly finding, and whether it is open, addressed, or dismissed. |
| `dismiss-finding <finding id> --cause <cause>` | Records that a finding will not be worked, with a cause and no text. |
| `proposals` | What the learning loop proposes about grants and denials, with its evidence, what lapsed since the firing before, whether a later firing was refused, and whether each is open or dismissed. Nothing applies one. |
| `dismiss-proposal <proposal id> --cause <cause>` | Records that a proposal will not be applied, with a cause from `grant-still-needed`, `use-not-recorded`, `denial-intended` or `not-a-cause`, and no text. |
| `telemetry <run id>...` | A finished run as OTLP/JSON traces and metrics, printed or sent to a collector. |
| `readiness [--revision <rev>] [--manifest <path>] [--json]` | The autonomy ceiling the repository supports at a commit and what to fix to raise it, and with `--manifest`, whether each security check finishes inside its timeout (see [Readiness](readiness.md)). |

`outcomes` also says where runs spend their time, under `flow`, per
station. `timeInStation` is how long a finished run stood in a station:
from entering it to entering the next, or, for the station it ended in, to
the record that ended it (a cancellation, a halt, a park, the approval that
passed it, or the close of a merged run's observation window), one sample
per run, its median and 90th percentile with the sample size. A run parked
or halted in a station counts there and not in the next. `waitingInStation`
is the part of that time it stood at an exit waiting for a person to
approve, from the request to the approval or to when the run left the
station, and is shown beside it, never as a ratio. `inFlight` counts the
unfinished runs by the station each last entered; an unfinished run is in
no time figure. Each is read from the station entries in run state and the
approval requests and grants in the decision record, on the runtime's
clock. They are not pull request or review times on GitHub, which are not
measured, and not a score: a station with a long time is where to look, not
a verdict. A merged run still being observed, or a run whose state predates
station entries, is counted (`unended`, `unrecorded`) rather than read as
zero, and so is a run whose records cannot measure a station, such as a
clock that stepped back or waiting longer than the time in the station
(`unmeasured`).

## What the learning loop proposes

`proposals` reads what the learning loop proposed. The loop is a scheduled
job, `learn-proposals`, that a policy turns on with a schedule naming it
and a `learning` block under `triggers`:

```yaml
triggers:
  schedules:
    - { id: learn, template: learn-proposals, at: "04:00" }
  learning:
    windowMs: 2592000000   # read the runs admitted in the last 30 days (at most 90)
    leastSample: 20        # propose nothing from fewer runs (at least 5)
```

Each firing reads every run admitted in the window and proposes two things.
The first is removing a grant no use on record needed: a role no call ran
under, a station no call ran at, an egress host no connection reached, an
install registry nothing installed from, or an escalation that never
raised a tier. A run still in motion is not counted as going without a
grant, and a use in it counts. The second is reviewing a denial: a refused
host or relay bound met by failed work clearly more often than by work that
passed, over at least `leastSample` runs on each side, with the failure rate
and its 95% bound on each side. Tasks that have not settled are counted
against the proposal. It shows that the two went together, not that the
denial caused the failure.

`notMeasured` lists what the record could not show, which is never
proposed: a tool, a host behind a sandbox whose proxy log never closed, a
registry where a run reused an earlier run's install, a denial at `review`
where more than one role could have been the reviewer's, and anything seen in
too few runs.

Nothing applies a proposal. A person edits the policy, the edit governs runs
admitted after it, and the next firing reads the proposal as `applied`. A
proposal carries no text but the grant or denial it names, and the hashes of
the records behind it. A refused host is named only where it is a DNS name or
an address, and it is the name the agent asked for. A proposal never names a
test, a rubric, a check, an approval or a cap. A store the job cannot read
whole is refused, with nothing proposed, and `refusedSince` says so beside
the last proposals.

## What a run reads

A run is built over the tree of `--base-commit` as git stores it, never over
the working copy: nothing uncommitted, untracked, or ignored there (a `.env`,
`node_modules/`, a build output) reaches a model, and uncommitted changes do
not matter to a run. The one exception is the run's own files, the ones
`create` names: they join that tree with the bytes `create` read. If you
commit them, commit them as they stand, since a committed run file whose
bytes differ from the working copy's (on a `core.autocrlf=true` checkout its
line endings do) is refused. A secret that is committed is in the tree; keep
it out of every model's tree with the policy's `sensitivePaths`.

A commit that holds a directory named `node_modules`, `.venv`,
`site-packages`, or `__pycache__`, at any depth, is refused by `create`,
which names each path. A run replaces every such directory with its own
install before a check runs, so what the commit holds there would never be
tested, scanned, or reviewed. Move, rename, or remove it. `readiness` does
not refuse such a commit: it scans it without those directories.

A commit with a lockfile to install that holds a regular file under a name
its installer writes a tree under (`node_modules` for npm and pnpm, the
other three for Python, `.gomodcache` for Go), at any depth, is refused by `create` too, naming
the first five paths and counting the rest: the install cannot place its
tree where the file is. `readiness` reports
`build.install` as absent for the same reason, and installs nothing.

When a model or sandbox call fails, the run retries it, and the failure is
recorded with the error's first 400 characters: `events` shows each one as it
happens, and a run stopped by its retries shows the last under
`lastFailure` in `status`. That text is the CLI's or the container's own
output, shown as it was written.

## Writing the run files by hand

To write the run files by hand instead, [examples/run/](../../examples/run) holds a
set for one small change: a spec, the acceptance tests, a verification
manifest with a check that fails on the base, the spec's security part, and
the task graph. Copy it into the working copy and name its files to `create`
with `--spec`, `--tests`, `--security-part`, `--manifest`, and `--graph`.
Each is a path inside the working copy and is read only from there: a file
that is a link out of it, or lies under one, is refused, as is anything but
a regular file and a file over 1 MiB. A link that stays inside the working
copy is read. A run names at most 256 files across all of them, holding at
most 16 MiB together, and names each file once: two names for one file,
however spelled and whether through a link or a hard link, are refused, as
is a file on a file system that gives it no file id to tell them apart by.

## Starting from a spec already approved

A spec a run drafted and a person approved, whatever became of that run
afterwards, does not have to be drafted again. Name the run to
a new run's `create` with `--spec-from <run id>` in place of `--spec` or
`--draft-spec`, and without `--intent`: the new run's spec is the earlier
run's approved spec, with its security part, run requirements and
questions. The tests are named or drafted as for any run.

Admission reads that spec from the Vault, not from the working copy, and
refuses it, naming the earlier run and the reason, unless every one of
these holds:

- the earlier run is in this Vault and is not the new run;
- its spec was drafted, not supplied by a person and not itself carried;
- it is not a bug-fix run;
- its run state holds a lock for `spec`, and the lock says a person
  approved it, not the policy;
- the bytes the Vault holds are the ones the lock names, file by file, and
  the draft holds the spec and its three parts and nothing else;
- neither the working copy nor the base commit holds `.drafts/<run id>` for
  the new run;
- the test framework, test command and test directory the runtime derives
  from the new base are the ones the carried run requirements name. Where
  one has moved, the refusal names it; draft the spec again with
  `--draft-spec`;
- each of those facts the earlier run's base gave, the new base gives too.
  A new base with no supported test framework, or one that keeps its
  framework and has no test left, is refused as `stack-moved`, naming the
  field and what the earlier base gave, since the carried run requirements
  still describe the earlier repository. Where neither base gives a fact,
  the earlier run's drafter wrote it, and it is carried as written: nothing
  Olympus can read has moved, and nothing holds that value to the new
  repository;
- for an earlier run drafted before Olympus recorded what its base gave,
  the new base gives all three facts. Otherwise the run is refused as
  `stack-unrecorded`: the earlier record cannot say whether the repository
  has moved, so draft the spec again.

Nothing else of the earlier run is carried: not its intent, its critic's
findings, notes on a rejected draft, its tests, its plan or its approvals.
The `spec` exit is the policy's cell, as for a spec you supply: where it
says a person approves, the new run waits for one again. No spec drafter
or critic is called, so the cost ceiling is that of the same run with a
supplied spec. The new run's admission record names the earlier run, the
hash of its lock record and the draft's hash, and the new run reads only
its own records after that.
