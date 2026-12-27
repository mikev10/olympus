# Getting started

The runtime runs as a service, the host, which serves the HTTP API and is
configured only from its environment. The `olympus-ai` command line is a
client of that API. It also starts the host: `olympus-ai init` and
`olympus-ai host` run the `factory-host` program the same install carries,
as a process of its own. `factory-host` stays, for a container, a service or
a script, and takes the same arguments.

Olympus 5 is an early release: it has not yet been proven by regular use on
real projects. Start on a repository you can afford to experiment with.

## Supported hosts

- **Linux or macOS**, with Node 22 or later, git, and a Docker daemon.
- **Windows: WSL2 (recommended).** Run the host inside a WSL2 distribution,
  with Docker reachable from it.
- **Windows, native: Developer Mode required.** A run's base is copied with
  its symbolic links kept as links, and native Windows lets a process create
  one only with Developer Mode on (Settings, System, For developers). The
  host checks this before it listens: it creates and removes one link under
  `FACTORY_TREES`, and refuses to start if that fails. Links are never
  emulated; a junction links only directories, and a link stored as a file
  would change the hash the locks are taken over.

## Supported stacks

A run's stack is read from the repository: vitest or jest declared in
`package.json`, pytest pinned by `uv.lock` or a hashed `requirements.txt`,
or `go test` in a module with a `go.mod` at its root. A repository that
declares two is refused, naming both.

**Go.** The tests are `go test` with the standard `testing` package, run as
`go test -json -count=1 -vet=off` in one pinned Go image (go1.27.5), under
`GOFLAGS=-mod=readonly`, `GOWORK=off`, `GOTOOLCHAIN=local`, `GOPROXY=off`,
`GOSUMDB=off` and `CGO_ENABLED=0`. The runtime installs `go.sum` with
`go mod download` from `proxy.golang.org`, the one registry `init` grants,
and then recomputes the hash of every module it wrote and refuses the
install unless `go.sum` holds it. A module with no requirement commits an
empty `go.sum`; a `go.mod` with none is refused. Tests, assertions, skips
and subtests are read from the source on the host with a pinned grammar,
and nothing is run there. What Go support does not do:

- A check that names a test file runs its whole package, so it is bound
  only where it names every test file of that package. Put a new
  acceptance test in a package of its own.
- A subtest whose name the source does not spell (`t.Run(fmt.Sprintf(...))`)
  outside a table the parse can read, or one started in a helper function,
  is refused, as is a test value stored where the parse cannot follow it,
  a test value's method taken without being called, and a name of the
  test value declared again. Over two public repositories this refused 6
  of 57 test files.
- A `go.work`, a `vendor/` directory, a `go` line newer than go1.27.5, and
  a `replace` to a directory outside the repository are refused by name.
- cgo is off in every check: a package that builds only with it fails.
- A module from a private proxy, or one that needs a checksum host, cannot
  be installed: neither is granted.
- No dependency audit covers `go.sum`; the nightly audit names it as a
  lockfile it does not audit.
- The builder's image holds no Go toolchain, so a builder cannot run the
  tests before it finishes; `verify` runs them.
