<p align="center"><img src="docs/brand/banner.png" alt="Olympus: done is earned, not reported. An open-source software factory. Agents write the code; Olympus runs the checks, keeps the evidence, and gates the merge." width="100%"></p>

# Olympus 5

Olympus is a software factory runtime: a provider-neutral engine that carries
work from intent to merged code through a fixed line of stations, where policy
decides when work advances. Agents write the code. Olympus runs the checks
itself, keeps the evidence where no agent can change it, and gates the merge
on that evidence, never on a model's own account of its work.

Olympus 5 is the v2 rewrite, developed on the `v2` branch and published to
npm as `olympus-ai`. `main` is the frozen v1 line.

> **Early release.** Olympus 5 passes its own checks and has not yet been
> proven by regular use on real projects. Expect rough edges, start on a
> repository you can afford to experiment with, and
> [report what goes wrong](https://github.com/mikev10/olympus/issues).

## What it does

- **Takes a change from intent to a merged pull request.** You state what to
  change; a run drafts the spec and the acceptance tests, builds the change in
  a sandbox, verifies it, has it reviewed, and opens and merges the pull
  request.
- **Earns "done" instead of taking a model's word for it.** Specs and tests
  are locked before the build, and the runtime runs the pinned checks itself,
  in a fresh sandbox. A reviewer of another model family judges the change
  once you give the host a second family, and the record says when none did.
  A test check passes on the test framework's own report that every test it
  was made to run passed, never on its exit code alone, and the framework's
  packages are the base's. What that does not yet stop: the report is written
  by the process the change's code runs in, so no run is admitted at L3 on a
  test verdict ([#216](https://github.com/mikev10/olympus/issues/216)).
- **Keeps a person in charge.** A policy file you write caps how far a run may
  go without you. The example caps every run at L1: you approve the spec, the
  tests, and the merge.
- **Bounds the cost before anything is spent.** `create` prints the most a
  run could spend, and the run does not start until you approve that figure.

## Quick start

You need Node 22 or later, git, a Docker daemon, an Anthropic API key, and a
GitHub repository with a vitest, jest, pytest, or `go test` suite.

```bash
npm install --prefix ~/olympus olympus-ai
export PATH="$HOME/olympus/node_modules/.bin:$PATH"
```

In PowerShell:

```powershell
npm install --prefix $HOME\olympus olympus-ai
$env:Path = "$HOME\olympus\node_modules\.bin;$env:Path"
```

Then, in your repository's working copy, write the setup a first run needs,
naming the branch a passed run merges into:

```sh
factory-host init --base-branch <branch>
```

`init` prints the next commands: start the host, check the setup without
spending anything, and start a run. [Getting started](docs/guide/getting-started.md)
walks through each one, with what it costs and what to check first.

## Documentation

| Guide | What it covers |
|---|---|
| [Getting started](docs/guide/getting-started.md) | Supported hosts, the install, and a first run from `init` to a merged pull request |
| [Running and following runs](docs/guide/runs.md) | Every command, where runs spend their time, and what a run reads from your repository |
| [Configuration](docs/guide/configuration.md) | The host's variables, the GitHub token, the history anchor (`FACTORY_HISTORY_ANCHOR`) the nightly integrity check takes its baseline from, and the policy, roles, tiers, and budgets |
| [Security checks](docs/guide/security-checks.md) | The secret scan and static analysis every run pins, and what they do not show |
| [Readiness](docs/guide/readiness.md) | The autonomy level a repository supports, and what holds it there |
| [Viewing a change before you approve it](docs/guide/previews.md) | A view at a gate, and hosted previews |
| [How Olympus works](docs/guide/how-it-works.md) | The ten stations, the autonomy levels, the Vault, and the ten invariants |
| [Progress](docs/progress.md) | What works today, and what is still being built |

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
contracts, the drivers, the conformance kit, and the command line.

The hosted control plane is a separate product in a separate repository.
Nothing in this repository depends on it, and no capability here is gated by
it.

## Contributing

Work is cut into units that a contributor can finish and verify alone, without
running the whole factory. [CONTRIBUTING.md](CONTRIBUTING.md) has how to build
and test the repository, the rule every unit follows, how to send a small fix,
and how to write a conformance suite with the kit. The units are defined in
[docs/plan](docs/plan), and [STATUS.md](docs/plan/STATUS.md) says which are
done. Every decision made while building a unit is in
[docs/decisions](docs/decisions/README.md).

Questions, ideas, and things you built with Olympus go in
[Discussions](https://github.com/mikev10/olympus/discussions). Issues are
for work with a known shape; a discussion is the place to start when it does
not have one yet.

## License

MIT. See [LICENSE](LICENSE).
