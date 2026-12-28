# Contributing to Olympus

Olympus is built one unit at a time. A unit is a piece of the runtime that one
person can finish and verify alone, without running the rest of the factory.
This document is how to send a small fix, the rule every unit follows, and
how to prove your unit holds the invariants.

## Small fixes

Most outside pull requests are small: a documentation gap, a wrong sentence,
a bug with a known cause. Those do not need a unit.

Not sure something is a bug, or have an idea that is not an issue yet? Ask in
[Discussions](https://github.com/mikev10/olympus/discussions) first: Q&A for
questions, Ideas for proposals. An idea that gathers support becomes an issue.

1. **Start from an issue.** Pick an open one, or open one first so the fix
   has a record. Comment on it that you are taking it, so nobody else starts
   the same fix. Put `Closes #<number>` in the pull request description.
2. **Target `v2`.** It is the default branch. `main` is the frozen v1 and
   takes no changes.
3. **Check every claim against the code.** A sentence in the docs is a claim
   about what the runtime does. Cite the file and line that shows it is true,
   in the pull request description, and re-read the code on `v2` rather than
   an older checkout: the line moves fast.
4. **Keep it to the issue.** Anything else you notice becomes a new issue.
5. **Say what you ran.** A docs-only change can say no code changed. A code
   change runs the four CI commands (see Pull requests) and says so.

A change to documentation alone needs no changeset and no five-part rule. A
change to a package needs a changeset (`pnpm changeset`), and a change to a
protected path needs the `gate-change` label, which a maintainer adds.

Read [README.md](README.md) first. It states the mission, the claim, and the
open-source boundary; [How Olympus works](docs/guide/how-it-works.md) states
the ten invariants, and the guides under [docs/guide](docs/guide) say what the
runtime does for the person running it. Everything a contributor needs is in
the README, the guides, this file, `CLAUDE.md`, the planning documents under
[docs/plan](docs/plan), and the package you are working in.

The planning documents are three kinds of file. The spine
([F1-spine.md](docs/plan/F1-spine.md)) states the invariants, the frozen
vocabulary, and the dependency graph between units. The decomposition
([DECOMPOSITION.md](docs/plan/DECOMPOSITION.md)) is every unit with its scope,
deliverables, out-of-scope list, conformance obligations, and acceptance
criteria. [STATUS.md](docs/plan/STATUS.md) is generated from it and is the
source of truth for what is done; `node scripts/unit-status.ts` prints what
can start next. A unit that needs
more than an entry has its own spec beside them (`F2-contracts.md`,
`S1-skeleton.md`).

## Building and testing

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

### Repository layout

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
  learning/     what the runs on record say the policy grants and never uses, as proposals a person applies
  benchmark/    the false-done benchmark: seeded false-dones and clean controls, carried through the line
  api/          the runtime as a service: the line, the HTTP API, factory-host
  cli/          the command line, a client of the HTTP API and nothing more
  conformance/  the kit that proves invariants, and the registry
  drivers/
    claude-code/  the Claude Code CLI, run inside a provisioned sandbox
    codex/        the Codex CLI, run inside a provisioned sandbox
    openai-compatible/  any OpenAI-compatible chat endpoint; the loop on the host, every tool in the sandbox
docs/
  guide/        the guides for running Olympus: install, configuration, runs, checks, readiness, previews
  progress.md   what works today, and what is still being built
  plan/         the spine, the decomposition into units, unit specs, and the status of every unit
  decisions/    every judgment call made while building each unit, one file per unit
  reviews/      external review findings and how each was resolved
  benchmark/    committed benchmark results
  proof/        recorded proof runs
  brand/        the banner, the diagrams, and the logo
```

Packages import each other only through their published entry, never through
a sibling's `src/`. `core` is the root of the graph.

## The five-part rule

Every unit ships with all five of these, written down before the code:

1. **Scope.** What this package owns. One paragraph, no more.
2. **Consumed interfaces.** What it imports from the contracts in `core` and
   the other contract packages, and nothing else from a sibling. A unit that
   needs a sibling's implementation to run is decomposed wrong.
3. **Out of scope.** An explicit list, so you know where to stop. The list is
   binding: adjacent work becomes an issue, not a commit.
4. **Conformance suite.** Tests that prove the package works in isolation,
   with no factory run required, and that register the invariants it is
   responsible for. See below.
5. **Acceptance criteria.** Locally verifiable by someone who has read only
   the README, this file, and the unit's own description. Usually a list of
   commands and what they must print.

Put the five parts at the top of the unit's pull request description, and
keep them current as the work changes shape. A reviewer checks the code
against them, not against what they imagine the unit should do.

## Units

Every unit, done and to come, is in
[DECOMPOSITION.md](docs/plan/DECOMPOSITION.md), and
[STATUS.md](docs/plan/STATUS.md) says which are done. The Phase 2 units that were
open to contributors (P1–P10) have all shipped, and the units now in progress
are maintainer work. To help with one, open an issue that names it rather
than a pull request: a unit is reviewed against its spec before its code
merges, and that review is easier to plan before the code exists.

Each unit's pending assertions are listed in the registry report
(`pnpm conformance`) under the unit's id. Those are part of the unit's
acceptance criteria: when the unit lands, its pending entries become live
assertions.

Any package that carries tests must list `test` in the `include` array of its
`tsconfig.json`, beside `src`. Lint runs through typescript-eslint's project
service, which refuses a file that no tsconfig covers, so a test directory
outside the include fails `pnpm lint` with a parsing error before any rule
runs. Including it also puts the tests inside the package's program, where
`pnpm typecheck` and the I7, I9, and I10 scans see them. This is a standing
constraint on every Phase 2 unit, not a detail of the skeleton; the edit to
`tsconfig.json` is a protected path and carries `gate-change`. The package's
`test` script resolves `vitest` from the workspace root and declares no
devDependency of its own for it.

## Writing a conformance suite

The kit lives in `packages/conformance`. It gives you three kinds of
assertion and one place to register them.

**Compile-error assertions.** Most invariants are type-level: the contract
makes the violation unrepresentable. The assertion is a fixture that
constructs the violation and annotates the exact diagnostic the compiler
must produce, line by line:

```ts
// packages/conformance/fixtures/types/i1/write-boundary-vault-never.ts
import type { WriteBoundary } from '@olympus-ai/core';

export const append: WriteBoundary = {
  workspaceGlobs: ['src/**'],
  vault: 'append', // expect-error TS2322: Type '"append"' is not assignable to type '"never"'
  protectedPathPolicy: 'escalate',
};
```

The fixture is compiled on its own with the same strictness as the
contracts. Every annotation must be met, and no unannotated diagnostic may
appear. A fixture with no annotations must compile cleanly. An annotation
names the error code and a fragment of the message, so a typo in the fixture
cannot pass as the invariant holding. Register it with `compileError` (or
`compileOk`) in the invariant's file under `src/registry/`.

**Runtime assertions.** A function that throws. Use it for things that are
true of the repository or the toolchain rather than of a type: the I7
assertions read ESLint's resolved configuration and lint a fixture, I9 scans
`core` for terminal use, I10 scans every package for Greek names. Register
with `runtime`.

**Assertions in your own package.** When your package has an implementation,
its invariant assertions belong in its own test suite, next to the code they
exercise. Write them with `invariantTest` from the kit and register them in
the central registry as external. The registry counts an external assertion
only after reconciling it against the owning package's own run report
(`I8.external-assertion-execution-reconciled`, in `src/kit/reconcile.ts`):
the named test must have run, in the named file, and passed, against the
tree being evaluated. That a file quotes an id is not evidence, since a
comment or a skipped test does too, so every way the claim can be false is a
refusal.

```ts
// packages/drivers/claude-code/test/invariants.test.ts
import { invariantTest } from '@olympus-ai/conformance';

invariantTest(
  'I1.driver-executes-inside-the-sandbox',
  "a task's commands run inside the provisioned sandbox and nowhere else, and a driver with no provider cannot be constructed",
  async () => {
    // ...
  },
);
```

```ts
// packages/conformance/src/registry/i1.ts
external({
  id: 'I1.driver-executes-inside-the-sandbox',
  title: "a task's commands run inside the provisioned sandbox and nowhere else, and a driver with no provider cannot be constructed",
  level: 'runtime',
  package: '@olympus-ai/driver-claude-code',
  file: 'test/invariants.test.ts',
});
```

Your package's `test` script runs the assertion itself. The kit has no
dependency on any other package, so your package may depend on the kit
without creating a workspace cycle. The conformance package reads the
report your package's tests write, so run your package's tests before
`pnpm conformance`; `node scripts/local-check.ts full` keeps that order.

**Where a unit's entries go.** A unit adds its entries in a file of its own,
`packages/conformance/src/registry/units/<unit id>.ts`, which exports one
thing, `ENTRIES`, its assertions by invariant:

```ts
// packages/conformance/src/registry/units/R120.ts
import { defineUnitEntries } from '../../kit/units.js';
import { R120_I5 } from '../audit-errors.js';

export const ENTRIES = defineUnitEntries({ I5: R120_I5 });
```

Every invariant's file gathers every file in that directory, so a unit's
pull request adds a file and changes no line another unit's also changes,
and two units open at once merge in either order (R121). A file named for
no unit, one that exports anything else, or an entry listed under an
invariant its id does not name is refused when the registry loads. The
entries that were added before R121 stay where they are, imported by name.

**How the registry runs.** `pnpm conformance` is two runs. The first runs
the registry's own entries, which are split by invariant into the files
under `packages/conformance/test/registry/`, and writes a report of what
ran. The second, `test/registry.test.ts`, runs no entry: it evaluates the
registry once against that report and the other packages' reports, and
prints the summary. An entry no report says ran and passed against the
tree as it is now fails there, by name. It runs under
`vitest.config.registry.ts`, which loads no application code, so a report
cannot be rewritten between its run and its reading: a registry module
imports an application package's types only, and loads anything it runs
inside its entry's `run` (`I8.registry-evaluation-loads-no-application-code`
fails otherwise). CI gives the entry files to several
runners and evaluates in one last job, so a new entry needs no workflow
change, and a new file under `test/registry/` must be added to a runner's
list in `.github/workflows/ci.yml` or the registry job refuses its entries.
An invariant too long for one runner runs from several part files, as I5
runs from four (`test/registry/I5.part-<n>.test.ts`): `ENTRY_PARTS` in
`packages/conformance/src/kit/reconcile.ts` says how many, and an entry's
part is computed from its id, so a new entry needs no choice of file.
In CI a report also counts only on GitHub's records of the job that handed
it over and the job that ran the step writing it: each job that hands over a
report writes an annotation naming its SHA-256, the registry job reads those
records before the evaluation, and a shard's report counts only for the
entries of the files its job was given. A kept report whose run GitHub no
longer has is refused, and its suite has to run again. The summary says what
each counted entry rests on.

**Pending entries.** An assertion that cannot exist yet is recorded as
pending, with the unit that owes it and the reason:

```ts
pending({
  id: 'I3.coverage-report-is-not-writable-by-the-suite',
  owner: 'M3',
  reason: 'Changed-line coverage is read from the istanbul report a check run writes, and ...',
});
```

Pending entries are printed with every run so the count is visible, and
every count is ratcheted against `packages/conformance/pending-baseline.json`,
which holds the number of pending entries each invariant and each claim may
carry. Adding a pending entry without raising its number fails CI; raising
the number is a deliberate edit that a reviewer sees in the diff. A decrease
is always allowed and the report shows the delta. When your unit lands,
replace its pending entries with live assertions and lower the numbers it
paid down in the same pull request, so the ratchet stays tight.

**Capability claims.** Every key of `DriverCapabilities` and
`SandboxCapabilities` is a claim, and each has a registry entry under
`driver.*` or `sandbox.*`. If you add a key to either interface, the registry
fails until you add the claim; if you implement a driver or provider, its
claims move from pending to asserted.

**The four states.** An invariant is `asserted` when it has live assertions
and nothing pending, `partial` when it has live assertions and at least one
pending entry, `pending` when it has only pending entries, and `missing`
otherwise. `missing` fails CI; `partial` is a report that coverage is real
but incomplete, not a gate. Adding an invariant to the registry requires
adding it to the `InvariantId` type; the registry is a total record over that
type, so omitting one is a compile error.

## Conventions

- TypeScript strict, with the flags in `tsconfig.base.json`. No `any`. No
  non-null assertion without a comment naming the invariant that guarantees
  it.
- Never import from a sibling package's `src/`. Import its published name.
- Branded types (`RunId`, `UntrustedPayload`, `SandboxHandle`,
  `ModelFamily`) are load-bearing. Do not widen them to `string`.
- Literal types encode invariants (`vault: 'never'`, `collectedBy:
  'runtime'`). Do not generalize them.
- Greek names never appear in code: not in identifiers, file paths, config
  keys, or policy fields. The npm scope is the one exemption. Documentation
  and CLI output may use them.
- Never reintroduce the retired v1 vocabulary for what a run produces or
  passes through: Unit (now Spec), Bolt (now Task), Inception, Construction,
  Operations (now stations), or a status token a model emits to declare
  itself done. "Unit" in this document means a unit of contribution, never a
  type.
- One ESLint configuration governs the workspace (`eslint.config.js`). Three
  typed rules are load-bearing for I7 and the registry asserts they stay
  active: `restrict-plus-operands`, `restrict-template-expressions`, and
  `no-base-to-string`. No package source outside a `fixtures/` directory may
  carry an `eslint-disable` comment that names one of them or names no rule,
  nor an inline `/* eslint ... */` configuration comment that names one; the
  registry fails on any. If you need the rule off, the answer is a
  configuration change behind the `gate-change` label, not a comment.
- The manifests and the test and compiler configuration CI reads (root and
  per-package `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, per-package
  `tsconfig.json`, any `vitest.config.*`) are protected paths: a change to
  them needs the `gate-change` label, like a change to the workflows or the
  conformance package.
