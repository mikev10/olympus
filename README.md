<p align="center"><img src="docs/brand/banner.png" alt="Olympus: done is earned, not reported. An open-source software factory. Agents write the code; Olympus runs the checks, keeps the evidence, and gates the merge." width="100%"></p>

# Olympus

Olympus is a software factory runtime: a provider-neutral engine that carries
work from intent to merged code through a fixed line of stations, where policy
decides when work advances.

This is the v2 rewrite, on the `v2` branch. `main` is the frozen v1 line and
nothing here builds on it.

## Mission and claim

**Mission.** A fully autonomous software factory that defines, builds, and
ships working code.

**Claim, today.** Olympus produces auditable, tamper-resistant evidence that
autonomous work is real, so that a false-done failure is caught at the gate
rather than reported as done: the runtime derives what happened from checks it
ran itself, and a model's own account of its work is stored as a claim beside
the evidence, never as the verdict. That it *measurably reduces* false-done
failures is not asserted. Outcome measurement (R2) derives the rate from
finished runs, and the claim waits for that number from real runs.

The two are kept apart on purpose. The runtime is designed for the mission and
only the claim is asserted. Olympus does not claim lights-off autonomy. Every
autonomy level is capped by a policy file a human authors, an approval the
policy leaves unstated resolves to human-required, and the highest level is
not part of the first milestone.

## Open-source boundary

Everything in this repository is MIT licensed and stays MIT: the runtime, the
contracts, the drivers, the conformance kit, and the command line. See
[LICENSE](LICENSE).

The hosted control plane is a separate product in a separate repository.
Nothing in this repository depends on it, and no capability here is gated by
it.

## Status

**M1 is complete.** The line runs end to end, from `intake` through
`integrate`: real sandboxes, a locked Vault, the Claude Code driver, verified
evidence, tamper detection, cost bounds, an enforcement record, and a merge
that is gated by all of them.

**M2 is in progress.** A merged run now enters `observe`, where it is watched
until its observation window closes. `learn` is not entered yet.

