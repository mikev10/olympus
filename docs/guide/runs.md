# Running and following runs

What [Getting started](getting-started.md) leaves out: the other commands, where runs spend their time, what a run reads from your repository, and how to write a run's files by hand.

## The other commands

| Command | What it does |
|---|---|
| `cancel <run id>` | Stops a run. |
| `outcomes [--from <time>] [--to <time>]` | Safety and throughput rates over every run, each with its sample and bound. |
| `findings` | Every located review, critic, and nightly finding, and whether it is open, addressed, or dismissed. |
| `dismiss-finding <finding id> --cause <cause>` | Records that a finding will not be worked, with a cause and no text. |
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