- So does a change to what a coding agent or an editor runs or obeys here,
  `.claude/` (the skills that carry the review and merge steps among it),
  `.mcp.json`, `.vscode/`, `CLAUDE.md`, `AGENTS.md` and the other files the
  line itself escalates, at any depth, and to the review runner
  (`scripts/run-external-review.ts` and `scripts/review-runner/`).
- Every package change gets a changeset (`pnpm changeset`). Every package
  carries one version, and only `olympus-ai` is published: a release is the
  tarball `scripts/release-pack.ts` makes, published by
  `.github/workflows/release.yml` when the maintainer pushes a tag. Never
  run `npm publish` or `changeset publish` in a package directory.

## Pull requests

- **Claim a unit before you start it.** Open a draft pull request, titled with
  the unit's id, before the work: that is how everyone else sees it is taken.
  Check the open pull requests first, since the lower-numbered one keeps the
  unit. To ask about somebody's work, or to hand yours over, comment on the
  pull request. [WORKFLOW.md](docs/plan/WORKFLOW.md), "Working in parallel",
  has the full rule, for people and for coding agents alike.
- One unit per pull request. Stay inside its scope; file an issue for
  anything adjacent.
- CI runs `pnpm typecheck`, `pnpm lint`, the tests, and `pnpm conformance`,
  with the tests split across jobs (the sandbox package, the other packages,
  each suite that writes a run report, and the registry's entries across
  four runners), and the tooling's own `pnpm typecheck:tooling` and
  `pnpm test:tooling`. All of them must pass. Run them locally first; they need Node 22, pnpm 12, and
  a Docker daemon. `node scripts/local-check.ts preflight` runs typecheck,
  lint, the tests of the packages your branch changed, and the registry entries
  whose own file names one of those packages, in minutes for most packages
  (D-TOOLING-32). It says how many more entries reach the change through
  another file or package and were not run, and `--reached` runs those too
  (D-TOOLING-33);
  `node scripts/local-check.ts full` runs every package's tests and the
  registry last, as CI orders them. It names the entries only CI's paid
  suites can prove as `NOT RUN HERE`, never as passed.