What you can do today ([Run Olympus](#run-olympus) has the steps):

- Start a run on your own repository with `olympus-ai create` and take it
  from `intake` to a merged pull request at `integrate`. The example policy
  caps a run at L1 (supervised): a person approves the spec, the acceptance
  tests, and the merge.
- Have the run draft its spec and acceptance tests from an intent you state
  (`create --draft-spec --draft-tests --intent`), read each draft with
  `draft`, and pass it with `approve` or send it back with `reject`.
- Follow a run with `status` and `events`, and read what it cost and what
  was decided with `report`.
- Read safety and throughput rates over every run with `outcomes`.
- Ask the highest autonomy level your repository supports with `readiness`.

Not yet: no run enters `learn`.

For contributors: [docs/plan/STATUS.md](docs/plan/STATUS.md) lists every unit
and whether it is done; it is generated, and a test fails when it falls
behind. `node scripts/unit-status.ts` prints the counts and the units ready
to start. [docs/plan/DECOMPOSITION.md](docs/plan/DECOMPOSITION.md) defines
each unit.

## How the line works

<p align="center"><img src="docs/brand/how-it-works.svg" alt="One task moving through Olympus. Olympus locks the tests and hands the task to an agent, which writes the code and claims it is done. Olympus runs the checks itself in a fresh sandbox, and a reviewer from a different model family reviews the change. The gate reads the locked tests, the claim, the check results, and the review verdict from the Vault, and either merges the work or sends it back." width="100%"></p>

Agents write the code; Olympus runs the checks, keeps the evidence in the Vault, and decides at the gate. The picture is simplified to six steps. The full line is below.

Work moves through ten stations, in order:

| # | Station | What happens |
|---|---|---|
| 1 | `intake` | A trigger enters. The payload is data inside an envelope; it selects a pre-declared template and supplies parameters only. |
| 2 | `spec` | One shippable capability is written and locked. |
| 3 | `test-design` | A black-box acceptance oracle is written against the spec and locked. |
| 4 | `plan` | A task graph is emitted. |
| 5 | `build` | Tasks run in sandboxes. Agents write only to their workspace. |
| 6 | `verify` | The runtime runs the pinned checks in a fresh sandbox and collects evidence. |
| 7 | `review` | Reviewers that never share the author's model family. |
| 8 | `integrate` | Merge, gated by evidence and integrity. |
| 9 | `observe` | Post-merge signals. A merged run is watched until its observation window closes. |
| 10 | `learn` | What the next run should do differently. Not entered yet (R11). |

Four autonomy levels bound how far a run may advance without a person:
`L0` manual, `L1` supervised, `L2` delegated, `L3` autonomous. The effective
cap is the tightest of the global cap, the station's cap, and the role's own
ceiling. Asking for more than policy allows is refused, never quietly
lowered.

Two places hold state. The **Vault** is the runtime-only store for everything
an agent must not be able to alter: locked specs and tests, policy, evidence,
violations, run state. The **Workspace** is the ephemeral, agent-writable
sandbox. The boundary between them is enforced where the sandbox is mounted,
not in application code.

## The invariants

Ten rules the whole design rests on. None may be violated to make a task
easier; a change that does is wrong regardless of what it enables. Each maps
to executable assertions in the [invariant registry](packages/conformance/src/registry),
and CI fails if any invariant has none.

| | Invariant | Registry |
|---|---|---|
| I1 | No agent writes to the Vault. Any level, any repo, any role. Enforced at the mount layer. | [i1.ts](packages/conformance/src/registry/i1.ts) |
| I2 | The runtime derives status; the model never reports it. `TaskResult` has no status field. | [i2.ts](packages/conformance/src/registry/i2.ts) |
| I3 | An agent may not be judged by an artifact it can write. Specs and acceptance tests are hashed before `build`. | [i3.ts](packages/conformance/src/registry/i3.ts) |
| I4 | Default deny. A capability not granted in policy is unavailable. | [i4.ts](packages/conformance/src/registry/i4.ts) |
| I5 | Fail closed. A missing check, missing capability, unsupported stack, or shrunken suite is a refusal, never a warning. | [i5.ts](packages/conformance/src/registry/i5.ts) |
| I6 | Reviewers never share the author's model family. The family is explicit, never inferred. | [i6.ts](packages/conformance/src/registry/i6.ts) |
| I7 | Event payloads are data, never instructions. Untrusted text never enters a prompt. | [i7.ts](packages/conformance/src/registry/i7.ts) |
| I8 | Every capability claim maps to an executable assertion that fails when the capability is deleted. | [i8.ts](packages/conformance/src/registry/i8.ts) |
| I9 | The runtime is a service; the CLI is a client. Nothing in `core` assumes a terminal. | [i9.ts](packages/conformance/src/registry/i9.ts) |
| I10 | Greek names never appear in code. Documentation and CLI output only. | [i10.ts](packages/conformance/src/registry/i10.ts) |

Run `pnpm conformance` to print the registry: which invariants are asserted,
partial, or pending, which unit owes each pending assertion, and how every
pending count compares with the committed baseline that CI ratchets it
against.

## Repository layout

```text
packages/
  core/         runs, tasks, the driver contract, policy, stations
  vault/        locked artifacts, evidence bundles, run state
  integrity/    checks, results, tamper analysis, violations
  sandbox/      the mount table and the sandbox provider contract
  triggers/     the untrusted-input envelope
  adapters/     per-stack test, coverage, mutation, behavioral hooks
  readiness/    the autonomy ceiling a repository supports, from probes that ran
  compiler/     the roles a person wrote, compiled and versioned by hash
  benchmark/    the false-done benchmark: seeded false-dones and clean controls, carried through the line
  api/          the runtime as a service: the line, the HTTP API, factory-host
  cli/          the command line, a client of the HTTP API and nothing more
  conformance/  the kit that proves invariants, and the registry
  drivers/
    claude-code/  the Claude Code CLI, run inside a provisioned sandbox
    codex/        the Codex CLI, run inside a provisioned sandbox
    openai-compatible/  any OpenAI-compatible chat endpoint; the loop on the host, every tool in the sandbox
docs/
  plan/         the spine, the decomposition into units, unit specs, and the status of every unit
  decisions/    every judgment call made while building each unit, one file per unit
  reviews/      external review findings and how each was resolved
  benchmark/    committed benchmark results
  proof/        recorded proof runs
  brand/        the banner, the diagrams, and the logo
```

Packages import each other only through their published entry, never through
a sibling's `src/`. `core` is the root of the graph.

## Getting started

Requires Node 22 or later, pnpm 12 (the `packageManager` field pins the
exact version), and a Docker daemon. Without Docker the suites fail rather
than skip: the Vault boundary is enforced where the sandbox is mounted, and
there is no way to observe that without a container.

```sh
pnpm install
pnpm typecheck     # every package, strict
pnpm lint          # one ESLint configuration for the whole workspace
pnpm test          # every package's tests
pnpm conformance   # the invariant registry and its report
```

CI runs these four on every push and pull request to `v2`, along with the
maintainer tooling's own typecheck and tests. `node scripts/local-check.ts
preflight` runs the quick subset for the packages a branch changed, and
`node scripts/local-check.ts full` runs everything in the order CI does. On a pull request, the tests
that call a paid model run only once a maintainer applies the `run-driver`
label, and the registry fails until they have run for that tree. A push
reuses the report of an earlier run of the same tree.

## Run Olympus

The runtime runs as a service. The `factory-host` executable serves the HTTP
API and is configured only from its environment. The `olympus-ai` command
line is a client of that API and nothing more.

### Supported hosts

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

### Supported stacks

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

### Install

v2 is not published to npm yet; `olympus-ai` there is still v1. From a
checkout, build, pack, and install both executables into an empty directory:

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

This is the path CI tests: it installs the one tarball a release publishes,
then starts `factory-host` and drives it with `olympus-ai`. That tarball is
the `olympus-ai` package, and it carries every other package inside it and
installs both commands. The `@olympus-ai/*` packages are never published: the
npm scope of that name is not this project's, so the published package names
none of them as a dependency, and CI fails if one is put back.

The tarball carries every third-party package the host runs as well, under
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

### Configure the host

`factory-host` reads these variables and no others, from its environment and
from the file `--env-file <path>` names; `factory-host init` writes that file
(see First run). [.env.example](.env.example) lists them with comments. A
missing or invalid one stops the host before it listens, and the host prints
every problem in one list.

| Variable | Required | Secret | Purpose |
|---|---|---|---|
| `FACTORY_API_TOKEN` | yes | yes | The local token every request must bear, at least 32 characters. |
| `FACTORY_LISTEN_PORT` | yes | no | The port the API listens on. |
| `FACTORY_LISTEN_HOST` | no | no | The address the API listens on. Default `127.0.0.1`. |
| `FACTORY_POLICY_FILE` | yes | no | The `policy.yaml` every run is admitted under. |
| `FACTORY_ROLES_DIR` | yes | no | The roles directory seats are compiled from, outside the repository and the trees. |
| `FACTORY_RUBRICS_DIR` | no | no | The rubrics a drafting run's critics are given. Unset, a run that drafts is refused at admission. |
| `FACTORY_VAULT_STORE` | yes | no | The directory the Vault owns. |
| `FACTORY_REPOSITORY` | yes | no | The git working copy runs are admitted from. `create --workspace` names this path. A run reads it at admission and never writes to it. |
| `FACTORY_TREES` | yes | no | Where each run's trees are kept. It must allow symbolic links. |
| `ANTHROPIC_API_KEY` | yes | yes | The model key, held by the host's relays and given to no sandbox. |
| `FACTORY_PRINCIPAL` | no | no | Who a request bearing the token is, as approvals record it. Default `local`. |
| `FACTORY_GIT_REPOSITORY` | yes | no | The GitHub repository a passed run merges into, as `owner/name`. |
| `FACTORY_GIT_BASE_BRANCH` | yes | no | The pushed GitHub branch a passed run's pull request targets. Check that branch out before taking the run's `--base-commit` SHA, and keep its head unchanged while the run is in flight. For a first experiment, use a disposable branch such as `olympus-trial` rather than `main`. |
| `FACTORY_GIT_TOKEN` | yes | yes | The token that creates the run branch and pull request and merges it, held by the host and given to no sandbox. Use the fine-grained permissions described below. |
| `FACTORY_CONTAINER_UID` | no | no | The uid sandboxes run as. Both or neither with the gid. Required on a host with no uids, such as native Windows, where the host refuses to start without it; any non-root uid works there, and `init` writes `1000`. |
| `FACTORY_CONTAINER_GID` | no | no | The gid sandboxes run as. |
| `FACTORY_ENDPOINT_CONFIG` | no | no | A JSON file naming an OpenAI-compatible endpoint, the seats it fills, and optionally `keyCheckPath`, a path start-up may `GET` to check the key. |
| `FACTORY_ENDPOINT_KEY` | no | yes | That endpoint's credential. Not set for an endpoint declaring scheme `none`. |
| `FACTORY_CODEX_SEATS` | no | no | The seats the Codex driver fills, comma-separated. Both or neither with its key. |
| `FACTORY_CODEX_KEY` | no | yes | The OpenAI key the Codex relay is given. It needs permission to write responses and no other. |
| `FACTORY_CHECKS_TOKEN` | no | yes | Reads check runs, for runs with an observation window. Unset, such a run is refused when its window closes, and a run that drafts its observation plan is refused at admission: a drafted plan may name only checks reported on the run's base commit. |
| `FACTORY_WEBHOOK_*` | no | yes | Each webhook subscription's secret, by the full name the policy gives it. Unset, that subscription verifies no delivery. |

For GitHub, use a fine-grained token restricted to `FACTORY_GIT_REPOSITORY` with
**Contents: Read and write** and **Pull requests: Read and write**. The runtime
does not push commits directly to the base branch. It creates a `factory/<run-id>`
branch through the Git Data API, opens a pull request against
`FACTORY_GIT_BASE_BRANCH`, and merges that pull request after the required human
approval. The base branch must already exist on GitHub, and its protection rules
must allow the token to merge the pull request. Creating the run branch is governed
by the rulesets whose pattern matches `factory/<run-id>`: a ruleset on the base
branch alone does not stop it, and one that restricts creating `factory/**`
branches does. The
repository must allow merge commits, and the base branch must not require linear
history, because integration uses a two-parent merge commit.

That token reaches the whole repository, not one branch: GitHub grants a
fine-grained token its permissions for a repository and has none for a single
branch. It created and deleted branches no rule matched, and nothing but a rule
keeps it from `main`, whichever branch the runtime is pointed at. For a first trial, create a throwaway `olympus-trial` branch, push it to
GitHub, and use it as the base instead of an important `main` branch. That keeps
the runtime's merges off `main`; it does not keep the token off it, so protect
`main` with a rule first, or run the trial in a scratch repository. Check out the
base branch before taking the `--base-commit` SHA, and do not push to it while a
run is in flight: integration checks that its GitHub head is still the commit the
run started from, both when opening and when merging the pull request.

A run whose accepted change adds or edits a file under `.github/workflows/` needs
**Workflows: Read and write** on the token as well. Without it GitHub refuses the
change when `integrate` writes it, with `403 Resource not accessible by personal
access token`, and by then every gate has passed and the run's models are paid
for. Removing a workflow file, and adding a file elsewhere under `.github/`, were
accepted with Contents alone. Grant Workflows only where runs are meant to change
workflow files: a token that holds it can rewrite the repository's CI.

These answers were measured against GitHub with repository rulesets, on a
repository owned by a user account; `docs/proof/r42/github-answers.md` holds
each one and lists what was not measured.

The command line needs only the API's address and token: `--url` and
`--token`, `FACTORY_API_URL` and `FACTORY_API_TOKEN`, or `--env-file`
naming the host's file, from which it reads both. One command reads two
more: `telemetry` takes its collector from `--endpoint` and `--header`, or
from `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS`.

### Configure policy

Policy decides what a run may do; anything it does not grant is unavailable.
[examples/](examples) holds a working set, and a test admits runs under it,
so it stays current:

- [examples/policy.yaml](examples/policy.yaml): a commented policy for a
  supervised (L1) run. It caps every run at L1; a person approves the spec,
  the acceptance tests, and the merge; the stations between run on their
  evidence. It declares the build and review roles, the four drafting
  roles a run that drafts its spec or tests needs, and the planner and its
  critic for a run that drafts its task graph, which it bounds at one build
  task. Its `installRegistries`
  lets the runtime install a repository's dependencies: before any check
  runs, it installs the lockfile (`package-lock.json` or `pnpm-lock.yaml`,
  every package pinned by hash) in a sandbox of its own with no lifecycle
  scripts, and the checks run over that install with no network. An install
  is made once: a later run whose lockfile, manifests, installer image,
  install steps and granted registries are all the same takes a copy of it, checked against the
  hash it was recorded with, and its evidence names the run that made it.
  The installs are kept in `.installs` under `FACTORY_TREES`
  and are not pruned; deleting that directory is safe, and the next run
  installs again. A
  repository that declares dependencies under a policy granting no registry,
  or with a lockfile that is missing or unhashed, is refused. An npm or pnpm
  workspace installs from its root lockfile, each member linked where the
  lockfile says, and no member's script runs. What is refused is a link that
  would put code the change can write where a package installed from the
  registry loads its own dependencies: a link under a name a registry
  package depends on (read from the packages as installed, not from the
  lockfile's word for it), a link to a directory the lockfile does not declare as
  a member, a link the base's lockfile does not already hold (so a change
  cannot add a workspace package), pnpm's `file:` directories, and pnpm's
  patches. The pnpm install runs pnpm 12, pinned by the hash of its package,
  whatever pnpm the repository pins: it reads the lockfile pnpm 9 and 10
  write and the two-document lockfile pnpm 11 and 12 write. Of
  `pnpm-workspace.yaml` it reads the member list and the settings a lockfile
  records (catalogs, overrides, package extensions, ignored optional
  dependencies, and the two peer settings); every other setting written
  there is left out. A lockfile with a config dependency is refused, and so
  is a pnpm lockfile or workspace file that uses a YAML anchor, alias, merge
  key, or tag, which pnpm and the runtime could read differently. The
  nightly audit gives pnpm the same reduced workspace file.
  The nightly audit sends its advisory host the names and versions of the
  packages the lockfile holds. npm sends more when that request fails: it
  then asks an older endpoint on the same host, and sends the project's name
  and version, the dependencies its root `package.json` declares, as written
  there, and the Node version, npm version, platform and architecture. With a
  lockfile of version 1 or 2 it also sends the whole dependency tree, each
  package with the URL it was resolved from and its hash, so a private
  registry's address is in it. pnpm and the Python audit send nothing more
  after a failure.
- [examples/roles/](examples/roles): the instructions for each seat. A role
  named in the policy must have a file here. Point `FACTORY_ROLES_DIR` at a
  copy you own, outside the repository.
- [examples/rubrics/](examples/rubrics): what the critics of a drafting run
  check a draft against. Point `FACTORY_RUBRICS_DIR` at a copy.
- [examples/run/](examples/run): the files `create` reads for one small
  change: a spec, the acceptance tests, the verification manifest
  (`verify.json`, the checks the runtime runs, one of which must fail on the
  base commit), the spec's security part, and the task graph.

A role's `tools` are the driver's own names, case and all. The Claude Code
driver, which fills every seat not given to another driver, declares `Read`, `Write`, `Edit`, `Bash`, and
the rest of its CLI's built-in tools; `create` refuses a run that grants a
seat a tool its driver does not declare, naming the role and the tool. Each
role's `budget` is per task, and `maxTokens` counts the tokens a model reads
from its cache: a model reading the repository spends most of its tokens
there. The example gives the builder, the reviewer, each drafter, and the
planner 1000000, and each critic 200000.

A role's `tier` asks for a size of model, and the driver that fills the seat
decides which model that is:

| Tier | Claude Code driver | Codex driver |
|---|---|---|
| `fast` | `claude-haiku-4-5` | `gpt-5.6-luna` |
| `standard` | `claude-sonnet-5` | `gpt-5.6-terra` |
| `deep` | `claude-opus-5-5` | `gpt-5.6-sol` |

In the example the reviewer asks for `deep` and every other role for
`standard`. A role whose `escalation` is not `none` starts on its tier and
moves up after the failed gates the grant names, no higher than the grant's
ceiling. An OpenAI-compatible endpoint's file names the model each tier
sends.

A run can draft its task graph too: `create --draft-plan` in place of
`--graph`. A planner then reads the locked spec and the repository at `plan`
and proposes the build tasks and their order; the runtime adds the review
itself, a critic checks the proposal against `rubrics/plan.md`, and the gate
at `plan` passes it, a person at L1, before any task is built.

The example policy grants this, and so does the one `init` writes, with the
smallest bound: a `planning` key that allows a drafted graph one build task,
under the role `builder` and no other, and a scope at `plan` for the roles
`planner` and `plan-critic`, with no egress. Their role files, `planner.md`
and `plan-critic.md`, are in the example's roles directory and in the one
`init` writes.

```yaml
planning: { maxBuildTasks: 1, roles: [builder] }
```

A planner choosing a task's role is choosing its tools, network, and
budget, so it chooses only from the roles listed. To let a planner split a
change into more tasks, raise `maxBuildTasks`; to let it seat another role,
add the role, which must have a scope at `build`. The cost `create` prints
for such a run is the bound's worst case: that many build tasks under the
costliest role listed, plus the planner, its critic, and the review, so
each task added raises the figure you approve. A drafted graph past the
bound, or naming another role, is sent back and never run. A policy with no
`planning` key refuses `--draft-plan`.

A review can be held by a panel. A `reviewPanel` key names one model family
for each seat at `review`, two or three of them, seat one first:

```yaml
reviewPanel: { families: [claude, openai] }
```

Seat one is the `reviewer` seat. The host names the driver of each later
seat as it names every other, `reviewer2` and `reviewer3` in
`FACTORY_CODEX_SEATS` or the endpoint file's `seats`, and Claude Code fills
any it does not name. `create` refuses a run whose panel the host cannot
fill as written: a seat whose driver is of another family than the one
named, or two seats that are one driver at one model. `resume` refuses the
same, and a seat named for the reviewer that already filled another seat
before the stop. Each seat reviews
alone, in a tree of its own, and is graded against every author as the
reviewer is; a seat whose answer reports another family than its seat's
stops the run. When every seat has passed, the runtime writes one panel
record for the review task: an entry for each category, file, and line a
seat named, linked to every seat that named it, with each finding it
refused listed and its cause. `review` does not exit without that record.
The findings do not decide whether the review passes; the person who
approves the merge reads them. The cost `create` prints counts every seat,
and the security reviewer stays one seat. Neither the example policy nor the
one `init` writes names a panel.

A person deciding a gate can be let see the change running. A `preview` key
names the command that serves it, with each argument written out, and the
one port it listens on:

```yaml
preview: { serve: [node, server.mjs], port: 8080, readyWithinMs: 30000, maxOpenMs: 600000 }
```

The command runs as it is written here, without a shell, over the accepted
change and whatever the runtime installed for it. `readyWithinMs` is how
long it has to accept a connection, at most five minutes, and must be less
than `maxOpenMs`, how long a view can stay open, at most one hour. A run is
held to the grant in the policy it was admitted with, so adding the key does
not open a run already created. Without the key no view opens. Neither the
example policy nor the one `init` writes sets it. [Viewing a change at a
gate](#viewing-a-change-at-a-gate) says how to open one.

Every run is scanned by two security checks the manifest must pin, each with
the scanner image the runtime declares for it:

- `secret-scan` runs gitleaks
  (`zricethezav/gitleaks@sha256:0e99e8821643ea5b235718642b93bb32486af9c8162c8b8731f7cbdc951a7f46`).
  `config` may be `null`, for gitleaks' default rules, or a gitleaks TOML
  config as a string. It also reads the names of the files a task changed,
  which gitleaks does not on its own: a name its rules match fails the
  task's gate, and every record holds the name with the secret's
  fingerprint in its place.
- `static-analysis` runs Semgrep
  (`semgrep/semgrep@sha256:30e6afa99ebd8e7b4115d4904898108eb4bf77025819e9263f09cf14e6f6e549`)
  on a repository whose stack has a static-analysis scanner: today one with
  a `package.json`, a `pyproject.toml`, or a requirements file. `config` is required, a string holding Semgrep rules
  YAML. On a repository without one, delete this check from the example's
  `verify.json`; pinning it there is refused.

A `config` string must hold at least one rule, or the run is refused at
admission: a gitleaks config needs `[extend] useDefault = true`, with any
`[[rules]]` of its own beside it, and Semgrep rules need a non-empty `rules`
list. A scan that runs no rule finds nothing whatever the tree holds. A
gitleaks rule under the id of a default rule replaces that rule, so it is
refused too, as is `[extend] disabledRules`; give a rule of your own an id
of its own.

A scan that could find nothing is refused too, when it runs. Before it
scans a tree the runtime runs gitleaks over a second tree of its own, which
holds a secret the default rules report at the path of every file in the
first. A config that does not report it at one of them is refused, naming
the file: one that allowlists every match, and one whose path allowlist
hides a file the tree holds, whether by directory, by extension or by name.
An allowlist of a path the tree holds nothing at is not refused, and
neither is an allowlist of a value. An allowlist with
`regexTarget = "line"` or `regexTarget = "match"` is refused at admission:
the first reads the whole line and the second the rule's whole match, which
for a rule like `generic-api-key` holds the key's name, so text written
beside a secret could hide it. An allowlist with no target, or with
`regexTarget = "secret"`, reads the secret alone and is admitted; any other
target is refused. A finding the base already had does not
fail a run, so a fixture's fake secret needs no path allowlist.

gitleaks' default rules skip some paths of their own accord: `go.sum`,
lockfiles, `.svg` and `.pdf` files, anything under `node_modules/`, and any
path that ends in `bin`, among others. The runtime finds which of the
tree's files they skip, scans each under another name, and reports what it
finds at the file's own path. The secret the second tree holds sits after
a copy of each file's own bytes, so it also shows gitleaks reads each file
to its end; only the secret found there counts, so a file that already
holds the seeded secret does not stand in for it. gitleaks reads a file 10,000 bytes at a time and stops at a read
that starts with an archive's, a PDF's or a font's bytes, wherever in the
file that read is; the runtime lays pieces gitleaks reads beside such a
file, scans the file and its pieces, and reports each finding once at the
file's own path and line; a piece gitleaks
still does not read, such as one whose bytes hold a tar header where
gitleaks looks for one, is refused naming the file. gitleaks matches each
read on its own, so a secret across the end of one read is whole in
neither. For each such boundary, of a file's own reads or of the pieces
laid beside it, the runtime lays one more piece of one read across it, the
4,999 bytes before the boundary and the 5,000 after, proves and scans it as
any other, and reports what it finds once at the file's own path and line.
A match of up to 5,000 bytes, its rule's context included, is whole in one
read or the other.
Each finding holds the column it starts at, in bytes from the start of its
line in the file, so one secret twice on one line is two findings whichever
read held each. A scan whose report does not settle which bytes a finding
is at is refused naming the file and the line. It also scans the
target text of every link, which git stores as the link's content and
gitleaks does not read, and reports what it finds at the link's path. A
tree whose root holds `runtime-scan-proof`,
`runtime-scan-proof.txt` or `runtime-scan-set-aside` is refused before the
scan.

So is a static-analysis scan that read part of the tree. Semgrep reads
every directory of the copy, `test/`, `dist/` and `build/` included, and
files of any size, and its report says which files it scanned. The runtime
runs the rules that parse a language and the rules that read any file as
text (`regex`, `generic`) as two scans. Every source file must have been
read by a language rule, so a `regex` rule that reads every file does not
cover for a TypeScript rule that skips one. The pinned Semgrep parses no
`.mts` or `.cts` file, no extension in upper or mixed case, and no script
named by its first line unless it is executable, and one naming `deno`,
`bun` or `tsx` never. So for the language rules' scan the runtime gives
each such file, in its copy, its name with the extension appended that
Semgrep parses (`mod.mts` as `mod.mts.ts`, `bin/cli` with a `node` line as
`bin/cli.js`), and reports what they find at the file's own path. The text
rules read every file under its own name. A language rule's `paths` are
matched against the name given, so one scoped to `*.mts` reads none, and a
file no other language rule reads is refused. So is a source file whose
first line names an interpreter of another language than its extension
(`tool.js` starting `#!/usr/bin/env python3`), or interpreters of two
languages (`env -S -u node python3`): run directly, it runs as its first
line says, and which language that is is not worked out. A tree that already holds the
name a file would be given, in any case, is refused. A refusal names a file
that was not read.

Source is every `.ts`, `.js`, `.py` and `.go` file and their variants, wherever it
is, whatever the extension's case, and whatever manifest the repository
has. Any other file is source when its first line is `#!` naming `node`,
`python`, `deno`, `bun`, `ts-node`, `tsx` or `pypy`, directly or through
`env` (its `-S` in any spelling), whether it has no extension or one such
as `.dat`. So a
Node.js repository with a helper `.py` script needs rules that read Python,
and the rules `init` writes read all four languages. A link named as
source counts as source, and Semgrep follows no link, so a tree that holds
one is refused.

What these checks do not show:

- Whether a rule is any good. A rule that reads a file and matches nothing
  passes, and so does an allowlist of a value that is a real secret, or
  of every value but the one the runtime seeds.
- A secret only `generic-api-key` reports, under a key whose name fits
  that rule's own allowlist. The rule ships in gitleaks' default set with
  an allowlist that reads its whole match, key name included, so
  `public_key = "…"` or `author_token = "…"` is not reported where
  `service_token = "…"` is. The runtime cannot reach a default rule's
  allowlist. A secret that has a rule of its own, such as a GitHub token,
  is reported under any name.
- A file in a language the runtime does not know, such as `.rb` or `.sh`,
  is not source, and neither is a file run by naming it to an interpreter
  that has neither a source extension nor a `#!` line.
- A match longer than 5,000 bytes across one of gitleaks' 10,000-byte
  reads, or across two of the pieces the runtime lays beside a file gitleaks
  stops reading. It is whole in no read, so it is not reported under its
  own rule.

A finding the change adds fails the run; one the base already had does not.

### First run

`factory-host init` writes everything a first run needs, so no file is written
by hand. Run it in your repository's working copy, naming the branch a passed
run merges into (it is never guessed):

```sh
factory-host init --base-branch <branch>
```

It reads the repository's stack with the same detector a run uses: vitest or
jest declared in `package.json`, pytest, or `go test` in a `go.mod`
([Supported stacks](#supported-stacks)). A repository with none, or with
two, is refused, naming what was found. For Go the policy grants
`proxy.golang.org` and protects `go.mod`. It refuses to overwrite any file that
exists, and then writes nothing at all. It writes:

- in `~/.factory/` (another directory with `--config-dir`), outside the
  repository and every tree a model can write: `policy.yaml`, the
  [example policy](examples/policy.yaml), at L1, where a person approves the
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

It ends by printing the next three commands. Start the host with the model key
and the git token set in its environment. In bash:

```bash
export ANTHROPIC_API_KEY=<key> FACTORY_GIT_TOKEN=<token>
factory-host --env-file ~/.factory/host.env
```

In PowerShell:

```powershell
$env:ANTHROPIC_API_KEY = "<key>"; $env:FACTORY_GIT_TOKEN = "<token>"
factory-host --env-file $HOME\.factory\host.env
```

`factory-host --env-file` reads the file through the same table as its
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

It runs the readiness scan (see Readiness), and first runs each security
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
permissions against Configure the host before the first run.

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
`--approve-cost <usd>`.

The figure is a ceiling the runtime enforces, not an estimate: a call is
stopped at its role's `maxCostUsd`. The run this project built its own first
feature with was approved at $42 and spent $1.23
([docs/proof/r36/my-recipes.md](docs/proof/r36/my-recipes.md)); that is one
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
The acceptance tests a run drafted reach its pull request as a commit of
their own beneath the change, and the description names that commit and
each file's locked hash.
`olympus-ai report <run id>` prints what it cost
and what was decided. Every command prints its flags with
`olympus-ai <command> --help`.

The other commands:

| Command | What it does |
|---|---|
| `cancel <run id>` | Stops a run. |
| `outcomes [--from <time>] [--to <time>]` | Safety and throughput rates over every run, each with its sample and bound. |
| `findings` | Every located review, critic, and nightly finding, and whether it is open, addressed, or dismissed. |
| `dismiss-finding <finding id> --cause <cause>` | Records that a finding will not be worked, with a cause and no text. |
| `telemetry <run id>...` | A finished run as OTLP/JSON traces and metrics, printed or sent to a collector. |
| `readiness [--revision <rev>] [--manifest <path>] [--json]` | The autonomy ceiling the repository supports at a commit and what to fix to raise it, and with `--manifest`, whether each security check finishes inside its timeout (see Readiness). |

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

To write the run files by hand instead, [examples/run/](examples/run) holds a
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

### Readiness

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

### Viewing a change at a gate

Where the policy has a `preview` key, a run waiting for your approval can be
opened and looked at. The view is part of the API and not of the command
line. Every request takes the API's token in the `Authorization` header:

```bash
auth="Authorization: Bearer $FACTORY_API_TOKEN"
run=http://127.0.0.1:7300/runs/<run id>
curl --request POST --header "$auth" "$run/preview"               # open it
curl --header "$auth" "$run/preview/"                             # read the page at /
curl --header "$auth" "$run/preview/app.css?v=2"                  # read any other path
curl --request DELETE --header "$auth" "$run/preview"             # close it
```

```powershell
$auth = "Authorization: Bearer $env:FACTORY_API_TOKEN"
$run = "http://127.0.0.1:7300/runs/<run id>"
curl.exe --request POST --header $auth "$run/preview"             # open it
curl.exe --header $auth "$run/preview/"                           # read the page at /
curl.exe --header $auth "$run/preview/app.css?v=2"                # read any other path
curl.exe --request DELETE --header $auth "$run/preview"           # close it
```

Opening starts a new sandbox over the tree the run's latest passing evidence
names, after checking that the tree is still that one, and runs the policy's
command in it. The tree is mounted read-only, so a server that must write
beside its source has nowhere to; `/tmp` is writable. The sandbox has no
network and publishes no port. The answer to the open says which change is
shown (`diffSha256`) and when the view closes at the latest (`closesBy`).

A run has one view at a time. It closes when you close it, when the gate is
approved, when the run is cancelled, when `maxOpenMs` is up, when the sandbox
stops, and when the host stops. Its sandbox goes with it. If Docker does not
remove the sandbox, no read is answered from then on, the close answers 500,
no closing is recorded, and the host tries again until it is gone.

An open is refused, with the reason under `refusal.reason`, when the policy
grants none (`not-granted`), the run is at no gate
(`not-awaiting-approval`), no task has passed yet (`nothing-accepted`), the
accepted tree is not what its evidence names (`tree-changed`), a view is
already open (`already-open`), or nothing listened on the port in time
(`never-listened`, with the exit code the command's start gave).

What a view does not do:

- It forwards `GET` and `HEAD` alone, with the path and the query. No body,
  no header of yours, and no upgrade to a WebSocket reaches the server, so a
  form cannot be sent and a login cannot be kept.
- Of the server's headers an answer keeps only the content type and
  encoding. A redirect shows its status and not where it points.
- Every answer is marked so that a browser runs none of its scripts and
  loads images, styles, and frames from the view alone. A page that is drawn
  by a script shows without it, and one that takes a font or an image from
  another host shows without that.
- A browser does not send the token by itself. To look at a page in one, use
  something that adds the header to addresses under this view's path and to
  nothing else: added to the whole address, it makes every request the
  browser sends there yours. A link that begins with `/` leaves the view's
  path, and is not rewritten. A link you follow goes where it points.
- A read has ten seconds, its wait behind other reads included, and an answer
  10 MiB. Past either, the read answers 502 and hands on none of the body. At
  most 32 reads wait at once.
- It connects to the one port the policy names. What the server there fetches
  from inside its own sandbox before it answers is the server's doing.

Each view opened, closed, or refused is in the run's enforcement record, with
who asked and how many reads it answered. What you see in a view is for your
own judgement: nothing read through it is kept, and it changes no check,
figure, or report. It is served by the change itself, so a page that says
its tests pass is not evidence that they do.

### Hosted previews

A host that builds a preview for each pull request, such as Vercel, may
refuse to build the ones a run opens. The cause is who the commits are from.
The pull request is opened by the account `FACTORY_GIT_TOKEN` belongs to,
but each commit in it is authored and committed by the runtime itself, as
`Factory runtime <runtime@factory.invalid>`. That address belongs to no
account anywhere, so a preview host that builds only for commit authors it
knows sees an author outside the team and blocks the deployment. Vercel's
project collaboration check did exactly this to the pull request of this
project's own proof run. Adding the token's account to the team does not
change it, and the identity is not configurable today.

A [view at a gate](#viewing-a-change-at-a-gate) is not a hosted preview: it
has no address of its own, runs no scripts in a browser, and takes no form.

What works today, when you want to try a change before approving the merge
at `integrate`:

- Deploy the run's branch yourself. The branch is `factory/<run id>` on
  `FACTORY_GIT_REPOSITORY`. Fetch it and deploy it with the preview host's
  own command line, which deploys as you and not as the commit's author:
  `git fetch origin factory/<run id>`, check it out in a separate worktree,
  and run, for Vercel, `vercel deploy` there.
- Run the change locally from that same branch.

The preview host's own page on the check is the reference for what it
allows; for Vercel, see "Troubleshoot project collaboration" in its
documentation. Nothing in a run depends on a hosted preview: the gate at
`integrate` waits for a person's approval whether or not one was built.

## Contributing

Work is cut into units that a contributor can finish and verify alone, without
running the whole factory. [CONTRIBUTING.md](CONTRIBUTING.md) has the rule
every unit follows, how to send a small fix, and how to write a conformance
suite with the kit. The units themselves are defined in
[docs/plan](docs/plan): the spine, the decomposition, and a spec for each unit
that needs one, and [STATUS.md](docs/plan/STATUS.md), which says which units
are done. Decisions made while building each unit are recorded in
[docs/decisions](docs/decisions/README.md), one file per unit.

Questions, ideas, and things you built with Olympus go in
[Discussions](https://github.com/mikev10/olympus/discussions). Issues are
for work with a known shape; a discussion is the place to start when it does
not have one yet.

## License

MIT. See [LICENSE](LICENSE).