- The report is the test process's word: a test can print events of its
  own. The runtime refuses a report that names a test no file declares,
  repeats one, or lacks one, and names a `TestMain` as a marker, and does
  no more until the runner runs outside the test process
  ([#216](https://github.com/mikev10/olympus/issues/216)).

## Install

Olympus 5 is published to npm as one package, `olympus-ai`, which installs
both commands. Install it into a directory of its own and put that
directory's commands on your `PATH`:

```bash
npm install --prefix ~/olympus olympus-ai
export PATH="$HOME/olympus/node_modules/.bin:$PATH"
```

In PowerShell:

```powershell
npm install --prefix $HOME\olympus olympus-ai
$env:Path = "$HOME\olympus\node_modules\.bin;$env:Path"
```

`olympus-ai --help` then prints the commands, from any directory. Versions
up to 4.5.16 of `olympus-ai` are Olympus v1, the earlier line, which this
rewrite does not build on.

This is the path the release tests: each version, once published, is
installed by name from the registry into an empty directory, and
set up with `init`, started by `factory-host` and by `olympus-ai host`, and
driven with `olympus-ai`.
Every version is published from CI and carries a provenance statement that
names the workflow run that built it (`npm audit signatures` checks it).

To install what a checkout builds instead, which is the same package packed
from your working tree:

```bash
pnpm install
node scripts/local-release.ts ~/olympus
export PATH="$HOME/olympus/node_modules/.bin:$PATH"
```

In PowerShell:

```powershell
pnpm install
node scripts/local-release.ts $HOME\olympus
$env:Path = "$HOME\olympus\node_modules\.bin;$env:Path"
```

The `olympus-ai` package carries every other package of this repository
inside it. The `@olympus-ai/*` packages are never published: the npm scope of
that name is not this project's, so the published package names none of them
as a dependency, and CI fails if one is put back.

The package carries every third-party package the host runs as well, under
its `dist/node_modules`, at the version and with the bytes this repository's
`pnpm-lock.yaml` holds, and its manifest names no dependency. So an install by
npm, pnpm or yarn, from the registry, from a mirror or from the tarball by
path, holds the packages CI ran, and nothing is resolved from a version range
on the day you install. The release refuses a tarball whose carried packages
are not the lockfile's, and CI installs the packed tarball by name from a
stand-in registry and checks the same. What this costs: the package is about
25 MB larger unpacked, most of it TypeScript; `npm audit` in a project that
installs it does not see the packages it carries; and a fix to one of them
reaches you only in a new release of this package.

## First run

`olympus-ai init` writes everything a first run needs, so no file is written
by hand. Run it in your repository's working copy, naming the branch a passed
run merges into (it is never guessed):

```sh
olympus-ai init --base-branch <branch>
```

`factory-host init` takes the same flags and writes the same files. Add
`--skills` to install the [assistant skills](#driving-it-from-claude-code-or-codex)
in the same command.

It reads the repository's stack with the same detector a run uses: vitest or
jest declared in `package.json`, pytest, or `go test` in a `go.mod`
([Supported stacks](#supported-stacks)). A repository with none, or with
two, is refused, naming what was found. For Go the policy grants
`proxy.golang.org` and protects `go.mod`. It refuses to overwrite any file that
exists, and then writes nothing at all. It writes:

- in `~/.factory/` (another directory with `--config-dir`), outside the
  repository and every tree a model can write: `policy.yaml`, the
  [example policy](../../examples/policy.yaml), at L1, where a person approves the
  spec, the acceptance tests, and the merge; `roles/` and `rubrics/`, the
  examples' own; `host.env`, every variable the host needs except the two
  secrets below, with a generated API token, and on native Windows
  `FACTORY_CONTAINER_UID` and `FACTORY_CONTAINER_GID` as `1000`; and the
  empty `vault/` and `trees/` directories `host.env` names.
- in the repository, `.factory/verify.json`, the checks the runtime runs
  (the stack's tests, `secret-scan`, and `static-analysis`), and
  `.factory/graph.json`, one build task and its review. You need not commit
  them.

`host.env` also holds a second model family, commented out:
`FACTORY_CODEX_SEATS` naming the three critics, the reviewer, and the test
drafter, and an empty `FACTORY_CODEX_KEY`. As written, one family fills every
seat: the run works, records its review seat's independence as reduced, and
records each draft as not judged, and its tests as not written, by another
family. Uncomment both lines and fill in an OpenAI key and those seats run on
the Codex driver, so the family that builds a change does not also judge its
drafts, write its tests, or review it. Those seats then bill that OpenAI
account, within the same per-task budgets the policy sets.

It holds the commits' identity too, commented out and empty:
`FACTORY_COMMIT_NAME` and `FACTORY_COMMIT_EMAIL`. As written, the runtime's
commits carry its own name and address; see [Hosted previews](previews.md#hosted-previews)
for when to set them.

It ends by printing the next three commands. Start the host with the model key
and the git token set in its environment. In bash:

```bash
export ANTHROPIC_API_KEY=<key> FACTORY_GIT_TOKEN=<token>
olympus-ai host --env-file ~/.factory/host.env
```

In PowerShell:

```powershell
$env:ANTHROPIC_API_KEY = "<key>"; $env:FACTORY_GIT_TOKEN = "<token>"
olympus-ai host --env-file $HOME\.factory\host.env
```

`olympus-ai host` runs `factory-host` with the arguments given and returns its
exit code, so either command starts the same host. `--env-file` reads the file through the same table as its
environment: a name the host does not read is refused, and so is one set in
both with different values. Before it listens it asks the model provider
whether it accepts `ANTHROPIC_API_KEY`, with one request that spends nothing,
and does not start on a key the provider rejects or one it could not check.
Where the Codex seats are set it asks the same of `FACTORY_CODEX_KEY`, with
a request that names no model and so runs none: a key that cannot make a
model call is refused, and a restricted key that can is accepted.
An endpoint's key is checked the same way where its file names a
`keyCheckPath`, such as `/v1/models`: a `GET` of that path on the endpoint's
own origin with no credential, which the endpoint must refuse, and then one
carrying the key. Name a path that spends nothing and that the endpoint
answers only for a key it accepts; one it answers for anybody is refused,
since it would pass any key.
A file that names none is accepted, and the host prints that
`FACTORY_ENDPOINT_KEY` is unchecked.
Before it listens it removes what a refused run left in the workspace store
because a file there was held open when the run was refused, and prints one
line for each directory it still cannot remove.
Once it listens it prints one line, and stays in the foreground until Ctrl+C:

```text
factory-host: listening on http://127.0.0.1:7300, admitting runs from /path/to/repo; stop with Ctrl+C
```

In another terminal, from the repository, check the setup before the first
run. This calls no model and spends no API credit:

```bash
olympus-ai --env-file ~/.factory/host.env readiness --manifest .factory/verify.json
```

In PowerShell:

```powershell
olympus-ai --env-file $HOME\.factory\host.env readiness --manifest .factory/verify.json
```

It runs the readiness scan (see [Readiness](readiness.md)), and first runs each security
check `verify.json` pins once over the commit, as a run will: the same
scanner image, rules, and limits, with the check's own `timeoutMs` as its
time limit. A check that does not finish inside its timeout, or writes no
report the runtime can read, is named on stderr with the reason and the
command exits 1. A run with such a check is refused at `test-design`, after
its spec and tests have been drafted and paid for, so raise that check's
`timeoutMs` in `verify.json` and run the command again first.

By this point, and before anything is paid for, the setup has shown that the
install works, the host's configuration is complete, each model key the host
checked is one its provider accepts, and Docker runs a sandbox. Whether the
repository installs and its suite runs there is what the command printed, not
that it exited 0: it exits 0 with gaps, and lists each under the level it
holds the repository below, so read the ceiling and fix what holds it before
asking a run for more. It exits 1 where a security check did not finish. An
endpoint key whose file names no `keyCheckPath` was not checked, and the host
said so when it started. Two things are first
exercised by a paid run. One is a model call itself, through the driver in
its sandbox. The other is `FACTORY_GIT_TOKEN`: it is read at `integrate`,
after every model call has been paid for, so check the token's repository and
permissions against [Configure the host](configuration.md#configure-the-host) before the first run.

Then start the run with the `create`
command `init` printed, which has your workspace filled in, with your intent
in place of `<what to change>`. Its shape:

```bash
olympus-ai --env-file ~/.factory/host.env create --workspace /path/to/repo --base-commit <full sha of HEAD> \
  --level 1 --draft-spec --draft-tests --intent "<what to change>" --manifest .factory/verify.json --graph .factory/graph.json
```

In PowerShell:

```powershell
olympus-ai --env-file $HOME\.factory\host.env create --workspace C:\path\to\repo --base-commit <full sha of HEAD> `
  --level 1 --draft-spec --draft-tests --intent "<what to change>" --manifest .factory/verify.json --graph .factory/graph.json
```

That run is given its task graph, the file `init` wrote. If you edit it, a
task's id is letters, digits, `.`, `_` and `-`, begins with a letter or a
digit, and is at most 64 characters; two ids that differ only in case are
the same id, and a name Windows keeps for a device (`con`, `nul`, `com1`)
is refused. A task's role is named as its role file is: lowercase words
joined by hyphens. To have a planner
draft it instead, put `--draft-plan` in place of `--graph` and its file: the
policy `init` wrote allows a drafted graph one build task, and the cost to
approve is higher by the planner and its critic.

`git rev-parse HEAD` prints the full sha in either shell. Every command takes
`--env-file`, which gives it the host's address and token; `--url` and
`--token`, or `FACTORY_API_URL` and `FACTORY_API_TOKEN`, do the same.

The first `create` starts nothing. It checks everything it can refuse a run
for, the manifest and the tool grants included, and then prints the run's
worst-case cost: the most it could spend, in US dollars, if every task used
every call and every retry its role's `budget` allows. Under the total it
prints one line for each task: its station and role, the model its first
call runs on, the most calls it can make, and the ceiling of each call.
Approve that exact figure by running the same command again with
`--approve-cost <usd>`. With `--json`, `create` prints the host's answer as
JSON on stdout instead, the refusal and its worst case included, for a
program to read.

The figure is a ceiling the runtime enforces, not an estimate: a call is
stopped at its role's `maxCostUsd`. The run this project built its own first
feature with was approved at $42 and spent $1.23
([docs/proof/r36/my-recipes.md](../proof/r36/my-recipes.md)); that is one
run, not a typical cost. Once five tasks have finished at each station and
model, `create` prints a typical cost from them beside the ceiling, and
until then it says there is none yet. To lower the ceiling:

- lower a role's `budget.maxCostUsd` in the policy, which lowers every call
  that role makes;
- supply the spec or the tests (`--spec`, `--tests`) instead of drafting
  them, which removes that station's drafter and critic calls;
- keep `concurrency.maxConflictRetries` at 0, as the example does: each
  retry it allows adds a rebuild of every build task.

Then follow it with `olympus-ai status <run id>` or `events <run id>`. When
`status` shows the run awaiting approval, pass the gate with
`olympus-ai approve <run id> <station>:1`. At `spec` and `test-design`, which
were drafted, read the draft first: `olympus-ai draft <run id> spec` (or
`test-design`) prints its files, its open questions and assumptions, its
hash, and the `approve` command for it, which adds `--draft <hash>`. To send
it back instead, `olympus-ai reject` takes the same hash. A draft is kept in
the Vault and, once approved, in the run's own base under `FACTORY_TREES`;
nothing is written into your working copy, so `draft` is where you read it.
`draft --json` prints the draft as the host sent it, as JSON.
`olympus-ai waiting` lists every run stopped at a gate the policy holds for
a person, as JSON.
The acceptance tests a run drafted reach its pull request as a commit of
their own beneath the change, and the description names that commit and
each file's locked hash.
`olympus-ai report <run id>` prints what it cost
and what was decided. Every command prints its flags with
`olympus-ai <command> --help`.

## Driving it from Claude Code or Codex

The commands above are the whole interface, and they stay the first thing
documented. If you work in Claude Code or Codex, the package also ships
skills that let that assistant run them for you, from the session you are
already in:

```sh
olympus-ai skills install
```

It writes each skill to your home directory, under `~/.claude/skills/` for
Claude Code and `~/.agents/skills/` for Codex, and to no repository. It names
each directory it wrote. Run it again at the same version and it writes
nothing. It refuses, and writes nothing at all, where a skill directory of the
same name holds a skill it did not write or one you have edited since; move
that directory aside first. Nothing is installed by `npm install`, and `init`
installs the skills only when given `--skills`.

The skills carry the package's version. After an upgrade, any `olympus-ai`
command that finds skills of another version says so on stderr, with the
command that refreshes them, and then runs as asked.

| Skill | What it does |
|---|---|
| `factory-setup` | Runs `olympus-ai init` if the host has no setup yet, then `readiness --manifest`, and reads back the ceiling and what holds the repository under it. |
| `factory-start-run` | Takes what you want changed, runs `create`, and shows the worst-case cost it prints. It sends `--approve-cost` only after you have answered yes to that figure. |
| `factory-why-stopped` | Reads `status`, `report` and `events` for a run that was refused, parked or failed, and quotes what the runtime recorded. It sends nothing that changes a run. |

What every skill holds to:

- **The host is yours to start.** Each skill first runs `olympus-ai waiting`.
  If the host does not answer, the command prints the `olympus-ai host` line
  that starts it, the skill shows you that line, and it stops. No skill starts
  the host, reads `host.env` into the session, or asks for a key.
- **What the assistant says about a run is the command's output, quoted.** It
  never reports a state of its own, and never approves a cost by its own
  judgment.
- **Subagents only read.** A skill may hand a long report to a subagent as a
  file, with a file-reading tool and no other; only your session runs
  `olympus-ai`.

These run in your own session, outside any run. A run's seats still load no
skill from anywhere, and a change to a skill file in a repository still waits
for a person. Other assistants that read `~/.agents/skills` get the same
files; only Claude Code and Codex are tested.

## Where to go next

- [Running and following runs](runs.md): the other commands, where runs
  spend their time, and what a run reads from your repository.
- [Configuration](configuration.md): every host variable, the GitHub token,
  and the policy, roles, tiers and budgets a run is admitted under.
- [Security checks](security-checks.md): the two scans every run pins, and
  what they do not show.
- [Readiness](readiness.md): the autonomy level a repository supports, and
  what holds it there.
- [Viewing a change before you approve it](previews.md): a view at a gate,
  and hosted previews.