- **Keep the documents current in the same pull request.** A change that
  makes a sentence in the README, a guide under `docs/guide/`, this file, or
  `docs/plan/` false corrects
  that sentence. A unit's pull request also marks the unit done:
  `node scripts/unit-status.ts write --done <id>` regenerates
  [STATUS.md](docs/plan/STATUS.md), and a test fails when that file is not
  what the decomposition derives. Each unit's row there has a row under it
  that never changes, and each unit has a comment of its own in
  [the decisions index](docs/decisions/README.md), with its record's line
  directly above it, so two units open at once never change lines that
  touch (R121). The same command puts each index line in its place, and
  `node scripts/unit-status.ts check` fails when a file in
  `docs/decisions/` has no line there.
- **Docker is required, and its absence fails the suite rather than skipping
  it.** The sandbox package and the I1 registry assertions provision real
  Linux containers, because the mount layer is where I1 is enforced and there
  is no way to observe an enforcement with no container to enforce it in. A
  suite that skipped itself on a host without containers would report green
  having proved nothing about the substrate everything else's safety rests on,
  which is the failure I5 exists to refuse. Any daemon serving Linux
  containers on a local socket or pipe works.
- **CI on a fork.** A first-time contributor's workflow run waits until a
  maintainer approves it, so a pull request with no checks yet is expected.
  The CI job and the protected-paths `guard` must pass before `v2` takes a
  merge, and every merge is a squash.
- **The paid driver tests are the maintainer's.** The drivers' tests that
  call a real model run only under the `run-driver` label, which a
  maintainer adds, and a fork's run has no credential for them. The driver
  tests that call no model still run on every pull request.
- Record any decision the unit's description did not settle in
  `docs/decisions/<unit>.md`: what was unclear, what you chose, why, and how to
  reverse it.
- Stop where the unit says stop. A maintainer reviews before the next unit
  starts.
