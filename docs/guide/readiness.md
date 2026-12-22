# Readiness

`olympus-ai readiness [--revision <rev>]` asks the host to scan
`FACTORY_REPOSITORY` at a revision (default `HEAD`) and prints the highest
autonomy level the repository can support, the probe that holds the ceiling
there, and what to fix to reach each level above it: every probe the ceiling
reads that is not supported, with the reason the scan recorded. Probes the
ceiling does not read, such as the linter, are listed apart. `--json` prints
the whole report instead, every probe with the command it ran and what was
observed. The reasons hold output of the repository's own tools, so the
summary removes terminal control sequences from them; the JSON holds them as
recorded. The scan installs and runs the repository's
checks in sandboxes and takes minutes. A scan calls no model and spends no
API credit: every probe's outcome is computed from what the runtime observes.
It writes nothing.

The install is the one a run performs. Every dependency tree the commit holds
(`node_modules`, `.venv`) is removed first. The installer then runs in a
sandbox of its own over a copy of the manifests and the lockfile, with no
lifecycle script, and can reach only the hosts the policy's
`installRegistries` names. With none named, nothing is installed and
`build.install` says so. When the install asks for a host that is not
named, the probe lists that host, read from the sandbox's own proxy log, so
you can tell a missing grant from a broken repository.

Every other step has no network at all: the build, the suite, the linter,
the type checker. The checks of a run have none either. So a repository
that generates code in `postinstall` (Prisma's client), or fetches
while it builds (`next/font` from Google Fonts), scans `L0` today, and
would fail the same way at `verify`. Granting a host does not change
that. [#141](https://github.com/mikev10/olympus/issues/141) tracks it.

One limit applies on every stack. Whether the suite ran, and what it
measured, is read from the report the test runner writes, and the runner's
process also loads the repository's code. Code in the commit being scanned
can therefore write that report itself. The author of that commit can raise
their own ceiling this way, to `L2` at most. The `verify` gate reads the
same kind of report and has the same limit
([#42](https://github.com/mikev10/olympus/issues/42)).

Admission runs the same scan on a run's base commit. A run that asks for a
level above that commit's ceiling is refused, never lowered, and the refusal
names the probe or the scan limit that holds the ceiling. Policy still caps
the level as before; the lower of the two binds.

With `--manifest <path>`, naming a verification manifest in the working copy
as `create` does, the host first runs each security check the manifest pins
once over the commit's tree and prints what each did. The summary has a line
for each: `finished` with how long it took and how many findings the commit
already holds, or that it did not finish with a readable report, and the
reason for that one is printed on stderr. With `--json` each is under
`securityChecks` with its outcome: `finished`, `unreadable` for a report the
runtime could not read, or `no-result` with the reason for a scan that was
stopped at its timeout or could not run.
The tree is the one a run's base scan reads: the commit, less every
directory named as a dependency tree, which a run's install removes. Only
the scanner image declared for a check's kind is run, with no network
access; a manifest admission would refuse is refused here with the same
problems, and nothing is scanned. So is a path that leaves the working copy,
as spelled or through a link, a file over 1 MiB, and a commit holding a
submodule, which no run can be built over. This reports and gates nothing: no run is
refused and no ceiling lowered by it. Without the flag the command says the
security checks were not run.
