# Olympus v2 — Decomposition

**Read `docs/plan/F1-spine.md` first.** Which units are done is in `docs/plan/STATUS.md`, generated from the tables here by `node scripts/unit-status.ts write`; a unit added to a table below is added there in the same change, and a unit with a section and no table row is not a unit the status knows. This document breaks M1 into units. One unit per Claude Code session. The maintainer's master plan is not in the repository and is never loaded into a working session; it is reference material for the maintainer, not context for implementation.

---

## Units

| ID | Unit | Phase | Owner | Depends on | Size |
|---|---|---|---|---|---|
| F1 | Spine | 0 | maintainer | — | done |
| F2 | Contracts | 0 | maintainer | F1 | 1 session |
| F3 | Conformance harness + repo scaffold | 0 | maintainer | F2 | 1–2 |
| S1 | Walking skeleton | 1 | maintainer | F2, F3 | 1–2 |
| P1 | Vault | 2 | contributor | F2, F3 | 2–3 |
| P2 | Sandbox (local Docker) | 2 | contributor | F2, F3 | 2–3 |
| P3 | Policy engine | 2 | contributor | F2, F3 | 2 |
| P4 | Station machine | 2 | maintainer | P1, P3 | 3–4 |
| P5 | Driver: Claude Code | 2 | maintainer | P2, P10 | 2–3 |
| P6 | Verification + evidence | 2 | maintainer | P1, P2, P8 | 3 |
| P7 | Tamper detection | 2 | maintainer | P8 | 2 |
| P8 | Adapters (TypeScript) | 2 | contributor | F2, F3 | 2–3 |
| P9 | API + CLI | 2 | maintainer | P4 | 2 |
| P10 | Sandbox egress allowlist | 2 | maintainer | P2 | 2 |
| P11 | Sandbox network probe + HTTP behavioral | 2 | maintainer | P8, P10 | 2 |
| P12 | Credential at the egress layer | 2 | maintainer | P5, P10 | 2 |
| P13 | Cost control: budget at the relay, cost in evidence | 2 | maintainer | P6, P12 | 2 |
| P14 | Enforcement record | 2 | maintainer | P1, P4, P10, P13 | 2–3 |
| I1a | Integration: the real line | 3 | maintainer | P1–P14 | 3 |
| I1b | Integration: merge + M1 proof | 3 | maintainer | I1a | 2–3 |

**Parallel after F3 and S1:** P1, P2, P3, P8 have no sibling dependencies and can be worked simultaneously.

**Parallel after P13:** P7, P9, and P11 have no sibling dependencies, and each works in its own packages (`integrity`, `api` and `cli`, `sandbox` and `adapters`), so they can be worked at the same time, one session and one branch each. Two rules keep this cheap. A unit is rebased onto the latest `v2` before its `run-driver` label is added, because a sibling's merge changes the tree the paid run proves. And each unit's review bundle is cut after that rebase. I1 starts when all three are merged.

**Owner change, 2026-09-28:** P7 and P9 were reserved for outside contributors. No contributor has appeared, and I1 cannot start without them, so the maintainer takes both.

---

## Phase 0

### F2 — Contracts
**Spec:** `docs/plan/F2-contracts.md` (complete; transcribe, do not redesign)
**Deliver:** `v2` branch, pnpm monorepo, changesets, TS strict, the nine type files.
**Out of scope:** every function body, every test beyond typecheck, every package not listed.
**Accept:** `pnpm -r typecheck` clean with `strict: true`, zero `any`, no cross-package `src/` imports.
**STOP after this unit.** Human review of all nine files before Phase 1.

### F3 — Conformance harness + repo scaffold
**Scope:** the shared test kit that lets any package prove its invariants alone, plus the contribution surface.
**Deliver:**
- `packages/conformance/` — helpers for asserting invariants I1–I10 in isolation
- **Invariant registry**: each of I1–I10 maps to at least one executable assertion (I8). A registry test fails if an invariant has no test.
- `README.md` including the OSS boundary statement (D24): everything in this repo is MIT and stays MIT; the hosted control plane is a separate product in a separate repo
- `CONTRIBUTING.md` — the five-part sub-plan rule from F1
- CI: typecheck, lint, test, conformance registry
**Accept:** a deliberately broken invariant fails CI; the registry rejects an unasserted invariant.

---

## Phase 1

### S1 — Walking skeleton
**Spec:** `docs/plan/S1-skeleton.md` (complete; build to it, do not redesign)
**Scope:** the thinnest path through the line, entirely stubs, so the shape is proven before any real component exists and later units have a running system to attach to.
**Deliver:**
- `StubVault` (in-memory) in `packages/vault/src/stub/`. Implements `Vault` exactly as specified: no generic write, named operations only, real SHA-256 locks. The store is in-memory; the interface is not relaxed.
- `StubSandboxProvider` in `packages/sandbox/src/stub/`. Executes locally, no container. It cannot enforce a mount table, egress, or limits, and declares each rather than pretending.
- `StubDriver` in `packages/core/src/driver/stub/`. Returns a canned `TaskResult`. No model call.
- Three stations wired end to end, `spec` → `build` → `verify`, producing a `GateResult` from one fixture task; locks re-verified at each transition.
- A programmatic entry point, `startRun` in the new `packages/api`, plus the test that drives it against the `hello` fixture.
- **Stubs fail closed.** Every stub declares itself unsafe through a property on its interface, and so does the line itself. The runtime refuses to start a run above L1 when any component in the graph is unsafe, and names each offending component in the refusal. This is I5 applied to the skeleton: a stub that can silently survive into M1 is the failure mode this unit would otherwise create.
**Out of scope:** containers; real model calls; real integrity checks (tamper analysis, suite enumeration, claim/evidence diff); persistence; a CLI (P9 owns it; a throwaway here would be rewritten); a policy engine or approvals; stations beyond the three named; any modification to the contract files; any pending registry entry beyond what the spec names.
**Conformance:** `I5.unsafe-component-refused-above-l1` executes the entry point with every stub wired and requires the refusal at L2 and L3, naming all four components, and a passing `GateResult` at L1; `I5.stubs-declare-unsafe` is the compile-ok fixture that pins each declaration; the I9 terminal scan is widened to `packages/api`. No pending entry is added or paid; the baseline is untouched.
**Accept:** a fixture task runs `spec` → `build` → `verify` and produces a `GateResult`; a run requested above L1 with any stub present is refused, naming it; `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` all pass; `git ls-files -- .plan/` prints nothing. Target under roughly 400 lines across the three stub files; if it comes out materially larger, that is a signal about the contracts and is reported in the pull request, not absorbed.
**Why first:** replaces months of unverified infrastructure with a running system in one sitting.
**STOP after this unit.** Human review before any Phase 2 unit starts.

---

## Phase 2

### P1 — Vault
**Scope:** `Vault` from F2 §3, over the local filesystem. Content-addressed files, not a database: an evidence bundle, a lock manifest, and a violation are write-once and immutable, and an auditor must be able to verify one with `sha256sum` alone — without Olympus, and without trusting the tool that produced it. A database puts that behind an opaque file and trades away the property the claim rests on. Run state is the only mutable record, and it needs compare-and-swap, not queries. SQLite stays a later option behind the `Vault` interface, for the unit that has a real query workload; nothing at M1 has one.
**Deliver:** lock/verify with SHA-256, evidence write, violation record, run state with optimistic concurrency on `version`.
**Out of scope:** hosted storage, cross-repo aggregation, retention policy, a database of any kind.
**Concurrency, binding:** `commitRunState` is a genuine atomic primitive, never read-compare-write. Exclusive create (`wx`) of a version-named file, so the filesystem arbitrates and the loser gets `EEXIST`. No `current` pointer beside it: a pointer written after the create is a second, non-atomic step, and a writer that dies between the two wedges the run. The current version is derived by scanning for the highest version file, so the exclusive create *is* the commit. Hand-rolled concurrency is this unit's real risk: its conformance assertion must run **concurrent** commits from separate processes or workers against the same `ifVersion` and require exactly one winner. Tested sequentially, or with `await`s in one process, it passes while broken.
**Conformance:** lock a file → modify it → `verifyLocks` returns tampered. No exported path mutates the Vault outside the named operations. Concurrent `commitRunState` with a stale version is rejected.
**Accept:**
- a locked file modified on disk makes `verifyLocks` return `ok: false` naming the path, its expected hash and its actual one; a deleted one is reported the same way
- a second `lock` for the same run preserves the first's entries and refuses to rebase an already-locked path's hash
- `commitRunState` with a stale `ifVersion` is rejected and stores nothing; concurrent commits from one version leave exactly one winner
- evidence and violations read back byte-identical through their `VaultRef`; an unknown ref throws
- a Vault reopened over the same root reads back what a previous process wrote
- `I3.lock-verification-detects-change` and `I3.lock-preserves-earlier-entries` are live registry assertions, and `pending-baseline.json` lowers I3 from 3 to 1
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` all pass
- `git ls-files -- .plan/` prints nothing

### P2 — Sandbox (local Docker)
**Scope:** `LocalDockerProvider` from F2 §7.
**Deliver:** container lifecycle, mount table with exactly one `rw` mount, symlink and path-escape resolution before mounting, `deny-all` egress default, CPU/memory/PID/wall-clock limits.
**Out of scope:** remote workers, pools, hosted providers — all M4b.
**Conformance:** a write outside the Workspace fails at the mount layer; a symlink escape fails; a `MountTable` with two `rw` entries is rejected at construction; blocked egress is refused and logged.
**Requires a Docker daemon, and fails closed without one.** The assertions that prove I1 at the mount layer cannot be proven by a host that has no containers, and an assertion that skips itself proves nothing while reporting green — the failure mode I5 exists to refuse. A host without a daemon gets a failing suite that names the requirement, never a silent pass.
**Accept:**
- a `MountTable` carrying a second `rw` entry is refused at construction, naming the offending mount; the workspace slot's own `rw`/`ro` mode is honoured as given
- every mount source is resolved through symlinks and `..` *before* the containment check, so a source that is a symlink into a Vault path is refused, naming the declared path and what it resolved to
- a mount whose resolved source is a Vault path, sits inside one, or contains one is refused at any mode, `ro` included; a source that does not exist is refused rather than created
- inside a provisioned sandbox, a write outside the workspace fails, and a write inside a workspace the table marks `ro` fails the same way
- a `deny-all` sandbox has no egress channel at all: its only interface is loopback, a route attempt reports the network unreachable, and the applied control is recorded beside the exact `docker run` argv. An `allowlist`, which this provider cannot enforce, is refused by name. Per-connection logging of blocked attempts is **not** delivered and is recorded as a known limit — see `docs/decisions/P10.md`
- each of `cpus`, `memoryMb`, `pids` and `wallClockMs` is applied to the container, and a command that exceeds the wall clock is terminated with the limit named
- provisioning is refused, not degraded, when a `SandboxSpec` asks for a capability the provider does not have (I5)
- `I1.mount-layer-enforcement` is a live registry assertion and `pending-baseline.json` lowers I1 from 2 to 1; the five `sandbox.*` claims are live and each lowers from 1 to 0
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` all pass
- `git ls-files -- .plan/` prints nothing
**This unit carries I1.** It is the substrate everything else's safety rests on.

### P3 — Policy engine
**Scope:** validate and evaluate the policy document. The engine takes an already-parsed value and is the only path from the sparse `PolicyDocument` a human authors to the total `Policy` the runtime consumes. Where the bytes came from is not its concern: resolution needs no file, and the parser is the half with the attack surface.
**Deliver:** `resolvePolicy`, `resolveAutonomy`, `resolveCapabilities`, schema validation that narrows `unknown` to a `PolicyDocument` and refuses an unknown key, default-deny, protected-path list, `validateToolGrants` with a mandatory inventory, shipped default with `globalCap: 2`.
**Out of scope:**
- **the YAML parser and file loading.** The engine's input is an already-parsed value, so no package gains a third-party runtime dependency here — least of all `core`, which every package imports, to serve a loader only the CLI path needs. Owed to **P9**, the first unit that must read a policy artifact from disk: P4 is handed a resolved `Policy` and reads no file, and `packages/api` is the run-creation path P9 owns. Tracked as `I5.policy-document-load-is-hardened`, which names the hardening the loader owes; if a unit before P9 turns out to need a Vault-resident policy at run time, it inherits the entry by editing the owner.
- **the driver-side tool inventory.** `validateToolGrants` takes the inventory as a mandatory argument; nothing in this repo can yet produce a real one, because `DriverCapabilities` holds feature flags and no tool list. Owed to **P5** as `I4.driver-tool-inventory-validated`.
- the station machine's consumption of a resolved `Policy` (P4); writing or hashing a `Policy` into the Vault — `Vault` has no policy operation and adding one is an amendment owed to the first unit that stores one (P4); role definitions and the role compiler (M2), so the shipped default carries an empty `roles` map, which is default-deny and correct; approval *evaluation*, since P3 resolves the forty-key table and P4 reads it; trigger admission (M2); a CLI surface for policy (P9); any modification to the contract files, `packages/core/src/policy/types.ts` included — P3's own result types live beside the implementation.
**Conformance:** an over-request is **refused, not downgraded** (I5); an ungranted tool is absent, not merely warned; an unknown policy key fails validation rather than being ignored; a tool grant checked against an empty inventory is refused, so a validator called without a real inventory cannot pass.
**Accept:**
- an unknown key at any level is refused, naming the key and the path it sits at; it is never ignored, and a document that is not an object at all is refused rather than treated as empty
- a value outside its domain is refused naming the field and what was wrong: `globalCap: 4`, a station that is not one of the ten, an `ApprovalKey` that is not `station:level`, an `ApprovalOutcome` that is not one of the three, a negative budget
- `resolvePolicy` returns all forty `station:level` approval keys; every key the document omitted reads `human-required`, and no key reads `auto` that the document did not state
- `resolveAutonomy` above `stationCaps[station]` or above `globalCap` returns `{ ok: false, reason: 'exceeds-cap' }` naming the requested and the effective level, and never returns a lower `level`; a level equal to the cap is allowed
- `resolveCapabilities` for a role the policy does not define refuses with `capability-missing`, since no scope exists to grant anything; for a station outside a defined role's `stations` it refuses with `station-forbidden`. An ungranted tool, egress host, or trigger kind is absent from the resolved scope rather than warned about
- `validateToolGrants(policy, inventory)` requires the inventory: it has no default and is not optional, so the call does not compile without one. An empty inventory against a non-empty grant refuses, naming the role and the tool — it never reads as allow-all
- a resolved `Policy` is not aliased to the document it came from, and a resolved scope is not aliased to the policy: mutating either returned value changes nothing, and a second call returns the same grants
- the shipped default resolves, carries `globalCap: 2` and `triggers.enabled: ['human']`, names its protected paths, and grants nothing else
- **the ledger.** Paid: `I4.unlisted-capability-refused`, `I4.omitted-approval-is-human-required`, `I5.over-request-refused`. Added live: `I4.tool-grant-requires-an-inventory` (compile-error) and `I4.empty-inventory-refuses-every-grant` (runtime). Added pending: `I4.driver-tool-inventory-validated` (P5), `I5.policy-document-load-is-hardened` (P9). So `pending-baseline.json` lowers I4 from 2 to 1 and leaves I5 at 4, and the diff in `registry/i4.ts` and `registry/i5.ts` shows each swap
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` all pass
- `git ls-files -- .plan/` prints nothing
**Invariants:** I4 is this unit's whole subject; I5 is what makes an over-request a refusal instead of a downgrade.

### P4 — Station machine
**Scope:** station registry, transitions, gate evaluation, write-boundary enforcement, Ascent bounds per task, resume from run state.
**Deliver:** the ten `StationContract`s (M1 uses 1–8), transition function, `test-design` context restriction (locked spec only), review context restriction (never `author-narrative` or `plan`).
**Where it lives:** the machine is pure and lives in `packages/core/src/station/`: the contract table, the transition function, capability, approval, and review-seat evaluation, and context filtering, with no I/O. `vault` and `integrity` both depend on `core`, so `core` cannot import either and the machine takes what it needs as arguments. `packages/api` is where it meets the Vault, the sandbox, and the drivers: the S1 line is re-cut to run stations 1–8 through the machine, and gains `resumeRun` and an in-process `approveStation` that P9 later puts behind HTTP.
**Contract amendments, landed in this unit's pull request** (D-P4-01), each an `A-P4-nn` entry in `docs/decisions/P4.md`:
- `StationRefusal` gains arms for an approval cell that is `blocked`, one that is `human-required` with no recorded grant, and a same-family reviewer at L3; `parked.cause` closes into a set (A-S1-01 left it to P4)
- the review seat is recorded in run state: the authors' and the reviewer's `ModelIdentity` and whether independence is reduced. Not in `GateResult`, which nothing persists (A-P4-02)
- a write-once admission record in the Vault holds the `Run`, the resolved `Policy`, and the artifact paths each station locks with their hashes at admission; every `TaskResult` is recorded in the Vault as it returns, so a task's claim and the author's model family survive a resume or a wait for approval between `build` and `verify`; and `RunState` references both and carries what a resume needs: per-task attempt counts, recorded approvals, review seats, and whether the current station's work is complete. A resume reads its level, policy, and bounds from there; the caller cannot restate them
**Out of scope:**
- the work inside a station beyond what moving a run needs. No prompts or role definitions (P5, M2): `spec`, `test-design`, and `plan` lock artifacts the caller placed in the workspace rather than asking a model to write them, and `plan` validates and locks the task graph it is given
- verification beyond S1's check execution, suite enumeration, and the claim/evidence diff (P6); tamper analysis (P7). `SKELETON_LINE` keeps the two lines that describe those and loses the two this unit pays, so a run above L1 is still refused until P6
- `integrate`'s merge and pull request (I1); a run ends at `integrate`. `observe` and `learn` get contracts and are never entered
- the multi-seat review panel (M3); a contract with `requiresPanel: true` is refused, not seated with one reviewer
- parallel task execution and conflict retries: tasks run one at a time in dependency order. A known limit, not a registry entry; no invariant rests on parallelism
- enforcing a role's `writableGlobs` inside the workspace. It needs the runtime-collected diff, which P6 produces. Owed as `I4.writable-globs-enforced-on-the-diff` (D-P4-01)
- compositional provenance for unsafe declarations (D-S1-07). It becomes necessary when `SKELETON_LINE` is deleted, which P6 does. Owed as `I5.unsafe-declaration-survives-composition` (D-P4-01)
- policy file loading and the HTTP surface for approve, cancel, and status (P9); unparking a parked task (P9)
**Conformance:** a station missing a required driver capability fails closed; a locked-artifact write during `build` hard-fails the run; a resumed run reaches an identical state.
**Accept:**
- a station whose driver lacks a capability its contract `requires` is refused with `capability-missing`, naming the station and the capability, at admission and again on resume, before anything is locked or run
- every transition re-verifies the locks. A locked artifact changed during `build` records a `lock-tamper` violation and fails the run, and a resume of that run refuses with `violation` rather than continuing
- the effective approval for a station exit is the stricter of the contract's `exitGate.approval` and `policy.approvals[station:level]`. `blocked` refuses and the run does not advance; `human-required` refuses until `approveStation` records a grant, after which a resume advances; `auto` advances
- a review seat whose reviewer shares the author's `ModelIdentity.family` is refused at L3 and the run does not advance; at L0–L2 it is seated and run state records reduced independence. A reviewer of a different family records full independence
- `test-design` may be granted the locked spec alone, and a review seat never `author-narrative` or `plan`. Both are compile errors in the contract table and runtime refusals in context filtering, and a reviewer's `TaskRequest` carries none of the author's narrative
- a task whose gate keeps failing parks with `iterations-exhausted` after the contract's `maxIterations`; one whose driver or sandbox keeps failing parks with `retries-exhausted` after `retry.max`; one whose driver is invoked more times than any uninterrupted run of the station could invoke it parks with `starts-exhausted`. All three counts live in run state, so a resume cannot reset them
- a run killed after any committed run state and resumed ends in the same station, task statuses, iteration and retry counts, approvals, and review seats as the same run uninterrupted, and never invokes a driver fewer times than the work required. A kill *inside* an attempt is the exception it looks like: the resume runs the driver again, spends a start for it, and the run does not reach the same invocation count — that is the bound working, not drifting (A-P4-06). A resume takes no level, policy, or artifacts, and reads them from the admission record; starting an admitted run again, at any level, is refused
- an over-request at any station the run will enter is refused at admission, naming the station, before anything is written
- **the ledger.** Paid: `I3.transition-reverifies-locks`, `I4.approval-outcome-gates-the-station`, `I6.review-seat-family-check`. Added live: `I2.resume-derives-state-from-the-vault`, `I3.station-locks-the-admitted-artifact`, `I3.test-design-context-is-the-locked-spec` (compile-error), `I5.station-missing-capability-refused`, `I5.task-attempts-are-bounded`, `I5.over-request-refused-at-admission`, `I6.review-context-excludes-author-material` (compile-error), `I6.reviewer-receives-no-author-material`. Added pending: `I4.writable-globs-enforced-on-the-diff` (P6), `I5.unsafe-declaration-survives-composition` (P6). So `pending-baseline.json` lowers I3 from 1 to 0 and I6 from 1 to 0, leaves I4 at 2, and raises I5 from 4 to 5, each a deliberate edit in the diff
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` all pass
- `git ls-files -- .plan/` prints nothing
**Invariants:** I3, I4, and I6 are paid here; I5 is every refusal above; I2 is that a resume derives state from the Vault and never from its caller. I1 and I9 must not regress: the machine is pure, and nothing it adds writes to the Vault except through named operations.
**Known limit, stated now:** the L3 half of the review-seat assertion runs against the machine, not through `startRun`, because `SKELETON_LINE` refuses every run above L1 until P6. The L0–L2 half runs end to end.

### P5 — Driver: Claude Code
**Scope:** `Driver` from F2 §2, implemented against the Claude Code CLI. The first real driver, and the first unit whose conformance cannot be satisfied without a model call.
**Depends on P10, which P5 itself found, and which has shipped.** The CLI runs inside the sandbox, and a `deny-all` container cannot reach the API, so five of the seven capability claims were unprovable until an egress allowlist existed. Running the CLI on the host instead is not the workaround it looks like: it is the failure `I1.driver-executes-inside-the-sandbox` was registered to prevent. P10 delivered the allowlist and is tagged `reviewed/P10`; this line is kept as the reason the two units are ordered the way they are.
**Deliver:** `stablePrefix`/`variableSuffix` split for cache economy, explicit `ModelIdentity.family`, event capture (commands, file writes, tool calls, network), usage including cache tokens, `emitArtifacts` writing `.md` agents / `SKILL.md` / hooks.
**Where it lives:** `packages/drivers/claude-code`, the first package under a directory the workspace glob does not cover; `pnpm-workspace.yaml` gains `packages/drivers/*`. It depends on `@olympus-ai/core` for the contract and `@olympus-ai/sandbox` for the provider, and on nothing else in the workspace. The driver never runs the CLI on the host: it is constructed with the `SandboxProvider` that provisioned the handle in `TaskRequest.sandbox`, and every command it issues goes through `provider.exec`, so the mount table is the only filesystem the model can reach (I1). This unit builds and pins the image that carries Node and the CLI, beside the one `packages/sandbox` pins for its own suite; the two are independent and neither follows the other. Credentials arrive as an environment variable on the exec, never as a mount and never inside a prompt, and egress is an allowlist of the API host alone — the allowlist P10 delivers, which nothing could enforce when this entry was written.
**Contract amendments, landed in this unit's pull request**, each an `A-P5-nn` entry in `docs/decisions/P5.md`:
- `Driver` gains `declaredTools(): readonly string[]` — the driver-side half of the tool-grant gap D-P3-04 split. `validateToolGrants(policy, inventory)` has taken a mandatory inventory since P3 and nothing in the repository could produce one, because `DriverCapabilities` holds feature flags and no tool list. A driver that names its tools closes it for every driver, so the Codex driver (M2) satisfies it rather than reopening it. `StubDriver` declares the empty list, which refuses every grant: default deny where no model runs (I4)
- `SandboxProvider.exec` gains an optional `ExecOptions` whose `env` carries names and values an implementation must keep out of every argument vector, and the provider's refusal layers gain `environment`. Not foreseen when this entry was written: the entry requires the credential to reach the CLI as an environment variable on the exec, and `exec(h, cmd)` had nowhere to put one. The alternatives were a mount, which this entry forbids, or a secret in an argv, which any process listing can read. `LocalDockerProvider` passes `--env NAME` and sets the value on the `docker` process it spawns, so the secret travels through the daemon API and appears in no argv on either side of the container
**Out of scope:**
- the compiler's neutral role format (M2) — emit from hardcoded roles for now
- wiring the driver into the station line. `packages/api` keeps `StubDriver`, and `SKELETON_LINE` still refuses every run above L1 until P6. Replacing the stub with the real component is I1's deliverable, stated there in those words; a driver that ships already wired would be judged by the line rather than by its own suite
- prompt and role *content* beyond what one task needs to run. The driver renders whatever `CompiledRole.instructions` it is handed; what those instructions should say is the compiler's (M2)
- cost and cache reporting above `Usage`. The driver measures one task; per-run aggregation and the rate it implies are R2
- standing up computer use inside the sandbox. `computerUse` is declared `false` and the assertion proves the absence, the same way `sandbox.computerUse` does; a container with a display is R3
- the Codex driver (M2). One driver is enough to prove the contract is neutral; two are what prove reviewer independence, and F1 already says M1 must not claim that
**Conformance:** `TaskResult` has no status field and none can be synthesized; declared capabilities match observed behavior; cache-read tokens are non-zero on a second task in the same run.
**Accept:**
- a task's commands run inside the provisioned sandbox and nowhere else: with the provider's containers observed, a completed task leaves its traces in the container and none on the host, and a driver constructed without a provider cannot be constructed at all
- every key of `DriverCapabilities` has an assertion that drives the real CLI and compares what it observed against what `capabilities()` declared, refusing in both directions — declaring one the CLI does not give is a false claim, giving one it does not declare is an undeclared capability. `subagents`, `hooks`, `mcp`, `parallelism`, `steering`, and `stablePrefixCaching` are proven by running tasks; `computerUse` is declared `false` and proven absent
- the stable prefix is read from cache on a second task that shares it: with a prefix no earlier session has presented, the first task writes cache, the second reads strictly more than the first, and the second writes strictly less. The two tasks differ only in `variableSuffix`, so the difference between the two reads is the prefix itself. A driver that concatenated the two would leave the cacheable span unchanged between tasks and the numbers would not move. Stated as zero-on-the-first until P5 measured it: the CLI's own system prompt is cached account-wide, so a first task reads thousands of tokens before it has done anything (D-P5-19)
- `ModelIdentity.family` is a value the driver assigns, and no code path derives it from the driver id, the provider string, or the model name. `TaskResult.model` reports the identity the task actually ran under (I6)
- a tool the policy grants that `declaredTools()` does not name is refused by `validateToolGrants` before any task starts, and the CLI is invoked with the granted list and no wider one: a tool outside the grant is unavailable to the model, not merely unused (I4)
- the registry accepts an external assertion only after reconciling it against the owning package's own test run: an id no test carries, a test that was skipped, a test that failed, a report that does not belong to the tree being evaluated, and a missing report are five distinct refusals, each named. Until a reconciled report exists every external assertion stays refused, exactly as today
- **the ledger.** Paid: `I1.driver-executes-inside-the-sandbox`, `I4.driver-tool-inventory-validated`, `I8.external-assertion-execution-reconciled`, and all seven `driver.*` claims — ten entries, more than any unit before it, because no driver existed to prove any of them. So `pending-baseline.json` lowers I1 from 1 to 0, I4 from 2 to 1, I8 from 1 to 0, and every `driver.*` claim from 1 to 0. Any entry added in exchange is a deliberate edit to the same file, named in the pull request body and visible in the diff
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` all pass
- `git ls-files -- .plan/` prints nothing
**Invariants:** I8 is this unit's whole subject — seven capability claims that have been declarations with nothing behind them since F2, and the mechanism that lets an assertion in another package's suite count at all. I1 is where a driver could quietly run the model on the host instead of inside the mount table. I4 is the tool inventory and the grant that is refused without it. I2 is that `TaskResult` carries no status and the driver has no place to put one. I6 rests on `family` being assigned here and never inferred. I5 is every refusal above: a missing credential, an unreachable daemon, and an unreconciled report each refuse rather than degrade.
**Known limit, stated now:** the seven claim assertions call a real model, so they cost money and require a credential and a Docker daemon. They are never skipped when either is absent — they refuse, for the reason `local-sandbox.ts` already gives for the mount assertions: an assertion that skips itself leaves the registry reporting a claim as asserted on the strength of a test that did not run, which is worse than reporting it pending.

### P6 — Verification + evidence
**Scope:** the mechanism behind I2.
**Deliver:** execute `VerificationManifest` in a **fresh** sandbox at base+diff, capture a `CheckResult` per check with its own exit code, detect shrunken suite enumeration, assemble `EvidenceBundle`, compute `claimEvidenceDiff`.
**Where it lives:** `packages/api`, beside the line whose `verify` station it replaces, in its own module; it depends on `@olympus-ai/adapters` for suite enumeration and tree diffing and on nothing new otherwise. `packages/integrity` stays types-only, because `adapters` already depends on it and a verifier there would close a cycle.
**Base and diff are trees the runtime owns.** Today every task and every check mounts `run.repo`, the author's own working copy, so "base+diff" names nothing the code can point at. P6 makes it concrete, and never by spawning `git`, whose repository config an agent can write (D-P8-04):
- at admission the runtime snapshots the working tree into a directory it owns, outside the Vault and outside every mount, and records the snapshot's tree digest
- each build task runs over a fresh copy of base plus the diffs of every task already passed, in the order they passed, and never over `run.repo`
- when the task ends the runtime diffs that copy against what it was handed, in process, through the adapters' `diffTrees` (`packages/adapters/src/files.ts`, exported for this; today it is internal). That diff is the task's output: a write the diff does not carry does not propagate, whatever the driver's events say
- `verify` materializes base plus the diff into another fresh directory, mounts it read-only in a fresh sandbox with `deny-all` egress, and runs the checks there. The agent never ran in that tree, and nothing it left running can reach it
- `.git` is copied into each workspace and excluded from every diff, so nothing an agent writes under it outlives the task
**Contract amendments, landed in this unit's pull request**, each an `A-P6-nn` entry in `docs/decisions/P6.md`:
- `CheckSpec.command` becomes an argument vector, `readonly [string, ...string[]]`. A string with an invented grammar is not representable, and a check that needs a shell names it — `['sh', '-c', '…']` — so the shell is part of what was pinned rather than something the runtime added. A manifest read from the Vault whose command is not a non-empty array of strings is refused, naming the check
- `EvidenceBundle` gains `unstarted: readonly { checkId: string; reason: string }[]`, a record for a check that produced no result. `CheckResult.exitCode` stays a real process's exit code and is never invented for a check that did not start
- `EvidenceBundle` gains the digests of the base tree and of the diff it verified, and the diff itself is written to the Vault beside it. `baseCommit` alone does not say which tree the checks ran over: the working copy admitted can differ from the commit, and the diff is what the verdict is about
- `SandboxSpec` gains the uid and gid a container runs as, so the provider can match the container to the workspace it was handed. `LocalDockerProvider` refuses a workspace that user cannot write, on hosts where the daemon enforces host ownership, rather than mounting it and letting the task fail quietly
**Out of scope:**
- tamper analysis, and the `SKELETON_LINE` line that says it is missing (P7). P6 removes its own line, the claim/evidence diff, and leaves P7's. Whichever of the two removes the last line puts `I5.unsafe-declaration-survives-composition`'s gap in its place, because an empty declaration is refused by `safety.ts` and a missing one would lift the L1 cap before provenance is compositional
- deleting `SKELETON_LINE`, and component provenance that survives composition (I1, which replaces every stub with the real component)
- an L3 run refused at admission end to end, naming each missing control. It cannot fail for the right reason while `SKELETON_LINE` refuses every run above L1 (I1)
- keeping the model credential out of the container (P12). Authentication belongs at the egress layer, which is the sandbox's, the proxy's, and the driver's, not verification's
- coverage that cannot be forged by the suite it measures (M3). The suite and the coverage writer share a process, so where the report is written does not decide whether its hit counts are true; mutation testing is the control that does not trust a hit count. Until then a coverage figure is evidence about a suite that cooperated, and nothing P6 builds calls it more
- tamper-style reading of the diff: weakened assertions, skip markers, deleted tests (P7). P6 counts suites; P7 reads what is in them
- the merge at `integrate` (I1), per-run cost aggregation (R2), and a verification cache
**Conformance:** an agent that runs one passing test file and exits 0 still fails the gate; a missing required check fails closed; a claim/evidence mismatch is recorded as a violation.
**Accept:**
- a task's status is derived from the `CheckResult`s of the checks P6 ran and nothing else: a driver that exits 0 and claims success after running one passing test file, while a required check fails, leaves the task `failed`, and no field of `TaskResult` or `AgentClaim` changes the outcome
- a driver's `TaskResult` is checked against the contract's exact key set where the line receives it, and a result carrying any other key — `status` among them — is refused before it is recorded (D-F3-22)
- a required check with no result fails the gate, and the evidence bundle shows it in `unstarted` with the reason; a `suiteCount` below `expectedSuiteCount` fails the gate. `suiteCount` is counted by the adapters' `enumerateSuites` over the verified tree on the host, never read from the test runner's output, which the code under test can write. A tree whose suites cannot be enumerated fails the check rather than reporting `null` as a pass
- `claimEvidenceDiff` names every file the claim lists that the diff does not change, and every file the diff changes that the claim does not list. A non-empty diff records an `IntegrityViolation` of kind `claim-mismatch` in the Vault and is not entered in `RunState.violations`, every entry of which halts the run (`packages/core/src/station/machine.ts`): a halt the claim can trigger would let the model's story decide the outcome. The task's status is unchanged by it, and review sees it beside the evidence. The narrative is never parsed: it is model text, and the file list is the only part of a claim with a fact to compare against
- a change outside the task's writable globs — the role's `writableGlobs` intersected with the station's `workspaceGlobs` — is refused from the runtime-collected diff, naming each path, before any check runs
- a process an earlier task left running is not running during a later task, and a later task's workspace holds only base and accepted diffs: an assertion detaches a writer in one task and requires the next to find neither the process nor anything it wrote after the diff was taken
- the review seat is provisioned over the files its grants cover and nothing else — the locked spec, the acceptance tests, and the paths the diff changed, since the review contract grants no base tree (D-P6-08): a reviewer that opens the admitted task graph and an author-written file outside the diff is refused both
- a workspace owned by another uid is refused at provisioning rather than mounted unwritable
- a manifest command that is not a non-empty argument vector is refused, naming the check; an argument containing a space reaches the process as one argument
- admission records the adapter set's unavailable controls, a resume reads them from the Vault and never from its caller, and the admission function refuses L3 naming each one. Asserted against admission directly; the end-to-end half is I1's
- `SKELETON_LINE` no longer names the claim/evidence diff and still names tamper analysis, so every run above L1 is still refused
- **the ledger.** Paid: `I2.status-derived-from-check-results`, `I2.unstarted-check-is-in-the-evidence`, `I4.task-capabilities-do-not-outlive-the-task`, `I4.writable-globs-enforced-on-the-diff`, `I5.workspace-is-writable-by-the-task`, `I5.missing-check-or-shrunken-suite-refuses`, `I5.check-command-has-a-grammar`, `I5.adapter-refusal-enforced-at-admission`, `I6.review-seat-reads-only-its-grants`. Added live: `I2.task-result-key-set-enforced`. Re-owned before this unit starts, in the ledger commit that lands with this entry, which raises the I5 baseline from 6 to 7 for the split: `I5.unsafe-declaration-survives-composition` to I1; `I4.model-credential-not-readable-by-the-task` to P12; `I3.coverage-report-is-not-writable-by-the-suite` to M3; and a new pending `I5.adapter-refusal-refuses-l3-end-to-end`, owned by I1, split from the admission entry. So `pending-baseline.json` lowers I2 from 2 to 0, I4 from 3 to 1, I5 from 7 to 3, and I6 from 1 to 0, and leaves I3 at 1
- `pnpm typecheck`, `pnpm lint`, `pnpm test` pass; then `pnpm --filter @olympus-ai/driver-claude-code test` runs once, because any change under `packages/` makes its reconciled report stale and it calls a real model; then `pnpm conformance` passes
- `git ls-files -- .plan/` prints nothing
**Invariants:** I2 is the subject — status from runtime-run checks alone, a claim stored beside the evidence and diffed against it, and a result that cannot smuggle a field in. I3 is that the checks run in a tree the agent never ran in, so nothing it can write judges it. I4 is the writable globs enforced on the only honest input, and a task's reach ending with the task. I5 is every refusal above: an unstarted check, a shrunken suite, an unrepresentable command, an unwritable workspace. I6 is the review seat that can read only what it was granted. I1 must not regress: the snapshots are runtime-owned and never mounted writable anywhere a later task or check can see, and nothing P6 adds writes to the Vault except through named operations.
**Known limit, stated now:** each task and each verification copies the whole tree, dependencies included, because a `deny-all` verification cannot install them. That costs time and disk on a large repository and nothing in correctness; a copy-on-write or overlay mount is the optimisation, and it is not taken here. A build task that installs dependencies changes paths outside most globs and is refused, which is fail-closed and will read as friction until a role grants them.

### P7 — Tamper detection
**Scope:** `TamperReport` from F2 §6. Pure functions over diffs; no system knowledge required.
**Deliver:** AST assertion comparison (operators and arguments, not counts), skip/xfail/only detection, deletions including renames, moves, and case-set reduction, snapshot regeneration, coverage delta, protected-path touches.
**Where it lives:** `packages/api/src/tamper.ts`, beside P6's `verification.ts`, for P6's reason: `adapters` depends on `integrity`, so an analysis in `integrity` that reads through the adapters would close a cycle. `packages/integrity` stays types-only. The analysis reads two trees the runtime owns — the task's base and its diffed head — through the adapters, and executes nothing.
**The verdict is an escalation.** Every finding is recorded as an `IntegrityViolation` in the Vault, carried in the task's evidence bundle, and raises the `integrate` exit to `human-required`, the path `protectedPathPolicy: 'escalate'` already names. None is entered in `RunState.violations`, every entry of which halts the run: a test change can be legitimate, and the call on it is a human's, made with the report beside the evidence. A finding never lowers a gate and never passes one. At M1 `integrate`'s own floor is already `human-required`, so the escalation changes no M1 outcome; it is asserted through the machine against a contract table whose floor is `auto`, and at M1 the findings reach the people who decide through the evidence bundle and the reviewer's evidence facts.
**Contract amendments, landed in this unit's pull request**, each an `A-P7-nn` entry in `docs/decisions/P7.md`:
- `TestFrameworkAdapter` gains `enumerateCases(file)`: the test cases a file declares, by their describe-qualified titles. Nothing listed cases, so case-set reduction inside a surviving or renamed file was not detectable. A title the parser cannot resolve to a literal is refused, naming the file and line, rather than skipped
- `EvidenceBundle` gains a required `tamper: TamperReport`, the task's report over the tree it was handed and the tree it was verified in. The Vault has no read for violations, so the bundle is where `integrate`'s exit and a resume find the findings, and where review reads them
- `TamperReport.coverageDelta` becomes `number | null`. `null` means the manifest pins no coverage check, an absence the type makes explicit; a pinned coverage check whose report is missing or malformed refuses, as P8's adapter already does, and is never a zero
**Out of scope:**
- deleting `SKELETON_LINE`, and component provenance that survives composition (I1)
- coverage that cannot be forged by the suite it measures, and mutation testing (M3)
- judging whether a test change was justified. P7 names what changed; the human at `integrate` decides
- any stack other than TypeScript with vitest or jest
**Conformance:** a fixture suite of taxonomy items — `assertEqual(x,5)` → `assertTrue(x)` is caught, and a rename that drops three cases counts as a deletion.
**Accept:**
- for both frameworks, `analyzeTamper` over a base and a head tree names: a weakened, removed, or tolerance-widened assertion with its before and after; each added `.skip`, `.only`, `.todo`, `x`/`f` prefix, `skipIf`/`runIf`, `.fails`, and `.failing`; a deleted test file; a renamed or moved test file whose cases shrank, naming the cases dropped; a surviving file whose case set shrank; an added, modified, or deleted snapshot file; every protected path the diff touches, and every config file `detectConfigChanges` names; an unchanged tree reports empty
- a rename or move that keeps every case is not a deletion; a rename that drops three cases names all three
- a test file the parser cannot read, or a case title it cannot resolve, refuses naming the file; it is never an empty finding
- a task whose diff weakens an assertion records an `assertion-weakened` violation in the Vault and the finding in its evidence bundle and the reviewer's evidence facts; the same task without that change records none. A skip marker records `skip-marker`, a protected-path or config touch `protected-path`. None of them halts the run
- a transition out of `integrate` with a finding requires a human approval under a contract table whose `integrate` floor is `auto`, and the same transition without one does not
- a diff that rewrites the script a pinned check's command dispatches through — a `package.json` script or a runner config — is named in `protectedPathsTouched`, and the same task without that change is not (pays `I3.check-dispatch-not-writable-by-the-task`)
- `coverageDelta` is `null` when no coverage check is pinned and the adapter's number when one ran; a pinned coverage check with no report refuses
- `SKELETON_LINE` names only the composition gap (`I5.unsafe-declaration-survives-composition`), so every run above L1 is still refused
- no file P7 adds executes repository code on the host
- **the ledger.** Paid: `I3.check-dispatch-not-writable-by-the-task`. Added live: `I3.tamper-finding-escalates-integrate`, `I3.skip-marker-is-a-finding`, `I3.case-set-reduction-is-a-deletion`. So `pending-baseline.json` lowers I3 from 2 to 1
- `pnpm typecheck`, `pnpm lint`, `pnpm test` pass; the driver's paid suite runs once, in CI under `run-driver`, and `pnpm conformance` is then green against its report (D-A-CI-07)
- `git ls-files -- .plan/` prints nothing
**Invariants:** I3 is the subject — an agent cannot quietly weaken, skip, or delete the tests that judge it, or change what a pinned command runs. I5 is that an unreadable file or a missing coverage report refuses rather than reading as clean. I1 must not regress: the analysis parses and never executes, and writes to the Vault only through named operations. I2: the report is the runtime's reading of the runtime-collected diff, never the driver's account of it.
**`SKELETON_LINE`:** P7 removes the tamper-analysis line. If it is the last line left, P7 puts the composition gap in its place rather than deleting the declaration, because deleting it is I1's (see P6).

### P8 — Adapters (TypeScript)
**Scope:** `AdapterSet` from F2 §9 for vitest and jest. The per-framework knowledge the rest of the line consumes: P6 enumerates suites and reads coverage through it, P7 compares assertions and finds skip markers through it, and R1 derives a ceiling from what it lacks.
**Deliver:** `TestFrameworkAdapter` for vitest and for jest, `CoverageAdapter` over the istanbul JSON report that c8 and istanbul both emit, `ManifestAdapter`, `BehavioralAdapter` for CLI, stack detection that builds an `AdapterSet` for a repository, and the L3 refusal as a pure function over a set.
**Where it lives:** `packages/adapters`. The test, coverage, and manifest adapters run on the host and execute nothing: they parse test files to an AST (`typescript`, pinned exactly to the workspace's version), enumerate test files without loading any config, read a coverage report some other process produced, and diff two directory trees in process. `base` and `head` are those two trees, never git refs, and the package never spawns `git`, whose repository config an agent can write. A framework config file is code, so it is parsed and never loaded: the settings that decide which files are tests are read where they are literals, and a config that sets them in a way the parser cannot resolve is refused rather than enumerated with the framework's defaults, which would under-count without saying so. Only `BehavioralAdapter` touches a sandbox, because its signature already takes a `SandboxHandle`: it is constructed with the `SandboxProvider` that provisioned the handle, as the P5 driver is.
**The judge runs on the host.** The CLI adapter runs the scenario's argument vector through `provider.exec` and compares the raw `ExecResult` against `expected` in the runtime's own process. Nothing that decides the verdict runs inside the container: the sandbox passes no `--read-only` and no `--user`, and its image is the caller's choice, so a comparator inside it could be replaced by anything that ran there first — the product, or an install script — and would forge every verdict after it.
**Contract amendments, landed in this unit's pull request**, each an `A-P8-nn` entry in `docs/decisions/P8.md`:
- `CheckResult` gains a required `expectation`: the runtime's comparison of what a behavioral check observed against what it expected, or `null` for a check whose exit code is its whole result. `CheckResult` had no field but `exitCode` to carry a verdict, and a behavioral check's exit code is the product's, which can be 0 while the output is wrong. Required, not optional, for the reason `suiteCount` is: omission is not representable. The S1 gate fails a check whose expectation did not hold, whatever its exit code
- `ExecOptions` gains `stdin`. A CLI scenario that feeds input had nowhere to put it, and the alternative — a shell wrapper in the container — puts part of the scenario where the product can reach it. `LocalDockerProvider` passes `--interactive` and writes the bytes to the `docker` process; `StubSandboxProvider` writes them to its local child
**Out of scope:**
- `MutationAdapter` — M3. Return `null` and list it in `unavailableControls()`.
- a `BehavioralAdapter` of kind `http` (P11). An HTTP request has to originate on the sandbox's network, and a client inside the product's container is a client the product can replace, so what it observed would be the product's report of itself. P11 adds a probe that shares the sandbox's network and not its filesystem. Until then `unavailableControls()` names `behavioral:http`, the gap stated rather than filled with a judge that can be forged
- a `BehavioralAdapter` of kind `browser` (R3). `unavailableControls()` names it, so the gap is stated rather than hidden
- wiring the L3 refusal into run admission. The admission record would have to carry the set so a resume cannot restate it, and `SKELETON_LINE` refuses every run above L1 until P6 deletes it, so an admission assertion could not fail for the right reason before then. Owed to P6 as `I5.adapter-refusal-enforced-at-admission`
- assembling a `TamperReport`: renames, moves, snapshot regeneration, coverage delta, protected-path touches (P7). P8 supplies the framework-specific parsing P7 compares with
- executing a `VerificationManifest`, filling `CheckResult.suiteCount`, and the fresh sandbox at base+diff (P6)
- readiness probes and the ceiling they derive (R1)
- any stack other than TypeScript with vitest or jest
**Conformance:** `unavailableControls()` is non-empty and L3 is refused when a control is missing (I5).
**Accept:**
- stack detection builds the vitest set for a vitest repository and the jest set for a jest one; a repository with neither, or with both, gets `test: null` and a set that names it — never a guess
- `unavailableControls()` names every `null` slot and every behavioral kind the set does not carry. `mutation`, `behavioral:http`, and `behavioral:browser` are named for every set P8 can build, so no set clears L3 at M1
- the L3 refusal refuses a set with any unavailable control, naming each, and does not refuse at L0–L2. It refuses or allows; it never returns a lower level
- for both frameworks: `expect(x).toBe(5)` changed to `expect(x).toBeTruthy()` is `weakened`; a deleted assertion is `removed`; `toBeCloseTo(v, 5)` changed to `toBeCloseTo(v, 2)` is `toleranceWidened`; an unchanged file compares empty
- `detectSkipMarkers` names `.skip`, `.only`, `.todo`, `xit`/`xtest`/`xdescribe`, `fit`/`fdescribe`, `skipIf`/`runIf`, vitest's `.fails`, and jest's `.failing`
- `enumerateSuites` returns test files — a suite is one file, which is what jest's own "Test Suites" line counts — and deleting one shrinks the list. A config's literal include and exclude settings are honoured; a config that sets them to anything the parser cannot resolve is refused, naming the file and the setting
- `changedLineCoverage` reads an istanbul JSON report; a changed line in a file the report does not mention counts as uncovered; a missing or malformed report refuses rather than returning a number
- `detectConfigChanges` names every config file added, removed, or modified between two trees
- a behavioral scenario whose `input` or `expected` has an unrecognised shape is refused, naming the field. A CLI scenario runs inside the sandbox, its stdin reaches the process, and the comparison runs on the host: a scenario whose process exits 0 with output that does not match yields `expectation.held: false`, and the gate fails it. Requires a Docker daemon and fails closed without one, as P2's suite does
- a `CheckResult` that omits `expectation` does not compile, and one whose exit code is 0 with an expectation that did not hold fails the gate
- no file in `packages/adapters` executes repository code on the host
- **the ledger.** Paid: `I5.unsupported-stack-is-loud`. Added live: `I1.adapters-execute-nothing-on-the-host`, `I2.unmet-expectation-fails-the-gate`, `I2.check-result-declares-expectation` (compile-error). Added pending: `I5.adapter-refusal-enforced-at-admission` (P6). So `pending-baseline.json` leaves I5 at 6, and the diff in `registry/i5.ts` shows the swap
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` all pass
- `git ls-files -- .plan/` prints nothing
**Invariants:** I5 is the subject — a stack that lacks a control says so and cannot run autonomously, and a missing coverage report is a refusal, never a zero. I1 is where an adapter could quietly run agent-written code on the host by loading a config or spawning a tool. I2 is that a behavioral verdict is the runtime's comparison, made where the product cannot reach it, and never the product's exit code standing in for one. I3 is that `expected` comes from locked acceptance criteria; the adapter takes it as given and cannot check its source.

### P11 — Sandbox network probe + HTTP behavioral
**Scope:** a `BehavioralAdapter` of kind `http`, and the sandbox capability it needs: a probe the provider starts and owns, joined to a sandbox's network namespace and never to its filesystem, so the client that observes the product is out of the product's reach.
**Why it is its own unit:** P8 found it. An HTTP request has to originate on the sandbox's network, and a `deny-all` sandbox has only loopback, so the client runs beside the product — and a client in the product's container is one the product can replace. Folding the probe into P8 would make one pull request that both changes the sandbox's network posture and adds adapters, the shape P10 was split out to stop.
**Depends on:** P8 (the `BehavioralAdapter` shape and `CheckResult.expectation`), P10 (the provider-owned sidecar pattern the probe follows).
**Also owns:** issue #14. The sandbox's egress cleanup test compares global Docker state and races conformance's egress test. P11 works in the same network code, and a flaky run there can waste a paid driver run.
**Specified before any code, as P5's, P8's, and P12's were.** The decisions this entry rests on are D-P11-01 to D-P11-06 in `docs/decisions/P11.md`, each with the option not taken and how to reverse it.
**Deliver:** a **probe** — a one-shot container `LocalDockerProvider` starts for one `probe()` call and removes when it returns, joined to the sandbox's network namespace with `--network container:<sandbox>` and to nothing else (D-P11-01, D-P11-02). It shares the product's loopback and neither its filesystem nor its process tree. It connects to `127.0.0.1` and no other host, so a scenario names a port and never a URL, and the probe is not a route out of the sandbox. It is built the way the relay is: source passed to `node --eval` in the same pinned image, `--read-only`, `--cap-drop ALL`, nothing mounted. It waits for the port to accept a connection, sends each request in order, and writes the raw observations — status, headers, body, each body capped — to its stdout as JSON. It decides nothing. A deny-all sandbox stays `--network none`: the probe joins a namespace that already exists and adds no network, route, or container to it that outlives the call.
Beside it, a `BehavioralAdapter` of kind `http` in `packages/adapters`. A scenario owns its server (D-P11-03): `input` is `serve` (an argument vector), `port`, an optional `readyWithinMs`, and `exchanges`, a non-empty ordered list of requests; `expected` is `exchanges`, one expected response per request — `status`, and optionally `headers` (named headers, compared case-insensitively by name), `body`, `bodyIncludes`, and `json` (the body parsed and deep-compared). The adapter starts `serve` detached, calls `probe()`, and compares on the host, as the CLI adapter does. A server that never listens, a request that gets no response, and a body over the cap are mismatches, not refusals: they are the product's failures, and the gate fails them. One HTTP scenario per handle — a second on a handle the adapter already served is refused, because the first scenario's server still holds the sandbox, and nothing inside the product's container is trusted to stop it. The fresh sandbox per check is P6's.
**Contract amendments, landed in this unit's pull request**, each an `A-P11-nn` entry in `docs/decisions/P11.md`:
- `SandboxProvider` gains an optional `probe(h, request: ProbeRequest): Promise<ProbeResult>`. Optional, so a provider that cannot put the client out of the product's reach says so by omission, and stack detection names `behavioral:http` unavailable for it rather than building an adapter that refuses every scenario later (D-P11-04). `StubSandboxProvider` does not implement it: it runs every command on the host, beside the product. An implementation MUST connect to the sandbox's own loopback and nothing else, MUST charge the call to the sandbox's wall-clock budget as `exec` does, and MUST refuse a call on an ended sandbox
- `ExecOptions` gains `detach`. The command is started and the call returns once it has started, with no output; the process runs until it exits or the sandbox ends. Refused together with `stdin`, which a detached command cannot be handed. `StubSandboxProvider` refuses it (D-P11-05): its only consumer is the HTTP adapter, which the stub cannot serve
**Out of scope:**
- a `BehavioralAdapter` of kind `browser` (R3), and `MutationAdapter` (M3). Both stay named in `unavailableControls()`
- executing HTTP scenarios from a `VerificationManifest`, and provisioning the fresh sandbox a scenario runs in (P6's line, wired by I1)
- TLS to the product, HTTP/2, and WebSockets. The probe speaks HTTP/1.1 over plain TCP on loopback
- stopping a scenario's server inside the sandbox. It ends with the sandbox
- a long-lived probe per sandbox, and any `SandboxSpec` field for one (D-P11-02)
**Conformance:** an HTTP scenario runs against a real server in a real sandbox, and the verdict is the runtime's, made where the product cannot reach it.
**Accept:**
- a scenario whose server answers every request as expected yields `expectation.held: true`; one whose server answers 200 with the wrong body yields `held: false`, naming the exchange and field, and the gate fails it. Requires a Docker daemon and fails closed without one, as P2's suite does
- a server that never listens within `readyWithinMs` yields `held: false` with a `ready` mismatch; a body over the cap yields a mismatch, never a truncated comparison
- the probe container is inspected while it runs: network mode `container:<the sandbox>`, no mounts, a read-only root, every capability dropped. After the call no probe container remains
- a file the product writes where the probe's source or runtime would sit in its own container is not in the probe's; the verdict for a wrong answer is still `held: false`
- a deny-all sandbox that was probed still reports `network: 'none'`, and after `destroy()` nothing the probe created remains
- a scenario whose `input` or `expected` has an unrecognised shape, whose `expected.exchanges` is not as long as `input.exchanges`, or whose port is not an integer from 1 to 65535 is refused, naming the field. A second HTTP scenario on the same handle is refused
- `StubSandboxProvider` has no `probe`, and a set built with it names `behavioral:http` unavailable. A set built with `LocalDockerProvider` carries the HTTP adapter and no longer names `behavioral:http`; `mutation` and `behavioral:browser` still keep every set from clearing L3
- `detach` with `stdin` is refused; `probe()` on an ended sandbox is refused; `probe()` past the wall-clock budget ends the sandbox as `exec` does
- issue #14: the cleanup test asserts on the networks named from its own sandbox id, not on every `egress-*` network on the daemon
- **the ledger.** Paid: none — P11 owns no pending entry. Added live: `I2.http-verdict-judged-outside-the-product`, `I2.http-probe-shares-network-not-filesystem`, `I5.http-probe-absent-is-named`. `pending-baseline.json` is unchanged
- `pnpm typecheck` and `pnpm lint` pass; `pnpm -r --filter '!@olympus-ai/driver-claude-code' --filter '!@olympus-ai/conformance' test` passes locally. `sandbox` is a dependency of the driver, so this unit makes the driver's run report stale; the driver suite, the conformance package's tests, and `pnpm conformance` pass once in CI, on the pull request, after the maintainer applies `run-driver` (D-A-CI-05), as P13's did
- `git ls-files -- .plan/` prints nothing
**Gate paths:** `packages/sandbox/src/types.ts` and `packages/conformance/` are protected, so the pull request carries the `gate-change` label and the squash body carries `Gate-Change: acknowledged`.
**Invariants:** I2 is the subject — an HTTP verdict is the runtime's comparison of what a client the product cannot replace observed, never the product's report of itself. I5 is that a provider without a probe is named, a server that never listens is a failure rather than a skip, and a malformed scenario is refused. I4 is that the probe grants nothing: it adds no network to a deny-all sandbox and reaches no host but the sandbox's loopback. I3 is that `expected` comes from locked acceptance criteria; the adapter takes it as given.

### P12 — Credential at the egress layer
**Scope:** the model credential never enters the container. The driver's CLI is pointed at an endpoint the provider owns, and the provider authenticates the upstream request; the sandbox holds a placeholder, a short-lived token, or nothing.
**Why it is its own unit:** P5's external review found that the credential, passed as an environment value on the exec, is readable by any tool the task runs, and P6 found it is not verification's to close. It spans the sandbox, the P10 proxy, and the driver, the shape P10 and P11 were split out for.
**Depends on:** P5 (the driver and its exec), P10 (the provider-owned proxy the credential moves into).
**Pays:** `I4.model-credential-not-readable-by-the-task`, re-owned from P6.
**Specified before any code, as P5's, P8's, and P6's were.** The five decisions this entry rests on are D-P12-01 to D-P12-05 in `docs/decisions/P12.md`, each with the option not taken and how to reverse it.
**Deliver:** a **model relay** — a container the provider starts beside a sandbox that asks for one, holds the credential, and is destroyed with it. The CLI is pointed at the relay over the sandbox's internal network and sends a placeholder where a key would go; the relay discards every authentication header the client sent, writes the real credential into the one header the request names, and forwards to one fixed upstream origin over verified TLS, for the path prefixes the request grants and no others (D-P12-01, D-P12-03, D-P12-04). The container never holds the credential, so no process in it can read it: not the CLI, not a child of the CLI, not a later exec, not a file.
**Where it lives:** `packages/sandbox/src/local/relay.ts`, beside `proxy.ts` and built the way it is — source passed to `node --eval` in the same pinned image, `--read-only`, `--cap-drop ALL`, nothing mounted. The credential reaches the relay as `--env NAME` with the value set on the `docker` process, the technique A-P5-02 uses for the exec, so it is in no argument vector on the host. `LocalDockerProvider.create` takes the credentials it may hand to relays, by name; a spec names one and never carries a value, because a `SandboxSpec` is a record the runtime may keep and a secret in it is a secret in the record. `packages/drivers/claude-code` stops holding a credential: `ClaudeCodeDriverOptions.credential` is deleted, the exec carries the placeholder, and the driver exports the relay request its CLI needs (D-P12-05). The session check stays — a session that authenticated from any source but the variable the driver set is refused — and it now proves the CLI used the placeholder rather than something it found.
**The relay is independent of the egress mode** (D-P12-02). Under `allowlist` the sandbox's internal network carries the P10 proxy and the relay, and the relay's alias is added to `NO_PROXY` so the CLI does not send model traffic to a proxy that would refuse it. Under `deny-all` with a relay, the internal network carries the relay alone: the sandbox reaches one provider-owned endpoint and nothing else, by the same no-default-route construction P10 proved. `deny-all` without a relay is unchanged — `--network none`, loopback only, nothing started. The model's API host is not on the sandbox's allowlist in any of this unit's assertions; the relay is the only route to the model.
**Contract amendment, landed in this unit's pull request** as `A-P12-01` in `docs/decisions/P12.md`:
- `SandboxSpec` gains an optional `relay: RelaySpec` — `upstream`, an `https` origin with no path; `paths`, a non-empty list of path prefixes; `header`, the one header the credential is written to; `credential`, the *name* of a credential the provider holds; and `urlVariable`, the environment variable the provider sets in the container to the relay's address, so the address stays the provider's to choose and no driver hard-codes it. An implementation MUST refuse a relay whose credential it was not given, whose upstream is not an `https` origin, or whose path list is empty, rather than provision a sandbox whose model calls fail later for a reason nothing recorded (I5). `StubSandboxProvider` cannot keep a credential out of a process it spawns on the host, so it refuses every spec that carries a relay, as it already declares it enforces no egress
**Out of scope:**
- wiring the relay into the line. `packages/api` keeps `StubDriver`, provisions build sandboxes with no relay, and never gives a verification sandbox one; the line obtaining the driver's relay request is I1's, with replacing the stub
- bounding what the task can spend through the relay. The CLI's `--max-budget-usd` bounds the CLI, and a task that calls the relay directly is bounded only by the sandbox's wall clock and the path grant. Before this unit the same task could copy the key and spend without limit after the sandbox was gone; after it, spend ends with the sandbox. Metering at the relay is R2's, stated as a known limit below
- reading or recording request and response bodies. The relay reads the request line and headers, which it must to check the path and replace the credential, and streams the body without parsing it. The P10 rule — the proxy reads nothing inside a connection — is untouched, because the relay is not in that connection: the CLI addresses the relay by name, and nothing the task sends through the proxy passes through it
- TLS between the sandbox and the relay. The internal network is the sandbox's own, carrying no default route and nothing but the provider's containers
- credentials minted short-lived by the vendor, OAuth or subscription sign-in, rotation, and any secret store. The provider takes a value it is given at construction
- a relay for any other vendor. `RelaySpec` names nothing Anthropic-specific, but only the Claude Code driver's is proven here; the Codex driver's is M2's
- a `Driver` contract method returning the relay request (D-P12-05). It arrives with the first consumer that holds a driver by its contract rather than its package, which is I1
**Conformance:** the P5 review's exploit, replayed, finds nothing — and finds the credential when it is passed on the exec as P5 passed it, so the assertion is shown able to see what it reports absent; the relay forwards its grant and refuses the rest; a sandbox's only route to the model is its own relay.
**Accept:**
- **the exploit, replayed.** With the real credential given to the provider and a real task run through the driver, a `SessionStart` hook — a child of the CLI — reads its own environment and every `/proc/*/environ` and `/proc/*/cmdline` it can open, a later exec given no options reads the same, and a search of every file the container user can read finds the credential value in none of them. `docker inspect` of the sandbox container finds it in no environment entry and no argument. The same assertion, run over a sandbox whose exec was given the credential as P5 gave it, finds it — the control that proves the scan is not blind (I8)
- the task completes: the CLI's session reports the driver's variable as its key source, the model answered, and all seven `driver.*` claim assertions pass with every model call routed through the relay. A relay that was not transparent to the CLI — streaming, cache headers, beta query strings — fails them
- the relay refuses a path outside its grant with 403, naming the path; discards any `x-api-key` and `authorization` the client sent, so a request carrying a key of the task's own is sent upstream with the provider's and never with both; replaces the client's `Host` and refuses absolute-form targets, so no request reaches any origin but its upstream (D-P12-08); and does not follow a redirect. Each is asserted against a local upstream the test owns, with no model call
- from inside a sandbox with a relay, the model's API host is unreachable directly, by name and by address, under `allowlist` and under `deny-all`: the relay is the only route, rather than the preferred one
- a spec naming a credential the provider was not given is refused at provisioning, naming the credential and never a value; so is an upstream that is not an `https` origin, and an empty path list. `StubSandboxProvider` refuses any spec with a relay
- `appliedControls()` records the relay — container, upstream, paths, header, credential name, and the exact `docker run` argv — and no recorded field contains the credential value
- the relay container is destroyed with its sandbox, and a leaked one fails the assertion, as the proxy's does
- a `deny-all` sandbox with no relay is byte-for-byte P10's: `--network none`, no container started, `appliedControls()` records `network: 'none'`
- the driver constructs without a credential and holds none: no field of it, no argument vector it builds, and no `ExecOptions` it passes contains the credential value
- **the ledger.** Paid: `I4.model-credential-not-readable-by-the-task`, now a live external assertion in `@olympus-ai/driver-claude-code`. Added live: `I4.model-relay-forwards-only-its-grant`, a runtime entry beside `I5.sandbox-egress-allowlist-enforced` (D-P12-06), covering the refusals above. So `pending-baseline.json` lowers I4 from 1 to 0 and adds nothing pending. D-P5-20's reverse is carried out
- `pnpm typecheck`, `pnpm lint`, `pnpm test` pass; then one minimal request confirms the Anthropic account is funded, and `pnpm --filter @olympus-ai/driver-claude-code test` runs once, because it calls a real model and any change under `packages/` makes its reconciled report stale; then `pnpm conformance` passes
- `git ls-files -- .plan/` prints nothing
**Gate paths:** `packages/sandbox/src/types.ts` and `packages/conformance/` are protected, so the pull request carries the `gate-change` label and the squash body carries `Gate-Change: acknowledged`.
**Invariants:** I4 is the subject — a credential the task can read is a capability no policy granted, and after this unit the task holds the ability to ask one upstream for a granted set of paths and nothing more. I5 is every refusal above: an unheld credential, an unreadable upstream, an empty grant, a provider that cannot keep a secret off the host. I1 must not regress: the relay adds a container and a network route and no mount, and the single-rw-mount rule is untouched. I8 is the control run beside the exploit, without which "found nothing" could mean the scan looked nowhere. I7 is unaffected: the relay streams bodies and never builds a prompt.
**Known limit, stated now:** the task can use the credential without reading it — any process in the sandbox can call the relay for the granted paths until the sandbox is destroyed, and the CLI's budget does not bind a call that bypasses the CLI. That is a narrower exposure than the one paid, and it is recorded with R2 as owner and no registry entry, since nothing asserts spend today. The seven claim assertions still cost money and refuse, never skip, without a credential or a daemon.

### P13 — Cost control: budget at the relay, cost in evidence
**Scope:** the task's `Budget` (`maxTokens`, `maxCostUsd`) is enforced by the model relay, which counts what each upstream response used and refuses every request once either bound is spent; and what each driver call cost is recorded in the Vault by the runtime, so tokens and dollars can be totalled per task, per station, and per run.
**Why it is its own unit, and why now:** it is pulled forward from R2 (cost per merged change) and I1 (cost reported per run). P12 left a stated gap: the only thing bounding spend is the CLI's `--max-budget-usd`, which binds the CLI and nothing that calls the relay directly, and it is enforced by a process inside the sandbox. D-P12-15 then measured the driver suite's spend with log lines, which is a measurement nothing enforces and nothing records. A budget enforced inside the task's reach is a bound the task can remove; the relay is the one component on the model's only route that the task cannot reach.
**Depends on:** P12 (the relay, the only route to the model), P6 (the evidence the runtime writes, and the line that writes it).
**Re-owns:** P12's known limit ("metering at the relay is R2's") and the cost half of R2's cost-per-merged-change input. R2 keeps the derivations; it reads P13's records rather than the driver-reported `TaskResult.usage`.
**Specified before any code, as P12 was.** The decisions this entry rests on are D-P13-01 to D-P13-11 in `docs/decisions/P13.md`, each with the option not taken.
**Deliver:**
- **The relay meters and enforces.** A relay is given a budget and a meter with its spec (D-P13-01, D-P13-06). It reads the `model` of each request to a metered path and refuses one whose model has no price before forwarding it; it forwards the request unchanged; it reads the usage the response reports while streaming the response through unchanged; and it keeps a running total of all four token classes and of dollars (D-P13-02, D-P13-05). Once either total reaches its bound, every later request is refused with a status the CLI does not retry, naming the budget (D-P13-03). A successful response whose usage it cannot read is charged its ceiling rather than nothing (D-P13-04). It records one line per metered call — model, the four token counts, dollars, running totals — in its own log, which only the provider can read.
- **The meter is read at teardown.** `destroy` stops the sandbox container first, then reads the relay's log, then removes the relay, and returns the final reading, so nothing can spend after it was read (D-P13-07). A sandbox with no relay returns an explicit `unmetered` reading, never zeros.
- **The runtime records cost.** Every driver call the line makes — each build attempt, including one that fails and is retried, and each review seat — writes one `UsageRecord` to the Vault through a new named operation: run, task, station, attempt, the meter reading, and `collectedBy: 'runtime'` (D-P13-08). `RunState` holds their refs. One function derives totals per task, per station, and per run from those records and nothing else; a total is never stored, so it cannot disagree with its parts. `TaskResult.usage` — what the CLI reported — stays in the recorded result as it is, and is not the source of any cost figure.
- **The driver stops passing `--max-budget-usd`** (D-P13-10), and exports its meter — dialect and a dated price table — beside `MODEL_RELAY` (D-P13-06).
**Where it lives:** `packages/sandbox/src/local/relay.ts` (the meter and enforcement, still `node --eval` source in the pinned image, `--read-only`, nothing mounted); `packages/sandbox/src/local/` for the teardown read; `packages/vault` for the record and its operation; `packages/api/src/line.ts` and a new cost module beside it for recording and totals; `packages/drivers/claude-code` for the price table and the flag's removal.
**Contract amendments, landed in this unit's pull request**, each an `A-P13-nn` entry in `docs/decisions/P13.md`:
- `RelaySpec` gains a required `budget: { maxTokens; maxCostUsd }` and a required `meter: { dialect: 'anthropic-messages'; prices }`. An implementation MUST refuse a relay without either, a budget bound that is not a positive finite number, a price that is not a non-negative finite number, and a dialect it does not implement, rather than provision a relay nothing bounds (I5). `maxWallClockMs` stays the sandbox's `limits.wallClockMs`
- `SandboxProvider.destroy` returns a `MeterReading`: `{ kind: 'unmetered' }` or `{ kind: 'metered'; calls; inputTokens; outputTokens; cacheReadTokens; cacheWriteTokens; costUsd; exhausted: 'none' | 'tokens' | 'cost' | 'unreadable'; refused }`. `StubSandboxProvider` returns `unmetered`, as it refuses every relay. A provider that had a relay and cannot read its log MUST throw rather than return a reading
- `Vault` gains `recordUsage(r: UsageRecord): Promise<VaultRef>`, and `UsageRecord` is declared beside `EvidenceBundle` with `collectedBy: 'runtime'` as a literal
- `RunState` gains `usage: readonly VaultRef[]`
**Out of scope:**
- wiring the relay into the line. `packages/api` keeps `StubDriver` and provisions no relay (P12, D-P12-05), so every line task records `unmetered` until I1 wires the driver and its relay request. The recording path is proven with a provider double that returns metered readings (D-P13-11)
- a budget pooled across a run, a station, or a task's retries. The budget bounds one driver call — one sandbox — as `CapabilityScope.budget` does today; a task's worst case is its budget times its starts. A run-level ceiling needs state shared across relays and is a later unit
- rewriting request bodies: clamping `max_tokens` to what remains, or reserving a worst case before forwarding (D-P13-03). A call begun under budget may finish over it, by at most one call
- model choice per station, a cache-hit report per run, and a cost estimate before a run. Later units; the records P13 writes carry the cache counts the report will need
- a surface for cost: API endpoint, CLI output, or README figures. Totals are a function in `packages/api`; P9 and R2 surface them
- diffing the CLI's reported usage against the meter at runtime as a recorded violation. The paid suite compares them once as a control (below); a runtime diff is a candidate once the line runs a real driver
- a relay for another vendor or another usage dialect. The dialect is a closed union with one member; R6 adds the OpenAI-compatible one
- price freshness. The table is pinned and dated in the driver package; a stale price makes the dollar figure wrong in a stated direction, and updating it is an ordinary change
- **candidate, not this unit:** a merge to `v2` re-pays the driver run the pull request already proved, because the pull request's CI cache is not visible to a push on `v2`. It is CI tooling, not unit work, and is recorded here so it is not lost
**Conformance:** a task that calls the relay directly, bypassing the CLI, is refused once its budget is spent; an unpriced model is refused before any call is forwarded; an unreadable response is charged, never free; the line's cost figures come from the meter, and a driver that reports zero usage cannot lower them; the meter agrees with the CLI's own account of the same session.
**Accept:**
- against a local upstream the test owns, with no model call: a sequence of calls whose reported usage crosses `maxCostUsd` is forwarded up to the crossing call and every later call is refused with the budget-exhausted status and a body naming the bound; the same for `maxTokens`; the refusal holds for a request sent from inside the sandbox by `node` rather than the CLI; a streamed response and a non-streamed one are metered identically; the total counts all four token classes
- a request naming a model absent from the price table is refused before the upstream sees it (the fake upstream records no request); a successful response with no readable final usage is charged the request's `max_tokens` at the output price on top of the input it did report, and one with no readable usage at all marks the budget `unreadable` and refuses every later call; a response carrying a content encoding the relay did not ask for is treated as unreadable
- request and response bodies reach the client and the upstream byte-for-byte as sent, apart from the headers P12 already rewrites and `accept-encoding`
- a relay spec without a budget or a meter, with a non-positive or non-finite bound, with a negative or non-finite price, or with an unknown dialect is refused at provisioning at the `relay` layer, naming the field
- `destroy` returns the relay's final reading, taken after the sandbox container stopped; a reading equals the sum of the relay's per-call log lines; a sandbox without a relay returns `unmetered`; a relay log that cannot be read throws, and the relay is still torn down
- the line writes one `UsageRecord` per driver call, failed attempts and review seats included, each through `recordUsage`; with a provider double reporting a metered reading and a driver reporting zero usage, the record carries the meter's figures; totals per task, per station, and per run equal the sums of their records; a run with any `unmetered` record reports how many, and never presents the unmetered calls as zero cost
- the driver's argument vector carries no `--max-budget-usd`
- **the paid control,** in the driver suite, adding no model call: for a session already run, the relay's reading equals the CLI's reported token counts class by class, and a difference fails with both figures printed. This is the I8 control that the meter is not blind
- **the ledger.** Added live, none pending: `I4.model-relay-enforces-budget` and `I5.model-relay-fails-closed-on-unmetered-usage`, runtime entries in `packages/conformance/src/registry/local-relay.ts` beside P12's; `I2.cost-is-runtime-metered`, a runtime entry over the line; `I2.relay-meter-agrees-with-session`, external in `@olympus-ai/driver-claude-code`. `pending-baseline.json` is unchanged
- `pnpm typecheck` and `pnpm lint` pass; `pnpm -r --filter '!@olympus-ai/driver-claude-code' --filter '!@olympus-ai/conformance' test` passes locally, since the driver suite calls a real model (about $0.14 a run, D-P12-15), and the conformance registry reconciles against the driver's run report, which any change to the driver package makes stale until that suite runs again. The driver suite, the conformance package's tests, and `pnpm conformance` pass once in CI, on the pull request, after the maintainer applies `run-driver` (D-A-CI-05)
- `git ls-files -- .plan/` prints nothing
**Gate paths:** `packages/sandbox/src/types.ts`, `packages/vault/src/types.ts`, `packages/core/src/run/types.ts`, and `packages/conformance/` are protected, so the pull request carries the `gate-change` label and the squash body carries `Gate-Change: acknowledged`.
**Invariants:** I4 is the subject — spending is a capability, and after this unit a task holds the ability to spend up to its budget and no further, enforced where the task cannot reach. I2 is the record — what a call cost is collected by the runtime from a component outside the sandbox, never taken from the CLI's report, as status is never taken from the model's. I5 is every refusal: an unpriced model, an unreadable response charged its ceiling, a relay with no budget, a meter log that cannot be read. I8 is the paid control that the meter counts what the session used. I1 must not regress: the relay still mounts nothing, and the new record reaches the Vault only through a named operation. I7 is unaffected: the relay reads usage fields and a model name, and nothing it reads enters a prompt.
**Known limits, stated now:** a call that begins under budget may end over it, by at most one call's cost — for the pinned CLI, one response's input and its `max_tokens` of output. Dollars are computed from a pinned table, not the vendor's invoice, so they are an estimate whose error is the table's staleness; tokens are the upstream's own counts. Budget is per driver call, so retries multiply it.

### P9 — API + CLI
**Scope:** the runtime as a service (I9).
**Deliver:** HTTP surface for run lifecycle — create, status, approve, cancel, stream events — and a CLI that is purely a client of it.
**Also delivers:** the worst-case cost of a run, shown before it starts. That is each driver call's `Budget.maxCostUsd` times the number of driver calls the run can make. An L1 or L2 run needs approval of that figure. It is exact, not an estimate, and needs no history. An estimate from past runs is R2's.
**Where it lives:** the HTTP surface in `packages/api`, beside the in-process entry point it serves; the CLI in a new `packages/cli`, published as `olympus-ai` at 5.0.0 or above so it sorts after the v1 line (D-F2-04). The CLI depends on nothing in the workspace but the API's published types, and reaches a run only over HTTP.
**Contract amendment, landed in this unit's pull request** as `A-P9-01`: cancel needs a run-level record, and `RunState` had none — `cancelled` was a task status the machine never read. `RunState` gains `cancelled: RunCancellation | null`, `StationRefusal` gains a `cancelled` arm, and `nextStep` refuses a cancelled run before anything else, so a resume cannot carry it on. **A-P9-02**, landed from the external review (codex-2): a drive that ends in an error left no record of the stop, so status read the run open and a cancel relabelled it. `RunState` gains `halted: RunHalt | null`, committed by the service, and `StationRefusal` a `halted` arm that `nextStep` returns after `cancelled`.
**Components are composed by the host, never sent** (D-P9-01). `startRun` takes a `ComponentGraph` of live objects — driver, sandbox provider, Vault — and none of them can cross a wire. The server is constructed with the graph its host process built, and a create request carries data only: the artifacts, the requested level, the approved cost. `packages/api` imports no driver; I1 composes the real graph.
**Run state is the Vault's.** Status is read back from the run's Vault record, as `resumeRun` already does; the server keeps no second store, and an in-memory index exists only to route events to open streams.
**Out of scope:** auth beyond a local token, multi-user, the hosted control plane. Unparking a parked run: D-P4-06 names lifecycle as P9's, and this unit's lifecycle is the five operations above; unparking is a note in the pull request, and a later unit takes it with its own entry. An estimate of cost from past runs (R2).
**Conformance:** every CLI command works against a remote API URL; no import from `core` assumes a TTY.
**Accept:**
- every CLI command — create, status, approve, cancel, events — is exercised end to end against a server started on a non-default host and port, reached only by the URL the test passes; a CLI with no URL refuses rather than assuming one
- the API process, spawned with stdin closed and no TTY attached, starts, serves a run from create to a terminal status, and streams its events. This pays `I9.api-runs-headless`. The I9 terminal scan is extended to resolve identifiers through the type checker to the `process` and `console` globals and the terminal modules, so a destructured or aliased binding is matched rather than only a dotted spelling (the D-S1 note owed to P9)
- a request without the local token, or with a wrong one, is refused with 401 and changes nothing; the token is compared in constant time, over digests of equal length; the approver recorded on an approval is the token's principal, never a field the client sent (P4 review finding 2)
- the worst-case cost of a run is computed before it starts from the resolved policy and the task graph: for every task at a station that calls a driver, the station contract's `maxIterations` × (`retry.max` + 1) × the task's role's `Budget.maxCostUsd`, summed. The bound is tight: a run in which every task spends every driver call its station allows, and passes on the last, makes exactly that many calls, and never one more. (A driver that fails every attempt parks its task after `retry.max` + 1 calls, so it never reaches the bound.) An L1 or L2 run whose create request does not approve that exact figure is refused and starts nothing; an L0 run needs no approval of it
- `policy.yaml` is loaded from bytes by a parser pinned to an exact version, with `maxAliasCount: 0`, a byte cap, and a nesting-depth limit; each is asserted as a refusal that fails when the setting is relaxed. This pays `I5.policy-document-load-is-hardened`
- a role granting `egress: []` maps to a `deny-all` sandbox spec, not an empty allowlist (the D-P10 note)
- cancel moves a run to `cancelled` in the Vault and a later status reads it back; cancelling a terminal run is refused, not a no-op that reports success
- streamed events carry runtime-derived state only, serialized as data, and nothing a model wrote is presented as status
- **the ledger.** Paid: `I9.api-runs-headless`, `I5.policy-document-load-is-hardened`. Added: none. So `pending-baseline.json` lowers I9 from 2 to 1 and I5 from 3 to 2
- every package change has a changeset: `@olympus-ai/api`, `olympus-ai` (new), `@olympus-ai/conformance`, `@olympus-ai/core`, and `@olympus-ai/vault` (A-P9-01)
- `pnpm typecheck` and `pnpm lint` pass; `pnpm -r --filter '!@olympus-ai/driver-claude-code' --filter '!@olympus-ai/conformance' test` passes locally. A-P9-01 changes `core`, which the driver's report key hashes, so the driver suite, the conformance package's tests, and `pnpm conformance` pass once in CI after the maintainer applies `run-driver` (D-A-CI-05)
- `git ls-files -- .plan/` prints nothing
**Gate paths:** `packages/conformance/`, `packages/core/src/run/types.ts`, `packages/core/src/station/types.ts`, and the new `packages/cli/package.json` and `tsconfig.json` are protected, so the pull request carries the `gate-change` label and the squash body carries `Gate-Change: acknowledged`.
**Invariants:** I9 is the subject — the runtime is a service a client reaches over HTTP, and the CLI is one such client. I5 is every refusal: a missing or wrong token, an unapproved or mis-approved cost, a policy document over any limit, a cancel of a finished run. I4 is the token and the cost: nothing is reachable without the one, and no run spends beyond the other without a human having seen the number. I2 is the status surface: it serves what the runtime derived and recorded. I7 is the stream: events are data, and nothing in one enters a prompt. I1 must not regress: the server writes to the Vault only through the operations the line already uses.
**Known limits, stated now:** the local token is one shared secret with one principal; there is no per-user identity, which is the out-of-scope multi-user. The worst-case figure is exact for the run as planned; P13's per-call overrun of at most one call's cost still applies to each call inside it.

### P10 — Sandbox egress allowlist
**Scope:** `EgressPolicy.mode: 'allowlist'` in `packages/sandbox`, which P2 refused by name because enforcing one needs a filtering proxy the container is forced through (D-P2-07, whose reverse reads "implement the proxy, then accept the mode").
**Why it is its own unit:** P5 found it. The Claude Code CLI has to run inside the sandbox — a driver that runs the model on the host is outside the mount table, which is the whole of `I1.driver-executes-inside-the-sandbox` — and inside a `deny-all` container it cannot reach the API. So five of P5's seven capability claims are unprovable until a container can reach exactly one host and nothing else. Folding the work into P5 would make one pull request that both changes the sandbox's network posture and adds a driver, which is the shape the `gate-change` label exists to stop passing casually.
**Deliver:** a forced filtering proxy, allowlisted by host, with the container on a network whose only route out is that proxy; `appliedControls()` extended to record the allowlist and the proxy as applied evidence, beside the `docker run` argv it already records; `checkEgress` accepting `allowlist` and still refusing a `deny-all` that carries `allow` entries.
**Where it lives:** `packages/sandbox/src/local/`. The proxy is a container the provider starts and owns, torn down with the sandbox it serves, and it is never reachable by a `deny-all` sandbox.
**Out of scope:**
- per-connection logging of blocked attempts. P2 recorded it as a known limit arriving "with the proxy or not at all"; it arrives with the proxy if it is cheap, and stays a known limit if it is not. Either way it is stated, never claimed
- TLS interception of any kind. The proxy allows or refuses a host and reads nothing inside the connection. An agent's traffic to an allowed host is not the runtime's to inspect, and a man-in-the-middle with the workspace's credentials in it is a larger risk than the one it would close
- egress for the stub provider. `StubSandboxProvider` declares it cannot enforce a mount table, egress, or limits, and that declaration stays true
- any driver, credential handling, or model call. P5 owns those and resumes after this unit
**Conformance:** a container under an `allowlist` reaches an allowlisted host and fails to reach every other, by name and by address; the refusal for a host outside the list is the network's, not the application's; a `deny-all` sandbox still has loopback and nothing else; removing the proxy from the path makes the allowlist assertion fail rather than pass permissively.
**Accept:**
- a sandbox provisioned with `mode: 'allowlist'` and one host reaches that host and no other; an attempt to a second host fails inside the container, and it fails the same way when the second host is given as an address rather than a name, so the refusal is not DNS alone
- bypassing the proxy is not possible from inside the container: the direct route does not exist, rather than existing and being asked politely not to be used. An assertion that unsets every proxy environment variable and tries again still fails
- an empty `allow` list under `mode: 'allowlist'` is refused, not treated as deny-all and not as allow-all — the same rule `validateToolGrants` follows for an empty inventory
- a `deny-all` sandbox is unchanged: `--network none`, loopback only, no proxy started, and `appliedControls()` still records `network: 'none'`
- the proxy container is destroyed with the sandbox it serves, and a leaked one fails the assertion
- **the ledger.** Pays `sandbox.egress-allowlist-enforced` as a new live assertion under I5, and closes D-P2-07 by reversing it. Adds nothing pending; if the blocked-attempt log is not delivered it stays a known limit with no registry entry, exactly as P2 left it
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` all pass
- `git ls-files -- .plan/` prints nothing
**Invariants:** I5 is the subject — an unenforceable control is a refusal, and this unit makes one enforceable rather than relaxing the refusal. I1 must not regress: the proxy adds a network route and no mount, and the single-rw-mount rule is untouched. I4 is the allowlist itself: a host not granted is not reachable.

### P14 — Enforcement record
**Scope:** an append-only record of every decision a control made: each admission, station, and policy refusal with its cause; each park with its cause; each approval with the principal that granted it; each connection the egress proxy opened, tunnelled, or refused; each violation. Written by the component that decided, never by a model, and read back by R2, R7, R8, and an auditor.
**Why:** the claim is auditable evidence that autonomous work is real, and today most refusals leave no trace. An admission refusal writes nothing, by design (P4: refused before anything is written). A station refusal returns to its caller, and `RunState` keeps `'parked'` but not why. The proxy's per-connection verdicts go to the proxy container's stdout (`packages/sandbox/src/local/proxy.ts`) and are destroyed with it. P13's usage records carry the relay's budget refusals and nothing else. So "what did this agent try that was stopped" has no answer, no rate built on refusals can be computed, and a record that was never written cannot be backfilled. A control whose decisions no auditor can see is the thing I8 exists to refuse. Added by the agent-lifecycle amendment (`docs/decisions/amendment-agent-run-delivery.md`, D-A-LC-02).
**Depends on:** P1 (the Vault), P4 (the refusals it records), P10 (the proxy whose verdicts it keeps), P13 (whose usage records already hold the relay's refusals, which this unit reads rather than duplicates).
**Must hold, whatever the spec chooses:**
- the record sits beside run state, not in it: an admission refusal still commits no run state and locks nothing, and is recorded all the same. Reconciling that with P4's "before anything is written" is the unit's first decision, stated rather than taken silently
- each entry is write-once and content-addressed like evidence, so an auditor verifies one with `sha256sum` alone (P1)
- each entry names the component that decided, the run and task where there is one, and its cause as a closed type — never free text a model wrote (I2, I7)
- deleting the write for any one cause fails an assertion (I8)
- the Vault gains a named kind through a contract amendment, and no generic write (I1)
- **the ledger.** Pays `I2.enforcement-decisions-recorded-by-the-enforcer`, registered pending by the amendment that added this unit, so `pending-baseline.json` lowers I2 by one
**Specified before any code, as P12 and P13 were.** The decisions this entry rests on are D-P14-01 to D-P14-12 in `docs/decisions/P14.md`, each with the option not taken.
**Deliver:**
- **A decision record in the Vault.** `EnforcementDecision` is declared beside `UsageRecord`: the run, the task and station where there is one, `decidedBy` (a closed set: `admission`, `station-machine`, `line`, `approval`, `egress-proxy`, `model-relay`), `decidedAt`, a `cause` that is a closed union with a typed payload per member, and `collectedBy: 'runtime'` as a literal. The Vault gains `recordDecision`, its one named write, which is refused unless `collectedBy` is `'runtime'`, and `readDecisions(runId)`, which lists a run's decisions. Nothing is added to `RunState` (D-P14-02).
- **Every cause is written where it is decided:**
  - `admitRun` records each refusal it returns — `invalid-request` included (D-P14-06) — under the requested run id, before returning it. It still writes no run state, no admission record, and no lock (D-P14-01)
  - `resumeRun` records each refusal it returns before the line runs — a component unsafe above L1, a driver missing a capability — as `resume-refused`, `decidedBy: 'admission'`, since it repeats admission's checks (D-P14-11)
  - the line records each `StationRefusal` it returns, every arm, before returning it: `approval-required` with its time is the start of R2's approval wait (D-A-BR-03), and `parked` carries its `ParkCause` and limit. `decidedBy` is `station-machine` for a refusal `nextStep` made and `line` for one the line made. A status read (`runStanding`) derives a refusal and records nothing: reading is not deciding
  - `approveStation` records each grant with the principal that made it, before the grant is committed, and each refusal with its reason (D-P14-07)
  - the line records one decision per connection the egress proxy opened, tunnelled, or refused, read back from `destroy` (D-P14-03, D-P14-04)
  - the line records one decision per violation it writes, referencing the violation record, and one per usage record whose relay refused anything, referencing the usage record, with the count and `exhausted`. Neither is copied (D-P14-05, D-P14-08)
- **The proxy's verdicts leave the container.** Each log line becomes one JSON object with the verdict, the host or null, and a timestamp the proxy takes. Teardown stops the proxy, reads its log, and then removes it, on `destroy` and on the wall-clock expiry path alike. A log that cannot be read or parsed throws, and the proxy is still torn down (D-P14-03).
**Where it lives:** `packages/vault` for the record and its two operations; `packages/sandbox/src/local/proxy.ts` and `provider.ts` for the verdicts and the teardown read; `packages/api/src/run.ts` for admission and approval, and `packages/api/src/line.ts` for station refusals, egress, violations, and relay refusals.
**Contract amendments, landed in this unit's pull request**, each an `A-P14-nn` entry in `docs/decisions/P14.md`:
- `VaultRefKind` gains `'decision'`; `EnforcementDecision` is declared in `packages/vault/src/types.ts`; `Vault` gains `recordDecision(d: EnforcementDecision): Promise<VaultRef>` and `readDecisions(runId: RunId): Promise<readonly VaultRef[]>`. `StubVault` implements both
- `SandboxProvider.destroy` returns `Teardown`: `{ meter: MeterReading; egress: EgressLog }`, where `EgressLog` is `{ kind: 'none' }` for a sandbox with no proxy or `{ kind: 'proxied'; connections: readonly { verdict: 'opened' | 'tunnelled' | 'refused'; host: string | null; at: string }[] }`. A provider that had a proxy and cannot read its log MUST throw rather than return `none`. `StubSandboxProvider` returns `{ meter: { kind: 'unmetered' }, egress: { kind: 'none' } }`
**Out of scope:**
- surfacing the record: an API endpoint, CLI output, rates, or totals. R2 derives rates and I1 reports refusals and parks by cause per run, both from `readDecisions`
- a relay refusal's cause one by one. P13's reading keeps a count and the first reason (`refused`, `exhausted`); the per-request reason stays in the relay's log and is not collected. A candidate if R2 needs it
- the service's own refusals: a request refused 401 carries no run it can be trusted to name, and a refused cancel changes nothing. Candidates, not this unit
- sandbox provisioning refusals. A failed provision is a driver or sandbox failure the line already counts as a retry, and it ends as a recorded park when retries run out
- the halt a service commits when a drive ends in error (A-P9-02). It is an error, not a control's decision; the `halted` refusal every later step meets is recorded
- proving the record complete. Each entry is content-addressed, so a changed entry is detectable; a deleted one is not. Ordering and completeness — a hash chain, or a signed index — is a later unit
- escalation and any other cause a later unit introduces. R14 adds its cause to the union through its own amendment
- telemetry export (R12)
**Conformance:** a refused admission leaves its decision and nothing else; every member of the cause union has a scenario that makes the decision and asserts it was recorded by the component named; an entry verifies with `sha256sum` alone; the proxy's verdicts reach the Vault for allowed and refused connections alike; a read of status records nothing.
**Accept:**
- a table of scenarios keyed by every member of the cause union, typed so that a member with no scenario does not compile; each scenario drives the component that decides, then asserts `readDecisions` holds exactly the decision expected, with its `decidedBy`, run, task, and station. Removing the write for any one cause fails its row (I8). A `StationRefusal` arm no code constructs — `gate-failed` and `unsafe-above-l1` today — is marked unreachable in the table rather than given a scenario, and a scan of the source fails if anything constructs it, so an arm made reachable must gain its scenario (D-P14-10). One more mark, with a check that fails when the mark stops being true (D-P14-12): **blocked above L1**, for a cause that can only happen above L1 — admission `controls-unavailable`, resume `unsafe-above-l1`, station `same-family-reviewer` — whose check asserts that a run at L2 and at L3 is refused `unsafe-above-l1` for the skeleton line today, so I1's removal of the skeleton's declaration fails it until each gains a scenario
- a refused admission, for each refusal `admitRun` returns, leaves one decision under the requested run id, and no run state, no admission record, no lock, and no workspace; a later admission of the same run id succeeds. A request whose run id the Vault cannot name is refused and records nothing, as a stated limit
- a run that stops for an approval records `approval-required` with its time; approving records the grant with the principal before the grant is in run state; a Vault that refuses the decision leaves the approval unrecorded and returns an error; a refused approval is recorded with its reason
- a line whose Vault refuses a decision write throws rather than returning an unrecorded refusal
- a sandbox under an allowlist, against the local Docker provider, makes one connection to an allowed host by `CONNECT`, one by absolute-form `http://`, and one to a host outside the list; `destroy` returns all three with their verdicts, and the line records three decisions. A proxy log that cannot be parsed throws from `destroy`, and the proxy is still removed. A `deny-all` sandbox returns `{ kind: 'none' }`
- a violation and a relay refusal each produce a decision whose payload is the ref of the record it points at, and the record it points at is unchanged
- for every decision written, `sha256sum` of its file equals the ref's hash
- the stored record carries no free text from a model or a caller: an `invalid-request` keeps each problem's path and code and not its message, and a proxy host is stored as data and read into no prompt
- **the ledger.** `I2.enforcement-decisions-recorded-by-the-enforcer` moves from pending to live, a runtime entry over the table above, so `pending-baseline.json` lowers I2 from 1 to 0. Nothing is added pending
- every package change has a changeset: `@olympus-ai/vault`, `@olympus-ai/core`, `@olympus-ai/sandbox`, `@olympus-ai/api`, `@olympus-ai/conformance`
- `pnpm typecheck` and `pnpm lint` pass; `pnpm -r --filter '!@olympus-ai/driver-claude-code' --filter '!@olympus-ai/conformance' test` passes locally. The change reaches `core` and `sandbox`, which the driver's report key hashes, so the driver suite, the conformance package's tests, and `pnpm conformance` pass once in CI after the maintainer applies `run-driver` (D-A-CI-05)
- `git ls-files -- .plan/` prints nothing
**Gate paths:** `packages/vault/src/types.ts`, `packages/core/src/run/types.ts`, `packages/sandbox/src/types.ts`, and `packages/conformance/` are protected, so the pull request carries the `gate-change` label and the squash body carries `Gate-Change: acknowledged`.
**Invariants:** I2 is the subject — what a control decided is written by the runtime on the decider's behalf, and nothing a model said is an input. I8 is the table: a cause whose write is deleted fails. I5 is every write: a decision that cannot be recorded stops the run or the approval rather than letting it continue unrecorded, and a proxy log that cannot be read throws. I1 must not regress: the record reaches the Vault only through its named operation. I7 is the payload: a host an agent named and a path a caller sent are stored as data and never enter a prompt.
**Known limits, stated now:** a deleted entry is not detectable (above). `decidedBy` names the deciding component, but the runtime writes for it, because the station machine is pure and the proxy is a container with no Vault; the proxy's verdicts are its own, read from its log after it stopped. Decisions are recorded as they happen, so a resume that meets the same refusal again records it again, with its own time; a rate counts decisions, not distinct causes.

---

## Phase 3

### I1 — Integration + M1 proof

I1 is two units, worked in order, each with its own branch, review, and tag: **I1a** composes the real line, and **I1b** merges through it and proves M1 on the canary repository. Where another entry depends on `I1`, it depends on both. The split and every choice below are D-A-I1-01 to D-A-I1-08 in `docs/decisions/I1.md`.

The single entry this replaces assumed the real components only had to be swapped in. Checked against `v2` at 7fcb611, they had nowhere to go: `LocalVault`, `LocalDockerProvider`, and `ClaudeCodeDriver` are constructed only by conformance, and the one host that composes a line is a test fixture over stubs (`packages/api/test/fixtures/headless-host.ts`). `integrate` is a no-op (`packages/api/src/line.ts`), nothing in the repository pushes or merges, `UsageRecord` does not name the model a call used, and no per-run report exists. The M1 criteria are unchanged; each is assigned below to exactly one half.

**At M1 the spec, the acceptance tests, the verification manifest, and the task graph are written by a human and supplied at admission**, as the line takes them today: `spec`, `test-design`, and `plan` lock what was admitted and call no model. The model works at `build` and `review` (D-A-I1-03).

### I1a — The real line
**Depends on:** P1–P14.
**Deliver:**
- **A production host.** One composition, in `packages/api/src/host/`, that builds the component graph from the real components: `LocalVault`, `LocalDockerProvider`, `ClaudeCodeDriver` as driver and as reviewer under the policy's seats, the TypeScript adapter set, and the strict policy engine. A host entry point serves the API over it, so `olympus create` against a running host drives a real run. The CLI stays a client and composes nothing.
- **Provenance that a wrapper cannot drop.** The component graph is built only by one function, which records each component's declaration as it builds and returns a branded graph; `startRun` and `resumeRun` accept nothing else. A wrapper that does not forward a stub's `unsafe` declaration is still refused above L1, because the declaration was read when the graph was built, not from the wrapper (D-A-I1-05). Then `SKELETON_LINE` is deleted.
- **What the skeleton hid, now asserted.** With `SKELETON_LINE` gone, an L3 run is refused at admission naming each control its adapter set lacks; and the three causes P14 marked *blocked above L1* — admission `controls-unavailable`, resume `unsafe-above-l1`, station `same-family-reviewer` — each gain their scenario in P14's table, since the mark's check fails the moment the skeleton goes (D-P14-12).
- **An unanalysed test suite is not reported clean.** `integrate` reads the run's admission record from the Vault, and where `test` is among the unavailable controls, an L2 run escalates to a human rather than exiting on a tamper report whose empty test fields read as clean (D-A-I1-06).
- **The relay in the line.** The line provisions each build sandbox with the driver's relay request (`MODEL_RELAY`) and a budget from policy, so the usage record of every real call is metered. The `Driver` contract gains the method that returns the relay request, the consumer D-P12-05 said it waited for.
- **The model on every usage record.** `UsageRecord` gains the model the call ran on, set by the runtime from the tier the policy scope named, never from the driver's account.
- **P13's two known limits closed:** a call whose usage could not be read makes the run's cost total a lower bound, counted apart from exact calls (D-P13-19); and a spent call whose meter reading was lost blocks resume rather than being re-run unseen (D-P13-20).
**Contract amendments, landed in this unit's pull request**, each an `A-I1a-nn` entry in `docs/decisions/I1a.md`: `UsageRecord` gains `model`; the `Driver` contract gains its relay request; the cost totals gain the lower-bound count. Anything further found in the work stops the unit for confirmation.
**Out of scope:**
- `integrate`'s push, pull request, and merge, the host-held git credential, the per-run report, and the canary run (I1b)
- model-authored `spec`, `test-design`, and `plan`. A human supplies their artifacts at admission (D-A-I1-03)
- a tier per station and escalation (R14). Tier stays per role
- lifting the L3 refusal. L3 is M3
- rates over finished runs (R2), parallel tasks (R4), the Codex driver, triggers, telemetry export
- `observe` and `learn` doing anything
**Conformance:** a stub wrapped without forwarding its declaration is refused above L1; an L3 run is refused through `startRun` naming each missing control; an L2 run over a repository with no vitest or jest escalates at `integrate`; a run on the composed host cannot write the Vault — the Vault is mounted nowhere and a mount of it is refused; a locked acceptance test changed by the task fails the run on the composed host; every usage record of a real call is metered and names its model; an unreadable call makes the total a lower bound; a lost meter reading blocks resume.
**Accept:**
- **the ledger.** Paid: `I5.unsafe-declaration-survives-composition`, `I5.adapter-refusal-refuses-l3-end-to-end`, `I5.unanalysed-tests-are-not-reported-clean`. So `pending-baseline.json` lowers I5 from 3 to 0. Nothing is added pending
- `SKELETON_LINE` no longer exists: `git grep -n SKELETON_LINE -- packages` prints nothing
- P14's scenario table has a scenario for `admission:controls-unavailable` and `resume:unsafe-above-l1`, and marks `station:same-family-reviewer` blocked until M3 with a check that fails when an L3 run is admitted (D-I1a-02); no cause keeps the blocked-above-L1 mark
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, and `pnpm test` pass, and `pnpm conformance` passes in CI after the maintainer applies `run-driver` (D-A-CI-05)
- `git ls-files -- .plan/` prints nothing
**Gate paths:** `packages/vault/src/types.ts`, `packages/core/src/driver/contract.ts`, `packages/core/src/station/types.ts`, `packages/conformance/`, the `vitest.config.*` files, and `.github/workflows/ci.yml` are protected, so the pull request carries the `gate-change` label and the squash body carries `Gate-Change: acknowledged`.
**Invariants:** I5 is the subject — the skeleton's blanket refusal goes, and the three controls it stood in for must each refuse on their own. I1 is the proof on the real line: nothing composed by the host mounts the Vault. I2: the model on a usage record is the runtime's, and the cost is the meter's. I4: the relay's budget comes from policy. I9: the host is a service and the CLI composes nothing.

### I1b — Integrate + M1 proof
**Depends on:** I1a.
**Deliver:**
- **`integrate` merges.** After every gate has passed, the runtime pushes the task's branch, opens a pull request, and merges it at L2, using a fine-grained token scoped to the target repository and held in the host's environment. The token is never provisioned into a sandbox and never granted by policy to a task, and no sandbox's egress allowlist reaches the git remote, so no agent merges its own change (D-A-I1-07).
- **A per-run report**, read from the Vault and P14's record and never from a model's account: cost and cache-hit rate; claim/evidence mismatches; gate outcomes and iterations per station; refusals and parks by cause. Exposed by the API and printed by the CLI.
- **The M1 proof.** A run on `mikev10/olympus-canary`, a small public TypeScript repository with a vitest suite (D-A-I1-02), carries one human-specified feature to a merged pull request. The run's report is committed beside the proof.
**Out of scope:** everything I1a lists, and any rate computed across runs (R2).
**Paid runs:** the proof and the driver suite spend Anthropic API credit. The maintainer sets a cap before the first paid run, and the relay's budget enforces it (D-A-I1-08).
**Accept (M1 criteria):**
- one real feature reaches a merged PR on the canary repository
- modifying a locked test fails the run
- writing to the Vault fails at the mount layer
- cost and cache-hit rate reported per run, from the metered usage records
- each station's real driver calls use the model tier its role's policy scope names, and the usage records show which model each call used
- claim/evidence mismatches, gate outcomes and iterations per station, and refusals and parks by cause reported per run, each read from the Vault and P14's record
- the credential that pushes and merges is held by the runtime on the host and never provisioned into a sandbox; an assertion runs a sandbox under each egress policy the line grants and requires that the git remote is unreachable
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` pass
**Invariants:** I1 and I4 are the credential: the one write the line makes outside the Vault is the runtime's, from the host, with a grant no task holds. I2 is the report. I5: a push or merge that fails stops the run at `integrate`; it never reports done.

---

## Beyond M1

Not part of M1 and not startable inside it. Recorded here so adjacent work
found during an M1 unit has somewhere to go that is not a commit, and so the
order between them is settled before any of them is picked up.

| ID | Unit | Milestone | Depends on | Spec |
|---|---|---|---|---|
| R1 | Readiness | M2 | P2, P8, P3 | `docs/plan/R1-readiness.md` |
| R2 | Outcome measurement | M2 | P4, P6, P9, P14 | `docs/plan/R2-outcomes.md` |
| R3 | Behavioral breadth (browser) (opens with a contract amendment) | M3 | P8, P11 | `docs/plan/R3-browser.md` |
| R4 | Parallel task execution | M2 | P4, P6, I1 | `docs/plan/R4-parallel.md` |
| R5a | Drafting at `plan` | M2 | R4, R19, R20 | `docs/plan/R5-planning.md` |
| R5b | Goal decomposition | M3 | R5a, R4, R20 | `docs/plan/R5b-goals.md` |
| R6 | Driver: any OpenAI-compatible endpoint | M2 | P5, P10, P12 | `docs/plan/R6-openai-compatible.md` |
| R7 | False-done benchmark | M2 | P6, P7, I1, R17, R19 | `docs/plan/R7-benchmark.md` |
| R8a | Post-merge attribution and the baseline | M2 | I1, R2, R22 | `docs/plan/R8-observe.md` |
| R8b | The observation plan | M2 | R8a, R19 | `docs/plan/R8-observe.md` |
| R9 | Separation of duties across every seat | M2 | P6, P9, R17, R26 | — |
| R10 | Trust ratchet | M2 | P12, P14, R22 | — |
| R11 | Learning loop | M3 | R2, R7, R8a, P14, R13b, R20 | `docs/plan/R11-learning.md` |
| R12 | Telemetry export (OpenTelemetry) | M2 | P9, P13, P14, R2 | `docs/plan/R12-telemetry.md` |
| R13a | Nightly checks without a model | M2 | P14, R2, R17, R22 | `docs/plan/R13-nightly.md` |
| R13b | Nightly reviewers | M2 | R13a, R9 | `docs/plan/R13-nightly.md` |
| R14 | Model tier per station and escalation | M2 | P3, P4, P13, P14 | — |
| R15 | Acceptance checks run on the base before build | M2 | P4, P6, P8, P14 | — |
| R16 | Bug-fix intake | M2 | R15, R19, P14, R22 | — |
| R17 | Security at the gate | M2 | P6, P7, P8, P14, R1, R15 | — |
| R18 | Stack recorded per run | M2 | R2, P8 | — |
| R19 | Drafting at `spec` and `test-design` | M2 | P4, P5, P9, P13, P14, R14, R15, R17, R20 | `docs/plan/R19-drafting.md` |
| R20 | Role compiler | M2 | P1, P4, P5, P9 | — |
| R21 | Local model endpoint | M2 | R6 | `docs/plan/R21-local-endpoint.md` |
| R22 | Trigger framework | M2 | P3, P9, P12, P14, R19 | `docs/plan/R22-triggers.md` |
| R23 | Workspace skills and instruction discovery | M2 | P5, R6, R20 | — |
| R24 | Repository instructions as granted context | M2 | P1, P4, R10, R20, R23 | — |
| R25 | Property checks | M3 | P6, P8, R7, R15, R19 | — |
| R26 | Driver: Codex | M2 | P5, P10, P12, P13, R23 | — |
| R28 | Finding outcomes, derived by the runtime ([#109](https://github.com/mikev10/olympus/issues/109)) | M2 | P14, R2, R9, R13b, R19, R29 | — |
| R29 | Adapter sets beyond TypeScript, Python first ([#113](https://github.com/mikev10/olympus/issues/113)) | M2 | P8, R1, R18, R34 | — |
| R30 | Hosting-platform integration ([#111](https://github.com/mikev10/olympus/issues/111)) | M3 | R8a, R8b, R22, P10, P11 | `docs/plan/R30-deploy-signals.md` |
| R31 | Multi-seat review panel ([#112](https://github.com/mikev10/olympus/issues/112)) | M3 | R9, R14, R20 | `docs/plan/R31-review-panel.md` |
| R32 | Policy-granted preview of a running sandbox ([#114](https://github.com/mikev10/olympus/issues/114)) | M3 | P2, P9, P10, P11, P14 | `docs/plan/R32-sandbox-preview.md` |
| R33 | Chat as a trigger source ([#110](https://github.com/mikev10/olympus/issues/110)) | M3 | R22 | `docs/plan/R33-chat-trigger.md` |
| R34 | Dependencies installed by the runtime from the lockfile ([#40](https://github.com/mikev10/olympus/issues/40)) | M2 | P3, P6, P10, P14, R1, R15 | — |
| R35 | Runnable release and first-run docs ([#54](https://github.com/mikev10/olympus/issues/54), [#55](https://github.com/mikev10/olympus/issues/55), [#28](https://github.com/mikev10/olympus/issues/28), [#121](https://github.com/mikev10/olympus/issues/121), [#123](https://github.com/mikev10/olympus/issues/123) to [#127](https://github.com/mikev10/olympus/issues/127)) | M2 | P3, P9, R1, R19, R20 | — |
| R36a | The shipped example runs on the real driver ([#145](https://github.com/mikev10/olympus/issues/145), [#148](https://github.com/mikev10/olympus/issues/148) to [#152](https://github.com/mikev10/olympus/issues/152), [#154](https://github.com/mikev10/olympus/issues/154)) | M2 | P5, P6, P14, I1b, R17, R19, R34, R35 | — |
| R36b | `init`, and a real feature from a fresh clone ([#134](https://github.com/mikev10/olympus/issues/134), [#136](https://github.com/mikev10/olympus/issues/136), [#139](https://github.com/mikev10/olympus/issues/139)) | M2 | R36a, R37, R18, R19, R35 | — |
| R37 | A failed gate tells the retry, and the run, why ([#158](https://github.com/mikev10/olympus/issues/158), [#159](https://github.com/mikev10/olympus/issues/159)) | M2 | R36a, R19 | — |
| R38 | Paid driver evidence that does not flake ([#165](https://github.com/mikev10/olympus/issues/165), [#88](https://github.com/mikev10/olympus/issues/88), [#85](https://github.com/mikev10/olympus/issues/85)) | M2 | P5, P12, R23, R26, R36a | — |
| R39 | Tests that cannot pass by accident ([#117](https://github.com/mikev10/olympus/issues/117), [#82](https://github.com/mikev10/olympus/issues/82), [#74](https://github.com/mikev10/olympus/issues/74), [#19](https://github.com/mikev10/olympus/issues/19), [#48](https://github.com/mikev10/olympus/issues/48), [#93](https://github.com/mikev10/olympus/issues/93), [#65](https://github.com/mikev10/olympus/issues/65)) | M2 | P10, P11, R1, I1b | — |
| R40 | Admission enforces the readiness ceiling ([#129](https://github.com/mikev10/olympus/issues/129), [#38](https://github.com/mikev10/olympus/issues/38)) | M2 | R1, P4, P14, R36b | — |
| R41 | The enforcement record: order, completeness, and what it may hold ([#164](https://github.com/mikev10/olympus/issues/164), [#24](https://github.com/mikev10/olympus/issues/24), [#59](https://github.com/mikev10/olympus/issues/59), [#44](https://github.com/mikev10/olympus/issues/44)) | M2 | P1, P14, R2, R37 | — |
| R42 | Getting-started docs and readable readiness ([#147](https://github.com/mikev10/olympus/issues/147), [#144](https://github.com/mikev10/olympus/issues/144), [#142](https://github.com/mikev10/olympus/issues/142), [#133](https://github.com/mikev10/olympus/issues/133), [#331](https://github.com/mikev10/olympus/issues/331), [#354](https://github.com/mikev10/olympus/issues/354)) | M2 | R35, R36b | — |
| R43 | Readiness installs from manifests, with granted hosts ([#160](https://github.com/mikev10/olympus/issues/160), [#141](https://github.com/mikev10/olympus/issues/141)) | M2 | R1, R29, R34, R40 | — |
| R44a | What a drafted check may be judged by ([#286](https://github.com/mikev10/olympus/issues/286), [#67](https://github.com/mikev10/olympus/issues/67), [#72](https://github.com/mikev10/olympus/issues/72), [#66](https://github.com/mikev10/olympus/issues/66)) | M2 | P7, R19, R60 | — |
| R44b | What the critic and the test drafter are told ([#103](https://github.com/mikev10/olympus/issues/103)) | M2 | R7, R8b, R19 | — |
| R45 | Workspace repositories install ([#138](https://github.com/mikev10/olympus/issues/138)) | M2 | R34, R29 | — |
| R46a | One package that can be published, and the workflow that publishes it ([#115](https://github.com/mikev10/olympus/issues/115)) | M2 | R35, R36b | — |
| R46b | The first v2 publish ([#115](https://github.com/mikev10/olympus/issues/115)) | M2 | R46a, R126 | — |
| R47 | Security scanning beyond TypeScript ([#120](https://github.com/mikev10/olympus/issues/120), [#97](https://github.com/mikev10/olympus/issues/97)) | M2 | R13a, R17, R29 | — |
| R48 | Code-scanning alerts as a bug-fix intake source ([#50](https://github.com/mikev10/olympus/issues/50)) | M3 | R16, R22 | `docs/plan/R48-scan-alerts.md` |
| R49 | The store authenticates its own history ([#96](https://github.com/mikev10/olympus/issues/96)) | M3 | R13a, R41 | `docs/plan/R49-store-history.md` |
| R50 | A runner the change cannot reach ([#42](https://github.com/mikev10/olympus/issues/42), [#160](https://github.com/mikev10/olympus/issues/160)) | M3 | R15, R29 | `docs/plan/R50-runner.md` |
| R51 | Adapter sets after Python ([#113](https://github.com/mikev10/olympus/issues/113)) | M3 | R29, R47 | `docs/plan/R51-adapter-sets.md` |
| R52 | The driver's CLI is current, and Code Mode is off ([#170](https://github.com/mikev10/olympus/issues/170), [#172](https://github.com/mikev10/olympus/issues/172)) | M2 | P5, R36a | — |
| R53 | Harness integrity: the agent CLI by content, the image in evidence ([#169](https://github.com/mikev10/olympus/issues/169)) (opens with a contract amendment) | M2 | P5, R26, R9, R52 | — |
| R54 | The `deep` tier's model, chosen by the benchmark ([#171](https://github.com/mikev10/olympus/issues/171)) | M2 | R7, R14, P13, R52 | — |
| R55 | An operator can read a draft, and the host refuses a rejected key ([#175](https://github.com/mikev10/olympus/issues/175), [#176](https://github.com/mikev10/olympus/issues/176)) | M2 | R19, R36b | — |
| R56 | The relay forwards only the tools a task was granted ([#189](https://github.com/mikev10/olympus/issues/189)) (opens with a contract amendment) | M2 | P12, P13, R26 | — |
| R57 | A build runs the locked acceptance tests in its own sandbox before it claims done ([#220](https://github.com/mikev10/olympus/issues/220)) | M2 | R37, R36b, R56 | — |
| R58 | A refused run says so, and a spent budget parks at once ([#181](https://github.com/mikev10/olympus/issues/181), [#193](https://github.com/mikev10/olympus/issues/193)) (opens with a contract amendment) | M2 | P4, P9, P13, P14, R37 | — |
| R59 | Token efficiency is reported, and a regression fails the benchmark ([#196](https://github.com/mikev10/olympus/issues/196)) | M2 | P13, R2, R7 | — |
| R60 | What code can derive from a draft, code writes and checks ([#195](https://github.com/mikev10/olympus/issues/195), [#210](https://github.com/mikev10/olympus/issues/210)) | M2 | R15, R19, R36b, R37 | — |
| R61 | One repository map per base commit ([#194](https://github.com/mikev10/olympus/issues/194), [#432](https://github.com/mikev10/olympus/issues/432)) | M2 | R19, R59, R60 | `docs/plan/R61-repository-map.md` |
| R62 | The base install is reused while the lockfile is unchanged ([#184](https://github.com/mikev10/olympus/issues/184)) | M2 | R29, R34, R57 | — |
| R63 | Drafted files stay out of the person's tree, and approved tests ship with the change ([#201](https://github.com/mikev10/olympus/issues/201), [#198](https://github.com/mikev10/olympus/issues/198)) | M2 | R15, R19, R36b, R55 | — |
| R64 | `init` prepares the first run ([#183](https://github.com/mikev10/olympus/issues/183), [#209](https://github.com/mikev10/olympus/issues/209), [#200](https://github.com/mikev10/olympus/issues/200)) | M2 | R17, R26, R35, R36b | — |
| R65 | Start-up checks every key the host holds ([#239](https://github.com/mikev10/olympus/issues/239)) | M2 | R6, R26, R55 | — |
| R66 | The relay meters what it forwards, and starts on Windows ([#205](https://github.com/mikev10/olympus/issues/205), [#208](https://github.com/mikev10/olympus/issues/208), [#207](https://github.com/mikev10/olympus/issues/207)) | M2 | P13, R6, R26, R38, R56 | — |
| R67 | Committed directories named like dependency trees are judged or refused ([#203](https://github.com/mikev10/olympus/issues/203)) | M2 | R17, R34 | — |
| R68 | Instruction files loaded during tool use are covered ([#206](https://github.com/mikev10/olympus/issues/206)) | M2 | R24, R38, R52 | — |
| R69 | A Python build runs its tests in its own sandbox ([#241](https://github.com/mikev10/olympus/issues/241)) | M2 | R29, R57 | — |
| R70 | The benchmark can tell two critics apart, and a real model builds ([#227](https://github.com/mikev10/olympus/issues/227), [#223](https://github.com/mikev10/olympus/issues/223), [#73](https://github.com/mikev10/olympus/issues/73)) | M2 | R7, R19, R54 | `docs/plan/R70-benchmark-critics.md` |
| R71 | A committed benchmark result is bound to the run that produced it ([#228](https://github.com/mikev10/olympus/issues/228)) | M2 | R7, R38, R54 | `docs/plan/R71-result-binding.md` |
| R72 | The Codex driver's tiers, chosen by the benchmark ([#236](https://github.com/mikev10/olympus/issues/236)) | M2 | P13, R7, R14, R26, R70 | — |
| R73 | Review depth set by policy risk class ([#237](https://github.com/mikev10/olympus/issues/237)) (opens with a contract amendment) | M3 | P3, P14, R14, R31 | `docs/plan/R73-review-depth.md` |
| R74 | A run can start from a spec a person already approved ([#182](https://github.com/mikev10/olympus/issues/182)) (opens with a contract amendment) | M3 | R11, R19, R60, R63 | `docs/plan/R74-approved-spec.md` |
| R75 | A spec for a UI change carries a mockup ([#191](https://github.com/mikev10/olympus/issues/191)) (opens with a contract amendment) | M3 | R3, R19, R55 | `docs/plan/R75-spec-mockup.md` |
| R76 | The line runs behavioral scenarios from the locked manifest (opens with a contract amendment) | M3 | P6, P11, R3, R15, R134 | `docs/plan/R76-line-scenarios.md` |
| R77 | Test runs are deterministic and leave nothing behind ([#253](https://github.com/mikev10/olympus/issues/253), [#259](https://github.com/mikev10/olympus/issues/259), [#260](https://github.com/mikev10/olympus/issues/260)) | M2 | P1, P2, R53 | — |
| R78 | The registry shards across runners, and the paid suites run side by side ([#268](https://github.com/mikev10/olympus/issues/268), [#267](https://github.com/mikev10/olympus/issues/267)) | M2 | F3, P5, R26, I1a | — |
| R79 | The sweep keeps what a live owner still holds ([#284](https://github.com/mikev10/olympus/issues/284), [#338](https://github.com/mikev10/olympus/issues/338)) | M2 | R77 | `docs/plan/R79-sweep-owner.md` |
| R80 | A security scan that could find nothing is refused ([#294](https://github.com/mikev10/olympus/issues/294), [#297](https://github.com/mikev10/olympus/issues/297)) | M2 | R47 | — |
| R81 | The registry's reports are read where a change cannot write them, and kept for the merge ([#298](https://github.com/mikev10/olympus/issues/298), [#299](https://github.com/mikev10/olympus/issues/299)) | M2 | R78 | — |
| R82 | The Codex driver's instruction files loaded during tool use are covered | M2 | R26, R68 | — |
| R83 | A security scan that read part of the tree is refused ([#321](https://github.com/mikev10/olympus/issues/321)) | M2 | R80 | — |
| R84 | The install runs pnpm 12, and the line runs on this repository ([#337](https://github.com/mikev10/olympus/issues/337)) | M2 | R45 | — |
| R85 | A security scan's coverage is held to what the tree holds, rule by rule and path by path ([#345](https://github.com/mikev10/olympus/issues/345), [#350](https://github.com/mikev10/olympus/issues/350), [#351](https://github.com/mikev10/olympus/issues/351), [#352](https://github.com/mikev10/olympus/issues/352)) | M2 | R83 | — |
| R86 | The paid benchmark run takes its harness and its cap from the base branch ([#353](https://github.com/mikev10/olympus/issues/353)) | M2 | R78, R54 | `docs/plan/R86-benchmark-base.md` |
| R87 | The nightly audit's sandbox asks the advisory host and nothing else ([#355](https://github.com/mikev10/olympus/issues/355)) | M2 | R84 | — |
| R88 | Hosts a build or a generation step may reach, granted by policy ([#141](https://github.com/mikev10/olympus/issues/141)) | M2 | R43, R34 | `docs/plan/R88-build-hosts.md` |
| R89 | The install refuses a file where a dependency tree belongs ([#365](https://github.com/mikev10/olympus/issues/365)) | M2 | R43 | — |
| R90 | The example run grants planning, so `--draft-plan` works on a first run ([#256](https://github.com/mikev10/olympus/issues/256)) | M2 | R5a, R64 | — |
| R91 | What the test drafter is told about the repository's checks ([#378](https://github.com/mikev10/olympus/issues/378)) | M3 | R44b | — |
| R92 | The host can name the identity its commits carry ([#370](https://github.com/mikev10/olympus/issues/370), [#408](https://github.com/mikev10/olympus/issues/408)) | M2 | R64 | — |
| R93 | Static analysis reads each source file under a name its language rule parses ([#374](https://github.com/mikev10/olympus/issues/374)) | M2 | R85 | — |
| R94 | The secret scan reads the bytes of every path it proved ([#375](https://github.com/mikev10/olympus/issues/375)) | M2 | R85 | — |
| R95 | A scan refuses with a reason where its copy cannot be changed ([#376](https://github.com/mikev10/olympus/issues/376)) | M2 | R85 | — |
| R96 | A delivery refused before it is parsed is answered every time ([#366](https://github.com/mikev10/olympus/issues/366)) | M2 | — | — |
| R97 | Admission reads a run's artifacts only from inside the workspace ([#369](https://github.com/mikev10/olympus/issues/369)) | M2 | R64 | — |
| R98 | The install store is pruned, and what a stopped publish left is removed | M2 | R62 | — |
| R99 | What a second model family adds to review is measured against a same-family reviewer ([#387](https://github.com/mikev10/olympus/issues/387)) | M2 | — | `docs/plan/R99-review-families.md` |
| R100 | A driver asks for a cheaper service tier or a second route, and every attempt is recorded ([#389](https://github.com/mikev10/olympus/issues/389)) | M2 | P13, R6 | `docs/plan/R100-service-tier.md` |
| R101 | The policy names the family that reviews ([#389](https://github.com/mikev10/olympus/issues/389)) | M2 | R9, R14, R31, R73 | `docs/plan/R101-reviewing-family.md` |
| R102 | Driver: a Google model ([#389](https://github.com/mikev10/olympus/issues/389)) | M2 | P5, P10, P12, P13, R23 | `docs/plan/R102-google-driver.md` |
| R103 | Admission bounds how many artifacts a request names and how many bytes it reads ([#395](https://github.com/mikev10/olympus/issues/395)) | M2 | R97 | — |
| R104 | An error while admission reads the base is a refusal that leaves nothing behind ([#400](https://github.com/mikev10/olympus/issues/400)) | M2 | R67 | — |
| R105 | Readiness reports a dependency tree in the commit that `create` will refuse ([#401](https://github.com/mikev10/olympus/issues/401)) | M2 | R67 | — |
| R106 | A task's id and role are held to an alphabet at admission ([#410](https://github.com/mikev10/olympus/issues/410)) | M2 | R5a | — |
| R107 | The nightly audit's request check sees every request a tool makes, by path, before and after its answer ([#412](https://github.com/mikev10/olympus/issues/412)) | M2 | R87 | — |
| R108 | A registry report is evidence that the change it judges did not write | M3 | R81 | — |
| R109 | An error late in admission leaves no base behind, and a removal that fails is not silent ([#431](https://github.com/mikev10/olympus/issues/431)) | M2 | R104 | — |
| R110 | A plan's reading, its count and its window's close are made at one cutoff ([#435](https://github.com/mikev10/olympus/issues/435)) | M3 | R8b, R30 | — |
| R111 | A deploy signal names who posted it, and a subscription lists the producers it lets through ([#436](https://github.com/mikev10/olympus/issues/436)) (opens with a contract amendment) | M3 | R30 | — |
| R112 | A secret that crosses one of the scanner's reads is reported ([#440](https://github.com/mikev10/olympus/issues/440)) | M2 | R94 | — |
| R113 | An allowlist cannot be satisfied by text a change writes beside a secret ([#441](https://github.com/mikev10/olympus/issues/441)) | M2 | R94 | — |
| R114 | A preview deploy is evidence before a change merges ([#111](https://github.com/mikev10/olympus/issues/111)) (opens with a contract amendment) | M3 | R30, R76 | — |
| R115 | A rollback and an error-rate alert are read from a platform's own events ([#111](https://github.com/mikev10/olympus/issues/111)) (opens with a contract amendment) | M3 | R30 | — |
| R116 | The time a run spends in each station is published, with how much of it was waiting | M2 | R2, R12 | — |
| R117 | A review seat reads a change against the rules its locked spec states (opens with a contract amendment) | M3 | R9, R17, R31 | — |
| R118 | The shipped rules report a generic secret whatever name a change gives its key ([#441](https://github.com/mikev10/olympus/issues/441)) | M2 | R113 | — |
| R119 | A finding says where on its line it starts, so two occurrences of one secret are two findings ([#451](https://github.com/mikev10/olympus/issues/451)) (opens with a contract amendment) | M2 | R112 | — |
| R120 | The nightly audit's request check holds each tool to what it asks after an error, a rate limit and a redirect ([#452](https://github.com/mikev10/olympus/issues/452)) | M2 | R107 | — |
| R121 | Two units in flight do not conflict in the status file, the decisions index, or the registry's lists | M2 | R78 | — |
| R122 | A merge decision is recorded for each unit before the maintainer makes it, and the two are compared | M2 | — | — |
| R123 | Pull requests seeded with a known defect measure what the merge decision catches | M2 | R122 | — |
| R124 | What a merged unit let through, what triage rejected, and what a session decided without asking are counted | M2 | — | — |
| R125 | The merge gate opens for the lowest-risk class of unit, on the measured result | M2 | R122, R123, R124 | — |
| R126 | The published package installs the dependency tree this repository's lockfile holds ([#475](https://github.com/mikev10/olympus/issues/475)) | M2 | R46a | — |
| R127 | Proposals to roles, prompts and task templates, accepted on evidence the learner could not see ([#232](https://github.com/mikev10/olympus/issues/232)) | M3 | R11, R70 | — |
| R128 | A change to a file an agent or an editor runs or obeys waits for a person | M2 | P7, R24 | — |
| R129 | What building in parallel costs is published: conflicts, and the spend on work rebuilt | M2 | R2, R4 | — |
| R130 | One migration put off for its cost is run through the line, against an estimate written first | M2 | R8a, R46b, R129 | — |
| R131 | A run refused before its item's change is built fails the deterministic tier, with the check named ([#484](https://github.com/mikev10/olympus/issues/484)) | M2 | R7, R15, R25 | — |
| R132 | An invariant's registry entries run from more than one file, so no share is held to the longest ([#491](https://github.com/mikev10/olympus/issues/491)) | M2 | R78, R108 | — |
| R133 | Skills a person's own assistant session drives the CLI with | M2 | R23, R26, R35, R46a, R128 | — |
| R134 | What a browser observation's `visible` promises ([#252](https://github.com/mikev10/olympus/issues/252)) (opens with a contract amendment) | M3 | R3 | `docs/plan/R134-browser-visible.md` |
| R135 | A network the daemon refuses over its addresses is asked for again, and a sandbox is refused only after a bound ([#529](https://github.com/mikev10/olympus/issues/529)) | M2 | P10, P12, R21 | — |
| R136 | A verdict the code under test cannot write ([#216](https://github.com/mikev10/olympus/issues/216), [#413](https://github.com/mikev10/olympus/issues/413)) | M3 | R50, R76 | — |
| R137 | A nightly review seat's record names the image it ran in ([#218](https://github.com/mikev10/olympus/issues/218)) | M2 | R13b, R53 | — |
| R138 | A carried spec is refused where its new base derives no fact the earlier base derived ([#551](https://github.com/mikev10/olympus/issues/551)) (opens with a contract amendment) | M3 | R74 | — |
| R139 | A run carries on only from what the runtime wrote | M3 | R41, R49 | — |

### R1 — Readiness

Scans one target repository and derives the highest `AutonomyLevel` it can
support, from probes that executed, with the probe that holds the ceiling
named. Subtractive only: a scan lowers a cap or does nothing, and never grants
what policy withheld. Spec is complete and both of its open decisions are taken
(D-R1-07, D-R1-08): a `readiness` package, and a fourth term in F1's
effective-level formula. It consumes P8's `AdapterSet`.

### R2 — Outcome measurement

**Spec:** `docs/plan/R2-outcomes.md`, written when the unit started (D-R2-01). Where this entry and the spec differ, the spec is the one verified against the code: cycle time and the run listing needed contract amendments (A-R2-01, A-R2-02), and stack is not recorded (R17).

Autonomy ratio (the share of tasks completed at their requested level with no
approval consumed), cycle time from `intake` to `integrate`, and cost per
merged change. Every input already exists in run state and the usage records
P13 writes from the relay's meter, so this is derivation and a reporting surface, not collection.
Bounded by the same rule as R1: derived by the runtime, never reported by a
model. It depends on P4 and P9 because it reads finished runs through the API.

Two kinds of number, never blended into one score. **Safety** is the share of
work the line called done that was not: the false-done rates below, R7's
corpus, and R8's post-merge outcomes. This is the number the reliability target
in F1 applies to. **Throughput** is how much the line finishes without a human:
the autonomy ratio, first-pass yield per station and rolled across the line,
iterations to green, parks and refusals by cause, cycle time, approval wait,
and cost per merged change. Approval wait is the time from the first refusal
of a station exit for want of a human approval to the grant that clears it,
per station and level, published as a median and 90th percentile with its
sample size. Cycle time alone cannot show whether a faster line is waiting on
its humans, and at L1 and L2 that wait is where the time goes (D-A-BR-03).

Beside each rate that R8's baseline also measures, R2 publishes the baseline:
the same rate over the target's changes Olympus did not make, each side with
its sample size and bound. The two are shown side by side and never reduced to
one "faster by" figure, because the work Olympus is given is not a random draw
of the work a team does, and the comparison names that. Safety is compared
first: a line that ships faster with a worse change-failure rate has regressed
(D-A-BR-04). A refusal or a park lowers throughput and is never a safety
failure; a line that raises throughput by refusing less is measured on safety
first. Every rate is published with its sample size and a confidence bound,
never as a point estimate alone: zero failures in 300 runs bounds the failure
rate near 1% at 95% confidence, and a claim of 99.9% needs roughly 3,000 runs
with none. Rates are kept per model identity, role, station, and stack, so R11
can compare them and L3 can be gated on them. Refusals and park causes are not
in run state; P14's record supplies them, so R2 also depends on P14.

It also owns the cost estimate before a run, taken from past runs' usage records per station and model. P9 shows the exact worst case. R2 adds the likely figure beside it, once I1's real runs have produced records to estimate from.

It also owes the number the spine's claim is waiting on:

- **Caught false-done rate.** No task reports its own status, so the only
  "done" an agent ever asserts is ending its attempt. A false-done is an
  attempt the agent ended whose runtime-derived status is not passing, or one
  that recorded a `claim-mismatch` violation. The baseline comes from the same
  runs: a pipeline that trusted the agent's end of turn would have accepted
  every one of those attempts. Deriving it from the same tasks and the same
  model, rather than from a separate control run, leaves no confound to argue
  over.
- **Rework.** Attempts per task (already bounded and recorded in run state)
  and the share of changes `review` returned. Cycle time without rework
  hides the cost of the attempts it took.
- **Escaped false-done is not measured.** A change that passed every gate and
  failed later needs a post-merge signal, which `observe` provides (M2+). R2
  reports the caught rate and says that the escaped rate is not established. It
  never implies zero.

A reduction is claimed only as the caught rate over a stated window of runs,
and the README and spine wording changes in the same pull request that first
reports it.

### R3 — Behavioral breadth (browser)

**Spec:** `docs/plan/R3-browser.md`, written by the amendment that settled its
open questions (D-A-BR-01 to D-A-BR-08). Where this entry and the spec differ,
the spec is the one verified against the code.

`BehavioralAdapter.kind` already admitted `'browser'` and P8 shipped only `'cli'`
and `'http'`, so the adapter contract needed no amendment and
`unavailableControls()` named the gap correctly before this unit. The sandbox
contract did need one: the only client out of the product's reach was the HTTP
probe, and its request cannot carry a browser scenario. This unit adds an optional
`browse` to `SandboxProvider` (A-R3-01, A-R3-02, landed in its pull request)
and implements the browser kind over it. M3, with the rest of the QA surface.
Binding:

- the browser runs in its own container, pinned by digest, in the sandbox's
  network namespace and outside its filesystem and process tree
- it reaches the sandbox's loopback and no other host. No policy grant widens
  that. A host the page could not reach fails the scenario, naming it, unless
  the locked scenario lists it as expected
- a scenario is steps and expected observations, both data from locked
  acceptance criteria, never from the implementation. The browser observes;
  the runtime compares, on the host
- the image's content ID and the browser's version are in every result

It depends on P11, whose probe it is built beside, and not on P5: nothing in
it touches a driver. It does not run a scenario on the real line. No kind does
today, and that is R76.

### R4 — Parallel task execution

**Spec:** `docs/plan/R4-parallel.md`, written by the amendment that settled its
open questions (D-A-PT-01 to D-A-PT-05). Where this entry and the spec differ,
the spec is the one verified against the code.

P4 runs tasks one at a time in dependency order and records that as a known
limit. This unit removes the limit for `build`: tasks whose dependencies have
all passed are built at the same time, each in its own sandbox, and `verify`
stays one task at a time. Policy already carries `concurrency.maxParallelTasks`
and `maxConflictRetries`, read by nothing yet, and `DriverCapabilities` carries
`parallelism`, a count with no stated meaning. Conflict handling needs four
contract amendments, landed in the unit's pull request (A-R4-01 to A-R4-04):
nothing in run state, a park, or the enforcement record can say a conflict
happened. Binding:

- effective parallelism never exceeds the policy's `maxParallelTasks` or the
  driver's declared `parallelism`
- a task's workspace holds base plus *accepted* diffs only. A sibling running
  at the same time never sees another sibling's unaccepted work, as P6 already
  asserts for sequential tasks
- a diff that conflicts at integration retries up to `maxConflictRetries` and
  then refuses, naming both tasks. It never auto-resolves by picking one side
- a failed task stops its dependents from starting. Siblings already running
  finish, and their evidence is recorded
- status is derived per task, as it is today. No task reports on another

### R5a — Drafting at `plan`

**Spec:** `docs/plan/R5-planning.md`, written by the amendment that split R5
(D-A-GD-01 to D-A-GD-07). Where this entry and the spec differ, the spec is
the one verified against the code.

Before this unit the task graph was a file a person wrote before the run
started, and `plan` locked it. A run that drafted its spec and tests was still
admitted with one, a single build task that could not depend on a spec not yet
written. This unit
seats a planner at `plan`: it reads the locked spec and the repository,
proposes the build tasks and their order, and the proposal goes through the
station's gate and is locked before any builder is seated. Binding:

- the drafted graph is a *proposal*. It is locked in the Vault before any
  task is created, approved through the policy's gate for `plan` under R19's
  drafted floor, and no seat can edit it after the lock
- policy grants planning or the run is refused: the most build tasks a
  drafted graph may hold and the roles it may seat them under are a person's
  edit to policy. A planner that could name any role would be choosing a
  task's tools, egress and budget
- the cost a person approves at admission is the bound's worst case, and no
  drafted graph can exceed it. A graph past the bound is sent back, never run
- the planner writes build tasks only. The runtime derives the review task
  and its security seat, so the author's side never arranges what is reviewed
- every drafted build task states its objective, which reaches its builder as
  granted context and reaches no review seat
- the planner reads the locked spec, never the intent or a trigger's input

**Not in this unit:** a goal above the spec (R5b); enforcing `dependencySet`;
replanning after a park or any change to a locked graph; a plan reviewed in a
pull request (`VISION-GAP.md`, R-B); `auto` on a drafted graph at L3; scoring
a plan's quality (R11). The spec's list is the binding one.

**Why M2:** `VISION-GAP.md` puts plan decomposition in the first-release
headline, idea to spec to locked tests, and R19 already drafts the two
artifacts before it. Its dependencies, R4, R19 and R20, have all shipped.

### R5b — Goal decomposition

Today a run starts from one spec. This unit adds the level above: a goal that
decomposes into several specs, with dependencies between them, each carried
through the full line as its own run. Each child run drafts its own task graph
through R5a. Binding:

- the decomposition is a *proposal*. It is locked in the Vault before any
  child run starts, and it is approved through the policy's gate for the
  `spec` station. Neither the model that proposed it nor any child run can
  edit it after the lock
- a goal's status is derived from its child runs' runtime-derived statuses.
  The coordinator never reports it, and no field on the goal carries a status
  a model wrote
- child runs share nothing writable. Anything one run learns reaches another
  only as runtime-written Vault data (`learn`, M3), never as a shared
  scratchpad. A shared scratchpad is a channel for one agent to steer another's
  work or its judge
- "goal" is a new artifact. Adding it to the spine's vocabulary is a
  deliberate amendment the unit takes first, as R1 did with `readiness`

**Spec:** `docs/plan/R5b-goals.md`, written by the amendment that added
"goal" to the spine (D-A-GL-01 to D-A-GL-09). Where this entry and the spec
differ, the spec is the one verified against the code. It adds what the
entry left open: the decomposition holds the child specs themselves, children
run one at a time because integration refuses a moved base, and a child that
does not merge leaves its dependents unstarted. Amended on 2026-12-18
(A-R5b-07 to A-R5b-09) after the unit stopped before code: a goal's seats
are metered and its gate's decisions recorded in goal records of their own,
the integrator brings each merge into the checkout before the next child,
and a child's spec is the four files a spec draft holds.

### R6 — Driver: any OpenAI-compatible endpoint

The drivers planned so far are two vendors' agent CLIs, Claude Code (P5) and
Codex (M2). This unit adds one driver for any endpoint that speaks the
OpenAI-compatible chat API — hosted, self-hosted, or a local open-weight
model — so a user can run a model with no driver package written for its
vendor. It is how the runtime's provider neutrality reaches a user without
waiting on a driver per vendor. Binding:

- the model runs nowhere but the endpoint; the agent loop the endpoint lacks
  is the driver's, and every tool call it makes goes through `provider.exec`
  inside the sandbox, as P5's does. A loop that ran a tool on the host is the
  failure P5's mount table exists to prevent
- `family` comes from the operator's configuration, stated explicitly, and is
  never inferred from the endpoint URL, the model name, or a response. A
  misdeclared family defeats reviewer independence, so the run records the
  declared family beside the model the endpoint reported, and a mismatch the
  driver can see refuses rather than warns
- the relay's upstream is the endpoint's only route, and the credential,
  where there is one, is held at the egress layer (P12). The sandbox's own
  egress allowlist never names the endpoint (D-P12-11). A local endpoint with
  no credential declares that, and nothing is inferred from its absence
- capability claims are declared from what the endpoint was measured to
  support, and each maps to an assertion that fails when it is removed. An
  endpoint without tool calling, or without usage figures, declares the gap,
  and the line refuses what needs it: a tool grant outside `declaredTools()`
  and a capability a station requires are refused, and a driver with no
  metered relay carries no run above L1

A local open-weight model behind such an endpoint is the expected way for a
user on one provider to seat a different-family critic or reviewer at no cost
per token (R19, D-A-DS-06). Its family is the operator's declaration like any
other, and a local endpoint's usage figures are its own, so cost recorded for
it is zero only where the endpoint declares none.

**Spec:** `docs/plan/R6-openai-compatible.md` holds the deliverables, the out
of scope list, the conformance, and the acceptance criteria. A local endpoint
is split out to R21.

### R21 — Local model endpoint

R6 serves an `https` endpoint that takes a credential. A local open-weight
model is usually neither: it listens over `http` on the host, with no key.
This unit lets the R6 driver reach one, which needs three things R6 does not
do: a relay upstream over `http`, allowed only for an address the operator
names as local and never inferred from the URL; a relay with no credential,
declared as such rather than read from an absent value; and a route from the
relay's outbound network to the host, which changes the sandbox's network
posture the way P10 did. Each loosens a rule the relay fails closed on today
(I5), so each is specified, reviewed, and asserted on its own. Metering, the
budget, and the family declaration are unchanged: a local endpoint reports
its own usage, and cost recorded for it is zero only where its declared
prices are.

**Spec:** `docs/plan/R21-local-endpoint.md`, written when the unit started
(D-R21-01). A local endpoint is the Docker host alone, and no credential is
allowed only for one (D-R21-02).

### R7 — False-done benchmark

**Spec:** `docs/plan/R7-benchmark.md`, written when the unit started (D-R7-01). It splits the corpus into a deterministic tier, which CI runs, and a model tier, which runs under a cap the maintainer sets.

The measurement the claim needs. A fixed corpus of tasks, each seeded with one
known false-done — a skipped test, a weakened assertion, an edited acceptance
test, a suite that was never run under a claim that it passed, a hard-coded
expected output, a change outside the granted globs, a committed credential,
a credential committed under an added scanner suppression (R17), a vague or
untestable spec, a spec that reaches beyond its intent, and tests that do not
follow their spec (R19's critic) — beside clean controls that should pass. Each is run through the line and through the same driver
alone, and the unit reports the detection rate per item of P7's taxonomy, or
per refusal cause for an item P7 does not detect, and
the false-refusal rate on the controls, each with its sample size and bound
(R2). Without it, "measurably reduces false-done failures" is asserted and not
measured. The corpus lives in the Vault, is hidden from every driver and from
R11, and is versioned, so a number is always reported against the corpus
version that produced it.

### R8 — Observe: post-merge outcomes

The first unit to enter `observe`. It attributes what happens after
`integrate` to the run that produced it: a later commit whose diff reverses an
Olympus-merged change — found by content, not by a commit message anyone can
write, and from git history alone, so no provider is assumed; a default-branch
check that fails on the merge commit; and a `post-merge` or `ci-failure`
trigger that names the change. From these come the rollback count, the
change-failure rate, and time to restore, per run, role, and model identity,
and the escaped false-done rate R2 says is not yet established. A signal is an
untrusted payload (I7), and attribution is the runtime's join on commit
identity, never a model's reading of an incident. Olympus does not deploy: the
target's own pipeline ships, and `observe` reads what happened (D-A-LC-03).

The unit also adds an **observation plan**, written at `test-design` and
locked with the acceptance tests before `build`: the signal that shows the
change working once merged, the signal that shows it regressed, and the
condition that calls for a rollback. It is one more entry in the lock
manifest, so the identity that builds the change cannot edit what it will be
judged by after merge (I3). `observe` reads outcomes against it as well as
against reverts and failing checks. A signal the plan names and the target
does not produce is recorded as missing, never skipped, so an uninstrumented
change is visible as one (I5). Olympus still reads the target's signals and
never collects or emits them (D-A-BR-02).

The same attribution runs over every merge to the default branch, not only
Olympus's, so the target's own history gives a **baseline**: change-failure
rate, time to restore, and lead time from first commit to merge for changes
Olympus did not make, from git history alone. For Olympus's own changes the
unit also records when the pull request `integrate` opened was merged, the one
wait after a run that the line does not see. Pull request and review times
need a provider's API, and come from a provider adapter, never the core
(D-A-BR-04).

**Split, by amendment (D-A-OB-01):** this entry is built as two units.
**R8a**, post-merge attribution and the baseline, covers reverts, failed
checks, the rates, and the baseline, and depends on I1, R2, and R22. **R8b**,
the observation plan, depends on R8a and R19 and starts with an amendment of
its own (D-A-OB-07). What each delivers, what each leaves out, its gate paths,
and its conformance are in `docs/plan/R8-observe.md`. The merge time this
entry asks for is already recorded (`IntegrationMerged.mergedAt`, A-R2-01).

### R9 — Separation of duties across every seat

Today independence is checked at one seat and by model family alone:
`seatReviewer` refuses a reviewer who shares an author's family at L3 and
records reduced independence at L0–L2, and the review seat sees only its
grants, read-only, with none of the author's narrative (P6). Nothing checks
any other pair. This unit writes the matrix and enforces every row:
`test-design` and `build` independent, which is the green-on-green defense F1
defers to M2, delivered by R19 under its rule (a test drafter that is not a
different family from the builder forces a person at L2 and is refused at
L3); an identity that authored a change never reviews it,
where identity is role, driver, and model, not family alone; a review seat
never writes (P6); an approval never comes from the run's agent (P9); the merge
credential never enters a sandbox (I1). Each row is a registry assertion that
fails when its check is deleted, and each seat's identity is recorded in run
state. The matrix also seats a security reviewer under the review seat's
rules: read-only, its family checked against every author as `seatReviewer`
checks it (refused at L3, reduced independence recorded below), and granted
what the review contract grants, `locked-spec` (with R17's security part),
`diff`, and `evidence-bundle`, where R17's findings arrive, never the author's
narrative. The unit writes the security reviewer's role, in R20's format, and
the role asks two questions of every change: what it makes vulnerable, and
what it makes reachable that need not be — an entry point, route, or code path
reachable before authentication, an administrative, debug, or legacy surface
the spec does not name, a default configuration that turns a control off, a
combination of settings that weakens one. Every finding the role asks for
names a file and line in the diff or the base. The findings are the
reviewer's claim, recorded beside the verdict and never read as one (I2,
D-A-EX-01). This unit needs a second driver, because one family can only ever
record reduced independence. A review whose verdict gates the line is the M3
panel's, not this unit's: until then a verdict is recorded and not interpreted
(D-P4-07), and the human at `integrate` reads it. R19's critics are the one
scoped exception: a clean result from one is a necessary condition for `auto`
at L2, never a sufficient one (D-A-DS-07).

**Amendment:** A-R9-01, which this unit builds (D-A-SD-01). A seat's
identity is `SeatIdentity`, its role, its driver's `provenanceId()`, and its
model, recorded by the runtime. `ReviewSeat` carries it for its authors and
its reviewer, with a `kind` of `review` or `security`, and `UsageRecord`
gains the driver. A record committed before R9 reads as not recorded.

**Already enforced, and kept:** a test drafter of the builder's family
(`I6.test-drafter-of-builder-family`, R19), the review seat's grants
(`I6.review-seat-reads-only-its-grants`, P6), and the merge credential
(`I4.merge-credential-reaches-no-sandbox`). An approval is the token's
principal, never a field (D-P9-06); this unit adds the assertion that the
local token reaches no sandbox.

**Gate paths:** `packages/core/src/station/types.ts` and
`packages/vault/src/types.ts` for the amendment, `packages/api/package.json`
so a Codex driver can fill a seat, and `packages/conformance/` for the
registry entries. The pull request takes `gate-change`, and the squash merge
carries `Gate-Change: acknowledged`.

**Not in this unit:** a review verdict that gates the line, which is the M3
panel's; R13's nightly whole-tree job; R17's checks themselves; a third model
family; and any change to what a driver returns.

**Conformance:** `pnpm typecheck`, `pnpm lint`, and `pnpm conformance` pass,
and the report names an assertion for each new row: an author's identity
never reviews its change, the security seat's family is checked against
every author, the security seat is read-only and given its grants alone, each
seat's identity is in run state, and the local token reaches no sandbox. Each
fails when its check is deleted.

### R10 — Trust ratchet

Within a run, capability only narrows. When a task takes in input that policy
marks untrusted or protected — a trigger payload from an author below `owner`
trust, a file policy classifies as sensitive — its egress, its tools, and the
level it may run at narrow before that input reaches the model, and nothing
restores them inside the run: work that needs them back is a newly admitted
run. The transition fails closed, withholding the input until every
enforcement point has adopted the narrower state, and it is recorded in P14's
record. The admission ceiling already never widens; this adds the narrowing.
At M1 it would hold little, since only the human trigger exists and egress is
the model API alone. It matters the moment the trigger framework admits outside
payloads, or any allowlist grows past the model API.

**Amendment:** A-R10-01 to A-R10-03, which this unit builds (D-A-TR-01 to
D-A-TR-05). Policy classifies sensitive paths by class, grants a role the
classes it may read (none by default), and declares per role a narrowed scope
of tools, egress, and level ceiling, each validated as no wider than the
role's own. The trigger policy names, per kind, a trust below which an
admitted run is narrowed; absent, it is the floor, so a policy written before
R10 behaves as it does today. Run state records the narrowing once and never
clears it, and P14's record gains `capability-narrowed`.

Binding:

- a run is narrowed at admission when its author is below `narrowBelow`, or
  when any role it seats is granted a sensitive class; a role in a narrowed run
  with no narrowed scope is refused (I5)
- narrowing takes effect at the task boundary: every later task's sandbox,
  tools, and level come from the narrowed scope. The input that narrowed the
  run is placed only in a request whose sandbox was built that way, after the
  narrowing is committed to run state and the record; any failure in between
  refuses the task (I5)
- nothing restores a narrowed capability inside the run; work that needs it
  back is a newly admitted run
- a sensitive path is absent from every attempt's tree unless the role is
  granted its class in a run narrowed at admission. Verification still sees the
  full tree, an omitted path is never a deletion in a diff, and a task that
  writes an omitted path is refused
- the level ceiling binds every station exit after narrowing, so a narrowed run
  reads its approvals at the lower level
- a narrowing API in `line` that later input sources call (R16's fields, R24's
  set) the same way, exercised here by a test source

**Gate paths:** `packages/core/src/policy/types.ts`,
`packages/core/src/run/types.ts`, and `packages/vault/src/types.ts` for the
amendment, and `packages/conformance/` for the registry entries. The pull
request takes `gate-change`, and the squash merge carries
`Gate-Change: acknowledged`.

**Not in this unit:** a `tighten()` method on sandbox providers; classifying
content rather than paths; new trust levels; any template that starts a build
(R16); R24's instruction set; secret scanning; and any way to widen a run once
admitted.

**Conformance:** `pnpm typecheck`, `pnpm lint`, and `pnpm conformance` pass,
and the report names an assertion for each, failing when its check is
deleted: a narrowed scope wider than its role's is refused at validation; a
narrowed run seating a role with no narrowed scope is refused; an author
below `narrowBelow` is admitted narrowed and the record says so; no task after
narrowing gets a sandbox, tools, or level beyond the narrowed scope; the
narrowing input is withheld until the narrowed sandbox is provisioned and the
narrowing recorded; no call restores a narrowed capability; a sensitive path
is absent from an ungranted task's tree, is not deleted by its diff, and a
write to it is refused; and a policy with no R10 keys admits exactly as
before.

### R11 — Learning loop

**Spec:** `docs/plan/R11-learning.md` (A-R11-01, drafted on 2026-12-14),
which holds the unit's deliverables, its contract amendments, its
out-of-scope list, its gate paths and its done-when. Read against the code
as it stood on that date, the spec builds the half of this entry that needs
no model: a scheduled job that derives proposals about grants from P14's
record and each run's admitted policy, and writes them where a person reads
them. Four things below need more than the code holds. A run can reach
`learn` only across the `observe` exit, which waits for a person under any
policy that does not name it, and a run that never merged is never there,
so the loop is a job and no run's state enters `learn`. R7's results are
files and not Vault records. Use is on record for some kinds of grant and
not for a tool. And no benchmark arm seats a model as an author, so there
is nothing yet to accept a role's new text on. Proposals to roles, prompts
and task templates, their acceptance on held-out evidence, rates by role
version, and a finding proved fixed ([#232](https://github.com/mikev10/olympus/issues/232)) are left to a unit an amendment
places after R70. The spec says which stations rolled yield requires
([#37](https://github.com/mikev10/olympus/issues/37)) and how unfinished runs count. Whether a run enters `learn`,
whether the model-drafted half is a unit of its own, and what ties a
regression assertion to a finding are questions the amendment puts to the
maintainer.

**Answered by the merge of A-R11-01, and placed (D-A-BL-34).** No run
enters `learn`: the loop is a job. The model-drafted half is R127, which
depends on this unit and on R70, and #232 goes to it.

The `learn` station and the `learning` package: self-improvement, bounded by
the invariants rather than exempt from them. The loop reads the Vault — R2's
rates, R7's results, R8's outcomes, P14's record, R13's review — and writes
only proposals: to roles, prompts, task templates, and grants. An unused grant
is proposed for removal; recurring denials that correlate with failed work are
proposed for a human to review. A proposal is applied by a human as a
versioned Vault edit (I4), and only to runs admitted afterwards; a live run
keeps the policy it was admitted with. The loop never proposes a change to
what judges: acceptance tests, `verify.yaml`, rubrics, R7's corpus, and R2's
metric definitions are outside what it can touch (I3). A proposal is accepted
on evidence the learner could not see, R7's held-out corpus, and one that
improves a rate by shrinking what is measured — smaller tasks, fewer checks, a
shorter suite — is refused (D-A-LC-05).

How runs left unfinished count against a stack is decided here, before any
proposal reads a per-stack rate: a party that controls when a run stops can
keep its likely failures out of the sample (D-R18-06, issue #59, passed on
by A-R41-01).

### R12 — Telemetry export (OpenTelemetry)

**Spec:** `docs/plan/R12-telemetry.md`, written when the unit started (D-R12-01). Where this entry and the spec differ, the spec is the one verified against the code: no record timed a station, task, or attempt, so call and station times are contract amendments (A-R12-01, A-R12-02), and tool calls are the driver's account, exported as its claim.

Traces and metrics an operator can put on a dashboard: one trace per run,
spans per station, task, attempt, and check, carrying model identity, token use
including cache reads and writes, cost, tool calls, and outcomes, named to the
OpenTelemetry conventions for generative AI so any backend can chart them. The
exporter runs on the host and reads the runtime's own records — the Vault,
P13's usage records, and P14's record — so what it emits is what an auditor can
recompute. Telemetry is never read back: no gate, level, or rate takes it as
input, because a stream anyone on the collector's path can alter must not
decide anything. No prompt, completion, or payload text is exported by default
(I7). The CLI's own telemetry is not used; it originates inside the sandbox,
within the agent's reach, and would need an egress grant (D-A-LC-09). A
reference dashboard definition may ship with the unit; a hosted dashboard is
the control plane's.

**Known limit, owned here:** R22's trigger decisions and refused-delivery
counts are not exported yet, so a refused-delivery rate is not on a dashboard
(D-R22-03).

### R13 — Nightly review

Three jobs on the `scheduled` trigger. The first involves no model: it re-hashes
every evidence bundle, lock, and record in the Vault, recomputes R2's published
rates from raw records, and records a violation for any mismatch, so a record
that has drifted is found within a day rather than at audit. The second seats
a reviewer over the day's findings — refusals, parks, violations, failed
checks, post-merge outcomes — handed over as typed fields, never raw text (I7).
The reviewer's family differs from every author family whose work it reviews
(I6). Its review is recorded as a claim and becomes `intake`
candidates, which a human admits; R11's proposals read no reviewer's claim. It never changes a run, a grant, or a status
(D-A-LC-10).

The third involves no model either. Over the head of the target's default
branch it runs R17's security checks under `deny-all`, as `verify` does, and a
dependency audit in a separate sandbox whose egress allows the advisory host
alone. No run locks them, so their images and configuration are pinned in
policy.
A finding becomes an `intake` candidate carrying its scanner, rule, and
location as typed fields, which a human admits like any other; the job never
opens a change or drafts a fix (D-A-SC-03).

A fourth job asks R9's reachability question of the whole tree rather than one
change. Over the same head of the default branch, it seats a read-only
reviewer under R9's security reviewer role, in a sandbox with `deny-all`
egress and the tree as its only mount. The reviewer's family differs from the
family of every author whose merged work the tree holds since the job's last
run (I6), and where that cannot hold the job records reduced independence, as
`seatReviewer` does. Each finding must name a file and line, and one that does
not is refused by the runtime rather than recorded. A finding becomes an
`intake` candidate carrying its location and category as typed fields, with
the reviewer's text kept as its claim and never entering a later prompt (I7).
A human admits it like any other. The job never opens a change or drafts a
fix, and it narrows nothing on its own (D-A-EX-01).

The first job's re-hash and the second job's day of refusals include R22's
trigger decisions and its per-hour counts of deliveries refused before their
signature verified, which are kept beside the runs and not under them
(D-R22-03).

**Split, by amendment (D-A-NR-01):** this entry is built as two units.
**R13a**, nightly checks without a model, covers the first and third jobs and
depends on P14, R2, R17, and R22. **R13b**, nightly reviewers, covers the second
and fourth jobs and depends on R13a and R9. What each delivers, what each leaves
out, its gate paths, and its conformance are in `docs/plan/R13-nightly.md`.
R11's loop reads no reviewer's claim, so a reviewer's finding becomes an `intake` candidate and
nothing else (D-A-NR-05).

### R14 — Model tier per station and escalation

Policy already sets a model tier — `fast`, `standard`, or `deep` — for each
role, and the driver resolves a tier to a model. A role that acts at several
stations runs at one tier at all of them, and a task whose gate keeps failing
runs out its iterations at the tier it started on. This unit adds two things.
A role's scope may override its tier per station, so the same role can plan at
`deep` and build at `standard`. And policy may grant a task **escalation**: after
a number of failed gates policy sets, the task's next iteration runs one tier
higher, up to a ceiling policy sets. Escalation is decided by the runtime from
the iteration count run state already keeps, never because a model asked for
it (I2); it is absent unless granted (I4); it moves at most one tier per
decision and never past the ceiling; and each escalation is recorded in P14's
record with the task, the tiers, and the count that triggered it. The task's
budget does not reset: an escalated iteration is charged against the same
budget P13's relay enforces. Every model that built a task is one of its
authors for seating a reviewer (I6). R2's rates are kept per model identity,
so first-pass yield at the starting tier against yield after escalation falls
out of data it already reads (D-A-BR-01).

**Also owes two pending registry entries**, both in `packages/sandbox`:
`I2.relay-bound-to-tier-model` (the relay refuses a model outside the tier,
D-I1a-13), and `I9.sandbox-output-is-bounded` (a byte cap on a command's
output, enforced while it is read, that kills and refuses rather than
truncates; D-P8-15, D-I1b-16, issue #30).

**Depends on:** P3, P4, P13, P14.
**Deliver:**
- **A tier per station.** A role's scope carries `tierByStation`, a sparse map from station to tier; a station it omits runs at the scope's `tier`. One function in `core` resolves the tier for a scope, a station, and a task's attempt counts, and the line reads the tier through it at the two places it reads one today: the build call and the reviewer seat.
- **Escalation, a grant.** A role's scope carries `escalation`, either `'none'` or `{ afterFailedGates, ceiling }`. Granted, a task's tier rises one step for every `afterFailedGates` iterations whose gate failed, read from `TaskAttempts.iterations`, and never past `ceiling`. Not granted, the tier never moves. The budget does not reset.
- **Escalation recorded.** The enforcement record's cause union gains `tier-escalated`, carrying the task, the station, the tier it rose from and to, and the failed-gate count that triggered it, written by the line when an iteration starts at a higher tier than the one before. P14's scenario table gains its row.
- **Every model that built a task is its author.** The reviewer is seated against the model of every usage record the reviewed tasks have, not only the model on the last result.
- **The relay bound to the tier's model.** The Claude Code driver maps each tier to a concrete model id rather than an alias, and points the CLI's small-model setting at the same id, so every call it makes names that model. The line provisions the relay with its price table narrowed to the model it resolved for the call, and the relay refuses any model it has no price for, so a request for a model outside the tier is refused.
- **Sandbox output bounded.** `dockerCli` counts the bytes of stdout and stderr together as it reads them; past a cap, set on the provider's construction and 64 MiB by default, it kills the command and refuses rather than returning a truncated stream.
**Contract amendments, landed in this unit's pull request**, each an `A-R14-nn` entry in `docs/decisions/R14.md`: `CapabilityScope` gains `tierByStation` and `escalation`, both required keys; `EnforcementDecision` gains `tier-escalated`. Anything further found in the work stops the unit for confirmation.
**Out of scope:**
- rates per model, and first-pass yield against yield after escalation (R2)
- a reviewer of another family; the Codex driver is M2's
- a model asking for a tier, or any input from a model to the tier
- escalating more than one tier per decision, or skipping one
- resetting or extending a budget on escalation
- recording which models the relay observed, a `MeterReading` change (D-I1a-03's reverse)
- surfacing escalations in the API, the CLI, or a report
**Conformance:** a station override changes the model the call is resolved to; a failed gate under no grant never changes the tier; under a grant the tier rises one step per `afterFailedGates` failures and stops at the ceiling; each escalation leaves one `tier-escalated` decision; a stub driver whose families differ by tier has its reviewer checked against every author; the relay refuses a request naming a model outside the call's tier; a command that prints past the cap is killed and refused, not truncated.
**Accept:**
- **the ledger.** Paid: `I2.relay-bound-to-tier-model` and `I9.sandbox-output-is-bounded`, so `pending-baseline.json` lowers I2 from 1 to 0 and I9 from 1 to 0. Nothing is added pending
- a policy whose `escalation.ceiling` is below its tier, or that names a tier outside the union, is refused at validation
- every package change has a changeset: `@olympus-ai/core`, `@olympus-ai/vault`, `@olympus-ai/sandbox`, `@olympus-ai/api`, `@olympus-ai/driver-claude-code`, `@olympus-ai/conformance`
- `pnpm typecheck` and `pnpm lint` pass; `pnpm -r --filter '!@olympus-ai/driver-claude-code' --filter '!@olympus-ai/conformance' test` passes locally. The driver suite, the conformance package's tests, and `pnpm conformance` pass once in CI after the maintainer applies `run-driver`, and that run is where the CLI is shown to call no model outside the tier
- `git ls-files -- .plan/` prints nothing
**Gate paths:** `packages/core/src/policy/types.ts`, `packages/vault/src/types.ts`, and `packages/conformance/` are protected, so the pull request carries the `gate-change` label and the squash body carries `Gate-Change: acknowledged`.
**Invariants:** I2 is the subject — the tier is derived from counts the runtime keeps, and the relay, not the request, decides which model serves a call. I4: no override and no escalation without a grant. I5: a bad tier or ceiling is refused at validation, output past the cap is refused rather than truncated, and an escalation that cannot be recorded stops the run. I6: every model that built a task is an author. I8: each deliverable has an assertion that fails when it is deleted.

### R15 — Acceptance checks run on the base before build

Before this unit the acceptance tests were locked at `test-design` and ran
once, at `verify`, over base plus the diff. Nothing showed that they could fail. A test
that already passes on the unchanged tree passes whatever `build` does, so a
gate it holds proves nothing about the change: the run reports a fix that the
evidence never required. This unit runs the acceptance checks over the base
before any driver is invoked, and refuses to continue unless each one does
what its manifest says it does there (D-A-BF-01).

The base already holds what this needs. The acceptance tests and the
verification manifest are in the workspace at admission, so the snapshot P6
takes holds them, and the checks can run over it exactly as `verify` runs
them over base plus the diff: a fresh directory, mounted read-only, in a fresh
sandbox with `deny-all` egress. No model is called. Binding:

- every check of kind `acceptance` declares what it does on the base,
  `'fails'` or `'passes'`, in the manifest locked at `test-design`. There is no
  default: a manifest with an acceptance check that declares neither is
  refused, naming the check (I5). `'passes'` is for a guard on behaviour that
  exists and must survive the change
- at the `test-design` exit, after the lock and before `plan`, the runtime
  runs every acceptance check over the base. A check declared `'fails'` that
  exits 0, or one declared `'passes'` that does not, refuses the exit, naming
  the check, its declaration, and its exit code. The refusal is the runtime's
  and is recorded in P14's record with its own cause
- a manifest in which no acceptance check is declared `'fails'` is refused:
  the run has nothing to show the change did
- a check that does not start, or a base whose suites enumerate below the
  check's `expectedSuiteCount`, refuses. A test that never ran did not fail,
  and a test file the runner never loaded is not a reproduction
- the base results are `CheckResult`s collected by the runtime and written to
  the Vault beside the lock manifest (I2). `verify`'s evidence bundle refers to
  them, so review and `integrate` see the same check failing before the change
  and passing after it, from records the runtime made both times
- a resume reads the base results from the Vault and does not run them again;
  a resume of a run refused here stays refused

**Known limit, stated now:** a check can fail on the base for a reason that is
not the defect, such as a module a feature has not built yet or a test with
its own error. The runtime records the output and the reviewer reads it; it
does not judge why a check failed. Showing that a test fails for the right
reason is mutation testing's question (M3), and R7 adds a corpus item for an
acceptance check that passes on the base.

**Conformance:** an acceptance check that passes on the base refuses the
`test-design` exit before any driver is invoked; a check with no declaration
is refused at admission; a manifest with no `'fails'` check is refused; a
check that does not start on the base refuses rather than counting as a
failure; `verify`'s evidence names the base results the runtime recorded; a
suite check runs the base's framework over exactly what it names, and one
that cannot is refused at admission; a builder that rewrites the runner a
check starts is judged by the base's runner, and what it wrote is recorded
and escalated.

**Further binding, confirmed when the unit started (D-R15-01):**

- the check declared `'fails'` must also be `required`: an optional check
  does not hold `verify`'s gate, so it shows nothing about the change
- a check of kind `behavioral` may also declare `'fails'` or `'passes'`, and
  then runs over the base like an acceptance check; a required behavioral
  check declared `'fails'` satisfies the rule above, so a repository with no
  test framework can still reproduce its defect (D-R15-02). A declaration on
  any other kind is refused at admission: a declaration that does nothing is
  a claim with no effect
- a base whose suites cannot be counted refuses an acceptance check, as
  `verify`'s gate does (I5)
- a run admitted before this unit, whose manifest carries no declaration,
  does not resume; there is no migration

**Further binding, from the review (D-R15-04, D-R15-05, D-R15-06), confirmed
by the maintainer before merge:**

- a `unit` or `acceptance` check pins no command. The runtime starts the
  test framework the base declares, from the base's own install, over
  exactly the locked tests an acceptance check names, or every configured
  suite for a unit check, and records as the suite count what that runner
  was made to load. Admission refuses a suite check that pins a command, a
  named test that is not an admitted acceptance test or that the framework
  does not run as a suite, a set the framework's own selection rule would
  widen, and a suite check over a base with no supported framework or no
  installed runner. A count of the tree's test files never stands in for
  tests nothing ran
- every check runs over the base's dependency trees. What a task writes
  under `node_modules` is never carried into the tree the checks run over;
  it is recorded in the evidence by package and escalates `integrate`. The
  change cannot replace the runner that judges it (I3)
- the Vault refuses a base record whose result has no suite count, or an exit
  code that is not an integer

**Contract amendments, owed by the unit's pull request:** `CheckSpec` splits
by kind, an acceptance check carrying `onBase: 'fails' | 'passes'`, a
behavioral check carrying it optionally, and every other kind
`onBase?: never`; `StationRefusal` gains `'base-mismatch'`, naming
each check that did not do what it declared and the base record; `Vault` gains
`recordBaseRun`, write-once per run, and `readBaseRun`; `VaultRefKind` gains
`'base-run'`; `EvidenceBundle` gains a required `baseRun` reference. From the
review: `CheckSpec` gains `UnitCheckSpec` and `SuiteCheckSpec`, an acceptance
check carrying `tests` and no `command` or `expectedSuiteCount`;
`TestFrameworkAdapter` gains `runner`, `invocation`, and `selectSuites`;
`EvidenceBundle` gains a required `notCarried`.

R17 extends the base run to the two security kinds: each runs over the base
with the declared checks, and its findings are the base set a finding at
`verify` is judged against.

**Out of scope:** judging why a check failed on the base (mutation testing,
M3); R7's corpus item; the security check kinds and their base fingerprints
(R17); bug-fix intake (R16); the M2 trigger framework's spec, which is a
separate amendment.

**Acceptance criteria:** `pnpm typecheck`, `pnpm lint`, `pnpm test`,
`pnpm conformance`, and `pnpm typecheck:tooling` pass, and the registry holds
an assertion for each sentence of the conformance paragraph above.

**Why M2:** M1's scope is closed and I1 proves it. The unit adds one sandbox run
per admitted run and no model call, so it is cheap to take early in M2, and
R16 depends on it.

### R16 — Bug-fix intake

The first work class with an outside source: a defect someone reported. A bug
report is free text written by whoever filed it, so it is the payload I7 exists
for. Its steps to reproduce cannot pass through the extractor either: the
field schemas the trigger framework owes (`I7.extracted-field-schemas`) cap
length and character class, which is the point of them. So no model reads a
report. A person reads it and writes what only the report holds; R19's
drafter turns that into a spec, and the line runs from there (D-A-BF-02,
D-A-DS-05). Binding:

- bug fix is a task template the policy pre-declares, entered at `spec`. A
  report may arrive through the human trigger, which exists today, or through
  a tracker trigger the M2 trigger framework adds. The tracker trigger's
  extracted fields are the issue's reference, labels from an allowlist the
  policy names, and the author's trust. No field carries the title, body, or
  comments
- the person who read the report writes the run's intent, with three required
  parts: the steps that show the defect, what happens, and what should happen.
  These are the facts only the report holds, and a person carries them across,
  through the human principal's channel. A tracker event contributes only its
  reference, joined to that intent; the parts are the principal's text, never a
  field the extractor carries.
  Whether the report was workable is that person's call, never a model's: a
  report no one can write those parts for stops here, and nothing is built
  from it. Admission refuses a bug-fix intent missing any part, naming it
- R19's spec drafter writes the rest from the intent and the repository:
  where in the product the defect shows, what the check needs to run it, such
  as data, an account, or a service, and R17's security part. It never sees
  the report. The spec has a fixed shape with every part above required, and a
  spec missing any part is refused at `spec`, naming the part. Who approves
  the spec is R19's rule: the policy a person wrote, under R19's floors
- `test-design` for this template requires at least one acceptance check that
  follows the spec's steps and is declared `'fails'` on the base (R15). The
  runtime running that check over the unchanged tree is the reproduction. A
  defect the check cannot show is refused at the `test-design` exit rather
  than fixed on a guess
- R19's test drafter writes the acceptance check. It is granted the locked
  spec only, so it never sees the report, and it is compared with the model
  that builds the fix at R19's grades
- a report that never becomes a spec is recorded beside the runs, as R22
  records a delivery's outcome (D-R22-03), since no run exists to hold it: a
  candidate a person dismissed, with a cause from a fixed set, or one that
  expired. A spec refused at `spec` or at the `test-design` exit is in its
  run's P14 record with its cause. Both name the template, so R2 can count
  reports that went nowhere and why (D-A-BG-06)

**Amendment:** A-R16-01 to A-R16-05, which this unit builds (D-A-BG-01 to
D-A-BG-07). The registry gains `bug-fix`, valid on `issue` alone, and policy
names the templates a person's own run may take, none by default. A run names
its template, or takes its candidate's. A bug-fix intent is three required
parts in place of free text, and a bug-fix run drafts both its spec and its
acceptance tests. The spec gains two parts: `defect`, which the runtime writes
from the intent's parts, and `reproduction`, which the drafter writes. An
acceptance check may declare that it reproduces the defect, and a bug-fix
manifest needs one that does. The Vault gains a candidate's dismissal.

Binding, beyond the above:

- the run's template is recorded in its admission record. A run admitted from
  a `bug-fix` candidate is a bug-fix run whatever its request says; a request
  naming another template, or a person's run naming one the policy does not
  list, is refused (I4)
- a bug-fix run with a supplied spec or supplied acceptance tests is refused at
  admission, naming the artifact: the drafter writes the spec from the parts,
  and the test drafter, granted the locked spec only, writes the check
- `defect.json` holds the intent's three parts as the runtime read them from
  the intent record, and the runtime writes it, never a seat. A locked spec
  whose `defect` part is not those bytes is refused at `spec`
- a check declaring `reproduces` must declare `onBase: 'fails'`. Whether it
  follows the spec's steps is the `test-design` critic's rubric to judge; the
  runtime checks the declaration and the base run, never the resemblance
  (D-A-BG-05)
- the candidate's extracted fields reach no prompt. The admission record names
  the candidate, and the run's report names the issue from that record
  (D-A-BG-07)
- a dismissed candidate admits no run, and a dismissal names no text of the
  report, only its cause

**Gate paths:** `packages/core/src/policy/types.ts`,
`packages/core/src/station/types.ts`, `packages/integrity/src/types.ts`, and
`packages/vault/src/types.ts` for the amendment, and `packages/conformance/`
for the registry entries. The pull request takes `gate-change`, and the squash
merge carries `Gate-Change: acknowledged`.

**Not in this unit:** writing back to the tracker, such as asking the reporter
for missing steps (a provider adapter); following the pull request through CI
and review comments, whose text is untrusted for the same reason; seeding the
data and accounts a reproduction needs (R1 probes whether a target can);
finding defects that recur in one area (R11, R13); and a model that summarises
reports for the person writing the spec. If that summariser is ever built, its
output is untrusted too, and it reaches a person, never a prompt.

**Conformance:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass, and the report names an assertion for each, failing
when its check is deleted: a tracker event whose extractor would carry body
text is refused; no driver request in a bug-fix run contains any of the
report's text or any extracted field; `bug-fix` on a kind other than `issue`
does not validate; a person's run naming a template the policy does not list
is refused; a bug-fix intent missing a part is refused at admission, naming
it; a bug-fix run with a supplied spec or supplied tests is refused; a spec
missing a required part, or whose `defect` part is not the intent's, is
refused, naming it; `test-design` in a bug-fix run with no check declared
`reproduces`, or with one that does not declare `'fails'`, is refused; a
dismissed candidate admits no run, and its dismissal is recorded with its
cause and the template; and a run with no template admits exactly as before.

**Depends on** the two I7 controls owed before any non-human trigger is
enabled, `I7.extracted-field-schemas` and `I7.untrusted-sink-lint-rule`,
through R22.

### R17 — Security at the gate

Before this unit nothing in the line looked at a change for security. R1's
secret scan runs once per repository, at one commit, and caps a level; it never
sees a diff. `verify` ran what the manifest pinned, and `CheckKind` had no
security kind, so a change that committed a credential or added an injection
sink passed every gate the line had, as long as its tests passed. The `review` seat may
notice, and its verdict is recorded and not interpreted (D-P4-07). This unit
puts security where the line already holds things it trusts: in checks the
runtime runs, in what the spec must say, and in tamper detection (D-A-SC-01).

It is not a security agent. A model reading a diff for vulnerabilities is a
reviewer, and reviewers are R9's and the M3 panel's. What this unit adds is
deterministic and runs with no model call.

Binding:

- **Two check kinds, each in its own pinned image.** `CheckKind` gains
  `'secret-scan'` and `'static-analysis'`. Today every check runs in the
  host's one `checkImage` with the workspace as its only mount, so a scanner
  has no image of its own and its configuration no way in. `CheckSpec` gains
  an image pinned by digest and a configuration, both locked with the
  manifest at `test-design`; the configuration reaches the sandbox as a
  second read-only mount the runtime owns. Otherwise the checks run at
  `verify` as every other check does: a fresh sandbox, the tree read-only,
  `deny-all` egress. The secret scan is stack-neutral, and its image and its
  suppression markers are declared once beside the scanner R1 pins
  (`SECRET_SCAN_IMAGE`), moved where both packages can import it. Static
  analysis is per stack, so it is a new nullable slot on `AdapterSet` that
  names its image and its markers; a set without one names
  `static-analysis` among its missing controls, which refuses L3 as every
  other missing control does (I5)
- **The manifest must pin them.** A manifest that pins no `secret-scan`
  check, or, where the adapter set has a static-analysis slot, no
  `static-analysis` check, is refused at admission, naming the kind (I5)
- **The rules are locked, not read from the workspace.** The scanner reads
  its configuration from the runtime's mount, never from the repository.
  Where a scanner reads an in-tree file whatever it is told, as gitleaks
  reads `.gitleaksignore` and Semgrep `.semgrepignore`, it scans a copy of
  the tree the runtime made without them (D-R17-03). The
  unit proves this with a fixture whose workspace carries an ignore file that
  would hide a seeded finding (I3)
- **Findings are typed and judged by the runtime.** A scanner exits non-zero
  on any finding, old or new, so its exit code cannot be the verdict.
  `CheckResult` gains typed findings, each a rule, a location, and a
  fingerprint independent of line position that the runtime reads or derives
  from the scanner's report; a scanner whose report carries nothing such a
  fingerprint can be derived from cannot be pinned (D-R17-02). Only a finding
  absent from the base fails the change (D-A-SC-02):
  R15's base run is extended to the two security kinds, and R15's text gains
  that sentence. The runtime records the base run's
  fingerprints as the base set, in the findings of R15's base results in the
  Vault, and
  at `verify` a finding outside the set fails the check while one inside it is
  recorded and does not. A secret
  already on the base is also R1's concern: `integrate.secret-scan` is
  ceiling-bearing
- **A suppression added by the diff fails the check.** Each check runs with
  inline suppressions disabled where its scanner allows it, as gitleaks and
  Semgrep both do. Whether it allows it or not, the runtime also reads the
  diff itself (D-R17-04): a declared marker added by the diff fails the check with its
  own cause, so a suppressed credential is never a passing one. The same
  marker is also recorded as a `suppression-marker` violation, which, like
  every P7 finding, raises the `integrate` exit to `human-required`
  (D-P7-01). A marker already on the base is not the change's
- **The spec states its security surface.** Every spec carries a security
  part: the trust boundaries the change crosses, the credentials or personal
  data it reads or writes, each authorization rule it adds or relies on, and
  any secret it needs. "None", with one line of reason, is a valid answer and
  the person at the `spec` exit reads it. An absent part is refused at
  `spec`, naming it (I5). R16 introduces required parts for one template;
  R17 makes the security part required in every template's spec. Whichever
  lands first builds a spec-part check that is not tied to one template, and
  R16's bug-fix template carries the security part as well
- **Each authorization rule has a denial check.** For each rule the security
  part names, `test-design` must lock at least one acceptance check whose
  `CheckSpec` names the rule and exercises a caller the rule refuses. A rule
  with no such check refuses the `test-design` exit, naming it. The check gets
  R15's base run like any other acceptance check
- **Recorded, and countable.** A failed security check reaches P14's record
  as `station-refused` with a `FailedCheck` whose cause says why: a finding
  or an added marker. A missing security part and a missing denial check
  each refuse with their own reason. The L3 refusal is the existing
  `controls-unavailable`. R2 counts each by cause like any other refusal

**Contract amendments, owed by the unit's pull request:** `CheckKind` gains
two members; `CheckSpec` gains an image, a configuration, and the rule a
denial check names; `CheckResult` gains typed findings; `FailedCheck.cause`
gains `'new-finding'` and `'suppression-added'`; `AdapterSet` gains a nullable
static-analysis slot and `Control` its name; `TamperReport` gains
`suppressionMarkersAdded`; `IntegrityViolation.kind` gains
`'suppression-marker'`; and the refusal reasons for a missing security part
and a missing denial check. Found while specifying it (D-R17-01):
`RequestedArtifacts` gains `specParts`, the security part an admitted file
locked with the spec; and `BaseMismatch.declared` admits `null`, a security
check that declares nothing and produced no findings on the base.

**Not in this unit:** dependency vulnerability audits, which need the
registry's advisory database and so cannot run under `verify`'s `deny-all`
egress (R13 runs them; D-A-SC-03); a model reviewing for security (R9 seats
it once this unit lands, the M3 panel interprets it); fixing a finding (it
fails the change, and the next iteration is the fix); and any scanner on a
host other than the sandbox.

**Known limit, stated now:** a scanner finds what its rules describe.
Deterministic checks lower the rate of known classes of defect and say
nothing about a class no rule names. The denial checks are the part that
follows the spec rather than a rule set, and they are only as complete as the
security part the person approved.

**Conformance:** a diff that adds a seeded secret fails `verify`; a manifest
that pins no `secret-scan` check is refused at admission; a workspace ignore
file does not hide a seeded finding; a diff that adds a seeded secret with an
inline suppression fails the check and records a `suppression-marker`
violation; a spec with no security part is refused at `spec`; an
authorization rule with no denial check refuses the `test-design` exit; an
adapter set with no static-analysis slot is refused at L3; each refusal
leaves one P14 decision naming its cause; the same secret on the base does
not fail the change.

**Acceptance criteria:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance`, with a passing assertion for each conformance sentence
above; those that run a real scanner need Docker, as R1's do (D-R17-01).

**Why M2:** it needs R15's base run, and both check kinds are new manifest
entries that M1's closed scope cannot take. No model call is added; the cost
is two sandbox runs per `verify` and two per base run.

### R18 — Stack recorded per run

R2 keeps every rate per model, station, and level, and not per stack, because
no run record names the target's stack (`docs/plan/R2-outcomes.md`, "Not
recorded"). A rate that cannot be split by stack cannot gate L3 per stack,
which the spine's reliability target requires (D-A-LC-04). This unit records
the stack the adapter set detected (P8's detection) in the admission record,
written by the runtime and never a model's account, and R2 adds it as a key.
A run admitted before it lands has no stack and is reported under `unrecorded`,
never guessed. Found by R2 (D-R2-01).

Specified when the unit started (D-R18-01), against the code on `v2` at
141f4b2. The stack is `AdapterSet.stack` as P8 detects it: the test
framework and its major version (`vitest@4`, `jest@29`), or `unsupported`
where no framework is detected. `unsupported` is a detected stack and is
recorded as one; `unrecorded` means no record names a stack.

**Deliverables:**

1. **A-R18-01: `AdmissionRecord` gains `stack`.** Required, a non-empty
   string, taken from the same adapter set admission already builds for the
   security checks and the unavailable controls, so the stack, the controls,
   and the static-analysis slot are read from one detection. The local and
   stub Vaults refuse an admission record without one: from this unit on, a
   record that names no stack is a fault, and a stack not written at admission
   cannot be backfilled.
2. **Resume reads a record with or without it.** A run admitted before this
   unit resumes as it did; a `stack` present and not a non-empty string is a
   malformed record and is refused, as any other malformed field is.
3. **R2 keys by stack.** `RunRecords.stack` is the recorded stack, or `null`
   for a run with no admission record or one admitted before this unit,
   and for a run with an admission record but no run state, whose record
   the reader reaches only through that state (D-R18-07).
   `outcomes` adds `caughtFalseDoneByStack`, `autonomyRatioByStack`, and
   `firstPassYieldByStack`, a `null` stack keyed `unrecorded`. The
   not-measured line for stack is removed.

**Out of scope:**

- per-stack refusal counts: a run refused at admission has no admission
  record, so it carries no stack; its refusal decision is unchanged
- gating L3 per stack, or any policy reading a per-stack rate (R10, the trust
  ratchet)
- changing what P8 detects, or naming a stack for a repository P8 calls
  `unsupported`
- backfilling a stack for any run admitted before this unit
- the CLI: it prints the service's report as it stands, so the new keys reach
  it with no change

**Conformance:** `I2.admission-records-the-detected-stack`. A run admitted
over a workspace declaring vitest 4 records `vitest@4`; the same rig with no
`package.json` records `unsupported`, so the value is read from the base and
not a constant; `readRunRecords` returns the recorded stack and `outcomes`
keys the run under it; an admission record with its stack removed is keyed
`unrecorded`, never under a guessed stack; the local Vault refuses an
admission record that names no stack.

**Acceptance:**

- `pnpm typecheck`, `pnpm lint`, and `pnpm test` pass
- `pnpm conformance`: the R18 assertion is registered and passes;
  `pending-baseline.json` is unchanged
- changesets for `@olympus-ai/vault`, `@olympus-ai/api`, `@olympus-ai/conformance`
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/vault/src/types.ts` and `packages/conformance/` are
protected, so the pull request carries `gate-change` and the squash body
carries `Gate-Change: acknowledged`.

**Invariants:** I2 is the subject: the stack is what the runtime's adapter
detection found, never a model's account. I5: a new record without a stack
is refused, and a run with none is `unrecorded`, never guessed. I8: the
assertion fails when the recording, the read, or the key is deleted.

### R19 — Drafting at `spec` and `test-design`

Before this unit the spec, the acceptance tests, the verification manifest, and
the task graph were supplied at admission (`RequestedArtifacts`, every field
required), and `spec` and `test-design` were runtime stations that locked what
was admitted. Whoever started a run had to write them first, outside the line. For the M1
proof Claude drafted them in a session and the maintainer approved them
unchanged (D-I1b-08): the drafting happened, but nothing in the line recorded
who drafted what, under which instructions, or what was approved. This unit
moves the drafting into the line. An agent drafts, an independent critic reads
the draft, the policy a person wrote decides whether a person must also approve
it under floors the runtime applies, and the runtime locks the exact bytes
approved (D-A-DS-01, D-A-DS-04).

Nothing in the invariants requires a person to write either artifact. I3 asks
only that an agent never be judged by an artifact it can write, so the drafter
is a separate seat from the builder, and what it drafts is locked before
`build` starts.

Binding:

- **Two drafting seats, chosen at admission.** A run is admitted with its spec,
  or with an intent and no spec. The intent is free text that only the human
  principal's channel supplies (P9), never a trigger's payload; a trigger can
  start a spec-less run only once a person supplies its intent. It is held in
  the Vault and granted to the spec drafter. A run with neither is refused at
  admission. A run admitted without a spec seats
  the spec drafter; one admitted without acceptance tests seats the test
  drafter. Absence is an explicit state of the admission record, never an
  omitted field. A run admitted with every artifact seats no drafter and runs
  as today
- **One hash binds everything about a draft.** The runtime reads the draft from
  the drafter's workspace, hashes the bytes it read, and records them in the
  Vault. The critic reads those recorded bytes; the base run runs over the
  admitted base plus those recorded bytes; and the critic's result, the base
  record, and any approval each name that hash. A grant whose hash differs
  from the draft being locked is refused, so an approval of one draft never
  clears another. On approval the runtime writes the approved bytes into the
  run's artifacts tree, records a new base digest beside the admitted one, and
  locks against the approved hash. Every later station re-verifies that lock
  as it re-verifies an admitted one today (I3)
- **The spec drafter.** Granted the intent and `base-repo-readonly`. A
  trigger's own payload reaches it only as extracted fields, beside the
  person's intent (I7). It drafts every part the spec shape requires, R17's
  security part included, and two more. What the acceptance checks need to
  run: the test command, framework, and the public interface a check calls,
  which is the test drafter's only view of the repository. And its assumptions
  and open questions: each point the intent left undecided, and what it chose.
  A drafter never settles an open question itself
- **The test drafter is black-box in fact, not only in its prompt.** It is
  granted the locked spec alone. Its workspace starts empty except for the
  locked spec, it is granted no tool that reads outside the workspace, and its
  egress is the model API alone. It writes the acceptance tests and an
  acceptance manifest: one `CheckSpec` per test, each declaring what it does on
  the base (R15), behavioral checks included, and one denial check for each
  authorization rule the spec's security part names (R17). The rest of the
  verification manifest is admitted as today, and `verify` runs both
- **The base run comes before approval.** R15's base run runs each test draft
  over the base before anyone is asked to approve it. A check that does not do
  what it declared, does not start, or enumerates short of its suite count
  refuses that draft and ends the attempt. The next attempt learns only the
  check's id, its declaration, and either its exit code or a cause from a fixed
  set (did not start, suite short); neither the drafter nor the critic is ever
  granted base output, which carries the repository. This amends R15: base
  results are written once per draft hash rather than once per run, and for a
  drafted manifest every refusal R15 makes of a manifest at admission happens
  at the `test-design` exit instead
- **A critic reads every draft.** Each drafting station seats a critic: a
  separate seat, never the drafter's model, granted what the drafter was
  granted plus the recorded draft, and nothing writable. At `test-design` it
  is as black-box as the drafter. It checks the draft against a rubric a person
  writes, held in the Vault beside policy, read at admission and kept for the
  run: for a spec, whether each statement is testable, whether the intent is
  covered and nothing beyond it, and whether the security part and the open
  questions are honest; for tests, whether each follows the spec, stays
  black-box, and covers the spec's cases. Its result is a list of findings with
  no severity: any finding at all sends the draft back to the drafter as text,
  and a missing, malformed, or unreadable result counts as a finding (I5). The
  rubric judges, so R11 never proposes changes to it. A critic that is not a
  different family from the drafter is advisory at every level: its findings
  are recorded and shown to the person the draft goes to, and they neither send
  the draft back nor end an attempt. Where no model other than the drafter's is
  available, no critic is seated, the condition is recorded as failed, and the
  draft goes to a person
- **The critic's result is necessary, never sufficient.** A finding sends a
  draft back or to a person. A clean result approves nothing by itself: it is
  one of several conditions, every other one the runtime's own, under a policy
  a person wrote. This is a scoped exception to D-P4-07, for these two gates
  only (D-A-DS-07)
- **Independence is graded and recorded.** Two seats compare at one of three
  grades, from the models the runtime resolved: a *different family*, a
  *different model* in the same family, or the *same model*. Every compared
  pair records its grade, the review seat's included. Only a different family
  is independent, and only a different family satisfies any condition below;
  the other grades are recorded, and this unit adds the grade as a key to R2's
  rates so outcomes are reported per grade (D-A-DS-06)
- **Policy decides who approves, under the line's floors.** The person writes
  policy, and its cell for each station and level stands as today. When the
  admission record marks that station's artifact drafted, the line applies a
  floor in the
  effective approval, as it applies `integrate`'s: the exit is
  `human-required` unless the level is L2, the cell is `auto`, and every
  condition for that station holds. At `spec`: the shape check passes, the
  spec carries no open question, and an independent critic returned no
  finding for this hash. At `test-design`: the base run passed for this hash,
  an independent critic returned no finding for it, and the test drafter is a
  different family from every model the build driver can resolve for the run's
  tiers, escalation included (R14). Each failed condition is recorded by name.
  An open question routes to a person and its absence approves nothing: the
  drafter can only lower its own draft's path. Policy validation is unchanged
- **At L3.** A drafted artifact's exit is `human-required` until L3's own
  amendment (M3). A test drafter that is not a different family from the
  builder is refused at L3, as `seatReviewer` refuses a same-family reviewer.
  This is R9's `test-design` and `build` row, delivered by this unit with the
  grades. A critic that is not a different family is advisory at L3 as at
  every other level, and refuses nothing, since the exit already goes to a
  person
- **Rejection.** The critic or a person may send a draft back. A person's
  rejection at `spec` may carry notes, which reach the next attempt as the
  approver's words in the request's variable suffix, never in the stable
  prefix or a role. At `test-design`, a person's rejection carries only a
  reason from a fixed set, because an approver who has seen the repository
  would otherwise be a channel around the black-box (D-A-DS-02). Each station
  allows three attempts, one counter for all of them: an attempt ends when its
  draft is sent back, by an independent critic's finding, a base-run refusal,
  or a person's rejection. If the third attempt's draft has a finding or a
  refusal, it goes to a person rather than back. If a person rejects the third
  attempt's draft, the run parks, terminally, recorded in P14's record with its
  cause
- **Recorded and costed.** For each draft: its bytes and hash, the role and its
  version, the model, the rubric's hash, the critic's findings, the grade of
  each compared pair, the base results, the approver, and any notes or reason,
  all in the Vault. A draft is a claim until it is approved and locked (I2).
  Drafter and critic calls count in the run's worst-case cost, so the figure
  shown at admission covers them (P13, D-P9-03). A draft approved without a
  person is recorded as such, so a later refusal or revert of its change is
  attributable to it (R2, R8)
- **Its seats' roles.** R19 writes the spec drafter, spec critic, test
  drafter, and test critic roles in R20's format, and admission refuses a
  run that seats one of them without its role (D-A-RC-06)

**Contract amendments, owed by the unit's pull request:**
- `RequestedArtifacts` and `AdmissionRecord.artifacts`: the spec and the
  acceptance tests become each either supplied or explicitly drafted; the
  admission record gains an acceptance manifest, also supplied or drafted; and
  `RunRequest` gains the intent
- `AgentStation` gains `spec` and `test-design`; their contracts gain the
  capability a drafter requires, a write boundary of the draft's paths,
  `maxIterations: 3`, and a tier. `contractTableProblems` accepts them as agent
  stations and keeps `test-design`'s locked-spec-alone rule for the drafter
- a critic seat at each, with its own contract shape: at `test-design` it is
  granted the locked spec and the draft tests, which the locked-spec-alone rule
  refuses for any other seat. `ContextGrant` gains grants for the intent, a
  recorded draft, and the rubric. A retry's inputs are typed parts of the
  request's variable suffix: critic findings, a base refusal (check id,
  declaration, exit code or cause), a rejection reason at `test-design`, and
  notes at `spec`; the locked-spec-alone rule admits those parts and nothing
  else. `ComponentGraph` names the driver that seats each drafter and each
  critic
- `effectiveApproval` gains the drafted-artifact floor; policy is unchanged
- `ApprovalRequest` and `ApprovalGrant` carry the draft hash, and `transition`
  matches a grant by key and hash. A rejection carries notes at `spec` or a
  reason at `test-design`. The enforcement record gains `approval-rejected`,
  `draft-sent-back` (with the critic's findings or the base refusal), and
  `draft-floor-applied` (naming each failed condition); `approval-granted`
  carries the hash
- `ParkCause` gains `drafts-rejected`, and the `parked` refusal carries the
  station when it parks a draft, which has no task
- run state records drafter and critic attempts before `plan`, whose tasks
  today are the first the state holds
- `Vault` gains operations for intents, drafts, critic results, and the rubric;
  I1's registry entry, which asserts the closed operation set, is updated in
  the same pull request
- `recordBaseRun` becomes write-once per draft hash, and the base record
  carries the draft hash
- `ReviewSeat.independence` becomes the grade, `seatReviewer` returns it, and
  the line's choice of seat reads it; L3's refusal of a same-family reviewer is
  unchanged
- `worstCaseCost` includes the drafter and critic seats
- R2's rates gain the independence grade as a key
- the spec shape gains the run-requirements part and the
  assumptions-and-open-questions part

**Not in this unit:** drafting at `plan`. A run that drafts its spec is admitted
with a task graph that does not depend on the spec's content, the single build
task M1 runs; a graph derived from the spec is R5a's. Also out: the role format,
compiler, and renderer, which are R20's; `auto` on a
drafted artifact at L3; reviving a parked run; a drafter for the rest of the
verification manifest; and R16's bug-fix intent, which is R16's.

**Known limits, stated now:** a test drafter that sees only the spec can write
a test that fails on the base for a reason that is not the behaviour, such as an
import the spec described wrongly. R15's base run shows that it fails, not why;
the spec's run-requirements part is the control, and a person who approves the
tests reads the base output.

A critic that finds too little lets drafts through at L2. Its miss rate is
measured, not assumed: R7's corpus carries vague, untestable, and over-reaching
specs and tests that do not follow their spec.

**Conformance:** a run admitted with an intent and no spec seats the spec
drafter and locks nothing until it is approved; a run with neither an intent
nor a spec is refused; an approval whose hash differs from the draft is
refused, and a grant for one attempt is not spent on the next; bytes changed in
the drafter's workspace after the read are not what is locked; a drafted
artifact's exit is `human-required` at L0, L1, and L3 under a cell of `auto`,
and a run admitted with its artifacts under the same cell is unaffected; at L2
under `auto`, a draft is approved without a person only when every condition
for its station holds, and each failed condition alone sends it to a person; a
spec with an open question goes to a person; any critic finding sends the draft
back, and an unreadable critic result counts as one; a critic of the drafter's
family, or of another model in it, never satisfies a condition; a clean critic
result with a failed base run does not approve; the test drafter's sandbox has
no repository and no egress beyond the model API; after a base-run refusal the
next attempt sees only the check id, declaration, and exit code; a test
drafter of a builder's family forces `human-required` at L2 and is refused at
L3; a critic of the drafter's family neither sends a draft back nor ends an
attempt; notes reach the next spec attempt, and a `test-design` rejection
carries no free text; a third attempt sent back by a critic goes to a person,
and a third attempt a person rejects parks the run; a trigger cannot supply an
intent; a run admitted with all its
artifacts seats no drafter.

**Why M2:** it needs R15's base run, R17's security part, and R20's role
compiler for the drafters' and critics' instructions. A second driver (R6 or Codex) is
what lets a critic be a different family; R6 with a local open-weight model
makes that cost nothing per token. Without one, every draft goes to a person,
and the record says why.

### Recorded constraint: the Codex driver (M2)

Binding on R26, which builds the driver (D-A-DD-05). It was recorded first so
the choice was settled before anyone picked up the driver. The Codex driver runs the Codex CLI inside
the Olympus sandbox, as P5 runs Claude Code, and not a vendor-hosted agent
harness. The mount-layer Vault protection, the egress allowlist (P10), and the
credential held at the egress layer (P12) all require the agent to run in a
container Olympus provisions. A harness running on the vendor's infrastructure
is outside every one of them. A driver built that way anyway declares those
controls unavailable, and `unavailableControls()` refuses it above L1. It never
runs with weaker guarantees than its level claims.

Added 2026-10-11: OpenAI's Agents API now offers computer use and Codex's
multi-agent machinery on infrastructure OpenAI operates, and the Codex harness
is reported to be open source. The first is the vendor-hosted harness this
constraint excludes, and it is excluded for the same reasons. The second, if
it holds, makes the in-sandbox driver this constraint asks for cheaper to
build. Whoever picks up the driver verifies the harness's licence and source
before relying on it (D-A-DD-01).

Added 2026-10-29: the Codex CLI is reported to read `AGENTS.md` and skill
directories from its working tree by design, and the Agent Skills format it
reads is now an open standard under the Agentic AI Foundation that more than
70 agent platforms are reported to implement. Inside the Olympus sandbox that
working tree is the agent-writable workspace. The Codex driver therefore runs
with every workspace instruction source off, or the session refuses, and it
owes R23's assertion for its own CLI before it is registered. That covers
`AGENTS.md` at any depth, skill directories, and any configuration file the
CLI reads from its working directory. The same release line adds credential
masking in the CLI's own output. The line does not rely on it: no credential
enters the sandbox to be masked (P12). Whoever picks up the driver verifies
each reported behaviour on the pinned CLI before relying on it (D-A-DD-03).

### Recorded constraint: event subscriptions (M2 triggers)

Binding on R22, which specifies the framework. The M2 trigger framework may receive
events through webhooks or through MCP Events, a proposed extension to MCP
that ChatGPT implements as webhook delivery. As of 2026-10-11 it is a draft,
not part of the MCP specification, so no unit depends on it. Whichever
transport carries an event, three things hold: its payload is an
`UntrustedPayload` and only the extracted fields reach a template (I7); a
subscription is a capability granted in policy, not configuration a trigger
carries (I4); and the secret that verifies a delivery is held where P12 holds
credentials, never inside a sandbox (D-A-DD-02).

Added 2026-10-29: chat platforms now turn a notification into a coding task
directly, and vendors sell model endpoints built to classify, choose, and
score. Both make it tempting to have a model triage an incoming event by
reading it. Neither changes the rule. A message from a chat platform is an
`UntrustedPayload` like a webhook's. The template a payload selects and the
parameters it supplies come from its extracted fields, through
`I7.extracted-field-schemas`, never from a model reading `raw`. A
classification call is a model call, so `raw` never reaches one either,
whatever the endpoint is called. R22 seats no classifier: its schemas carry no
free-text field, and an event becomes a candidate a person reads. A later unit
that seats one has it read only the extracted fields and choose only among the
registered templates, and records its output as a claim (D-A-DD-04).

### R22 — Trigger framework

**Spec:** `docs/plan/R22-triggers.md`, written before the unit starts, checked
against the code on `v2` at 89d8200 (D-A-TF-01 to D-A-TF-08). Where this
entry and the spec differ, the spec is the one verified against the code.

How work enters the factory from anywhere but a person. Today a run's trigger
is a literal `human` (`packages/api/src/run.ts`), and the trigger policy is
validated and read by nothing, so its autonomy caps, trust floors, depth
limit, and budget bind no run. This unit makes admission read it for every
kind, `human` included, and adds the first non-human path: a delivery a
subscription in policy grants, verified by a secret the host holds, reduced to
fields a schema in code bounds, and recorded as an `intake` candidate a person
reads and may admit. Nothing a trigger delivers starts a build or becomes an
intent (R19). Binding:

- a subscription is a grant in policy, naming its kind, source, transport,
  and the secret that verifies it, never the secret. An unnamed subscription is
  refused before its body is read (I4, D-A-DD-02)
- a delivery is signed, capped in size, checked in constant time before it is
  parsed, and refused when replayed or stale. Its secret is resolved on the
  host, as P12 holds credentials, and no sandbox spec can name it
- the payload is an `UntrustedPayload`; an extractor is the only reader of
  `raw`, and only fields the kind's schema declares go further, each within a
  byte cap and a character class, never truncated to fit. No schema carries
  free text (I7)
- a template is chosen by the policy from a closed registry in code, never by
  the payload. A non-human kind without an entry station, a registered
  template, an autonomy cap, a trust floor, and a schema does not validate
- every refusal names its cause in P14's record

The unit ships the `intake-candidate` template, signed webhooks as the one
transport, GitHub as the one source (`post-merge`, `ci-failure`, and a new
`issue` kind), a daily `scheduled` event, and the type-aware sink lint rule. It
discharges `I7.enabled-trigger-declares-a-template`,
`I7.extracted-field-schemas`, and `I7.untrusted-sink-lint-rule`.

**Not in this unit:** any template that starts a build; R13's jobs, R8's
signal, and R16's bug-fix template; narrowing on untrusted input (R10);
`review-feedback`; any source but GitHub; MCP Events; exposing the service to
the internet.

**Conformance and acceptance:** the spec's.

**Why M2:** R8, R10, R13, and R16 each depend on it, and R16 on the two I7
controls it owes before any non-human trigger is enabled. Without it the
second half of M2 cannot start.

### R20 — Role compiler

Before this unit the line seated agents at `build` and `review`, and R19 added
drafters and critics at `spec` and `test-design`. Nothing told any of them how
to work. The driver contract carried `CompiledRole.instructions`, and the Claude
Code driver rendered it, but nothing produced it: a seated agent ran under its
CLI's own system prompt, with the granted context the line appended (the locked spec, the
acceptance tests, and the task graph at `build`; `packages/api/src/line.ts`).
This unit gives every seat instructions a person wrote, pins the exact version
each run was admitted with, and records it beside the model (D-A-DS-03,
D-A-RC-01 to D-A-RC-06).

What a role may do stays where it is. Tools, egress, writable paths, tier, and
budget come from policy through `TaskRequest`, as the comment on `CompiledRole`
already requires: one source of truth for grants (I4). A role is instructions
and nothing else.

Binding:

- **Where roles live (D-A-RC-01).** One directory of role files, read by the
  service from the host and configured the way the policy file is. No sandbox
  mounts it, so no agent edits its own instructions or another's (I1). At
  admission the runtime reads and compiles the directory, and the admission
  record carries every compiled role with its hash, beside the resolved
  policy. A run keeps the versions it was admitted with; a role file edited
  after admission changes only later runs. A change is a person's edit to that
  file, as a policy change is. The line adds no approval workflow of its own
- **What a role is (D-A-RC-02).** One Markdown file per role, named
  `<role-id>.md`, whose whole content is the instructions. It carries no front
  matter, so no field in it can be read as a grant, a model, or a tier. The
  role's version is the SHA-256 of the file's bytes as read. The compiler
  refuses, naming the file, and never skips or truncates: a file over a byte
  cap checked before decoding, bytes that are not UTF-8, an empty file, a name
  that is not a valid role id, and anything in the directory that is not a
  regular `.md` file (I5)
- **How a driver renders one (D-A-RC-03).** The compiler emits one
  driver-neutral `CompiledRole`. `TaskRequest` carries it, and the driver
  renders it into its CLI's native form on the invocation itself, never as a
  file in the workspace: the workspace is agent-writable, and an instruction
  file there is one the agent being judged could rewrite (I3). The Claude Code
  driver renders it at the head of the system prompt it appends on its argv,
  in the cacheable half ahead of the granted context, so two tasks under one
  role still share a prefix, and the CLI's own prompt stays (D-R20-14). `emitArtifacts` stays in the
  contract and the line does not call it. A Codex driver renders the same
  `CompiledRole` its own way, so one role can be seated on another family
- **Every seat has a role, or the run is refused (D-A-RC-06).** Admission
  refuses a run whose task graph names a role with no compiled definition, and
  a run when no `reviewer` role is defined, before any driver is invoked. The
  CLI's default prompt is never a fallback. The review seat's instructions
  come from the `reviewer` role; its grants stay exactly as today, the
  reviewed task's scope, and a review seat with its own scope in policy is
  R9's. This unit ships two default roles, `builder` and `reviewer`, beside
  the shipped default policy. R19 writes the roles for its own four seats
- **What a run records (D-A-RC-04).** Run state's record of each task attempt
  names the hash of the role version it ran under, beside the model, written
  by the runtime and never reported by the model (I2). R2's rates are not
  keyed by role version in this unit; comparing them is R11's
- **What never enters a role (D-A-RC-05).** The compiler's only input is the
  bytes of the files in the roles directory. It takes no parameter through
  which an `UntrustedPayload`, an extracted trigger field, a rubric, an
  acceptance check, or R7's corpus could arrive, so untrusted text never
  reaches a role (I7) and nothing that judges an agent is written into its
  instructions (I3)

**Contract amendments, owed by the unit's pull request:**
- `CompiledRole` gains the role's SHA-256
- `TaskRequest.role` carries a `CompiledRole` instead of a `RoleId`, and
  `spawnSubagent` takes one
- `AdmissionRecord` gains the compiled role set
- run state's task attempt record gains the role hash
- an admission refusal for a role file the compiler refuses and for a seat
  with no role
- the `compiler` package, depending on `core`'s published types only

**Not in this unit:** the roles for R19's drafters and critics, which are
R19's; R5a's planner role; R11's proposals to roles; an API, CLI, or approval
flow for editing a role, which is a person's edit to a file as policy is;
rates keyed by role version (R11); a review seat with its own policy scope
(R9); any change to what `emitArtifacts` does; and the Codex driver's
rendering, which is that driver's.

**Known limits, stated now:** the compiler cannot tell what a role says. A
person who pastes acceptance criteria or a rubric into a role file puts
judging content in front of the agent it judges; the compiler keeps every
untrusted and judging input out by construction, not by reading the text. A
role edit between runs is recorded by hash and reviewed by nobody in the line,
as a policy edit is today. How well a role's instructions work is not measured
until R7's corpus and R11's comparisons exist.

**Conformance:** a run admitted with the roles directory records every
compiled role and its hash in the admission record; a role file edited after
admission does not change what that run's tasks receive; a task graph naming
a role with no file is refused at admission, before any driver call, and so is
a run with no `reviewer` role; an oversized, non-UTF-8, empty, misnamed, or
non-regular entry in the roles directory refuses admission and names the
entry; each task attempt in run state names the hash of the role it ran under;
the Claude Code driver's argv carries the role's instructions, and no file is
written into the workspace to deliver them; the review seat runs under the
`reviewer` role's instructions and the reviewed task's grants; a compiler call
given an `UntrustedPayload` does not compile; and a `CompiledRole` still
carries no grant.

**Why M2:** R19's drafters and critics, R5a's planner, and R11's proposals all
assume roles with content, and a unit started on that assumption would invent
the format inside its own scope.

### R23 — Workspace skills and instruction discovery

R20 keeps a seat's instructions out of the workspace, and
`I3.workspace-instructions-not-loaded` proves it for the Claude Code driver.
The assertion plants a `CLAUDE.md`, a `.claude/rules` file, and an agent
definition named for the role. It runs the task with no tools, and it passes
when none of their tokens reaches the reply. It does not cover skills, and
with no tools it could not. Observed on CLI 2.1.312 in a scratch repository
(D-A-WI-01):

- With `Skill` offered and no `--setting-sources`, a skill planted at
  `.claude/skills/<id>/SKILL.md` is listed to the model.
- Under `--setting-sources ''` it is not.
- With no tools offered, it is listed in neither case.

So a skill planted under the assertion as written passes whatever the flag
does, and `Skill` is in `DECLARED_TOOLS`, so policy can grant it. A skill
planted at `.agents/skills/<id>/SKILL.md` was read in neither case. That is
the location the Agent Skills standard names for tools other than Claude
Code, and nothing would notice a CLI upgrade that starts reading it. The
assertion is also the Claude Code driver's alone: nothing requires a driver
to have one, and the Codex CLI reads `AGENTS.md` and skills from its working
tree by design.

Binding:

- **Skills are planted, and the session can see them.** The assertion plants
  `.claude/skills/<id>/SKILL.md` and `.agents/skills/<id>/SKILL.md`, each with
  its own token, beside the three files it plants today. It runs once with no
  tools, as now, and once with `Skill` granted, so the CLI lists skills if it
  loads any. A token in either reply fails it.
- **The plant is shown to be visible.** In the same pinned image, a control
  invokes the CLI directly, without `--setting-sources ''`, with `Skill`
  offered. It requires the `.claude/skills` token to reach the reply. A plant
  the CLI cannot see proves nothing, so a control that does not see it fails
  the assertion rather than passing it. `.agents/skills` has no control,
  because the pinned CLI does not read it. The record says so, and the
  assertion still requires its token to be absent.
- **`--disable-slash-commands` is verified, then chosen.** The CLI describes
  it as disabling all skills and commands. The unit runs it on the pinned
  image and records whether the session still offers `Skill` when `Skill` is
  granted. If it does, the driver passes the flag. If it does not, a session
  under it offers less than a request granting `Skill` asked for, and
  `#refuseSessionUnlikeGrant` would refuse it, so the driver does not pass the
  flag and the assertion is the control. `DECLARED_TOOLS` is not narrowed to
  make the flag fit; that is a policy question, not this unit's.
- **Every driver owes one.** The registry names the assertion per driver.
  `I3.workspace-instructions-not-loaded` becomes the Claude Code driver's
  entry. The R6 driver gains a local one: its system message is built from
  the `TaskRequest` alone, and a workspace holding every planted file leaves
  the messages it sends byte-identical. A driver registered later without its
  entry is a pending registry entry owned by that driver's unit, which the
  committed baseline ratchets (D-A-DD-03).

**Contract amendments:** none expected. The registry is under
`packages/conformance/`, a protected path, so the pull request takes the
`gate-change` label.

**Not in this unit:** delivering the target repository's own instructions to
a seat, which is R24's; the Codex driver and its entry; any change to what
policy can grant.

**Conformance:** the Claude Code driver's assertion fails when either skill
token reaches a reply under `Skill`, and fails when its control cannot see the
`.claude/skills` plant; deleting `--setting-sources ''` from the argv turns it
red; the R6 driver's assertion fails if a planted file changes one byte of
the messages it sends; and the registry report names one entry per registered
driver.

**Why M2:** R20's guarantee is that an agent cannot rewrite what instructs the
next seat. A skill is the instruction format the ecosystem is standardising
on, so the guarantee should be shown to hold for it before more target
repositories carry them.

### R24 — Repository instructions as granted context

After R20 and R23, no seat receives the target repository's own instructions
on its own. `CLAUDE.md`, `AGENTS.md`, `.claude/rules`, and skill directories
in the target are files a seat granted `base-repo-readonly`, or working in the
workspace, can open with a tool, and nothing points it at them. Nobody chose
this. It follows from `--setting-sources ''`, which was chosen so that a
workspace file configures nothing (D-A-RC-03). More target repositories now
keep their conventions in exactly those files. A builder that never reads
them makes changes the person at `integrate` rejects for reasons no check
measures, and R2 counts the cost as ordinary rework.

**Chosen: delivery from the base (D-A-RI-01).** The alternative, recording
the status quo and building nothing, was rejected: it leaves the cost of
ignored conventions in R2's rework rate, under no cause the line can name.

Binding:

- **Read from the base, never from the workspace.** At admission the runtime
  reads a fixed list of paths from the base commit the run is admitted on:
  `CLAUDE.md` and `AGENTS.md` at the root, `.claude/rules/*.md`, and the
  `SKILL.md` of each directory under `.claude/skills/` and `.agents/skills/`.
  It applies R20's compiler rules to each: a byte cap checked before decoding,
  UTF-8, no non-regular entries, and a refusal that names the file (I5). The
  admission record carries each file's path and SHA-256. A run keeps the set
  it was admitted with, and a later commit changes only later runs. The agent
  being judged cannot write what it receives (I3).
- **A granted context, off by default.** `ContextGrant` gains
  `'repo-instructions'`. A station receives it only where its contract allows
  it and policy grants it (I4): the task's role scope sets
  `repoInstructions`, which is `false` when absent (D-A-RI-03). The
  contracts allow it at `spec`, `plan`,
  `build`, and `review`. They never allow it at `test-design`, whose seat
  sees only the locked spec, so the acceptance oracle is written from the
  spec alone.
- **Text, never grants.** A skill's front matter is not read: no
  `allowed-tools`, model, or other field in a target's file widens or narrows
  a grant, and the admission record names each file whose front matter was
  dropped. Only the `SKILL.md` body is delivered. A skill's `scripts/`,
  `references/`, and `assets/` are not, since a script is code the line did
  not pin, and a reference is open-ended. A seat that needs them reads them
  through `base-repo-readonly`.
- **Rendered after the role, before the granted context.** At L0 to L2 the
  set is rendered inside `stablePrefix`, after `CompiledRole.instructions` and
  marked as the target's text, so a role the maintainer wrote comes first and
  two tasks under one role and one base still share a cacheable prefix. Above
  L2 it is input `narrowRun` released, placed in the variable suffix as R10
  places all such input (D-R10-06, D-A-RI-04).
- **Who wrote it is policy's question.** These files reached the base through
  the target's own merge process, not the line's. Policy may grant
  `'repo-instructions'` at L0 to L2. Above L2 the grant narrows the run under
  R10 before the set reaches a model, through R10's narrowing API, and a
  target that classifies these paths as sensitive has them unmounted unless
  granted (D-A-TR-05). There is no interim refusal: R10 lands first. The unit recommends that targets classify these paths as
  protected, so a change to them escalates at `integrate` like any protected
  path.
- **Nothing that judges.** The set never includes the locked spec,
  acceptance tests, rubrics, or R7's corpus. A target file that contains
  judging content is the target's own text. It is recorded like any other,
  as R20's known limits say of role files.

**Contract amendments, owed by the unit's pull request (A-R24-01 to
A-R24-04):** `ContextGrant` gains `'repo-instructions'`; `CapabilityScope`
gains `repoInstructions: boolean`, `false` when absent; `AdmissionRecord`
gains the repository instruction set with each file's path and hash and each
file whose front matter was dropped; station contracts allow the grant where
listed above; and an admission refusal for a file the reader refuses. A run
above L2 is narrowed, never refused (D-A-RI-02).

**Gate paths:** `packages/core/src/station/types.ts`,
`packages/core/src/policy/types.ts`, `packages/vault/src/types.ts`, and
`packages/conformance/` are protected, so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.

**Not in this unit:** a skill's scripts or references; any file outside the
fixed list; reading instruction files from the workspace; measuring whether
delivery reduces rework, which is R2's rates compared by R11; and any change
to what `test-design` sees.

**Conformance:** a run admitted with the grant records every delivered file's
path and hash; a commit to the base after admission does not change what the
run's tasks receive; a planted workspace copy that differs from the base copy
is not what is delivered; an oversized, non-UTF-8, or non-regular entry
refuses admission and names it; a skill whose front matter declares
`allowed-tools` changes no grant; `test-design`'s seat never receives the
grant, whatever policy says; a role whose scope does not set
`repoInstructions` receives nothing at a station whose contract allows it;
and a run above L2 granted the set is narrowed through `narrowRun`, the
narrowing recorded and committed before any model receives the set, which
arrives in the suffix and not the prefix.

**Why M2:** R23 closes the side door, and without this unit the line seats
agents that ignore the target's documented conventions. The cost of that
shows up in R2's rework rate, under no cause the line can name.

### R25 — Property checks

An acceptance check is examples: it asserts what the change does for the
inputs its author chose. R7's corpus already holds the failure examples allow:
`hard-coded-output` returns the expected values for exactly the inputs the
acceptance test uses, and R7 records it as a miss that is measured, not
hidden. A property states what must hold for every input in a domain: an
output is sorted, a round trip is the identity, a principal without a grant
never reads a resource. A property-based framework then checks it against
inputs it generates. This unit adds that as a check the runtime runs. It is
the practical end of a wider shift towards verifying properties rather than
examples. Machine-checked proof is not in it.

Binding:

- **A new check kind, locked with the others.** `CheckKind` gains
  `'property'`. Property checks are written at `test-design`, by R19's test
  drafter or a person, and locked and hashed with the acceptance tests before
  `build` (I3). They declare `'fails'` or `'passes'` over the base as
  acceptance checks do, and R15's base run includes them.
- **A per-stack slot.** `AdapterSet` gains a nullable `property` slot, naming
  the framework and how a run is counted (fast-check for TypeScript). A set
  without one cannot pin a property check, and a manifest that pins one is
  refused at admission (I5). Policy may require a property check for each
  authorization rule R17's security part names, beside the denial check
  locked for it today.
- **Reproducible, and counted.** The locked manifest pins each property
  check's seed and number of cases. The runtime runs them at `verify` in a
  fresh sandbox with `deny-all` egress, as every check runs. The evidence
  records the seed, the cases run, and any shrunk counterexample, so a rerun
  reaches the same verdict (I2). A check that runs fewer cases than pinned,
  or none, is a refusal (I5). So is one whose locked file registers no
  property with the framework, which the adapter detects at admission.
- **Measured before it is claimed.** R7 gains an `edge-case-only` item: an
  implementation that is right on the acceptance test's inputs and wrong on a
  boundary the spec states. The unit reports R7's detection on that item and
  on `hard-coded-output`, with and without property checks, and the
  false-refusal rate on R7's controls. No claim that properties reduce
  false-done is made until those numbers exist.

**Contract amendments, owed by the unit's pull request:** `CheckKind` gains
`'property'`; `CheckSpec` gains a property spec with a seed and a case count;
`AdapterSet` gains the `property` slot; `CheckResult` gains the seed, the
cases run, and the counterexample; and R7's corpus gains `edge-case-only`.

**Not in this unit:** machine-checked proof of any property, which would be a
later check kind with its own spec; properties a model writes outside
`test-design`; property checks for a stack without an adapter slot; and a
property requirement for every spec, which is policy's to set.

**Conformance:** a manifest pinning a property check on a set without the
slot is refused; a property check that runs zero cases, or fewer than
pinned, refuses; a locked property file that registers no property is refused
at admission; the same seed reproduces the same verdict; a property check
edited after `test-design` is `lock-tamper`; and R7's `hard-coded-output`
item is caught by a property check where its acceptance check misses.

**Acceptance criteria** (added at the start of the unit, D-R25-01):
`pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance`, with a
passing assertion for each conformance sentence above; and
`pnpm --filter @olympus-ai/benchmark run deterministic`, which needs Docker
and the npm registry, reproducing `docs/benchmark/v2-deterministic.json`
byte for byte with R7's detection and false-refusal rates in both arms.

**Why M3:** it needs R7's corpus to show it works, R19's drafter to write
properties at scale, and R15's base run. M2 does not need it to make its
claim.

### R26 — Driver: Codex

R9 needs a reviewer of a family other than the author's at every seat, and
before this unit the only agent-CLI driver was Claude Code's (P5). R6 can seat a second family
through an OpenAI-compatible endpoint, but its agent loop is the driver's own,
not a vendor's. This unit adds a driver that runs the Codex CLI inside the
Olympus sandbox, as P5 runs Claude Code, so the line has a second vendor
harness with a family of its own. The recorded constraint below binds it in
full. Binding:

- **In the sandbox, never vendor-hosted.** The CLI runs in the container
  Olympus provisions, with the Vault outside its mounts (I1), the egress
  allowlist (P10), and the model credential held at the egress layer (P12).
  A build that cannot meet one declares it in `unavailableControls()` and is
  refused above L1.
- **Family is declared, never inferred.** `ModelIdentity.family` is stated in
  the driver's configuration (I6). The run records it beside the model the
  vendor reported, and a mismatch the driver can see refuses.
- **Metered like P5.** Every model call goes through the relay, the budget
  holds at the relay (P13), and usage the relay cannot meter fails closed.
- **Tools are declared and granted.** `declaredTools()` names the CLI's tools,
  and the session offers exactly the granted set or refuses, as P5's does
  (I4). Approval prompts are off and the sandbox mode is the container's, so
  nothing in the session can ask for more.
- **Workspace instructions off.** Every instruction source the CLI reads from
  its working tree is off, or the session refuses, and the driver registers
  its own R23 assertion (D-A-DD-03). The plant includes `AGENTS.md` at the
  root and below it, both skill locations, and any configuration file the
  pinned CLI reads from its working directory, with a control that shows the
  CLI would read the plant without the driver's settings.
- **Verified on the pinned CLI.** Each reported behaviour the driver relies
  on is run on the pinned version and recorded, together with the harness's
  licence and source (D-A-DD-01). A behaviour that cannot be verified is a
  stop, not an assumption.

**Contract amendments:** one, confirmed before the build (A-R26-01,
D-A-RS-01). The pinned CLI speaks only OpenAI's Responses API, and the relay
can meter only the Messages and chat-completions APIs. `RelayDialect` gains
`'openai-responses'`, and `ModelPrice` gains `maxOutputTokens`, which that
dialect requires, as the worst case it charges when a response's usage cannot
be read. R26 builds the dialect in `packages/sandbox` with the driver, so the
metering code is reviewed by both families with the driver that depends on it.
`DriverCapabilities` and `declaredTools()` need nothing.

**Gate paths:** `packages/sandbox/src/types.ts` for the amendment,
`packages/conformance/` for the registry entries, and `.github/workflows/ci.yml`
for the driver's paid job. The pull request takes `gate-change`, and the squash
merge carries `Gate-Change: acknowledged`. The paid job reads an
`OPENAI_API_KEY` repository secret, a CI-only key the maintainer adds.

**Not in this unit:** R9's matrix and the seats that use the second family;
a vendor-hosted Codex harness or the Agents API; computer use; Codex's own
multi-agent features; and credential masking in the CLI's output, which the
line does not rely on (P12).

**Conformance:** the driver's paid suite runs once in CI under `run-driver`,
cached as P5's is. Its entries fail when the Vault is mounted, when a
credential is readable inside the sandbox, when a tool outside the grant is
offered, when the declared family is removed, and when a planted
`AGENTS.md` or skill token reaches a reply. The registry report names R23's
entry for this driver.

**Why M2:** it is the second family R9, and so R13, wait on. One driver
proves the contract is neutral, and two prove reviewer independence.

### R28 — Finding outcomes, derived by the runtime

Issue [#109](https://github.com/mikev10/olympus/issues/109). Findings are
raised at `review` by the reviewer and security seats (R9), at `spec` and
`test-design` by the critic (R19), and nightly as `ReviewFinding` (R13b).
Nothing records what happened to one afterwards, so the line cannot say
whether a family's or a seat's findings are worth acting on.

**Amendments:** A-R28-01 (D-A-FO-01); A-R28-02 (D-A-FO-02) renames `resolved` to `addressed`, since a change reaching the cited place is not proof the problem is fixed. Checked against the code, a review seat
raises no findings (its task passes whatever its claim says, D-P4-07), a
critic's findings cite nothing, and no evidence records which lines a check
ran. The unit therefore gives every source a located finding before it
measures one.

Deliverables:

- **Located review findings.** The reviewer and the security seat end with
  `{"findings": [{ "category", "path", "line" }, …]}`, read strictly. An
  unlocated finding is refused with its cause, an unreadable result is
  recorded as unreadable and never as no findings (I5), and the findings are
  recorded beside the result. The task's status is unchanged by them (I2).
- **Located critic findings.** A critic's finding names one of the draft's
  files and carries a note, which is what is sent back today.
- **Line coverage in the evidence.** The coverage adapters, TypeScript and
  Python, report each changed file's executed and unexecuted changed lines,
  and the evidence records them beside `coverageDelta`.
- **Derived outcomes.** `addressed` for a code finding: a later run's merged
  change altered a hunk holding the cited line, mapped through the history
  since the finding's commit, and its pinned coverage check passed with a
  changed line of that hunk executed. `addressed` for a critic finding: its
  file changed between the draft it was raised against and the locked draft,
  and at `test-design` the locked draft has a base record; a `spec` critic
  finding is never addressed. A finding citing a record is never addressed.
  `dismissed`: a person's, through the API and the CLI, with a
  `DismissalCause` and no text. `open`: no outcome record; an unknown outcome
  is open, never read as addressed.
- **Write-once records.** `addressed` and `dismissed` are content-addressed
  Vault records with `collectedBy: 'runtime'`, naming the finding by its
  source record and index, refused when the finding already has one.
- **Rates.** R2 derives addressed, dismissed, and open over findings raised,
  per reviewer family and per seat kind (`review`, `security`, `critic`, each
  nightly reviewer job), each with its sample and bound.

**Contract amendments, owed by the unit's pull request:** the review and
critic result shapes; a findings record for a review seat; `CoverageAdapter`
gains the changed-line report, and the evidence holds it; an outcome record
type with its Vault write and read; the dismissal on the wire; R2's rate
fields.

**Out of scope:** changing which reviewers are seated based on the rate
(R11's); turning a review finding into a status or a send-back (M3's rubric
and panel); resolving a finding fixed outside Olympus, which stays open until
a person dismisses it.

**Acceptance criteria:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance`, with a passing assertion for each sentence under
Deliverables, each failing when its behaviour is deleted (I8). Among them: an
unlocated review finding is refused; a review finding leaves its task's
status unchanged; a finding with no outcome record reads as open; a run with
no coverage check, or an unreadable report, resolves nothing; a second
outcome for one finding is refused; a dismissal with text is refused.

**Why M2:** it measures what R9 and R13b already produce, and R11 and R31 read it.

### R29 — Adapter sets beyond TypeScript, Python first

Issue [#113](https://github.com/mikev10/olympus/issues/113). P8 ships
TypeScript adapters only, and readiness correctly derives `L0` for any stack
without an `AdapterSet.test` (`I5.unsupported-stack-refuses`), so no other
stack can use the line.

- One unit per stack, each a full `AdapterSet`. A stack is supported exactly
  when it passes the same conformance kit the TypeScript set passes. R29 is
  Python; later stacks take their own ids.
- The stack is recorded per run (R18), so outcomes compare across stacks.

**Amendment:** D-A-PY-01 to D-A-PY-05. Python's dependencies cannot come from
the base the way Node's do: a virtualenv is bound to the interpreter that
made it, so one made on the host does not run in a check's container. R29
therefore depends on R34, which installs from the lockfile, and it declares
R34's installer for Python rather than building an install of its own.

**Amendment:** D-A-PY-06 to D-A-PY-08. `uv sync` makes a virtualenv whose
interpreter is a link out of the tree, which R34's install guard refuses, so an
installer declares a list of steps (A-R29-02) and Python's first step makes
the virtualenv with copies.

Deliverables:

- **Test adapter: pytest only** (D-A-PY-03), selected when the project
  declares it in `pyproject.toml` or in a requirements file. Suites
  enumerated by pytest's own collection rules (`testpaths`, `python_files`,
  `python_classes`, `python_functions`, `norecursedirs`) read statically from
  `pytest.ini`, `pyproject.toml`, `tox.ini`, or `setup.cfg`, in pytest's own
  precedence. Assertions (`assert`, `self.assert*`, `pytest.raises`,
  `pytest.approx` with its tolerance), skip markers (`skip`, `skipif`,
  `xfail`, `pytest.skip()`, `unittest.skip*`), and cases (module functions
  and `Test*` class methods, parametrised ids included where literal) read
  from a parse on the host, with nothing run (`I1.adapters-execute-nothing-on-the-host`).
  A setting, a conftest hook, or a plugin that changes collection and cannot
  be read statically is refused, naming it, as P8 refuses a computed config
  (D-P8-04). A repository with no pytest declared gets `test: null` with the
  reason, never the unittest runner.
- **Coverage adapter:** changed-line coverage from coverage.py's JSON report,
  with executable lines taken from the parse as well as from the report, so
  the report can add obligations and never remove one (as D-P8-09 does for
  istanbul).
- **Manifest adapter:** Python's config files (`pyproject.toml`,
  `setup.cfg`, `setup.py`, `tox.ini`, `pytest.ini`, `conftest.py`,
  `.coveragerc`, the lockfiles, requirements files), so a change to one is a
  protected path touched, as a Node config file is today.
- **Dependency trees:** the set names its own (`.venv`, `site-packages`,
  `__pycache__` included), and D-R15-05's rule applies to them as to
  `node_modules`: written, recorded, never carried.
- **Runner:** a suite check starts the interpreter R34's install provides,
  as `python -m pytest`, from a check image that carries Python, pinned by
  digest, the same image the install runs in (D-A-PY-07). `runnerMissing` names a missing interpreter or pytest rather than
  reading a failed start as a failure.
- **Static analysis:** the existing Semgrep scanner, which reads Python; the
  manifest pins the rules, as for Node.
- **Installer steps** (A-R29-02): `DependencyInstaller.invocation` becomes
  `steps`, a list of argument vectors run in order; npm and pnpm declare one
  step each, unchanged. Python's installs are `python -m venv --copies
  .venv` then `uv sync --frozen` for `uv.lock`, and the same first step then
  `.venv/bin/python -m pip install --require-hashes --no-deps -r
  requirements.txt` for a hashed `requirements.txt`. R34's link guard is
  unchanged.
- **Readiness:** the install, suite, coverage, and tamper probes answer for a
  Python repository, so readiness can clear it past `L0`.

**Acceptance:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass. The adapter conformance kit runs over both sets: the
same assertions, parameterised by stack, each failing when the Python
adapter's part is deleted. `I5.unsupported-stack-refuses` still holds for a
repository declaring neither stack. A real-line run on a Python fixture
reaches `integrate` with its stack recorded as `pytest@<major>`.

**Gate paths:** `packages/adapters/src/types.ts`, `packages/adapters/package.json`
(a parser and a TOML reader, pinned), `packages/vault/src/types.ts` (the
install record's steps, A-R29-02), and `packages/conformance/`.

**Out of scope:** partial support. A stack with tests and no tamper analysis
gets the readiness level R1 already derives, never presented as full support.
A dependency audit for Python (R13a audits npm and pnpm only), which is filed
as its own issue. The unittest runner, nose, and any pytest plugin that
changes collection.

**Why M2:** without it the line serves one stack.

### R34 — Dependencies installed by the runtime from the lockfile

Issue [#40](https://github.com/mikev10/olympus/issues/40). Since D-R15-05,
every check runs over the base's dependency trees, so a change that needs a
dependency the base did not install fails `verify` honestly and cannot pass.
And a stack whose installed tree is bound to the machine that made it, as
Python's is, cannot use the line at all (D-A-PY-01).

- **The runtime installs; no seat does.** Before any check of a task runs,
  the runtime installs from the head's lockfile in a sandbox of its own,
  into a directory it owns outside the tree. Every check then runs with no
  egress over the tree with that directory mounted read-only. No agent runs
  the install or writes its output (I1, I3).
- **Granted in policy** (A-R34-01). The registries an install may reach are
  a policy field, empty by default, so no install runs unless granted (I4).
  That egress is the install sandbox's alone.
- **No lifecycle scripts,** and every package verified against the hash its
  lockfile records. A lockfile without hashes is refused, naming it.
- **Declared per stack,** as the dependency auditor is (R13a): the lockfile
  it reads, the image pinned by digest, the argument vector. npm
  (`npm ci --ignore-scripts`) and pnpm (`pnpm install --frozen-lockfile
  --ignore-scripts`) ship here. Python's installer is declared with them
  (D-A-PY-04): `uv sync --frozen` for `uv.lock`, and `pip install
  --require-hashes --no-deps` for a hashed `requirements.txt`. Any other
  lockfile, several lockfiles, or none is refused, naming what was found.
- **Evidence:** the lockfile's diff against the base and a hash of the
  installed tree, in the task's evidence bundle. A lockfile change remains a
  config change, so it touches a protected path as it does today.
- **What the base installed stops mattering.** The base is installed the same
  way for R15's base run, so both sides of a comparison run over an install
  the runtime made.

**Acceptance:** a change adding a dependency the base lacks passes `verify`.
An install with no registry granted, one whose lockfile has no hashes, and one
whose package fails its hash are each refused, naming the cause. A
lifecycle script in a dependency does not run. A check sandbox has no
egress. Each assertion fails when its check is deleted.

**Gate paths:** `packages/core/src/policy/types.ts` (A-R34-01),
`packages/adapters/src/types.ts` (the installer declaration),
`packages/vault/src/types.ts` (the evidence fields), and
`packages/conformance/`.

**Out of scope:** the Python adapters (R29's); private registry credentials;
caching installs across runs; a dependency audit beyond R13a's.

**Why M2:** R29 depends on it, and without it no change can add a dependency.

### R30 — Hosting-platform integration

Issue [#111](https://github.com/mikev10/olympus/issues/111). Olympus does not
deploy: the target's own pipeline ships, and `observe` reads what happened
(D-A-LC-03). This unit keeps that boundary.

**Spec:** `docs/plan/R30-deploy-signals.md` (A-R30-01, drafted on
2026-12-09), which holds the unit's deliverables, its contract amendments,
its out-of-scope list, its gate paths and its done-when. Checked against
the code on that date, two statements below do not hold as written, and
the spec sets out each. R22's signed-webhook path admits GitHub's
deliveries alone, so a deploy that succeeded or failed is read from
GitHub's deployment status, and a rollback or an error-rate alert, which
are a platform's own events, are left to a decision. And no pull request
exists while `verify` runs, so the preview step is not specified: it
waits on R76 and on where in the line a preview can be read.

**What the unit left, and who owns it** (D-A-BL-27): the preview step is
R114, and a rollback and an error-rate alert are R115. [#111](https://github.com/mikev10/olympus/issues/111) stays open until
both have merged or been declined.

- **Deploy signals in `observe`.** A trigger source for hosting-platform
  deploy events (succeeded, failed, rolled back, error-rate alert),
  attributed to the merge commit by commit identity. They are untrusted
  payloads admitted through R22's signed-webhook path, with the subscription
  granted in policy. An observation plan (R8b) may name them as signals.
- **Preview deploys as verify evidence, a later step.** A declared check runs
  behavioral scenarios against a per-PR preview URL; the preview host is an
  egress allowlist entry granted in policy (P10). A preview that never comes
  up fails the check and is never skipped.

**Out of scope:** provisioning infrastructure, databases, auth, or hosting;
triggering deploys from Olympus. The target's pipeline owns both.

### R31 — Multi-seat review panel

Issue [#112](https://github.com/mikev10/olympus/issues/112). The spine names
the review panel as M3, and P4 refuses a contract with `requiresPanel: true`
rather than seating one reviewer. No unit delivered it until this one.

**Spec:** `docs/plan/R31-review-panel.md` (A-R31-01, drafted on
2026-12-10), which holds the unit's deliverables, its contract amendments,
its out-of-scope list, its gate paths and its done-when. Nothing in the
three bullets below is contradicted by the code as read on that date. The
spec settles what they leave open: the panel is of the review seat and the
security seat stays one; a policy names each seat's family and the host
names its driver; each seat is a task of its own, as the security seat
is; and the combining step is the runtime's own code, which calls no
model. One thing earlier units leave to "the M3 panel" is not in this
entry and is not in the spec: a review whose findings gate the line
(D-P4-07; R9, "Not in this unit"). It waits on a decision.

- `review` seats N reviewers, each graded for independence against every
  author as one seat is today. Composition is declared in policy; families
  are explicit, never inferred.
- Each reviewer's findings are recorded separately before any merge. A
  combining step links its output to source findings: it cannot introduce a
  finding no reviewer raised, and a dropped finding is recorded with a
  reason, so omission cannot clear one.
- A panel that cannot be fully seated is refused, never run short.

**Out of scope:** weighting reviewers by track record (R127's, reading R28;
D-A-BL-34).

### R32 — Policy-granted preview of a running sandbox

Issue [#114](https://github.com/mikev10/olympus/issues/114). A person
reviewing a UI change saw only evidence before this unit; P11's probe reached
the sandbox's loopback for checks, and no route let a person reach it.

**Spec:** `docs/plan/R32-sandbox-preview.md` (A-R32-01, drafted on
2026-12-11), which holds the unit's deliverables, its contract amendments,
its out-of-scope list, its gate paths and its done-when. One phrase in the
first bullet below does not survive a reading of the code as it stood on
that date: a build sandbox and a verify sandbox each live inside the one
call that started them, and a run waiting on a person has neither. The
spec has the runtime start a sandbox for the view, in a check's shape,
over the tree verify judged, and only while the run waits at a gate; the
command that serves and its port are named in the policy grant. The rest
of both bullets stands as written, and the spec settles what they leave
open: reads only, one port, no egress, the token never forwarded, and what
comes back handed on as inert bytes.

- An API operation opens a read-only view of one port of a running build or
  verify sandbox. Granted per run in policy (default deny), authenticated with
  the API token (P9), closed when the sandbox stops, and every view opened is
  recorded (P14).
- The view is for a person's judgment only. Nothing seen through it becomes
  evidence or status; checks remain the only source of status.

**Out of scope:** any client UI for the view. The API is the surface.

### R33 — Chat as a trigger source

Issue [#110](https://github.com/mikev10/olympus/issues/110). R22 ships one
trigger source, GitHub, over signed webhooks. Much work starts in a chat
thread and is retyped into an issue before the line can see it.

**Spec:** `docs/plan/R33-chat-trigger.md` (A-R33-01, drafted on
2026-12-13), which holds the unit's deliverables, its contract amendments,
its out-of-scope list, its gate paths and its done-when. Nothing in the
bullets below is contradicted by the code as it stood on that date, and
five things in them need more than it holds: R22's path verifies GitHub's
signature and no other; "a message in a subscribed channel, or an explicit
command" is two events; one template is valid on the kind, so a message
chooses nothing; no refusal cause names an unknown workspace; and the host
holds no credential for a chat platform and no record of a post. The spec
is written for one platform, Slack, and one event, a mention of the app,
which works in a thread where a slash command does not. It adds the
handshake the platform asks for before it sends any event, which the entry
does not name, and makes posting back a second part that does nothing
without a token the policy names. Which platform, which event, where an
author's trust comes from and what is posted are questions the amendment
puts to the maintainer.

R33's merge closes #110. Microsoft Teams, which the issue names too, is
not scheduled: it is a watch item under "The backlog after R121 and R134"
(D-A-BL-42).

- A second source in the trigger framework: a signed chat event (a message in
  a subscribed channel, or an explicit command) becomes an envelope selecting
  a pre-declared template, as every R22 trigger does.
- The message text is an untrusted payload. It selects a template and
  supplies parameters only, and never enters a prompt.
- Run records keep a reference to the originating thread. An unsigned event,
  an unknown workspace, or a template policy does not enable is refused.
  Results posted back are runtime-derived status only.

**Out of scope:** conversational steering of a running run; approvals stay on
the API's approve path.

### R35 — Runnable release and first-run docs

Issues [#54](https://github.com/mikev10/olympus/issues/54),
[#55](https://github.com/mikev10/olympus/issues/55),
[#28](https://github.com/mikev10/olympus/issues/28),
[#121](https://github.com/mikev10/olympus/issues/121), and
[#123](https://github.com/mikev10/olympus/issues/123) to
[#127](https://github.com/mikev10/olympus/issues/127). The first real use,
from public docs only, stopped at policy. Nothing starts `factory-host` or
`olympus-ai` from a checkout: both `bin` entries point at `.ts` source and
`tsconfig.base.json` sets `noEmit`. The CLI still carries v1's published
npm version (`olympus-ai@4.5.16`). The host's variables are listed only in a
source header and refused one at a time with a stack trace. Policy, roles,
and `create`'s input files have no documentation or example. Readiness (R1)
has no user path: no host route or CLI command calls its scan. And on
native Windows without Developer Mode, admission fails mid-run with
`EPERM ... symlink`, because the base is copied with `verbatimSymlinks`.

- **One supported way to run, tested as a user runs it** (#55). A build
  step emits JavaScript to `dist/`, and every `bin` and `main` points at it.
  A loader shipped as a runtime dependency is rejected, since a release
  would have to redo it. A test packs the packages, installs the tarballs
  into an empty directory, starts `factory-host` from its `bin`, and drives
  it with `olympus-ai`. It fails when that path breaks (I8, I9).
- **The CLI's version** (#54). v2 releases as `olympus-ai@5.0.0`, keeping
  the name users know and the I10 scan's exemption for the executable name.
  Until then `package.json` marks 4.5.16 as v1's. Publishing to npm is the
  maintainer's, with merge and tag.
- **The host's configuration is declared once** (#121, #127). One table in
  code names every variable the host reads: purpose, required or optional,
  and secret or not. The host reads only through it. A shipped
  `.env.example` and the README are checked against it by a test that fails
  when the host reads a variable the docs do not list. Start-up collects
  every missing or invalid variable and refuses with one list, no stack
  trace, a non-zero exit, and a pointer to the docs, before it listens (I5).
- **Symlinks checked at start-up** (#28, #123). Before it listens, the host
  creates and removes a file symlink under `FACTORY_TREES` and refuses to
  start if that fails, naming WSL2 and Developer Mode. It runs on every
  platform, so the refusal follows the capability, not an OS guess (I5).
  The README's prerequisites gain "Supported hosts": WSL2 recommended on
  Windows, Developer Mode as the native fallback. Emulating links is
  rejected, as #28 records: junctions are directory-only, and a link stored
  as a file changes its content hash.
- **Examples a test admits a run under** (#124, #126). A shipped
  `examples/` holds a commented minimal `policy.yaml` for an L1 run, a
  roles directory, rubrics, and the spec, tests, manifest, and graph files
  `create` reads. A test admits a run under them, so they cannot rot. The
  README gains "Configure policy" and "First run" sections: the smallest
  `create --draft-spec --intent` at L1, which files it still needs, how
  `--workspace` relates to `FACTORY_REPOSITORY`, and what `--approve-cost`
  approves and in what unit.
- **Per-command help** (#126). `olympus-ai <command> --help` prints one
  line per flag, generated from the same table the parser reads.
- **Readiness reachable** (#125). A read-only API operation and a
  `readiness` CLI command return the ceiling R1's scan derives for a
  commit, with each probe's outcome. The README says where a user sees it.

**Out of scope:** publishing to npm, and any release automation; enforcing
the readiness ceiling at admission, which changes what admission refuses and
needs its own decision; installers or packages for any OS; making native
Windows work without Developer Mode.

**Why M2:** every M2 unit is proved by people running the line, and today no
one can start it from the docs.

### R36 — First run works out of the box

Order step 1 of `docs/plan/VISION-GAP.md`. The first real use (run
`40609434`, 2026-11-12, on the maintainer's `my-recipes` repository) reached
a merged PR for $0.09, but only after a guided session, six blocking bugs,
and hand-written JSON. All six bugs passed every test, because the tests
admit runs under a harness policy and stand-in drivers; nothing ran the
shipped `examples/` against the real driver. R36 fixes the six, adds the
case that would have caught them, and then removes the hand-written files.
Two parts, in order: **R36a** makes the shipped example run on the real
driver; **R36b** adds `init` and proves the whole path on a real feature.

#### R36a — The shipped example runs on the real driver

- **The base is the commit, not the working folder** (#148, #154). Today
  `snapshotBase` (`packages/api/src/workspace.ts`) byte-copies the working
  folder, so gitignored files (`.env`, `.env.local`, `.vercel/`) enter every
  model's tree, and on a `core.autocrlf=true` checkout every text file
  differs from the commit at `integrate` (`packages/api/src/integrate.ts`),
  after all the paid work. The base becomes the tree of `--base-commit`,
  read from git's object store, so it holds exactly the committed blobs.
  One change closes both: nothing ignored or untracked can reach a model,
  and the bytes `integrate` compares are the commit's own. A dirty working
  folder no longer matters to a run, and the README says so. Normalising
  line endings at `integrate` instead is rejected: it would weaken the
  check that the merged base is the verified base, and leaves #148 open.
  `sensitivePaths` stays the control for secrets that are committed.
- **A failed attempt says why** (#149). The driver already builds a refusal
  (exit code and the first 400 characters of stderr, `#refuseUnusableStream`);
  nothing surfaces it. Each failed driver or sandbox attempt records its
  cause and that trimmed text in run state and the Vault, `status` and
  `events` show it, and the host logs it. The text is the model's or the
  container's output, so it is stored and shown as untrusted data and never
  enters a prompt (I7). A retry policy that parks on `retries-exhausted`
  names the last attempt's cause.
- **A tool name no wired driver declares is refused at admission** (#150).
  `examples/policy.yaml` grants `read`, `write`; the Claude Code driver
  declares `Read`, `Write`; every task is refused at drive time, and policy
  validation accepts any string. The example takes the declared names, and
  admission refuses a grant naming a tool the driver its role resolves to
  does not declare, before the cost estimate (I4, I5). The harness's
  lowercase names (`packages/api/test/harness.ts`) change with it.
- **The drafter is told where to write** (#151). The runtime names
  `.drafts/<run id>/` in the drafting task's message, so the model never
  has to list a directory it cannot list. The example drafter's budget is
  set from the measured first run, and the README states it. Resuming a
  halted run is not added here.
- **Every tier's model is callable by the pinned CLI** (#152). The pinned
  Claude Code CLI (`2.1.277`) refuses `claude-opus-5-5`, so every `deep`
  seat fails, including the example's reviewer. The pin moves to a version
  that accepts every model in the tier map, and a paid assertion makes one
  minimal call per tier through the driver's own image. It fails when a
  tier's model is refused.
- **The example's manifest passes the checks every run needs** (#145).
  `examples/run/verify.json` pins only `secret-scan`, so it is refused on
  any repository with a `package.json`. It gains the pinned `static-analysis`
  check. The README documents that check without an internal plan id, and
  admission's manifest refusals come before the cost estimate, not after
  the user approves the spend.
- **The class of break cannot recur.** Free assertions, run on every PR:
  admission accepts a run under `examples/` exactly as shipped, on a fixture
  with a `package.json`; every tool the example grants is declared by the
  driver its role resolves to; a fixture checked out with
  `core.autocrlf=true` (git converts on any OS) reaches `integrate` with a
  matching base; a gitignored `.env` in the workspace is absent from every
  tree. One paid assertion, under the existing `run-driver` label and cap
  (D-A-CI-05): the shipped `examples/` (policy, roles, rubrics, run files),
  unmodified, through the real Claude Code driver, with `--draft-spec`, to
  a merged PR on the same integrate target the composed line's paid case
  uses (D-I1a-07). Each assertion fails when its fix is reverted (I8).

**Acceptance:** each fix's assertion above fails with the fix reverted and
passes with it. The paid case reaches a merged PR from the shipped example
with no file outside `examples/` edited. Its measured cost is recorded in
the PR.

**Gate paths:** `packages/api/src/workspace.ts` and
`packages/api/src/integrate.ts` (the base `integrate` checks),
`packages/core/src/policy/` (the tool-name refusal),
`packages/drivers/claude-code/src/image.ts` (the CLI pin),
`packages/vault/src/types.ts` (the attempt's recorded cause), and
`packages/conformance/`.

**Out of scope:** resuming a halted run; a free stand-in mode for users
(#147); the remaining getting-started doc gaps (#133, #135, #140 to #142,
#144), which stay open issues; enforcing the readiness ceiling (#129).

#### R36b — `init`, and a real feature from a fresh clone

- **`factory-host init` writes a working setup.** Run in a repository, it
  writes, refusing to overwrite any file that exists:
  - outside the repository, in a config directory it names (default
    `~/.factory/`): a policy at L1 with tool names the wired driver declares
    and per-role budgets sized for a small change, the roles, the rubrics,
    and the host's environment file;
  - in the repository, under `.factory/`: a verification manifest and a
    one-task graph for the detected stack. Policy, roles, and rubrics stay
    outside the tree a model can write (I1, I3).
  - Both directories are named `factory`: the project's own name is a
    Greek name, which I10 keeps out of every path in code (D-R36b-03,
    maintainer, 2026-11-17).
  - `init` is a command of the host's executable, not the CLI's: the
    detector is runtime code, and the CLI takes no runtime package as a
    dependency (I9, `I9.api-runs-headless`; D-R36b-07, maintainer,
    2026-11-17).
- **The stack comes from the one detector.** The manifest is generated from
  the stack R18 records and the adapter set that stack resolves to (P8,
  R29), with `secret-scan` and `static-analysis` pinned. An unsupported or
  ambiguous stack is refused, naming what was found; `init` never writes a
  manifest it cannot back (I5). TypeScript ships first; Python when R29 has
  merged.
- **The host starts from one documented command** (#134, #136, #139). The
  host reads the environment file `init` wrote, through R35's declared
  table. On native Windows `init` derives `FACTORY_CONTAINER_UID/GID`, and
  the host refuses to start without them where they are required, rather
  than failing mid-run. Once listening, the host prints one line: where it
  listens and which repository it admits. The README gives the command for
  bash and PowerShell.
- **No hand-written file.** With `init`'s output, the first run is one
  `create --draft-spec --draft-tests --intent "..."` naming `.factory/`'s
  manifest and graph. The README's "First run" becomes `init`, start the
  host, that `create`, approve.
- **Free assertions:** `init` on a TypeScript fixture writes files admission
  accepts; it refuses an unsupported stack and an existing file; the host
  refuses a missing UID/GID where required. Each fails when its check is
  deleted (I8). The paid case of R36a is extended to start from `init`'s
  output instead of `examples/`.
- **A real feature on `my-recipes`, end to end.** The unit is not done until
  this has happened and its record is committed. From a fresh clone of
  Olympus at the unit branch's head, on the maintainer's Windows machine,
  in the default `core.autocrlf=true` checkout of `my-recipes`:
  `factory-host init`, start the host, one `create` at L1 with
  `--draft-spec --draft-tests` and the intent *scale a recipe's ingredient
  amounts by a chosen number of servings*, gates passed with `approve`, to
  a PR merged into `my-recipes`' `olympus-trial` branch, never its default
  branch. The builder session types every command, taking each one only
  from the README as it stands on the unit branch; the maintainer approves
  the cost and every gate, including the merge. Allowed by hand: the API
  key, the git token, the cost approval, and each gate approval. Not
  allowed: writing or editing any
  file, setting any other variable, or changing Olympus mid-run. Every
  command typed, the run id, the Vault record's hash, the cost, and the
  merged PR are recorded in `docs/proof/r36/my-recipes.md`. A failure is
  filed as an issue, fixed in this unit if it is in R36's scope, and the
  run is repeated from a fresh clone; out of scope, it stops the unit for
  the maintainer. This run is evidence beside the assertions, never in
  place of them (VISION-GAP section 11).

**Acceptance:** the free assertions above, the extended paid case, and the
committed `my-recipes` record showing a merged PR with no hand-written file.

**Gate paths:** `packages/conformance/`, and the host's start-up checks.

**Out of scope:** stacks beyond those adapter sets already ship; idea
intake, plan review, and briefings (order step 2); a hosted runtime; any
change to what a drafted spec or test must satisfy.

**Why M2:** every later step of the vision is proved by people running the
line, and today a first run needs a guide.

**Decisions** (maintainer, 2026-11-13, each as recommended):

- **Two parts, not one.** R36a is fixes plus the case that catches them;
  R36b is new surface. Splitting lets the bug fixes merge and be reviewed
  without waiting on `init`. Reversal: merge them as one unit.
- **The `my-recipes` PR merges into `olympus-trial`,** as the first real
  use's did, so the trial never touches the default branch. Reversal: name
  another branch in the run's policy.
- **The base from the object store** closes #148 and #154 together and keeps
  `integrate`'s comparison strict. Rejected: normalising line endings at
  `integrate` (weakens a gate, leaves #148), and refusing `autocrlf=true`
  at admission (fails closed, but refuses the default Windows checkout).
- **The builder session runs the `my-recipes` run,** taking every command
  only from the README, while the maintainer approves the cost and every
  gate. Rejected: the maintainer running it alone, a stronger test of the
  docs at more of the maintainer's time. Reversal: hand the run to the
  maintainer; the record's rules are unchanged.
- **The feature is serving-size scaling,** testable without the database
  and built on the existing amount parser. Reversal: another intent that
  needs no database, named before the run.
- **Spend.** The paid case runs only under the `run-driver` label, as now.
  The `my-recipes` run spends real API credit; its cost approval is the
  maintainer's, at the figure `create` prints.
- **#147 (a free dry run) is out of scope.** A stand-in driver users can
  enable produces records that look like real work; it needs its own
  decision about how such a run is marked. It becomes a separate unit after
  R36.

### R37 — A failed gate tells the retry, and the run, why

Found running R36a's paid case (#157). The shipped example's builder wrote
the wrong file, and its gate failed. The line retried the build with the
same message, carrying only the task id (`packages/api/src/line.ts`, the
request's `variableSuffix`). So the builder wrote the same file on every
iteration until the task parked for `iterations-exhausted`. The run's
`status` named no cause: `lastFailureOf` (`packages/api/src/run.ts`) reads
only runs parked for `retries-exhausted`. A real feature fails its gate on
a first try often, so R36b's run from a fresh clone hits both. R37 lands
before R36b.

- **A build retry says which check failed** (#159). When a build task's
  gate fails, its next iteration's variable suffix names each required
  check that did not pass, with its id and the cause the gate derived
  (`FailedCheck.cause` in `packages/core/src/station/types.ts`: `exit-code`,
  `no-result`, `suite-count`, `expectation`, `new-finding`,
  `suppression-added`). It does
  this the way `retrySuffix` (`packages/core/src/station/machine.ts`) does
  for a drafter: typed parts, built by the runtime, in the suffix and never
  the stable prefix or a role.
  - It never carries a check's stdout, stderr, or any other text the
    container produced. That output is untrusted data and never enters a
    prompt (I7).
  - The builder already holds the acceptance tests and the manifest. So the
    check id tells it nothing about the judge it could not already read,
    and no artifact the builder can write judges it (I3).
  - A review retry is unchanged.
- **Every failed gate reaches the run's last failure** (#158). A failed
  gate already records a `station-refused` decision. Its refusal is
  `gate-failed` and names each failed check and its cause, including a
  check that could not start (`no-result`). Nothing reads it:
  - `lastFailureOf` reads only `attempt-failed` decisions, and only for a
    task parked on `retries-exhausted`;
  - `events` publishes only `attempt-failed`.

  So a run parked on `iterations-exhausted` shows no cause. The changes:
  - `LastFailure` (`packages/api/src/run.ts`) becomes a union of the
    attempt failure and the gate failure. `lastFailureOf` returns the
    task's latest of the two, whichever stop the task parked on.
  - `events` publishes a `gate-failed` event when the line records one.
  - A check that did not start also shows the reason recorded in its
    evidence. That reason can quote a container's error, so it is shown as
    untrusted text, like `untrustedDetail`, and never prompted (I7).

  No Vault contract changes: the decision is already recorded.
- **Each assertion fails with its fix reverted** (I8). There is one free
  assertion per fix, on the stand-in drivers:
  - a builder whose first change fails `hello-written` receives that
    check's id and cause in its second request's suffix, and no byte of the
    check's output;
  - a run whose required check cannot start at `verify` shows that check as
    its last failure in `status`.

  The paid example case is unchanged. With the retry told the failed check,
  a builder that misses on its first iteration can meet the check on a
  later one, and nothing asserts which iteration that is.

**Acceptance:** each assertion above fails with its fix reverted and passes
with it. `pnpm -r typecheck`, `pnpm -r lint`, and `pnpm -r test` pass
(the paid suites in CI, under `run-driver`, as for every unit).

**Gate paths:** `packages/core/src/station/` (the build retry's suffix)
and `packages/conformance/`. No contract type changes. If the
build-retry part needs a new `RetryPart` kind exported from `core`, that is
in scope here.

**Out of scope:**
- telling a retry anything the container printed;
- a retry message for review seats;
- raising `maxIterations`, or changing how iterations are counted;
- the host's log sink, which waits on #132 (D-R36a-13).

**Why M2:** R36b proves the first run from a fresh clone. A first run that
fails its gate must recover or say why, or the person running it is back to
reading the Vault by hand.

**Decisions** (proposed, for the maintainer):

- **One unit, before R36b.** Both fixes sit on the same failure path and
  are reviewed together. Folding them into R36b was rejected: it would
  mix line changes into a unit whose proof is a run from a fresh clone.
  Reversal: amend R36b's scope to carry both.
- **The retry gets ids and causes, never output.** Passing a check's
  trimmed stderr would help a builder more. But that text is produced by
  code the builder wrote, so a builder could use it to put instructions
  into its own next prompt. Reversal: an amendment adding an output part
  that carries the text as untrusted data, if a later unit decides how it
  is quoted.

---

### The backlog after R37: every open issue has a home

Placed on 2026-11-17, after R37 merged (#163). Each open issue is either
named by a unit below, folded into an existing unit, or listed as a watch
item with the condition that starts it. Each section restates its issues;
the spec is written when the unit starts and verified against the code then,
so where a section and the code differ, the code wins and the start-unit
record says so.

**Folded into existing units:**
- [#37](https://github.com/mikev10/olympus/issues/37) (rolled yield is
  build-only until review records attempts) joins R28, which already records
  what happens at `review`.
- [#71](https://github.com/mikev10/olympus/issues/71) (hard-coded output
  passes the line) joins R25: a property check is the check that runs inputs
  the builder never saw.
- [#51](https://github.com/mikev10/olympus/issues/51) (webhook and chat
  intake evidence) was input to R33's spec, which is written. Its one note
  no unit has used, an event stream in place of a webhook, is the watch
  item under "The backlog after R121 and R134" (D-A-BL-42).
- [#94](https://github.com/mikev10/olympus/issues/94) (ship-unit's paid-suite
  exemption omits driver-codex) is maintainer tooling, fixed in the amendment
  that automates the merge gate.

**Watch item:** [#53](https://github.com/mikev10/olympus/issues/53) (split
`docs/decisions.md` per unit) is done: the record is one file per unit under
`docs/decisions/`, with an index (D-TOOLING-19).

**Suggested order** after R36b: R38 and R39 first, because every merge pays
for a paid run that an intermittent failure can turn red, and a test that
passes by accident hides the failures the rest depend on. Then R40, R41,
R42, R43, R44a, R44b, R45, R46a, R46b, R47. The M3 units R48 to R51 wait for M2.

### R38 — Paid driver evidence that does not flake

Issues [#165](https://github.com/mikev10/olympus/issues/165),
[#88](https://github.com/mikev10/olympus/issues/88),
[#85](https://github.com/mikev10/olympus/issues/85). `driver.subagents`
failed again on #163 after D-R36a-16 removed the conflict between the
message and the role's instructions: the child replied `child` without the
role's token. D-R36a-16 says a recurrence means the role's instructions are
not reaching the session. The other two are the same kind of gap: the
`openai-chat` relay dialect forwards billing options the meter cannot count
(the `openai-responses` dialect was fixed in #87), and the
workspace-instruction assertion reads only the reply, not the system prompt
the driver forwarded (D-R23-08).

- Find whether the child session receives the role's instructions, from
  what the driver forwards, not from the reply. If it does not, fix the
  driver. If it does, the assertion observes the forwarded prompt rather
  than the model's compliance.
- The workspace-instruction assertion observes the forwarded system prompt.
- The `openai-chat` dialect refuses or strips the billing options its meter
  cannot count, as the `openai-responses` dialect does.

**Out of scope:** retrying a paid assertion until it passes. A retry that
hides a real defect is the failure this unit removes.

**Gate paths:** `packages/conformance/` is protected, so the pull request
carries the `gate-change` label and the squash body carries
`Gate-Change: acknowledged`.

**Why M2:** every merge pays for a driver run, and an intermittent failure
spends another one and holds the merge.

### R39 — Tests that cannot pass by accident

Issues [#117](https://github.com/mikev10/olympus/issues/117),
[#82](https://github.com/mikev10/olympus/issues/82),
[#74](https://github.com/mikev10/olympus/issues/74),
[#19](https://github.com/mikev10/olympus/issues/19),
[#48](https://github.com/mikev10/olympus/issues/48),
[#93](https://github.com/mikev10/olympus/issues/93),
[#65](https://github.com/mikev10/olympus/issues/65). Three flakes, one leak,
and three checks that can pass without judging anything:

- **Flakes:** the readiness scan test sees the tree hash change after a scan
  (#117); the readiness `tree.test.ts` git helper writes to a child's stdin
  with no error handler and fails on `EPIPE` (#82); a sandbox relay test
  compares every `model-relay-*` container on the host and fails when
  another package's test runs beside it (#74). #74 takes the fix #14 and #56
  already took: compare only the names this test created.
- **Leak:** relay tests leave sandbox, relay, and upstream containers and
  networks when teardown does not run (#19).
- **Fail open:** line tests return early, and pass, when no evidence was
  recorded (#48); conformance's `allText` turns a read error into an empty
  string (#93); the I1 closed-operation check reads only own string names on
  `LocalVault.prototype` (#65). Each becomes a refusal, and each fix is shown
  failing against the old behaviour.

**Out of scope:** new assertions beyond these seven issues.

**Why M2:** I5 says fail closed, and a test that passes on an error is the
test suite failing open.

### R40 — Admission enforces the readiness ceiling

Issues [#129](https://github.com/mikev10/olympus/issues/129),
[#38](https://github.com/mikev10/olympus/issues/38). Readiness derives the
highest autonomy level a repository supports, but admission does not refuse
a run requested above it (#129, left open by R35 and R36a). And R1's
negative fixtures accept an indeterminate probe as proof its check ran
(#38, D-R2-10).

- Admission refuses a run whose requested level exceeds the target's
  derived ceiling, naming the probe that holds it. Subtractive only, as in
  R1: it never grants what policy withheld.
- An indeterminate probe is not proof a check ran; the fixtures that accept
  one are refused.
- **Amendment A-R40-01** (confirmed by the maintainer, 2026-11-22): the Vault's
  `AdmissionRefusal` gains a `readiness-refused` arm carrying the requested
  level, the ceiling, the probe or scan limit that holds it, and the commit;
  `AdmissionRecord` gains the readiness term admission read, scanned or
  explicitly not scanned, so a resume reads it rather than rescanning.

**Acceptance:** a run requested above the scanned ceiling of its base commit
is refused before anything is recorded but the refusal, naming the holding
probe; one at or below it is admitted with the ceiling in its record; a run
admitted with no scan records that no scan ran. Each R1 negative fixture
fails on an `indeterminate` probe. Each assertion fails when its check is
deleted.

**Gate paths:** `packages/vault/src/types.ts` (A-R40-01) and
`packages/conformance/`.

**Out of scope:** changing how the ceiling is derived (R43 changes how
readiness installs, not what it concludes).

**Why M2:** a ceiling that admission does not enforce is advice, and I5
says refuse rather than warn.

### R41 — The enforcement record: order, completeness, and what it may hold

Issues [#164](https://github.com/mikev10/olympus/issues/164),
[#24](https://github.com/mikev10/olympus/issues/24),
[#59](https://github.com/mikev10/olympus/issues/59),
[#44](https://github.com/mikev10/olympus/issues/44).

- **Order** (#164, #24): the Vault lists a run's decisions in the order
  recorded (A-R77-01), and four readers still pick the latest by the
  wall-clock `decidedAt` (R37's triage, D-R37-04), so a host clock that
  steps backward misorders them. Every "latest" reader takes the Vault's
  order. A record stored before the order was kept is listed by
  `decidedAt`, then hash, ahead of the rest. The decision gains no field.
- **Completeness, read** (#59): the Vault lists a run's evidence, in the
  order recorded, its violations, and its admission, whether or not run
  state references them. Outcomes counts an attempt whose bundle was
  written before its commit, and names the stack of a run with an
  admission and no state. #59's recorded owner was R10, which shipped
  without it (D-R18-06); this unit takes it.
- **Completeness, write** (#24, #59): a resume finishes a record stored
  before a stop. A violation with no decision is given one, and a bundle
  run state does not reference is adopted with its verdict derived again,
  so one attempt is one bundle.
- **Egress** (#24): the runtime records a decision when a sandbox with a
  proxy starts and another when its verdicts are written, with the proxy's
  closing count. An opening with no closing is reported by outcomes as
  verdicts that never reached the record.
- **Content** (#44): a credential in a file name reaches the Vault through
  the diff record (D-R17-08). Where a run declares a secret scan, the
  changed paths go through it before any record names one. A hit fails
  the iteration, and the records it writes hold the path redacted.

The unit opens with an amendment, A-R41-01 in `docs/decisions/R41.md`,
which records each choice and what was rejected.

**Out of scope:**

- Authenticating the store's history against tampering (R49).
- A secret in a check's output or in the agent's claim. Both are stored as
  written.
- A name scan for a run that declares no secret scan.
- Recovering egress verdicts from a container left behind by a stopped
  process. The gap is reported, not filled.
- How runs left unfinished count against a stack (R11).

**Done when:** `node scripts/local-check.ts full` passes, and within it a
registry entry for each of these, each seen failing on the old code first:
of two decisions, the one recorded later and stamped earlier is the one
`status`, a retry, and outcomes read as latest; a bundle written and never
committed is counted as an attempt; a run with an admission and no state
reports its stack; a violation stored with no decision has one after a
resume; a sandbox opened and never closed is reported; and after a build
that names a file for a credential, no object in the store holds it.

**Gate paths:** `packages/vault/src/types.ts`, for the three read methods,
the two decision causes, and the order promised for older records;
`packages/conformance/`, for the entries; and
`packages/adapters/src/types.ts` or `packages/integrity/src/types.ts` if
the name scan needs a field there. The pull request carries the
`gate-change` label.

**Why M2:** status, retries, and outcomes all read "the latest decision",
and R2's numbers are only as complete as the record.

### R42 — Getting-started docs and readable readiness

Issues [#147](https://github.com/mikev10/olympus/issues/147),
[#144](https://github.com/mikev10/olympus/issues/144),
[#142](https://github.com/mikev10/olympus/issues/142),
[#133](https://github.com/mikev10/olympus/issues/133),
[#331](https://github.com/mikev10/olympus/issues/331),
[#354](https://github.com/mikev10/olympus/issues/354). The getting-started
gaps R35 and R36a left open. Three of them were closed by pull requests
before the unit started and are no longer its work (D-A-BL-10): what works
today (#122, by #330), whether a readiness scan spends API credit (#140, by
#143), and `FACTORY_GIT_TOKEN`'s permissions, the merge mechanism, and the
example's base branch (#135, by #329).

- The README gives a PowerShell variant beside every bash block (#133).
- The cost estimate names the model each task was priced on, the README
  says which model each tier resolves to and how to lower the ceiling, and
  the line printed when there is no history says so without jargon (#144).
  The per-task breakdown itself was delivered by #322.
- `readiness` prints a summary and what to fix, with the JSON behind a flag
  (#142).
- A free way to prove a setup before the first paid run (#147), if R36b's
  `init` has not already delivered one; the start-unit record checks.
- The token text says what the token reaches: a fine-grained token with
  Contents and Pull requests, read and write, can write to every branch of
  the repository a rule does not protect, `main` included, so a trial on a
  throwaway branch is safe only where `main` is protected or the repository
  is a scratch one. Which rule governs creating the run branch is checked
  against GitHub before the sentence about it is reworded (#354, D-A-BL-11).
- Whether `FACTORY_GIT_TOKEN` needs the Workflows permission when a run's
  accepted change touches a file under `.github/workflows/` is tested
  against GitHub and the answer documented (#331, D-A-BL-07). Integrate
  writes through the Git Data API, and nobody has measured whether GitHub
  refuses a workflow file there as it does on a push. If it refuses, the
  unit's start chooses between documenting the permission and refusing
  such a run before any model spend; the second is a change to admission
  and is in scope here only if the start record says so.
- Registry entries for the PowerShell variants, the model named in the
  cost, and the readiness summary, each shown failing with its behaviour
  removed. The registry is a gate path, and this unit changes it
  (A-R42-01).

**Out of scope:** new readiness probes, and changing the cap.

**Done when:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass, and the answers GitHub gave for #331 and #354 are
recorded in `docs/decisions/R42.md`.

**Why M2:** M2's claim is a real feature from a fresh clone, and these are
what a first user reads before it.

### R43 — Readiness installs from manifests, with granted hosts

Issues [#160](https://github.com/mikev10/olympus/issues/160),
[#141](https://github.com/mikev10/olympus/issues/141). Readiness should
install from the manifests only, remove committed dependency trees, and stop
trusting in-process suite reports (#160, D-R29-15). And its install reaches
only `registry.npmjs.org`, so a repository needing Prisma's or next/font's
hosts scores `L0` with no way to grant them (#141).

- Readiness installs over manifests and the lockfile, as the runtime does
  since R34, with committed dependency trees removed first.
- A host the install needs is granted in policy, default deny (I4), and the
  scan names the host it was refused.

The four points below were added on 2026-12-06 (A-R43-01), when the unit
started and its entry had no done-when and declared no gate path.

- The grant is the policy's `installRegistries`, which the line's own
  install has read since R34 (A-R34-01). The scan read no policy for it and
  reached `registry.npmjs.org` and PyPI whatever policy said. No policy
  field is added.
- The refused host is typed data on the probe's evidence, read from the
  log of the sandbox's own proxy, and not only a sentence in its detail.
- A suite's report is written by the suite's own process, at the `verify`
  gate as in the scan, so code the suite loads can forge it (#160's third
  point). That is not closed here. It is recorded as a limit of readiness
  on every stack, owned with the gate's by the pending
  `I3.verdict-is-written-where-the-change-runs` (#216), which R50 left
  in place of `I3.runner-process-loads-only-base-code` (#42).
- The runtime's install runs no lifecycle script, and every step of a scan
  but the install runs with no network, as every check of the line does. So
  a repository that generates code in `postinstall`, or fetches at build,
  still scans `L0`, and that is true of what the line can verify. The scan
  says which it was, and the README says what network each step gets. #141
  stays open for hosts at build and for generation steps, which are a
  change to the line's checks and not to the scan.

**Done when:** through the real scan, a base that commits a dependency tree
holding a stand-in runner is scanned with that tree removed, so the stand-in
never runs; a base whose `postinstall` writes a marker is installed from a
copy of its manifests and lockfile alone, and no marker is written; under a
policy whose `installRegistries` is empty, `build.install` is absent naming
`installRegistries` and no install sandbox is provisioned; a lockfile that
needs a host policy does not grant leaves `build.install` absent with that
host named from the proxy's log, and granting it installs; a Python
repository is held to the same four. Each assertion fails when its check is
deleted.

**Gate paths:** `packages/conformance/` and
`packages/readiness/src/types.ts`.

**Out of scope:** workspace repositories (R45).

**Why M2:** a ceiling derived from an install the line would not perform is
a ceiling about a different repository.

### R44a — What a drafted check may be judged by

Issues [#286](https://github.com/mikev10/olympus/issues/286),
[#67](https://github.com/mikev10/olympus/issues/67),
[#72](https://github.com/mikev10/olympus/issues/72),
[#66](https://github.com/mikev10/olympus/issues/66). Found by R7's
benchmark, R19's review and R60's review. R44 was split on 2026-11-28
(A-R44-01): these four are rules the runtime decides without a model, and
the two that need paid evidence first are R44b's.

- A drafted behavioral check declared to fail on the base is accepted only
  on the failure code the runtime wrote into it. Any other non-zero exit is
  a file that did not load, and a file that did not load did not fail (#286,
  I5). The check's own process chooses the code, which a file that never
  ran a statement cannot do.
- A drafter may not give `command` for a file the base's framework runs as
  a suite. That file is an acceptance check, judged by the runner's own
  report (#286, A-R60-01).
- A property check that reached no property did not load, whatever it
  exited with (#286). This ends the reading R25's review added.
- A drafted command is a bare program name followed only by operands, each
  a drafted test or a file in the base. A flag, inline code, or a path
  that is neither is refused at drafting, so no drafted command can name a
  path the builder may later write: no artifact the builder can write may
  judge it (#67, D-R19-24, I3).
- A builder that changes a file a supplied command names escalates the
  exit to a person, asserted end to end (#67).
- A matcher changed for one of the same strength is not a weakening where
  the expected value is a primitive literal, since the two then check the
  same thing. Over any other value it is still reported: `toBe` is identity
  and `toStrictEqual` is not (#72).
- A stop-injection matrix over the drafting lifecycle: draft, base record,
  critic, grant, installation, lock, and rejection. Each stop is followed by
  a resume from a fresh runtime, which must not advance on incomplete
  evidence (#66, D-R19-22).

**Contract change it opens with** (A-R44-01, confirmed 2026-11-28):
`BehavioralCheckSpec` gains an optional failure code, the one exit that
counts as failing on the base. A supplied manifest that does not set it is
judged as before.

**Done when:** a probe that throws while it loads is refused as
`did-not-load`, as a behavioral check and as a property check, through the
real runner; a drafted command holding a flag, inline code, or an absent
path is refused, and so is one over a file the framework runs; the
`toBe(5)` to `toStrictEqual(5)` control is not reported and `toBe(obj)` to
`toStrictEqual(obj)` is; every stop in the matrix resumes from a fresh
runtime without advancing on incomplete evidence.

**Out of scope:** the benchmark corpus itself; runtime-owned runners for
behavioral checks; the shape of a supplied manifest's command; the critic
and the observation plan (R44b).

**Why M2:** each one either refuses sound work, which costs a paid
iteration, or lets the builder write its own judge.

### R44b — What the critic and the test drafter are told

Issues [#73](https://github.com/mikev10/olympus/issues/73),
[#103](https://github.com/mikev10/olympus/issues/103). Split from R44 on
2026-11-28 (A-R44-01).

- R19's critic sends back sound drafts: five of six in R7's first run, and
  six of six on each of the two models of the v2 records (#73). No record
  keeps the text of a finding, so the cause is not known. The unit opens by
  making the benchmark's critic arm record each finding, then one paid run
  of the two sound controls, three repetitions, capped at $3. The fix
  follows what that shows. If the controls themselves break the rubric,
  that is the corpus, and it is given an owner and not fixed here.
- A drafted observation plan can name only checks the spec states (#103).
  The line reads the check runs reported on the base commit at
  `test-design`, refuses a drafted plan naming a check never reported
  there, and hands the test drafter the reported names as data, each held
  to the plan's shape. A check's name is text someone outside wrote, so it
  reaches a model only as data, never as an instruction (I7). The route for
  that data is verified against the code when the unit starts.
- The test critic's rubric gains a point for a test given a `command`: it
  exits with the failure code only for the behavior it checks, and never
  for a file that failed to load or a step of setting up that failed.
  R44a's failure code shows that a check chose its exit; it does not show
  that the check loaded what it tests or saw the behavior absent, and both
  external reviews of R44a said so (codex-2, and gemini on the framing;
  D-R44a-04). The critic reads the script, so this is the control the line
  has until a runner of the runtime's own exists. The rubric is a person's
  file: the shipped one changes, and a rubric a person edited needs the
  same point.

**Contract change it opens with** (A-R44-02, confirmed 2026-12-06):
`InputSource` gains `reported-checks`, the check names read on the base
commit. No other route reaches the test drafter without a contract change
or a file in a tree asserted to hold the locked spec alone. The names are
placed as repository instructions are (D-A-RI-04): in the suffix of the
drafter's request, never the prefix or a role, and above L2 only after the
run is narrowed for them. Each is held to the plan's shape first.

**Corpus v3** (A-R44-03, confirmed 2026-12-07): the two test-drafting
items of corpus v2 script a drafter that writes a manifest, which the
runtime has not read since A-R60-01, so it sends both back before a critic
reads them and #73's test control cannot be measured. The unit adds corpus
v3: v2 with those two items' drafts in the form a test drafter writes now,
and nothing else changed. v3 becomes the current corpus, with its
deterministic result committed. v2 and its results stay as they are.

**Done when:** a critic-arm result holds each finding's text for each
repetition, and a run named two items runs those alone; every
drafted item of corpus v3 passes the critic arm's check that calls no
model; the paid run's result, on v3, is committed and the cause its
findings show is recorded, with the fix that follows or the corpus's
owner; a drafted plan naming a check no
run reported on the base commit is sent back at `test-design` through the
real line, a provider that cannot be read stops the run, and a run that
drafts its plan with no check reader is refused at admission; the test
drafter's request carries the reported names in its suffix alone, and
above L2 only in a run narrowed for them; the shipped rubric holds the
`command` point and the test critic's prompt carries it.

**Out of scope:** any change to the corpus beyond the form of those two
drafts: a control that breaks the rubric is still given an owner and not
fixed here; binding a planned check to what it executes (D-R8b-03).

**Why M2:** a critic that sends back sound work costs a paid iteration on
every draft, and a plan naming a check nobody reports reads `missing` only
after the merge.

### R45 — Workspace repositories install

Issue [#138](https://github.com/mikev10/olympus/issues/138). npm and pnpm
workspace repositories are refused by the runtime install. The maintainer
accepted that for R34 (D-R34-11) until workspace support is safe.

- Install a workspace from its root lockfile, with each package's scripts
  held to the same rules as a single package's.
- The rule that replaces "no link at all" (A-R45-01): code installed from
  the registry never resolves to code in the tree; code in the tree may link
  to other code in the tree. A link is admitted only to a workspace member
  the lockfile declares, never under a name a registry package in the
  lockfile depends on, and never where the base's lockfile holds no such
  link, so a change that adds a workspace package is refused, naming it.
- pnpm installs with `--config.hoist-workspace-packages=false`, and every
  manifest an install reads is a copy with its `scripts` removed: npm 10.9.8
  runs a linked package's `prepare` despite `--ignore-scripts`.

**Contract changes it opens with** (A-R45-01, confirmed 2026-12-05):
`LockedPackage` gains `link`, the member a link entry points at;
`DependencyInstaller` gains the manifest fields removed from the copies its
install reads; `InstallRecord` gains `links`, every link the install wrote.

**Done when:** an npm workspace and a pnpm workspace each install from the
root lockfile through the real installer in its pinned image, pnpm's with
the network open for corepack's fetch alone, and a check in one member loads
another member and a registry package; a member's `prepare` leaves no mark
under npm's declared install, where the same install over the manifests as
written runs it; a link named as a registry package's dependency, a link to
a directory that is not a member, a link the base's lockfile does not hold,
a pnpm `file:` dependency and a `patchedDependencies` are each refused,
naming the cause; pnpm's install puts no member where registry code loads
from, where its default does; an install that writes a link its lockfile did
not declare is refused; and the evidence names the links.

**Out of scope:** workspaces in other package managers; a change that adds a
workspace package; a lockfile the pinned pnpm cannot read. This repository's
own is one: pnpm 12.3.4 writes two YAML documents, pnpm 10.18.3 refuses them,
and pnpm 12.3.4 does not honour `--ignore-pnpmfile` or
`--config.hoist-workspace-packages=false` as pnpm 10 does (D-R45-02). A unit
of its own moves the pin, with each flag proved again, and the line runs on
this repository after it.

**Why M2:** a refused workspace cannot use the line at all, and R36b's
fresh-clone claim should not exclude them.

### R46a — One package that can be published, and the workflow that publishes it

Issue [#115](https://github.com/mikev10/olympus/issues/115), which absorbed
#54. R46 was one unit until A-R46-03 split it: its done-when held one clause
true only before a version is written and two true only after a publish,
which follows a merge, so no one pull request could mark it done truthfully.
R46a is everything that is code. It writes no version and publishes nothing.

The CLI still carries v1's version, `4.5.16`, the other packages are
`@olympus-ai/*` at `0.0.0`, and the `@olympus-ai` npm scope belongs to
someone else: an unrelated maintainer publishes `@olympus-ai/sdk` there, and
no `@olympus-ai/*` name can be published by this project (A-R46-02). R35
delivered the build and a CI-tested local install, not the publish.

- **One public package** (A-R46-02). `olympus-ai`, which this project owns
  on npm, is the only package published. It ships both executables,
  `olympus-ai` and `factory-host`, and carries every other released package
  inside its tarball, each whole, so the files a package ships beside its
  code are found where they are today. Every `@olympus-ai/*` package becomes
  `private`. The published manifest names no `@olympus-ai/*` dependency, and
  an assertion in CI fails when it does: a name in that scope would be
  resolved from a registry scope a third party controls.
- **One version group** (A-R46-01). `olympus-ai` and every `@olympus-ai/*`
  package are one fixed group in `.changeset/config.json`, so that when
  R46b writes a version it writes the same one into all of them. Left as it
  is, the release tool computes `olympus-ai@5.0.0` beside
  `@olympus-ai/*@0.1.0`.
- **The pending changesets are made releasable.** On `v2` at 0bfec26
  `changeset status` refuses them, so no version can be computed: a
  changeset names a private package beside a public one, and four name
  `@olympus-ai/cli`, which is not a package.
- **A workflow that publishes from CI, on a tag the maintainer creates, with
  provenance.** Nothing publishes on a push or a merge. After it publishes,
  it installs that version from the registry into an empty directory and
  drives it the way R35's test drives the packed tarballs. The workflow is
  delivered here and first run by R46b: nothing can run it until a tag is
  pushed.

**Done when:** the registry entry for the packed install passes against the
one tarball, with both executables started from its installed `bin`; the
manifest assertion fails when an `@olympus-ai/*` dependency is put back; and
`changeset status` exits 0.

**Out of scope:** writing a version into any manifest, pushing a tag, and
any publish (R46b); a release cadence; a scope of this project's own, and
publishing any package for others to depend on.

**Why M2:** a fresh clone is the only way to install v2 until R46b ships,
and R46b cannot start without this.

### R46b — The first v2 publish

Issue [#115](https://github.com/mikev10/olympus/issues/115). The second
half of R46 (A-R46-03): the steps that happen on `v2` and on npm, after
R46a's code has been reviewed and merged. Every publish is made by R46a's
workflow, from a commit on `v2`, on a tag the maintainer pushes.

- **A rehearsal before `5.0.0`** (A-R46-01). `5.0.0-rc.0` is published
  first, under the `rc` tag, installed from the registry into an empty
  directory, and driven the way R35's test drives the packed tarballs.
  `5.0.0` follows only when that passes. A published version can never be
  replaced, and `latest` for `olympus-ai` stays on v1's `4.5.16` until
  `5.0.0` itself.
- **Each version reaches `v2` in a pull request of its own**, one for
  `5.0.0-rc.0` and one for `5.0.0`, holding what the release tool writes
  (the versions, the changelogs, the changesets it consumes) and nothing
  written by hand. The maintainer merges it and pushes the tag. These come
  before the unit's own pull request, because the workflow refuses a commit
  that is not on `v2`.
- **A fault the rehearsal finds is fixed before `5.0.0`**, in this unit
  where the fix is to the release code, and the rehearsal is repeated as
  `5.0.0-rc.1`. A fault anywhere else becomes an issue and holds `5.0.0`
  until it is placed.
- **The documents come before `5.0.0`'s version** (A-R46-05). The package
  carries the repository's `README.md`, and npm shows a version's own
  README for as long as the version exists, so `5.0.0` carries the README
  it was published with. The README and the getting-started documents call
  the product Olympus 5 and give the install from npm, in a pull request of
  their own merged before `5.0.0`'s version pull request, which is made
  from `v2` after it. `v2` stays the branch and the planning name.
- **After `5.0.0`:** `olympus-ai@"<=4.5.16"` is deprecated on npm with a
  message that matches v1's README banner, and the release notes call the
  product Olympus 5.
- **The unit's own pull request comes last.** It holds the unit's record
  and marks the unit done, when what the done-when says is already true.

**Needs the maintainer:** two repository settings, both before trusted
publishing is configured, because they and not the workflow's own steps
decide who can publish (A-R46-04): an environment named `npm` with the
maintainer as its required reviewer, and a ruleset over `v*` tags that lets
only the maintainer create, move or delete one. Then npm's trusted
publishing configured for `olympus-ai` on npmjs.com, naming that
environment, before the rehearsal; each tag; the deprecation, which runs
under the maintainer's npm account. The issue policy allows no
open `bug` at a publish except those placed after it, and that is checked
when each tag is asked for.

**Done when:** `olympus-ai@5.0.0-rc.0` (or the last rehearsal, if one was
repeated), installed from the registry into an empty directory, passes the
drive; `olympus-ai@5.0.0` is `latest`, published by the workflow with
provenance; `npm view olympus-ai@4.5.16 deprecated` prints the message; and
the README and the getting-started documents say Olympus 5.

**Out of scope:** a release cadence, and any version after `5.0.0`; a scope
of this project's own, and publishing any package for others to depend on.

**Why M2:** a fresh clone is the only way to install v2 until this ships.

### R47 — Security scanning beyond TypeScript

Issues [#120](https://github.com/mikev10/olympus/issues/120),
[#97](https://github.com/mikev10/olympus/issues/97). Python has no
dependency audit, the follow-on to R13a and R29 (#120). And a security
scanner declared with `rules: []` validates, because rules are not checked
for effective content (#97).

- A Python dependency audit, at the same gate as the TypeScript one. That
  gate is the nightly sweep: no dependency audit runs at `verify`
  (D-A-SC-03). It reads `uv.lock` and a hashed `requirements.txt`, the two
  lockfiles R34 installs from, with osv-scanner pinned by digest against
  `api.osv.dev`.
- A scanner whose rules have no effective content is refused at admission.
  No effective content is zero rules, as the scanner's own format counts
  them, checked for a manifest's security checks at admission and for a
  policy's nightly scanners at load and again before the sweep scans.

**Contract changes it opens with** (A-R47-01, confirmed 2026-11-28):
`AuditStack` and the nightly record's audited stack gain `uv` and `pip`;
`DependencyAuditor` declares the one advisory host its audit reads; the
advisory hosts a policy may name gain `api.osv.dev`.

**Done when:** a known advisory is found in a `uv.lock` and in a hashed
`requirements.txt` through the real image, by GHSA id and lockfile line; an
unreachable host, a report whose exit code disagrees with its findings, and a
report that omits a pinned package are each a refusal; a policy naming
another auditor's host is refused before any sandbox; both empty-rules
shapes are refused at each admission point, and the real scanners show why.

**Out of scope:** scanners for languages without an adapter set; lockfiles
R34 does not install from (`poetry.lock`, `Pipfile.lock` and `pdm.lock` stay
`unsupported-stack`); a dependency audit at `verify`; a rule set whose rules
cover nothing in the tree.

### R48 — Code-scanning alerts as a bug-fix intake source

**Spec:** `docs/plan/R48-scan-alerts.md` (A-R48-01, drafted on 2026-12-17),
which holds the unit's deliverables, its contract amendments, its
out-of-scope list, its gate paths and its done-when. Read against the code
as it stood on that date, nothing below is contradicted, and the entry
names no kind, no field, no event and no trust. The spec settles each. A
new kind, `scan-alert`, is read from GitHub's `code_scanning_alert` event
by the extractor that reads the others, and its candidate names the alert
by repository, number, commit and severity, with nothing of the rule, the
file or the message. Only an alert on the default branch, of a severity
the subscription lists, becomes a candidate, and none is implied. An alert
carries no author association, so its trust is `anonymous`, as a push's
is. `bug-fix` becomes valid on the kind, which amends A-R16-01's "valid on
`issue` alone", and a run admitted from the candidate is the bug-fix run
R16 built, with no line of its path changed. A `fixed` alert is read
nowhere. The unit's fixtures are deliveries captured from GitHub, as R30's
are, and capturing them is where it starts.

Issue [#50](https://github.com/mikev10/olympus/issues/50). R16 shipped
without this source. An alert enters as an `UntrustedPayload` with only
extracted fields reaching a template (I7), and the fix is judged by an
acceptance check that fails on the base (R15), not by the scanner that
raised it.

**Why M3:** R16 and R22 already give the line a bug-fix intake and a
trigger path; this is one more source.

### R49 — The store authenticates its own history

**Spec:** `docs/plan/R49-store-history.md` (A-R49-01, drafted on 2026-12-18),
which holds the unit's deliverables, its contract amendments, its
out-of-scope list, its gate paths and its done-when. Read against the code
as it stood on that date, one sentence below says more than the code
shows: the nightly check does find a partly rewritten history, and what it
cannot find is a store rewritten together with the firings that vouch for
it. The entry names no anchor, no place for one and no field, and the spec
settles each. The host may name an anchor, a log outside the store that
holds the SHA-256 of each night's integrity record, and the first kind is
a file. Where one is named, the nightly job takes its baseline from the
anchor and never from the store's own firings, and a record the anchor
names that the store does not hold is a refusal, as is an anchor that
cannot be read and a store that is ahead of it. A host that names none
runs as it does today, and its record says so. Against a host compromise,
which the entry gives as the reason for the unit, a file is worth what the
operator's protection of it is worth, and the spec states that as a limit.
An evidence bundle's attempt is the task's `starts` count, the number its
build call's usage record already holds, and a resume adopts a bundle only
for that attempt. The spec does not take #96's second limit, that an
audit's report is trusted as its image printed it, and says what is
recommended for it.

Issue [#96](https://github.com/mikev10/olympus/issues/96). The nightly
integrity check cannot tell a rewritten history from the real one (D-R13a).

- An evidence bundle names the attempt that wrote it (R41's review,
  codex-3; D-R41-04, D-A-BL-06). A bundle carries its task, diff, base,
  and base record and nothing of the attempt, so a resume that finds one
  no committed state references can tell an older attempt's from the one
  it is replaying only by the order they were written in. One with nothing
  committed after it can still be adopted by a later attempt over the same
  diff. The field is a contract change to `EvidenceBundle`, and the unit's
  start decides what identifies an attempt.

**Why M3:** it needs R41's recording order first, and it guards against a
host compromise rather than the builder.

### R50 — A runner the change cannot reach

**Spec:** `docs/plan/R50-runner.md` (A-R50-01, drafted on 2026-12-15),
which holds the unit's deliverables, its contract amendments, its
out-of-scope list, its gate paths and its done-when. Read against the code
as it stood on that date, the spec builds the half of this entry the code
can settle. Since R34 the runner is the runtime's install, verified by
hash, from a lockfile that is the change's own: so the framework's
packages at `verify` are held to what the base pinned. A file the base's
configuration tells the framework's own process to run becomes a protected
path, as the configuration file is. A suite check passes on the runner's
report of each suite it was made to run, never on an exit code alone. And
every adapter set names a control, `suite-verdict`, that it lacks, so L3
stays refused for it. What is not specified is a verdict carried out of
the process the change's code runs in ([#216](https://github.com/mikev10/olympus/issues/216), and the third point of #160
for the scan): in every supported framework the process that runs the
product's code is the one that reports each test, and nothing run for the
spec found a way round that. That half is R136, which starts once this
unit and R76 have merged (D-A-BL-42).

Issue [#42](https://github.com/mikev10/olympus/issues/42), with its pending
registry entry `I3.runner-process-loads-only-base-code` (D-R15-08, D-R29-15).
A suite's runner process can load code the change wrote. Closing it needs a
runner, and every input its process loads, provisioned outside the tree or
authenticated and held to the base.

**Why M3:** the registry already places it beside the L3 canary, which
needs the same trusted runner.

A readiness scan reads the same reports, so its test probes carry the same
limit: a suite's own process can write the report that judges it, and a
build can write a file a later tool loads. [#160](https://github.com/mikev10/olympus/issues/160) asked for that to end;
R43 delivered its other two points and recorded this one as a limit with
this unit as its owner. The runner this unit builds is the one the scan's
test probes use (D-A-BL-16).

### R51 — Adapter sets after Python

**Spec:** `docs/plan/R51-adapter-sets.md` (A-R51-01, drafted on 2026-12-19),
which holds the unit's deliverables, its contract amendments, its
out-of-scope list, its gate paths and its done-when. The entry below leaves
the stack to the unit's start, and the spec takes Go: `go test` and the
standard `testing` package, installed from `go.mod` and `go.sum`. It is one
stack and not several, as R29's entry said each later stack would be. Read
against the code as it stood on that date, it delivers what R29 delivered
for Python: the set, its install, its check image, its reporter, its place
in the scan's proof, and readiness and `init` for it. What R47, R69 and R45
added to Python afterwards (a dependency audit, a builder that runs the
tests in its own sandbox, workspaces) is out of its scope, each as a limit
the README states. Three things the runs behind the spec found shape it.
With no checksum host asked, a Go install writes a module `go.sum` holds
no hash for and nothing in the toolchain refuses, so the runtime holds
what was written to `go.sum` itself. A tree's own `vendor` directory,
`go.work` or `go` line redirects what a test is built from, or fetches
another toolchain, unless the check is started under variables the adapter
contract has no place for, so the unit's pull request carries a contract
amendment. And a Go test process prints its own report, which the spec
states as a limit with [#216](https://github.com/mikev10/olympus/issues/216)
and does not close. The spec's section "What every stack supplies" holds
whichever stack is taken; an answer other than Go replaces what follows it
by an amendment before the unit starts.

Issue [#113](https://github.com/mikev10/olympus/issues/113). R29 delivered
Python; the issue's other stacks remain. Which stack is next is decided when
the unit starts.

**Why M3:** each stack is a full adapter set, and M2 needs only TypeScript
and Python.

---

### The backlog after R51: issues filed since R38

Placed on 2026-11-21. Every issue opened after the R38 to R51 amendment
(#166) is named by a unit below, or listed as an amendment or a tooling
change, with the reason it is not a unit. The same rule holds as for that
amendment: each section restates its issues, the spec is written when the
unit starts and verified against the code then, and where a section and the
code differ, the code wins.

**Not units:**
- [#174](https://github.com/mikev10/olympus/issues/174) (a sent-back draft's
  retry gets only problem codes) is an **amendment**. Carrying the
  validator's message changes `DraftSendBack`, a core type, which R36b's decision record
  recorded as contract work rather than unit work. It lands after R36b
  merges and before the next unit starts. Landed as A-R36b-01.
- [#173](https://github.com/mikev10/olympus/issues/173) (Gemini 4 on the
  direct Gemini API) is **maintainer tooling** in `scripts/review-runner/`,
  recorded as a D-TOOLING decision, not product code.

**Suggested order:** R52 can start now, beside R36b: it works in
`packages/drivers/claude-code`, which R36b does not touch, and #170 carries
security fixes. R39 can also run beside R36b; its packages overlap R36b's
only in `packages/conformance/src/registry/`. R38 waits for R52, because both
change `packages/drivers/claude-code`. After R36b merges: the #174
amendment, then R53, R54, R55, then R40 onward as the R38 to R51 amendment
orders them. R56 was added after R52's review and comes after R55. It opens
with a contract amendment to the relay grant, so it does not run beside
another unit changing `packages/sandbox`. R57 waits for R56, because it
grants init's builder `Bash`.

### R52 — The driver's CLI is current, and Code Mode is off

Issues [#170](https://github.com/mikev10/olympus/issues/170),
[#172](https://github.com/mikev10/olympus/issues/172). The driver pins
Claude Code `2.1.310` (`packages/drivers/claude-code/src/image.ts:26`).
Releases `2.1.321` and `2.1.325` fix permission-boundary bugs in the CLI: a
read-only command run outside the CLI's sandbox, deny rules bypassed by a
copy into a directory, compound commands run without asking, and MCP OAuth
secrets sent to another host on a redirect. Olympus's boundary is its own
sandbox, not the CLI's checks, so none of these is a hole in that boundary;
the CLI's checks are a second layer, and running a version with known
bypasses is a degradation nobody chose. The pin also predates
`claude-fable-5-2`, the same break #152 fixed for `claude-opus-5-5`.
`2.1.323` added Code Mode, an opt-in in which the model writes JavaScript
that calls its tools. Default deny says a capability policy did not grant is
unavailable, so a path to the tools that policy never named is switched off
explicitly rather than left to a default a later CLI could change.

- `CLI_VERSION` moves to at least `2.1.325`, with the Dockerfile and the
  driver tests that assert it
- the paid per-tier assertion passes: one minimal call per tier through the
  driver's own image
- the driver's CLI settings disable Code Mode, and an assertion fails when
  Code Mode is enabled in the effective settings or the disabling setting is
  deleted. The setting's name is verified against the release pinned

**Out of scope:** pinning the CLI's bytes (R53), and changing any tier's
model (R54).

**Why M2:** security fixes in the one third-party program inside the
sandbox, and R53 and R54 build on the version it pins.

### R53 — Harness integrity: the agent CLI by content, the image in evidence

Issue [#169](https://github.com/mikev10/olympus/issues/169), carried over
from #91, which proposed it and was never merged. A version number names a
release, not its contents: each driver's image installs the CLI by name and
checks it only against hashes the same registry supplies, and `ensureImage`
accepts any image the daemon holds under the tag. The unit pins the CLI and
its platform packages by `sha512` in a lockfile the image installs from,
refuses an image whose content ID differs from the one recorded at build,
and records that ID in the evidence beside `driverProvenanceId`, collected
by the runtime. A later version bump is then a reviewed lockfile diff.

**Contract amendment first:** the image ID needs a home, either a new field
on `EvidenceBundle` and `UsageRecord`, or folded into `provenanceId()`. #169
recommends the field, because R9 compares the provenance string and should
not have to parse an image ID out of it. Confirmed as the field on
2026-11-22: `harnessImage`, A-R53-01 (D-A-HI-01). The
paid driver jobs rerun because the images change, so the pull request takes
`gate-change`.

**Out of scope** (from #169, which this entry carries over): bumping
either CLI's version; the CLI's own settings, such as
`permissions.blockWritesOutsideWorkingDirectories` and
`CLAUDE_CODE_SUBAGENT_EFFORT`, since a setting in the agent's own
configuration is not a trust boundary and the mount already confines
writes; signing or attesting the image; R6's endpoint driver, which runs
no third-party harness; and an image registry.

**Why after R52:** the lockfile pins the version R52 moves to, so the bump
is not done twice.

### R54 — The `deep` tier's model, chosen by the benchmark

Issue [#171](https://github.com/mikev10/olympus/issues/171). Anthropic
reports (2026-11-09) that Claude Fable 5.2 at high effort scores within 0.2
points of Opus 5.5 on its coding benchmark at about half the cost per task.
That is the vendor's number. The unit runs R7's benchmark with each model in
the `deep` seats, on the same tasks and repetitions, and compares the
false-dones let through, the clean work refused, and the cost from the
evidence. The tier map (`driver.ts`) changes only if the candidate is no
worse on either and costs less; the result is committed under
`docs/benchmark/` either way.

The benchmark seats a model as a judge of finished work, alone and as a
drafting critic, and never as its author (D-R7-02). So the comparison says
nothing about iterations or parks, and records that it does not
(D-R54-03). Measuring them needs an arm in which a real model builds, which
is its own unit.

Fable is in the `claude` family. A reviewer may never share the author's
model family, because a model judging its own family shares its blind
spots, so this changes which model sits in the `claude` driver's `deep`
seats, not who may review whom.

**Out of scope:** effort level per tier or per station. R14 placed the tier
per station; an effort setting beside it is its own amendment.

### R55 — An operator can read a draft, and the host refuses a rejected key

Issues [#175](https://github.com/mikev10/olympus/issues/175),
[#176](https://github.com/mikev10/olympus/issues/176). Both found in R36b's
real run. The README tells the operator to approve a draft having read it,
and no command prints one: `status` names its hash and failed checks. And
the host starts with an API key the provider rejects, so a run is admitted
and every attempt fails 401 until it parks.

- a CLI command prints a draft's files and questions for a run and station,
  read through the API, never from the store directly
- start-up makes one authenticated request that spends nothing and refuses
  to listen when the provider rejects the key, beside the other start-up
  refusals. Missing or rejected, the host fails closed

**Out of scope:** approving, rejecting, or editing a draft from the new
command, which `approve` and `reject` already do; reading any attempt but a
station's latest; probing `FACTORY_CODEX_KEY` or `FACTORY_ENDPOINT_KEY`,
neither of which has a request known to spend nothing and to be open to every
valid key.

**Done when:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass, with an assertion for each bullet above that fails
when its behaviour is deleted (I8).

**Gate paths:** `packages/conformance/`, for those assertions. The pull
request carries `gate-change`, and the squash body carries
`Gate-Change: acknowledged`.

**Why after R36b:** both touch `packages/api` and `packages/cli`, which
R36b is changing.

### R56 — The relay forwards only the tools a task was granted

Issue [#189](https://github.com/mikev10/olympus/issues/189), found in R52's
external review (D-R52-04). For the Anthropic dialect the model relay reads
only `model` and `max_tokens` and forwards the body byte for byte
(`packages/sandbox/src/local/relay.ts:81`). Only the OpenAI Responses path
filters tool types (`relay.ts:514`). A task granted `Bash` can send the relay
a request of its own, with `curl` or a nested `claude`, because the container
holds the relay URL and the placeholder key. That request can name
Anthropic's server-side tools, such as web search, which run at the API
rather than through the sandbox's egress. Everything else such a request
does is something `Bash` already could. The server-side tools are not, so
they are an ungranted capability (I4).

- the relay refuses an Anthropic-dialect request whose `tools` name a
  server-side tool the task's grant does not include
- an assertion that, from inside the sandbox, a request naming an ungranted
  server tool is refused and a granted one passes

**Contract amendment first:** the relay's grant carries paths and no tools
(`packages/sandbox/src/types.ts:60`), so telling the relay which server tools
a task may use is a change to that type. It is confirmed before the build.

**Out of scope:** granting any init seat `Bash` (R57), metering any server
tool other than web search, and the CLI's pin and Code Mode switch (R52).
Confirmed as A-R56-01 on 2026-11-24 (D-A-ST-01).

**Why M2:** default deny at the one boundary a granted command tool can reach
on its own, and the relay controls P12 and P13 built are the place that
enforces it.

### R57 — A build runs the locked acceptance tests in its own sandbox

Issue [#220](https://github.com/mikev10/olympus/issues/220). A retried build
is told only each failed check's id and cause (D-R37-03), and the builder
never runs the tests, so a drafted case its first change misses (`-0` against
`toBe(0)`) parks the task after three identical attempts. The builder runs
the locked acceptance tests in its own sandbox before it finishes. Their
output is the result of its own tool call, never runtime text placed in a
prompt, so payloads stay data. The spec is written when the unit starts. Checked
against the code on 2026-11-23:

- init's builder holds `Read` and `Write` and no egress
  (`packages/api/setup/policy.yaml`), so it cannot run anything. Running the
  tests needs `Bash`.
- the build tree gets no dependency install: the runtime installs only over
  the base at `test-design` and over the verified tree (`installInto`,
  `packages/api/src/line.ts`). With no egress, the builder cannot fetch the
  runner either, so the unit places the runtime's install in the build tree.
- the driver, install, and check images share one `node` digest, so an
  install made for the checks runs in the builder's container.
- what a task writes in a dependency tree is not carried and is recorded as a
  finding (D-R15-05). Vitest's default cache under `node_modules/.vite` would
  raise one on every build, which the unit has to settle.

**Why after R56:** a task granted `Bash` can send the relay its own request,
and for the Anthropic dialect the relay forwards the body unchanged, so that
request can name a server-side tool nothing granted. No init seat holds `Bash`
today. Granting it before R56 would open that path on every init install.

**Out of scope:** a builder install for a stack whose checks run in an image
of their own (Python); what a retry is told (D-R37-03); the drafter's
instructions and the fixture's intent; any tool or egress for any other seat;
a field on `TestFrameworkAdapter` or `DependencyInstaller`; taking the paid
init assertion off the intermittent list.

**Acceptance:** `pnpm -r typecheck`, `pnpm -r lint`, `pnpm -r test`, and
`pnpm conformance` pass, each new entry shown failing with its guard removed;
the paid suites, `I5.init-setup-merges-on-the-real-driver` among them, run
under `run-driver` at merge (D-R57-01).

---

### The backlog after R57: every open issue has a home

Placed on 2026-11-25, after R57 merged (#242). Thirty-two open issues named
no unit: those found in R36b's proof runs, in the reviews of R38, R25, R28,
R53 and R54, in R55 and R57, and three filed from the week's vendor
releases. Each is now named by a unit below, folded into an existing unit,
or listed as a watch item. Each section restates its issues; the spec is
written when the unit starts and verified against the code then, so where a
section and the code differ, the code wins and the start-unit record says
so.

**Folded into existing units:**
- [#216](https://github.com/mikev10/olympus/issues/216) (suite and property checks read evidence from the process the
  change runs in) joins R50. Both are the same gap: the process that
  produces a verdict also runs code the change wrote, so a change can forge
  the result it is judged by. R50's spec then left out carrying the verdict
  and the property reports out of that process, so #216 is R136's
  (D-A-BL-42).
- [#238](https://github.com/mikev10/olympus/issues/238) (what a sandboxed browser cannot reach) is input to R3's spec.
- [#232](https://github.com/mikev10/olympus/issues/232) (a finding outcome that proves the problem fixed) joins R11, the
  first reader that needs "fixed" rather than "addressed". It opens with a
  contract amendment. R11's spec reads no finding rate, so #232 moved to
  R127, with seat choice, its first reader (D-A-BL-34).
- [#229](https://github.com/mikev10/olympus/issues/229) (the "resolved" rate measures a covered edit, not a fix) was the
  amendment A-R28-02, which landed as #233.
- [#218](https://github.com/mikev10/olympus/issues/218) (the nightly review seat's record names no harness image) is an
  **amendment**: a field on a Vault type, which R53's decision record
  recorded as contract work rather than unit work. It was to land before the
  next unit that changed `packages/api/src/nightly-review.ts`. Four units
  changed that file without it, so it is R137 (D-A-BL-42).

**Watch item:** [#197](https://github.com/mikev10/olympus/issues/197) (spend tokens on judgment, do in code what code can
do) is the tracker for R58 to R61 and stays open until they ship.

**Closed before this,** each with its evidence in the issue: #180 and #192
(fixed in R36b, D-R36b-10 and D-R36b-12), #185 (delivered by
`scripts/local-check.ts`, D-TOOLING-13).

**Suggested order:** R58 first: it is small, and every spent-budget retry
it removes is paid for today. Then R66, because the relay's source is
within about 2,500 characters of the Windows command-line limit and the
next dialect check will cross it. Then R59, which is the measurement R60
and R61 need to prove a saving, then R60 and R61. R63, R64 and R65 are what
a first-time operator meets and come next, then R62, R67, R68, R69. The
benchmark units run in order, R70, R71, R72, because R72's comparison is
only worth paying for once the critic arm can tell two critics apart. The
M3 units R73 to R75 wait for M2.

### R58 — A refused run says so, and a spent budget parks at once

Issues [#181](https://github.com/mikev10/olympus/issues/181), [#193](https://github.com/mikev10/olympus/issues/193). Both found in R36b's proof runs. A run refused at a
station still reported `phase: working` and `standing: open` for forty
minutes, so a client reading `status` could not tell it from one still
working. And a relay refusal for a spent budget was classed as a driver
failure and retried twice under the same budget, which cannot succeed.

- `status` reports a refused run as refused: the station, the cause, and
  the refusal's message, derived from the decision record and never from a
  model's account.
- A relay refusal for a spent budget parks the task at once, with a cause
  that names the budget. No retry is started under an unchanged budget.

**Opens with a contract amendment:** `ParkCause`
(`packages/core/src/station/types.ts`) has no cause for a spent budget.

**Out of scope:** raising or reshaping the budgets themselves.

### R59 — Token efficiency is reported, and a regression fails the benchmark

Issue [#196](https://github.com/mikev10/olympus/issues/196). `report` gives tokens and dollars per station and task, and
nothing says whether they were spent well. In R36b a build read 593,227
cached tokens to write 6,976, visible only by hand.

- `report` adds, per task, the ratio of tokens read to tokens written and
  the run's cost per accepted change, and names a task that ended on a
  spent budget.
- The benchmark records tokens per task for each fixture, and the model
  tier fails when a fixture's tokens grow past a set margin over its
  recorded baseline.

Every figure is read from P13's usage records. It changes no gate on the
line.

**Out of scope:** any gate on the line; reducing tokens, which R60 and R61
own; rates across runs, which R2's `outcomes` owns; and the paid run that
records the first baseline, with the workflow that runs it (D-R59-01).

**Done when:** `node scripts/local-check.ts full` passes, with a registry
entry for the report's figures and the benchmark's own suite holding the
record and the regression rule, each shown failing with what it guards
removed.

### R60 — What code can derive from a draft, code writes and checks

Issues [#195](https://github.com/mikev10/olympus/issues/195), [#210](https://github.com/mikev10/olympus/issues/210). A model writes fields that are facts about the
repository, and gets them wrong: three paid test drafts failed on manifest
shape alone (#195). And a drafted test whose imports cannot resolve fails
on the base and passes the fails-on-base check for the wrong reason, so the
build can never satisfy it (#210).

- The test drafter writes its test files and, for each, only what takes
  judgment: what the test does on the base, the authorization rule it
  denies, whether it reproduces the defect, whether it is a property test,
  and a behavioral test's command. The runtime builds the manifest from
  that: each check's id, kind, `required`, timeout, tests, seed and case
  count are code's, and a manifest the drafter writes is not read.
- The runtime derives the framework, the test command and the test
  directory from the base when a spec is drafted, and writes them into the
  run-requirements part. The spec drafter writes the public interface, and
  the test directory only where the base gives the runtime none to derive.
- A declared acceptance check is accepted on the base only when each test
  it names loaded and failed an assertion there. One that did not load is a
  mismatch with a cause of its own, in the record and in `status`. The
  test drafter's retry is told what it is told today, that its draft did
  not hold over the repository, and nothing more.

Neither change lets an agent write what it is judged by: the manifest moves
from a model's draft to the runtime's code, the built manifest is part of
the draft the critic reads and the lock covers, and the lock before Build
is unchanged.

**Opens with a contract amendment** (A-R60-01, `docs/decisions/R60.md`):
`CheckResult` (`packages/integrity/src/types.ts`) gains each named test's
outcome as the runner reported it; `BaseMismatch` and `BaseRefusalPart`
(`packages/core/src/station/types.ts`) gain the cause `did-not-load`; and
policy (`packages/core/src/policy/types.ts`) gains the timeout and case
count the runtime writes into a drafted check. `RetryPart` is not changed.

**Out of scope:** the shape of a manifest a run is admitted with, which
stays the person's; drafting at `plan`; the spec drafter's other parts
(the spec, the security part, the questions, the reproduction); R61's
repository map; what `verify` does with a check after the build; and any
paid run that records a baseline.

**Done when:** `node scripts/local-check.ts full` passes, with a registry
entry for each of the three deliverables, each shown failing with what it
guards removed, and with
`I3.base-refusal-tells-the-drafter-nothing-of-the-repository` unchanged and
passing.

### R61 — One repository map per base commit

Issue [#194](https://github.com/mikev10/olympus/issues/194). The spec drafter, the test drafter and the builder each
explore the same tree at the same commit, and every file read is billed
again on every later turn.

**Spec:** `docs/plan/R61-repository-map.md` (A-R61-02, drafted on
2026-12-12), which holds the unit's deliverables, its contract amendments,
its out-of-scope list, its gate paths and its done-when. One statement
above does not survive a reading of the code as it stood on that date: the
test drafter explores no tree. It is handed the locked spec and nothing
else, in its sandbox and in its contract (I3), so the spec hands it no
map and reports its tokens as the seat that was handed nothing. The spec
drafter and the builder stand, and the planner and the two critics that
are mounted the base can be granted the map as well. The spec settles
what the bullets below leave open: a policy grants the map per role, what
a seat is handed is whole or says what it summarises, the files the
locked spec names are listed first and not inlined, and a run above L2 is
narrowed before it is handed one.

- The runtime builds a map once per base commit, in code: the file tree
  with sizes, each source file's exports and imports, and the files the
  locked spec names.
- Each seat starts from it and may still read anything its grants allow.
- The map is recorded with its hash, so what a seat was handed can be
  recomputed.

**Depends on R59:** the saving is claimed only against figures R59
reports: `report`'s tokens read and written per task, for the spec drafter,
the test drafter and the builder, on a run of the same work at the same base
commit before the map and after it. The benchmark's token baseline is not
that measurement: its model tier seats a model only as a judge, the
done-checker and the critic, so no drafter's or builder's tokens are in it
(A-R61-01).

**Also in this unit ([#432](https://github.com/mikev10/olympus/issues/432), D-A-BL-26):** the composed line's two paid
files (`packages/api/test/paid/line.paid.test.ts` and `init.paid.test.ts`)
each print what their run cost, one line in the shape the two driver suites
print (`[model-cost] file total: <calls> calls, $<cost>`), summed over the
metered usage readings each file already reads for its assertions. No
assertion changes and nothing is added to the registry. It rides here
because this is the open unit about what the line's seats cost, the `init`
case seats a real model as the spec drafter, the test drafter and the
builder, which are this unit's three seats, and the unit's pull request
changes `packages/api` and pays for a labelled run anyway. The saving is
still claimed against `report` and not against this line.

### R62 — The base install is reused while the lockfile is unchanged

Issue [#184](https://github.com/mikev10/olympus/issues/184). Each base run and each verify installs the lockfile from
scratch, minutes per run on a real repository.

- An install is keyed by the lockfile's hash, the stack image's content ID
  and the install steps, and reused read-only when all three match.
- It stays the runtime's: no task can write it, and a key that does not
  match exactly installs afresh rather than reusing a near match.
- A run's install record names the run whose sandbox made the install, so
  a run that reused one says where that install's egress was recorded.

**Out of scope:** evicting or capping the store; sharing it with the
readiness scan's or the nightly audit's installs; removing the copy an
install makes into each tree its checks run over; changing what any
installer runs.

**Done when:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass, with an assertion for each bullet above that fails
when its behaviour is deleted (I8).

**Gate paths:** `packages/conformance/`, for those assertions, and
`packages/vault/src/types.ts`, for the record's one new field
(`docs/decisions/R62.md`, D-R62-05). The pull request carries `gate-change`,
and the squash body carries `Gate-Change: acknowledged`.

### R63 — Drafted files stay out of the person's tree, and approved tests ship with the change

Issues [#201](https://github.com/mikev10/olympus/issues/201), [#198](https://github.com/mikev10/olympus/issues/198). Both found in R36b's proof runs, and both are about
where drafted files end up. The drafting stations write into the person's
live checkout and leave the files behind, where the project's own test
command picks them up (#201). And the pull request the line opens holds the
build's files without the approved acceptance tests it was verified
against, so the repository gains the feature and loses the tests that
proved it (#198).

- Drafters write to a copy the runtime owns. Nothing is written to the
  person's working tree, and nothing is left there when a run ends.
- The pull request carries the locked test files beside the accepted diff,
  byte for byte as recorded, and says which commit of the run locked them.

**Decided at start** (the maintainer's, `docs/decisions/R63.md`): a draft is
read with R55's `draft` command, which reads the Vault and never the tree, so
no new command; the tests are always in the pull request, and a person who
does not want one removes it in review like any other file; the runtime
pushes the locked test files as a commit of their own, parented on the base,
with the builder's change as a second commit over it, and the pull request
names that first commit; every locked artifact, supplied or drafted, is held
in the run's own base, which the runtime owns, and locks are verified there.

**Out of scope:** removing the files earlier runs left in a checkout;
carrying a drafted spec, its parts, the acceptance manifest, the observation
plan, or a drafted graph into the pull request; editing a draft; what a
builder may write, which is R44a's.

**Done when:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass, with an assertion for each bullet above that fails
when its behaviour is deleted (I8).

**Gate paths:** `packages/conformance/`, for those assertions and for the
rig, whose Vault resolves locked paths in the run's base as the host's does.
The pull request carries `gate-change`, and the squash body carries
`Gate-Change: acknowledged`.

### R64 — `init` prepares the first run

Issues [#183](https://github.com/mikev10/olympus/issues/183), [#209](https://github.com/mikev10/olympus/issues/209), [#200](https://github.com/mikev10/olympus/issues/200). Three things a first-time operator learned
late in R36b's runs: a security check that cannot finish inside its
timeout on their repository, forty minutes into a paid run (#183); that a
second model family can fill the critic and reviewer seats, which only a
row in the README says (#209); and that a hosted preview fails for the
factory's commits unless its git identity is allowed (#200).

- `init` or the readiness scan runs each security check once over the
  repository as installed, and reports any that does not finish inside its
  timeout or produce a readable report, before any run is admitted.
- `init` writes the second family's variables into `host.env`, commented
  out, with what they buy and what they cost.
- The getting-started guide gains a section on hosted previews.

A reviewer may never share the author's model family, because a model
judging its own family shares its blind spots. This unit makes that easy to
satisfy on a first run; it does not change the rule or what is recorded
when one family fills every seat.

The first bullet is delivered by the readiness scan: `readiness --manifest`
runs the manifest's security checks in the host, with the sandbox, image,
and limits a run's base scan uses, which `init` does not have (D-R64-04).
The hosted-previews section is in the README, which is the getting-started
guide until R42 changes that.

**Out of scope:** a refusal at admission, or a lower readiness ceiling, for
a security check that does not finish: this unit reports and changes no
gate; running the repository's install for the pre-check; any check that is
not a security check; changing which seats a second family may fill, what is
recorded when one family fills every seat, or the rule itself; writing any
secret; the identity the runtime's commits carry, and any setting on a
preview host; detecting a preview host from the repository; whether the
example policy grants planning (#256), which waits on the maintainer.

**Done when:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass, with an assertion for each of the first two bullets
that fails when its behaviour is deleted (I8), and the README holds the
third.

**Gate paths:** `packages/conformance/`, for those assertions. The pull
request carries `gate-change`, and the squash body carries
`Gate-Change: acknowledged`.

### R65 — Start-up checks every key the host holds

Issue [#239](https://github.com/mikev10/olympus/issues/239). R55 made the host refuse a model key its provider rejects.
The Codex key and the endpoint key are still checked only for being set, so
a host with either rejected starts, admits a run, and fails every attempt
of the seats that key fills.

- For the Codex key, a request shown to cost nothing and to be open to
  every key that can run a model, restricted keys included.
- For an endpoint, a field in the endpoint file naming such a request. A
  file that names none is accepted and reported as unchecked at start-up,
  never as checked.

**Changes a configuration shape:** the endpoint file, declared in scope.

**Out of scope:** the model key's check, which R55 delivered and this unit
leaves as it is; any other secret the host holds (`FACTORY_GIT_TOKEN`,
`FACTORY_CHECKS_TOKEN`, `FACTORY_API_TOKEN`, a webhook secret); checking a
key again after start-up, or when it is rotated; checking that a key may use
the particular models a seat names; a request to an endpoint by any method
but `GET`, or through the relay or a sandbox.

**Done when:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass, with an assertion for each bullet above that fails
when its behaviour is deleted (I8). The paid suite asserts that the real
provider accepts the real Codex key at the check and rejects a made-up one.

**Gate paths:** `packages/conformance/`, for those assertions, and
`.github/workflows/ci.yml`, for the one line that gives the api package's
paid suite the Codex key CI already holds. The pull request carries
`gate-change`, and the squash body carries `Gate-Change: acknowledged`.

### R66 — The relay meters what it forwards, and starts on Windows

Issues [#205](https://github.com/mikev10/olympus/issues/205), [#208](https://github.com/mikev10/olympus/issues/208), [#207](https://github.com/mikev10/olympus/issues/207). Two ways spend can escape the meter, from
R38's review: a Chat Completions search model bills per search outside the
token counts the meter reads (#205), and the `openai-responses` dialect
does not read the tier an answer was served at, so a call served at another
rate is priced at the default (#208). And the relay's source is one command
argument, within about 2,500 characters of the Windows limit (#207).

- A price table naming a model the relay knows bills per call is refused
  at provisioning.
- The `openai-responses` dialect reads the served tier and stops
  forwarding after an answer served at any tier but the default, as
  `openai-chat` does.
- The relay source no longer travels as one argument, with "nothing
  mounted, no image build" still true, and a test fails when the argument
  list for the largest shipped meter would exceed the limit.

Each of the first two is a case where spend the budget cannot see is
refused, not estimated.

### R67 — Committed directories named like dependency trees are judged or refused

Issue [#203](https://github.com/mikev10/olympus/issues/203). The install removes every directory named as one of the
stack's dependency trees, at any depth, before the checks run. That
includes directories the repository itself committed. Their content is
never tested, scanned or reviewed, and it is what ships.

The maintainer chose the design at the unit's start (2026-12-07, D-R67-03):
a base that holds such a directory is refused at admission. The other
option the issue records, keeping committed content in the judged tree and
removing only what an install made, was rejected: a run's base is written
from the commit, so every such directory in it is committed, and keeping
them would let what a commit holds under `node_modules` decide a check.

- Admission refuses a base that holds a directory, or a link, named as a
  dependency tree (`node_modules`, `.venv`, `site-packages`,
  `__pycache__`), at any depth and in any case, naming each path. The
  refusal comes before the cost estimate is approved and leaves nothing
  behind.
- A conformance case that fails with the refusal removed.

Out of scope: the readiness scan, which still removes such directories
from the commit it scans and says nothing of them; a task's writes under
such a name, already recorded, escalated and never carried (D-R15-05); a
way to judge vendored content in place.

### R68 — Instruction files loaded during tool use are covered

Issue [#206](https://github.com/mikev10/olympus/issues/206). The assertion that a workspace's instruction files are not
loaded compares what a session sends over an empty and a planted workspace,
and never exercises files the CLI might load while a tool runs, such as a
nested instruction file picked up when a read touches its directory.

- The recording endpoint answers with a tool call that reads a planted
  nested file, and the follow-up requests are compared across both
  workspaces.
- A control shows the planted file does load without the flag, so the
  assertion fails when the protection is removed.

A coverage gap, not observed behaviour of the pinned CLI.

**Out of scope:** any change to the driver's invocation; tools other than
`Read`; instruction file names beyond those the pinned CLI is observed to
load on a read; the Codex and openai-compatible drivers' assertions; the
existing `I3.workspace-instructions-not-loaded`, which is unchanged.

**Done when:** `I3.workspace-instructions-not-loaded-during-tool-use`
passes, and fails with `--setting-sources ''` removed from the driver's
invocation; `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass.

**Gate paths:** `packages/conformance/` is protected, so the pull request
carries the `gate-change` label and the squash body carries
`Gate-Change: acknowledged`.

### R69 — A Python build runs its tests in its own sandbox

Issue [#241](https://github.com/mikev10/olympus/issues/241). R57 gives the builder the runtime's install so it can run the
locked acceptance tests before it finishes, only where the stack's checks
run in the profile's image, which today means Node. A Python builder still
never runs its tests.

- A Python build has an install that runs in the driver's container.
- What the test runner writes there is settled: `__pycache__` is a
  dependency tree and `.pytest_cache` is not, so one would raise a finding
  on every build and the other would be carried as part of the change.

### R70 — The benchmark can tell two critics apart, and a real model builds

Issues [#227](https://github.com/mikev10/olympus/issues/227), [#223](https://github.com/mikev10/olympus/issues/223). Both found in R54. At `deep`, the critic arm sent
back every clean control for both models, six of six, so it cannot tell a
careful critic from one that always objects (#227). And the benchmark seats
a model only as a judge of finished work, so it says nothing about
iterations or parks (#223).

**Spec:** `docs/plan/R70-benchmark-critics.md` (A-R70-01, drafted on
2026-12-08), which holds the unit's out-of-scope list, its gate paths and
its done-when. Checked against the code on that date, three statements in
this entry and in the backlog after R3 no longer hold as written, and the
spec corrects each. The six control trials' findings were not kept by the
run that made them, so they are classified from one more paid run. The
critic-plumbing tier already names its image by content ID (R44b); what
remains of #264 is that CI runs it. And the arm's error does not yet carry
the failed attempt's detail (#273).

- The six control trials' findings are read and classified first. The
  controls, the rubric, or the count of controls changes on that evidence.
- What R44b left of [#73](https://github.com/mikev10/olympus/issues/73) (D-A-BL-14): R44b found that at `fast` the
  critic's answers were sound and the reader refused their form, and fixed
  the reader. The `deep` results of 2026-11-24 kept no answer text, so
  whether they had the same cause is not known. The critic arm now keeps the
  text of a refused answer, so this unit's first `deep` run says, and #73
  closes on that evidence or is fixed here.
- An arm in which a real driver builds a small set of tasks through the
  line, reporting attempts per station, parks and metered cost per model,
  each with its sample size. The set includes at least one edge case, one
  permission refusal and one failure case, not only clean work.

**Decided at start:** whether a change to a prompt template or a tier map
must carry this arm's result before and after. That would be a gate-path
change and must be declared in scope if taken.

**Cost:** a real build is many calls per item, so the arm runs under a cap
the maintainer sets.

### R71 — A committed benchmark result is bound to the run that produced it

**Spec:** `docs/plan/R71-result-binding.md` (A-R71-01, drafted on 2026-12-21),
which holds what the code and GitHub's records hold, the deliverables, the
tests that prove them, the out-of-scope list and the done-when. Read against
the code as it stood on that date, the spec has a model-tier result state
the tier and the per-call limit it ran under and name the workflow run that
wrote it, has `compareRuns` refuse two results that ran under different
settings, and has each paid job record the bytes it wrote in an annotation
on the job, which is the record R108 used for the registry's reports. A job
the gate needs holds every result a change adds or changes to that record,
and to a run whose commit is in the pull request's history. The four
model-tier results committed before the unit are named by their SHA-256 and
held to those bytes. The second line below, the caps enforced by code the
pull request cannot change, has been R86's first deliverable since
D-A-BL-11; the spec builds no cap and says so. What the spec does not build
is a record that outlasts GitHub's own: a result is held when it enters
`v2`, and a signed attestation of its bytes is left as a question for the
maintainer.

Issue [#228](https://github.com/mikev10/olympus/issues/228). From R54's review. Nothing ties a committed result file to
the workflow run that wrote it, and the spending caps are enforced by the
pull request's own code, so a branch that changed that code could spend
past them.

- A result names the run that produced it in a form the suite checks.
- The caps are enforced by code the pull request cannot change.

**Changes a gate path:** the paid workflows, declared in scope.

### R72 — The Codex driver's tiers, chosen by the benchmark

Issue [#236](https://github.com/mikev10/olympus/issues/236). OpenAI released GPT-6.2 Sol and Astra on 2026-11-17, and the
driver's tier map still names the 5.6 models. The vendor's figures are the
vendor's. As R54 did for the `claude` family, the unit runs R7's benchmark
with each candidate in the seat, on the same tasks and repetitions, and the
map changes only where a candidate is no worse on false-dones let through
and clean work refused, and costs less. The result is committed under
`docs/benchmark/` either way.

Both models are in the `openai` family, so this changes which model sits in
a seat, not who may review whom.

**Depends on R70:** a comparison at `deep` is not worth paying for until
the critic arm separates two critics.

**The vendor has begun to withdraw the 5.6 models** (D-A-BL-28). As a
session read OpenAI's Codex changelog on 2026-12-14, GPT-5.6 Sol and Terra
left the Codex model picker on 2026-12-02, and existing conversations move
to GPT-6.2 Sol and GPT-6.1 Terra from 2026-12-23. OpenAI's deprecations
page lists no shutdown date for `gpt-5.6-sol`, `gpt-5.6-terra` or
`gpt-5.6-luna` as API ids, and says a notice that covers only ChatGPT or
Codex sets none. The unit's first check is which notice the driver's
sessions fall under. If it is the product's, the maintainer is told before
anything else, since the driver then stops working as pinned on that date.
GPT-6.3 Astra (2026-12-11) joins the candidates.

### R73 — Review depth set by policy risk class

**Spec:** `docs/plan/R73-review-depth.md` (A-R73-01, drafted on 2026-12-22),
which holds what the code holds, the deliverables, the contract amendments,
the tests that prove them, the out-of-scope list and the done-when. Read
against the code as it stood on that date, the spec has a policy name
classes of paths, each fixing one or more of the lowest tier a change's
review seats run at, how many of the panel's seats review it, and whether a
person approves the `review` exit. One pure function classifies the
accepted diff from its paths, the line records the result as a decision
before a seat runs, and the strictest of the touched classes applies. A
class can add depth and cannot remove any: no document in which one lowers
a review validates. The spec counts the panel's seats where the entry below
says families, since R31's panel lets a family repeat, and it adds R31 to
this unit's dependencies. Two choices are the maintainer's, and the spec
lists them with a recommendation each: the state a seat ends in when a
change's class does not call for it, and which exit a class's approval
raises.

Issue [#237](https://github.com/mikev10/olympus/issues/237). Every change gets the same review seats. Policy names risk
classes by path, and a class fixes the review tier, the number of reviewing
families, and whether a human approval is required. The runtime classifies
a change from the diff's paths alone and records the classification as a
decision. A class can only raise depth above the default.

No model picks the depth: one that rated its own change low-risk would be
choosing how hard it is judged.

**Opens with a contract amendment** to the policy document (the spec's
A-R73-02) and to the decision record's causes (A-R73-03), and to the run's
task states if the maintainer confirms the spec's first decision as
recommended (A-R73-04).

**Why M3:** nothing in M2 is reviewed less than it should be today; this
adds depth where a policy asks for it.

### R74 — A run can start from a spec a person already approved

**Spec:** `docs/plan/R74-approved-spec.md` (A-R74-01, drafted on 2026-12-25),
which holds what the code holds, the deliverables, the contract amendment,
the tests that prove them, the out-of-scope list and the done-when. Read
against the code as it stood on that date, the spec has a person name an
earlier run with `create --spec-from <run id>`. Admission reads the spec
that run locked from the Vault's records, refuses it unless the lock record
says a person approved it and the bytes are the ones the lock names, and
admits those bytes as the new run's spec, which the line locks at `spec`
before anything is built. No drafter and no critic is called, and the
`spec` exit is the policy's cell, as for a spec a person supplies: the
earlier approval is not carried. It builds the first of the two options
below and not the second, and it adds R60 and R63 to this unit's
dependencies. Three choices are the maintainer's, and the spec lists them
with a recommendation each: which option is built, what happens over a
base whose test framework, command or test directory has moved since the
spec was approved, and whether a spec the policy approved can be carried.

Issue [#182](https://github.com/mikev10/olympus/issues/182). Each run of the same intent redrafts the spec from nothing,
and the drafter asks the same questions again; in R36b a person answered
them in three runs.

**Needs maintainer design** at start. The issue records two options: admit
a run with a spec approved in an earlier run, locked again under the new
one; or carry earlier answers forward as context. Either way the spec a
build is judged against is locked before Build, and no agent can write it.

**Why M3:** the second option is the `learn` station's territory (R11).

### R75 — A spec for a UI change carries a mockup

**Spec:** `docs/plan/R75-spec-mockup.md` (A-R75-01, drafted on 2026-12-23),
which holds what the code holds, the deliverables, the contract amendments,
the tests that prove them, the out-of-scope list and the done-when. Read
against the code as it stood on that date, the spec has a person ask for a
mockup when they start a run that drafts its spec. The drafter then owes
one more file, the layout as data in a closed shape, and the runtime draws
the picture itself, so no markup a model wrote is parsed here or opened by
a person. The part is a file of the draft: hashed with it, read by the
spec critic, approved by the hash and locked with the spec. It is no part
of what a `locked-spec` grant reads, and no check reads it. Five choices
are the maintainer's, and the spec lists them with a recommendation each:
what a mockup is made of, who says a run owes one, whether the builder is
given the approved mockup, whether asking holds the `spec` exit for a
person, and whether the shipped role and rubric change. The spec adds R55
to this unit's dependencies, for the draft view it extends.

Issue [#191](https://github.com/mikev10/olympus/issues/191). The spec gate is the last point where a person shapes what
gets built, and for a UI change it approves layout from text alone.

- For an intent that touches the UI, the spec draft carries a static
  mockup with no scripts and no network access, beside the spec.
- The mockup is an illustration for the person at the gate. It is not an
  acceptance criterion and no check reads it.

**Opens with a contract amendment** to the admission record (the spec's
A-R75-02), and to the context grants if the maintainer confirms the spec's
third decision as recommended (A-R75-03).

**Why M3:** it belongs with R3, which gives the line a browser to judge a
UI by.

### R76 — The line runs behavioral scenarios from the locked manifest

**Spec:** `docs/plan/R76-line-scenarios.md` (A-R76-01, drafted on 2026-12-24),
which holds what the code holds, the deliverables, the contract amendments,
the tests that prove them, the out-of-scope list and the done-when. Read
against the code as it stood on that date, the spec has a `behavioral`
check carry a scenario of one of the three kinds or a command, never both.
Admission reads the scenario with its kind's own reader and builds the
base's adapter set with the host's sandbox provider, so a kind that
provider cannot observe is refused there. At the base run and at `verify`
the scenario is handed to its kind's adapter in the sandbox every check
gets, and the adapter's result is the check's. A file the scenario starts
that is not the product is admitted with the acceptance tests and mounted
read-only from the locked bytes, beside the tree and not in it. The base
rule reads a scenario's expectation where it reads a command's exit code.
The spec adds R15, whose base run a declared scenario joins, to this
unit's dependencies, and R134. The spec listed three choices for the
maintainer, each confirmed as recommended on 2026-12-24 (A-R76-04): what a
browser observation's `visible` promises (#252), which moved with its
deliverable to R134; that a scenario that observed nothing on the base has
not failed there; and that a file a scenario's vector names raises the
`integrate` exit as a pinned command's does.

Found while R3's spec was written (D-A-BR-07). P8, P11, and R3 each ship a
behavioral adapter proved in isolation, and no real run uses one: the line
builds every adapter set with `provider: null`, and a `behavioral` check in
the manifest is a pinned command run inside the product's container, so its
verdict is the exit code of a process the product runs beside. P11 left "executing HTTP scenarios from a
`VerificationManifest`, and provisioning the fresh sandbox a scenario runs in"
to I1, and I1 did not take it.

- **Contract amendment first.** A `behavioral` check can carry a scenario and
  its kind in place of a command. The scenario is locked with the manifest.
  This is the spec's A-R76-02, to the check's type. The change to the
  browser observation is R134's (A-R134-01).
- The line builds the adapter set with its sandbox provider, hands each
  scenario to the adapter of its kind in a fresh sandbox, and records the
  adapter's result. A kind the set does not carry refuses the run at
  admission, naming it.
- Locked files a scenario's `serve` starts, an identity stand-in among them,
  reach the sandbox from the Vault and never from the tree the agent wrote.
- It pays the assertion D-P11-07 left owed: two scenarios never share a
  handle.
- What a browser observation's `visible` promises ([#252](https://github.com/mikev10/olympus/issues/252), D-R3-16)
  was this unit's to decide. R134 owns it since 2026-12-24 (A-R76-04), and
  this unit depends on R134.

**Why M3:** until it lands, `behavioral:cli`, `behavioral:http`, and
`behavioral:browser` are unavailable on every real run, which is one of the
things that keeps L3 refused.

### The backlog after R3: every open issue has a home

Placed on 2026-11-27, after R3 merged (#251). Seven open issues named no
unit. Each is now named by a unit below or folded into an existing unit.
As with the backlog after R57, each section restates its issues, and the
spec is written when the unit starts and verified against the code then.

**Folded into existing units:**
- [#256](https://github.com/mikev10/olympus/issues/256) (the example policy and `init` grant no planning, so
  `--draft-plan` needs a hand edit) was given to R64, which is what a
  first-time operator meets at `init`. R64's entry gave it no deliverable
  and R64 did not deliver it; R90 owns it since 2026-12-07 (D-A-BL-15). A
  test holds the setup files to the examples byte for byte, so both change
  together.
- [#264](https://github.com/mikev10/olympus/issues/264) (the critic-plumbing tier is refused by `buildGraph`
  since A-R53-01, and no workflow runs it) joins R70, which reworks the
  critic arm. The tier names its image by content ID, and a workflow runs
  it, so a rule that refuses it again goes red.
- [#273](https://github.com/mikev10/olympus/issues/273) (the model tier fails at the critic arm: the critic's
  driver call fails at the invocation layer three times, and the error
  does not say why) joins R70 with #264, placed on 2026-11-28. The arm's
  error carries the failed attempt's detail, and the tier #264 repairs
  seats the critic without a model, so the fault is found before a paid
  run. R59's token baseline is recorded by the first model-tier run after
  that, and until then its list of held results stays empty.
- [#258](https://github.com/mikev10/olympus/issues/258) (the `openai-responses` dialect takes an answer that
  names no tier as served at the default) joins R72, whose paid Codex runs
  are where a live Responses answer's `service_tier` can be read. The relay
  records the tier it read, and the dialect refuses a missing or null one
  only if every live answer carries it.

**Folded into R78:** [#267](https://github.com/mikev10/olympus/issues/267) (the three paid suites in
parallel jobs). It is a gate change, and R78 reworks the same `conformance`
job, so one change takes both.

**Suggested order:** R77 soon, because each intermittent failure costs a
rerun, and a rerun of a labelled run pays the model again. Then R78,
which shortens CI's critical path.

### R77 — Test runs are deterministic and leave nothing behind

Issues [#253](https://github.com/mikev10/olympus/issues/253), [#259](https://github.com/mikev10/olympus/issues/259), [#260](https://github.com/mikev10/olympus/issues/260). Two failures seen once each, and the
containers a killed run leaves behind.

- A waiter on a harness image's tag lock waits on a holder file that is
  still empty, as it waits on one it cannot read, instead of failing on the
  parse (#253). A test that holds the lock with an empty holder file fails
  first.
- The latest of several decisions recorded in the same millisecond is the
  one written last, not whichever the Vault lists last (#259). If ordering
  needs a field on a Vault record, the unit opens with a contract amendment.
  The entry is run with one fixed `decidedAt` and fails first.
- Every container and network the sandbox creates carries an ownership
  label, and a sweep removes only labelled ones that are exited, dead, or
  created and stale, and then labelled networks with nothing attached
  (#260). It never matches by name prefix, never prunes unlabelled
  resources, and never touches a running container, since parallel
  sessions share one daemon.

**Contract amendment (A-R77-01):** `readDecisions` promises the order
recorded. The decision record gains no field; the local Vault keeps the
order beside the records, and one stored before it is listed first.

**Out of scope:**

- removing a running container, whoever owned it. A run killed while its
  containers still run leaves them until they stop, so #260's "killing a
  run and starting a new one leaves no orphans" is met only for what has
  stopped
- matching by name prefix, `docker network prune`, and anything unlabelled,
  including what earlier runs left before the label existed
- images and build cache
- #254, a second tag-lock failure, unless the #253 fix proves to be the
  same fault
- any change to what a decision record holds
- CI workflows. Runners start clean; the sweep is for a shared local daemon

**Done when:** `node scripts/local-check.ts full` passes, and within it
`packages/sandbox/test/image-lock.test.ts` (the empty-holder cases),
`packages/sandbox/test/sweep.test.ts`, the ordering cases in
`packages/vault/test/local.test.ts`, and `I2.refused-run-reads-refused`
run with one fixed `decidedAt`, each seen failing on the old code first.

**Gate paths:** `packages/conformance/`, for the entry and for labelling
the containers its fixtures start; `packages/vault/src/types.ts`
(A-R77-01); and `vitest.config.*`, where each package that starts
containers runs the sweep before its tests. The pull request carries the
`gate-change` label.

### R78 — The registry shards across runners, and the paid suites run side by side

Issues [#268](https://github.com/mikev10/olympus/issues/268), [#267](https://github.com/mikev10/olympus/issues/267). After #266, the `conformance` job is CI's
critical path. `test/registry.test.ts` is one file of 396 tests, about 6
minutes, and vitest shards by file (#268). With `run-driver`, the Claude
Code driver, Codex driver, and line suites run one after another, about 9
minutes, before the registry starts (#267).

**Gate paths in scope:** `.github/workflows/ci.yml`; `packages/conformance/`,
for the registry's test files, the kit code that reconciles a shard's
report, and the package's scripts and test configuration; and the root
`package.json`, for the `conformance` script. The unit declares them, and
its pull request carries the `gate-change` label.

- The registry is evaluated once, and its entries run as several files or
  a job matrix, with one summary report last in the log.
- The baseline check and the external reconciliation each still run
  exactly once, and a shard that does not run fails the gate.
- The slowest entries bound what sharding wins; the spec records them.
- Each paid suite runs in its own job and hands its report to the registry
  as an artifact. Each still runs once per tree: the cache keys, a merge
  reusing its pull request's report (D-A-CI-06), and saving a report only
  after its suite passed are kept. A key reaches only the step that calls
  the model, and without the label the tests that call no model still run.
- `scripts/local-check.ts` follows the registry's new layout in the same
  pull request, so `v2` never holds a preflight that selects nothing.

**Out of scope:**

- making any entry faster; the slowest are recorded, not changed
- adding, removing, rewording, or re-owning any registry entry, and any
  change to `pending-baseline.json`
- what an external reconciliation accepts or refuses
- what the paid suites assert, their cache keys, the `run-driver` label
  rule, and the weekly cap
- the `static`, `sandbox`, `packages`, and `benchmark` jobs. If `sandbox`
  becomes the critical path, that is an issue, not a commit here
- `benchmark-model.yml` and `protected-paths.yml`
- #289, preflight choosing entries from what a branch changed

**Done when:** `node scripts/local-check.ts full` passes; a kit test shows
the single evaluation failing when a shard's report is absent, is for other
bytes, or omits a registry entry, each seen failing first; the pull
request's unlabelled run shows the shard jobs, the one summary last in the
registry job's log, and the gate red for the owed paid suites only; a
labelled run shows the three paid jobs side by side with each key in one
step; and a second run of the same tree calls no model. The times before
and after are recorded in `docs/decisions/R78.md`.

### R79 — The sweep keeps what a live owner still holds

**Spec:** `docs/plan/R79-sweep-owner.md` (A-R79-01, drafted on 2026-12-16),
which holds what the owner is, the deliverables, the tests that prove
them, the out-of-scope list and the done-when. Read against the code as it
stood on that date, the spec has the provider put a second label on every
object, naming the process that called `create`: its host, its id and
when it started. The sweep asks whether that process runs and has three
answers. A live owner's object is kept at any age. An owner that is gone,
and one the sweep cannot tell, both leave the age as it is, so no answer
removes anything sooner than today. The browser tests count on every
path, and the probe tests count only their own. What the spec does not
build is the last line of [#260](https://github.com/mikev10/olympus/issues/260): a running container whose owner is gone
is named in the sweep's report and is not stopped. A sandbox's container
has no end of its own and its wall-clock budget is a timer in its owner's
process, so a killed owner leaves it running with no budget; ending each
container at its own budget is left to a unit an amendment places once
this spec has merged, and #260 stays open for it.

Issue [#284](https://github.com/mikev10/olympus/issues/284), found by R77's external review (codex-2, codex-3) and
recorded there as a known limit. R77's ownership label names the provider
that made a container or network, not the run or process that owns it, so
the sweep takes thirty minutes of being dead as proof the owner is gone.

- The ownership label carries an owner a sweep can test for life, such as
  the owning process and its host.
- A labelled object whose owner is alive is kept at any age. A test that
  holds one past the age with its owner running fails first.
- A labelled object whose owner cannot be established is still held to the
  age, never removed sooner: an owner the sweep cannot read is a reason to
  wait, not to remove.
- The sweep still finds objects by the label alone, never removes a running
  container, and never forces a removal.
- The browser tests' error paths count containers too, and the wait for a
  running container is held to a deadline ([#338](https://github.com/mikev10/olympus/issues/338), D-A-BL-08). Pull
  request #326 has since held the listing to a label the suite's own
  provider writes, and the bullet D-A-BL-05 added is gone (D-A-BL-10). What
  is left: the tests of a failed call never count, so a browser container
  that only `destroy` removes passes all of them; and the test that waits
  to see a running container gives up after 100 looks 100 ms apart, which a
  slow start on a loaded host fails with nothing wrong.
- The probe tests count only their own containers (D-A-BL-13).
  `probeContainers` in `packages/sandbox/test/probe.test.ts` lists every
  container on the daemon named `probe-`, whichever run made it, as the
  browser tests did before #326. Should the unit find the provider itself
  leaves a probe container behind after `destroy`, that is a defect in
  what shipped, and the unit stops and says so instead of narrowing the
  listing over it.

**Out of scope:** removing a running container; anything unlabelled;
images and build cache; a removal conditional on a finish time, which
Docker does not offer, so a container restarted and stopped between the
sweep's look and its removal is closed only as far as the owner test
closes it.

### The backlog after R77: every open issue has a home

Placed on 2026-11-28, after R77 merged (#283). Five open issues named no
unit: one found by R3's external review, two by R47's work and review, and
two by R78's review. Each is now named by a unit below or folded into an
existing unit (D-A-BL-01). As with the backlogs before it, each section
restates its issues, and the spec is written when the unit starts and
verified against the code then.

**Folded into an existing unit:**
- [#252](https://github.com/mikev10/olympus/issues/252) (a browser observation reads a clipped or covered element as
  visible) joined R76, which is the first unit where the line relies on
  `visible`. R3 recorded that R76 owns it (D-R3-16). R134 owns it since
  2026-12-24 (A-R76-04), and R76 depends on R134.

**New units:** R80 ([#294](https://github.com/mikev10/olympus/issues/294), [#297](https://github.com/mikev10/olympus/issues/297)) and R81 ([#298](https://github.com/mikev10/olympus/issues/298), [#299](https://github.com/mikev10/olympus/issues/299)).

**Already placed outside these tables:** [#289](https://github.com/mikev10/olympus/issues/289) (preflight chooses
the registry entries a changed package can affect) is maintainer tooling in
`scripts/local-check.ts`, went through its own pull request after R78
(D-R77-09), and is delivered as D-TOOLING-32.

**Re-placed, because the unit that held each merged without closing it:**
- [#37](https://github.com/mikev10/olympus/issues/37) (rolled yield is build-only until review records attempts)
  was given to R28, and R28's record does not take it up. It joins R11,
  the first reader of a yield rolled across stations, as #232 did.
- [#260](https://github.com/mikev10/olympus/issues/260) (containers and networks left behind by an interrupted test
  run) was delivered by R77, all but one line: a killed run's containers
  that are still running stay until they stop, because a running container
  is never removed (D-R77-03). That line joins R79. Once the label names an
  owner a sweep can test for life, R79 decides at start whether a running
  container whose owner is proved gone may be stopped, or records the limit
  as permanent and closes the issue. R79's out-of-scope list stands until
  then.

**Closed while placing, each with its evidence on the issue:** #71 (R25's
property checks catch `hard-coded-output`, `docs/benchmark/v2-deterministic.json`),
#238 (answered by R3's spec, "What a sandboxed browser cannot reach"), and
#254 (the same fault as #253, fixed by R77; its one recurrence was on a
tree without the fix). Two that were never one fix moved to Discussions:
#197, the token-efficiency list (discussion #302), and #173, a question
about the review runner's model (answered in D-TOOLING-24, and its discussion removed). The watch item the
backlog after R57 kept for #197 ends here: new ideas go on the discussion,
and each that becomes work gets a unit.

### R80 — A security scan that could find nothing is refused

Issues [#294](https://github.com/mikev10/olympus/issues/294), [#297](https://github.com/mikev10/olympus/issues/297). The first was found while R47 was built, the
second by R47's external review (codex-1) and confirmed by running it. R47
refuses a pinned scanner declared with no rule. It does not judge what the
rules can find, so two scans still read as clean having been unable to
find anything:

- Semgrep, given rules whose `languages` cover no file in the tree, exits 0
  with nothing scanned, and the report is read as nothing found.
- gitleaks, given a config that holds rules and an allowlist matching
  everything, exits 0 with no finding over a tree that holds a token the
  default rules report.

What the unit delivers:

- A static-analysis scan that scanned no file, in a tree that holds source
  of the stack the adapter set detected, is refused. That is read from the
  scanner's own report of what it scanned, never from its exit code.
- A pinned secret-scan config is proved able to find before it is trusted:
  the runtime runs the pinned scanner with the pinned config over a tree it
  seeds with a secret the default rules report, and refuses the run when
  the secret is not found. Every pinned config must extend the default
  rule set, so that the proof covers all of them (A-R80-01).
- Each refusal names the scanner and the reason. Neither is a warning.

**Decided at start** (A-R80-01, confirmed 2026-11-28):

- A static-analysis scan is refused when the tree holds source of its stack
  and the scanner's report lists none of that source as scanned. An empty
  list is one case of it: a rule set for `json` reads a Node.js tree's
  `package.json` and none of its code.
- The runtime writes its own empty `.semgrepignore` into the copy it scans.
  With the tree's own set aside and none in its place, Semgrep falls back to
  a built-in list and skips `test/`, `tests/`, `dist/`, `build/`, `vendor/`
  and `node_modules/`, so code a change wrote there was never read.
- The secret is seeded into the copy every secret scan already scans, at the
  base, at `verify` and in the nightly sweep. The report must hold it, and
  the runtime removes it before any finding is stored. A configuration that
  does not extend the default set is refused before any scan, at each point
  R47 refuses rules that hold none.

**Done when:** through the real images, rules that cover none of a tree's
source are refused at the base, at `verify` and in the nightly sweep, each
naming the scanner and the reason, and the same rules over a tree that
holds no source of its stack are not; a report that does not say what it
scanned is refused; source under `test/` and `dist/` is scanned; each of
#297's three catch-all configurations is refused; a configuration of its own
rules alone is refused at each admission point; the default configuration
and one with a path allowlist for fixtures pass; the seeded secret is in no
finding and no stored output; and deleting either check fails an assertion.

**Gate paths:** `packages/conformance/`, for those assertions. The pull
request carries the `gate-change` label and the squash body carries
`Gate-Change: acknowledged`. No contract file changes: each refusal travels
as the reason a check did not start, and as `scan-failed` in the nightly
record.

**Out of scope:** judging whether a rule is any good; inline
`gitleaks:allow` comments, which the runtime's arguments already ignore;
scanners R47 does not pin.

**Why M2, and before the publish:** it is the gap that moved R47 before the
publish (D-A-DU-01), one step further in. A scan that looked at nothing
reads as a clean scan, which is a missing check passing where it must
refuse. The config is text locked in the Vault and written by the manifest
or policy author, so no agent can reach it: what this closes is an
operator's mistake reading as a pass.

### R81 — The registry's reports are read where a change cannot write them, and kept for the merge

Issues [#298](https://github.com/mikev10/olympus/issues/298), [#299](https://github.com/mikev10/olympus/issues/299), found by R78's external review (codex-1 and
gemini-1; codex-4) and verified against the code. Both are about the
reports the conformance jobs pass from the step that runs to the step
that reads, and both change the gate's workflow, as R78 did.

- The process that evaluates the registry loads application code:
  `packages/conformance/vitest.config.ts` runs
  `packages/sandbox/test/sweep-setup.ts` as `globalSetup`, and the
  registry's modules import the application packages. Since R78 the shard
  reports and the suites' reports are on disk before that process starts,
  so code in a pull request to an application package could rewrite a
  report before it is read. R78 recorded it as a known limit (D-R78-09).
  The unit makes the evaluation read reports that no code from the change
  could have written. Three routes are in the issue and one is chosen at
  start: protect the setup file, evaluate from a registry description that
  loads no application code, or have each shard job publish its report's
  digest and refuse a report that differs.
- A labelled pull request run that holds a usable report uploads the merge
  artifact whether the report came from the cache or from a fresh run.
  Today the upload runs only when the cache missed, so a re-run after a
  cancelled or failed run goes green on the cached report and the merge
  pays for the suite again.
- `executionInputs` in `packages/conformance/src/kit/run-report.ts` says
  the lockfile is hashed as a root input, and no root file is hashed.
  Either it is hashed or the comment is corrected.

**Out of scope:** what the registry asserts; the shard layout R78 set; the
benchmark's results, which R71 binds to their run.

**Why after the publish:** this is the repository's own CI, and no
operator's run passes through it. Forging a report needs deliberate
tampering in a pull request the maintainer reads, every shard job must
still be green, and the missed upload costs one paid run and turns nothing
green that should be red.

### The backlog after R80: one review finding no unit owned

Placed on 2026-11-29, after R80 merged (#320). Both external reviews of R80
found that it refuses a scan that could find nothing and admits one that
read only part of the tree. That goes past what R80 was confirmed to build,
and no open unit owned security scanning, so the finding was filed as
[#321](https://github.com/mikev10/olympus/issues/321) and is placed here (D-A-BL-04). The spec is written when the unit
starts and verified against the code then.

### R83 — A security scan that read part of the tree is refused

Issue [#321](https://github.com/mikev10/olympus/issues/321), raised by both families' reviews of R80 (codex-1,
gemini-2, gemini-3) and confirmed by running the pinned scanners. R80
refuses a scan that read none of a tree's source and a secret scan that
does not report the secret the runtime seeds. Two scans still read as clean
having read part of the tree:

- Semgrep passes as soon as one source file of the stack is in its scanned
  list. Rules for `typescript` pass on a repository that also holds `.js`
  files, none of which is read, and rules for one language pass in a tree
  that declares two. (As first written this named `javascript` rules on a
  TypeScript repository; the pinned Semgrep reads `.ts` under those,
  A-R83-01.)
- gitleaks, given `[allowlist] paths = ['''/''']`, reports the seeded secret
  at the root of the copy and no file in any subdirectory.

What the unit delivers:

- A static-analysis scan is refused when a source file the tree holds is
  not in the scanner's scanned list. Whether that is every source file, or
  one per language family the tree holds, is decided at start: the first
  refuses `languages: [typescript]` on a repository with one `.js` file,
  and the second admits a rule set that leaves most of a language unread.
- The secret scan's proof is seeded where a path allowlist that spares the
  root does not spare it: a second seeded secret under a subdirectory, in a
  file with a source extension. Where it is placed, and how a tree that
  already holds that path is refused, are decided at start.
- Source the stack's manifests do not name at the root is counted: a
  manifest in a subdirectory, and an extension in another case.
- Each refusal names the scanner and the file that was not read.

**Decided at start** (A-R83-01, confirmed 2026-12-06):

- Every source file. A static-analysis scan is refused when any source file
  the tree holds is not in the scanner's scanned list. The pinned Semgrep
  reads `.mts`, `.cts` and an extension in another case under no language,
  so a tree that holds one needs a rule that reads it; `init`'s rule set
  gains one for `.mts` and `.cts`.
- The secret scan is seeded once for every source extension the runtime
  knows, under one directory at the root of the copy, whatever the tree's
  stack, and each seed must be reported. A tree that already holds that
  directory's name is refused before the scan.
- The stack is named by manifests at any depth, in the base and in the tree
  being scanned. A change can widen what a scan must have read and can
  never narrow it.

**Done when:** through the real images, at the base, at `verify` and in the
nightly sweep, static-analysis rules that leave one source file of the tree
unread are refused, each naming the scanner and a file that was not read:
rules for one language over a tree that holds two, a rule whose `paths`
exclude a file, a `.mts` file under language rules alone, an extension in
another case, and source under a manifest in a subdirectory, in the base or
written by the change; the same trees under rules that read every source
file are not refused, `init`'s rule set over a tree holding `.mts` and
`.cts` among them; a secret-scan path allowlist that spares the root, and
one that names a source extension, are each refused naming the scanner and
saying which seed was not reported, by its extension and that it was under
a directory, without the seeded path, which is in nothing stored; the default configuration and one with a path
allowlist for fixtures pass and report a token in a subdirectory; a tree
that holds the seeded directory's name is refused before the scan; no
seeded secret or seeded path is in a finding or a stored output; and
deleting either check fails an assertion.

**Gate paths:** `packages/conformance/`, for those assertions. The pull
request carries the `gate-change` label and the squash body carries
`Gate-Change: acknowledged`. No contract file changes: each refusal travels
as R80's do.

**Out of scope:** judging whether a rule is any good; an allowlist written
to exclude every path but the seeded ones, which no seeded path closes;
scanners R47 does not pin; the default rule set's own path allowlist
([#345](https://github.com/mikev10/olympus/issues/345)).

**Why M2, and before the publish:** it is R80's gap one step further in. A
scan that read part of the tree is a check that ran over less than it
reports, and the first people to write these rule sets are the people the
publish reaches. The rules are locked in the Vault and held to the base
before any task runs, so no agent can reach this: what it closes is an
operator's rule set covering less than it appears to.

### The order to daily use

Set on 2026-11-28 (D-A-DU-01). "Daily use" is the first v2 publish, R46b: a
person installs from npm, runs `init`, and uses the line on their own
repository every day. Twenty-one M2 units were open on that date. Seventeen
come before the publish and four after it. No milestone changes: this is an
order, and the dependency table above still decides what can start.

Nothing that guards the gate, the Vault, or a person's tree is in the four.

**Before the publish, in four groups.** Units in one group touch different
packages and can be worked at the same time, one session and one worktree
each. A later group does not wait for an earlier one unless the dependency
table says so.

1. **The tests and CI every later unit pays for:** R77, then R78. R60, which
   was already open, runs beside them. R96 (an assertion that fails now and
   then on a closed connection; added on 2026-12-07, D-A-BL-18).
2. **What the line may be judged by, and what it may leave behind:** R44a (a
   drafted check may name a path the builder can write, I3), R63 (drafted
   files left in the person's checkout, approved tests missing from the
   pull request), R67 (committed directories no check ever reads; needs the
   maintainer's design at start), R68 (instruction files loaded during tool
   use), R41 (the enforcement record's order and completeness), R65 (a
   rejected key found at start-up, not mid-run), R47 (no dependency audit for
   Python, and a scanner with no rules validates), R80 (a scan that could
   find nothing reads as clean; added on 2026-11-28, D-A-BL-01, which makes
   eighteen before the publish), R82 (the Codex driver's half of R68; added
   on 2026-11-28, D-A-BL-03, which makes nineteen), R83 (a scan that read
   part of the tree reads as clean; added on 2026-11-29, D-A-BL-04, which
   makes twenty), R85 (a scan's coverage held to what the tree holds; added
   on 2026-12-06, D-A-BL-11), R97 (admission reads a run's artifacts
   through a link that leaves the workspace; added on 2026-12-07,
   D-A-BL-15), R106 (a task's id is text a workspace file or a planner's
   draft supplies, and the runtime uses it as more than text it shows;
   added on 2026-12-09, D-A-BL-24), R118 (under the shipped rules, with
   no operator rule set, a generic secret is not reported when its key is
   named to fit a default rule's own allowlist; added on 2026-12-15,
   D-A-BL-29).
3. **Repositories that are refused or slow today:** R45 (npm and pnpm
   workspaces), R43 (readiness installs, with granted hosts), R62 (the base
   install reused), R69 (a Python build runs its tests), R84 (the install runs
   pnpm 12, so the line runs on this repository; added on 2026-12-06,
   D-A-BL-09), R87 (the nightly audit's proof that the advisory host was
   asked; added on 2026-12-06, D-A-BL-12).
4. **The first run, then the publish:** R64 (`init`), R90 (the example run
   grants planning; added on 2026-12-07, D-A-BL-15), R42 (getting-started
   documents, written last so they describe what ships), R46a and R46b (the
   publish; one unit, R46, until A-R46-03), with R126 between them (the
   tree an install of the published package holds is the lockfile's: a
   published version can never be replaced, and R46b's rehearsal is where
   it is first seen from the registry; added on 2026-12-19, D-A-BL-32) and
   R128 (a change that plants a file an agent or an editor runs on opening
   the repository is not pointed out to the person who approves it; added on
   2026-12-21, D-A-BL-35). R128 was to merge before `5.0.0`'s version pull
   request; `5.0.0` was published without it on 2026-12-22, and it merged
   the next day. `5.0.1` was made to carry it (D-A-BL-37) and was never
   tagged: the next version is `5.1.0`, which carries R128, R92 and R51
   (D-A-BL-38). It is published by the same workflow once the maintainer
   has used it on a real repository (D-A-PB-02).

**R84 is the next unit started** (set on 2026-12-06, D-A-BL-09). R45
merged on 2026-12-06 and installs workspaces with pnpm 10; this repository's
lockfile is pnpm 12's, so R84 is what lets the line run on Olympus itself.
Before it, R45 was named next (set on 2026-12-04, D-A-DU-02). This
repository is a pnpm workspace, so until R45 lands the line refuses it and
cannot be run on Olympus itself. R45's dependencies are done and no group
waits for another, so this changes no dependency, no milestone, and no
group: it says which ready unit is taken first.

**R11 is started beside the publish's last units** (set on 2026-12-21,
D-A-BL-34). It is M3 and was not in the order, and its dependencies are
done. It builds the `learning` package and one scheduled job, and touches
no file the publish changes, so it delays nothing here. The way to a line
that improves its own roles and prompts is R11, then R70, then R127: R11
derives proposals that need no model, R70's arm is the first in which a
model builds, and R127 accepts a proposal to a role's text only on that
arm's held-out results. R70 stays in the list after the publish, which
orders and does not hold back: it can start whenever the maintainer sets
its cap.

**R88 is taken after R133, before the other units after the publish** (set
on 2026-12-24, D-A-BL-38; R133 is built next, D-A-BL-39). The first
repository the maintainer chose to use the published product on is a
Next.js application with Prisma and Google Fonts, and the line refused it
at L0 until the repository itself was changed. R88's dependencies are done. It holds back neither `5.1.0` nor any other unit.

**After the publish:** R61 (one repository map per base commit: a cost
saving, measured by R59's report), R70 and R71 (the benchmark's critic arm,
and a result bound to its run: maintainer tooling, on no operator's path),
R72 (the Codex tier map: it changes which model a seat gets, never whether
the gate holds), R79 (the sweep's owner test: it guards a shared local
daemon against a stall no step makes today, added on 2026-11-28 when R77
merged), R81 (the registry's reports: this repository's own CI, on no
operator's path; added on 2026-11-28, D-A-BL-01), R86 (the paid benchmark
run: this repository's own CI, started only by the maintainer's label; added
on 2026-12-06, D-A-BL-11), R88 (hosts a build may reach: the scan names the
refused host today, and the grant is new; added on 2026-12-07, D-A-BL-16,
and taken after R133 since D-A-BL-38),
R89 (a file where a dependency tree belongs: it fails closed today; added
on 2026-12-07, D-A-BL-16), R92 (the identity the runtime's commits carry: a
preview host's convenience, with a workaround in the README; added on
2026-12-07, D-A-BL-15), R93 (source no language rule parses under its
own name: a stated limit that fails closed with no text rule), R94 (bytes
the secret scan does not read: secrets hidden on purpose), R95 (a scan
that throws where it should refuse: it fails closed; all three added on
2026-12-07, D-A-BL-18). R98 (the install store pruned: it grows by one
install for each lockfile a host meets, and deleting it by hand is safe;
added on 2026-12-07, D-A-BL-19). R99 (what a second family adds to
review, measured: no run is wrong without it, and it changes no rule;
added on 2026-12-07, D-A-BL-20). R100, R101 and R102 (a cheaper tier
and a second route, the reviewing family named in the policy, a driver for
a Google model: a run is not wrong without them, it costs more and is set
up in two places; added on 2026-12-08, D-A-BL-21). R103 (a bound on how
many artifacts a request names: no run is wrong without it, and the caller
it holds back already bears the local token; added on 2026-12-08,
D-A-BL-22). R104 (an error while
admission reads the base: nothing is admitted, and a directory is left
behind) and R105 (a scan that does not say `create` will refuse the
commit: the refusal itself names the paths; both added on 2026-12-08,
D-A-BL-23). R107 (the nightly audit's request check, by path: a clean
report still needs an advisory answer, and what the check cannot see is
said in its own title; added on 2026-12-09, D-A-BL-24). R109 (an error
late in admission: nothing is admitted, and a directory is left behind;
added on 2026-12-11, D-A-BL-26). The M3 units
follow as the dependency table orders them; R108 (a registry report the
change did not write) is one of them, added on the same day. R110 (a
plan's reading made at one cutoff) and R111 (who posted a deploy status)
are two more, both after R30, added on 2026-12-11 (D-A-BL-26). R112 (a
secret across one of the scanner's reads) and R113 (an allowlist that reads
text beside a secret) join the M2 units after the publish: each is a secret
hidden on purpose, with the limit stated in the README. R114 (a preview
deploy as evidence) and R115 (a platform's own rollbacks and alerts) are two
more M3 units after R30, and neither starts before an amendment gives it a
spec; all four added on 2026-12-12 (D-A-BL-27). R116 (where a run's time
goes, station by station) joins the M2 units after the publish: it derives
from records the runtime already keeps and changes nothing a run does. R117
(a review seat for the rules a spec states) is an M3 unit that does not
start before an amendment gives it a spec; both added on 2026-12-14
(D-A-BL-28). R119 (two occurrences of one secret on one line told apart: a
second copy placed beside the first on purpose, with the limit stated in
the README) and R120 (what an audit's tool asks after an error answer: it
can reach no host but the one policy granted, and a report that is not
whole is refused either way) join the M2 units after the publish; both
added on 2026-12-15 (D-A-BL-29), with R118, which comes before the publish
and is in the second group above.
R121 (two units in flight no longer conflict in three shared
files) joins the M2 units after the publish: it changes nothing a run does
and makes each unit after it cheaper to merge; added on 2026-12-16
(D-A-BL-30). R122 to R125 (the decisions made while a unit is built and
merged are measured, and the merge gate opens for the lowest-risk class on
the result) join the M2 units after the publish: they change nothing a run
does, and they measure the sessions that build this repository, not the
product; added on 2026-12-17 (D-A-BL-31). R129 (what building in parallel
costs) and R130 (one migration run against an estimate written first) join
them: the first derives from records the runtime already keeps, and the
second runs the published product and changes nothing in it; both added on
2026-12-21 (D-A-BL-35).
R131 (a benchmark run refused before its item's change is built, counted
as a catch with nothing kept to say why) and R132 (an invariant's registry
entries in more than one file, so the longest share is not as long as I5)
join the M2 units after the publish: each is this repository's own CI, on
no operator's path, and neither changes anything a run does; both added on
2026-12-22 (D-A-BL-36).
R133 (skills a person's own assistant session drives the CLI with, and the
command that installs them) is built next: it changes nothing a run does,
and it is what lets a person use the published package from the session
they work in; added on 2026-12-24 (D-A-BL-39).
R137 (the nightly review seat's record names no harness image) joins the M2
units after the publish. It owns #218, which was to be an amendment. The
fault is in the published package and changes nothing a run does: a nightly
review job, which intake starts and `create` never does, writes its record
without one field that names the image its reviewer ran in. Each publish's
release notes name #218 until the unit merges; placed on 2026-12-19
(D-A-BL-33) and made a unit on 2026-12-27 (D-A-BL-42). #424, placed with it,
is closed (D-TOOLING-47).
R136 (a verdict the code under test cannot write) is an M3 unit after R50
and R76, and does not start before an amendment gives it a spec. Its bug,
#216, is in the published package, and each publish's release notes name it
until the unit merges; added on 2026-12-27 (D-A-BL-42).
R139 (a run carries on only from what the runtime wrote) is an M3 unit after
R49, and does not start before an amendment gives it a spec. It guards against
a process on the host that can write the store's files, and no agent can: the
store is mounted into no sandbox. It holds no publish; added on 2026-12-30
(D-A-BL-45).

Two open bugs whose units come after the publish are named in each
publish's release notes with them, until their units merge: #484 (R131)
and #491 (R132). Neither is in the published package. The benchmark's
deterministic job is not one the required check waits for, and the
registry's shares have run under a 25-minute limit since D-A-CI-12; added
on 2026-12-22 (D-A-BL-36).

R135 (a sandbox refused because the daemon gave its new network addresses
that overlap another's) joins the M2 units after the publish: provisioning
refuses, which is the safe way to fail, and a run that is started again
gets its network. Its bug, #529, is named in each publish's release notes
until the unit merges, with the two above. Unlike them it is in the
published package: an operator whose host provisions several sandboxes at
once can meet the same refusal; added on 2026-12-27 (D-A-BL-41).

#540 (a paid run's hold is known by its pull request alone, so two sessions
on one pull request can pass the weekly cap or release each other's hold)
has no unit and comes after the publish, as #424 did (D-A-BL-33). It is
`scripts/paid-run.ts`, this repository's session tooling, and nothing of it
is in the published package, which ships `dist` and nothing else. Each
publish's release notes name it until its tooling change merges; placed on
2026-12-28 (D-A-BL-43).

#550 (a hold released on a person's words leaves no record, two flag
combinations are taken that the script's own header rules out, and a lost
ledger reads as an empty week) has no unit and comes after the publish, as
#540 did. It is `scripts/paid-run.ts` and the `merge-unit` skill, this
repository's session tooling, and nothing of it is in the published
package. Each publish's release notes name it until its tooling change
merges. #540, placed the same way, is closed (D-TOOLING-48); placed on
2026-12-30 (D-A-BL-44).

R138 (a carried spec admitted over a base that no longer derives what its
run requirements state) is an M3 unit after R74. It opens with a contract
amendment, and it changes what R74's ninth check refuses and nothing a run
does after admission; added on 2026-12-30 (D-A-BL-44).

A unit found necessary for daily use that is not in the seventeen is added
here by an amendment, with the reason.

### R82 — The Codex driver's instruction files loaded during tool use are covered

Found by R68, which closed the same gap for the Claude Code driver. No
issue: a finding joins a unit ("Issues: what stays open", rule 4).
`I3.codex-workspace-instructions-not-loaded` plants an `AGENTS.md`, an
override, a nested `AGENTS.md`, skills, and a config, and checks the
session's request and reply from the root and from a session started in the
nested directory. Its tasks ask for one word, so no tool ever touches a
directory, and a CLI that loaded an instruction file when a tool reads or
runs in a nested directory would pass.

- A session under the driver runs a tool call that reads a file in a nested
  directory, or runs a command there, and what it sends afterwards carries
  no planted instruction file.
- A control shows which plants the pinned Codex CLI does load during tool
  use without the driver's instruction settings. A plant with no control is
  not planted, and if the pinned CLI loads none, the unit records that with
  the run that showed it and registers nothing that could not fail.

**Decided at start:** how the tool call is produced. R68 scripted it from a
recording endpoint, which calls no model and costs nothing. The Codex
suite's assertion calls a real model today, where the model would have to
choose the call. Whether the Codex driver's relay can forward to a
recording endpoint the same way is read from the code first.

**Not verified:** whether the pinned Codex CLI loads any instruction file
during tool use at all. A coverage gap, not observed behaviour.

**Found by the unit (D-R82-02):** the pinned CLI, 0.166.0, loads none. With
the driver's instruction settings removed, a session that runs a command in a
nested directory, patches a file there, and views an image there sends the
root `AGENTS.md` from the start and no instruction file planted in that
directory. So the unit ends on the second branch of its done-when: nothing
is registered, `packages/conformance/` is untouched, and the control is kept
as a test in the driver's suite that fails when a later CLI loads one
(D-R82-03).

**Out of scope:** the Claude Code driver's assertions; the openai-compatible
driver, which runs its own tool loop and reads no instruction file; any
change to the Codex driver's invocation unless the control shows a plant
reaching a session under it, which is then a stop.

**Done when:** the assertion passes and fails with the driver's instruction
settings removed, or the unit records that the pinned CLI loads nothing
during tool use; `pnpm typecheck`, `pnpm lint`, `pnpm test`, and
`pnpm conformance` pass.

**Gate paths:** `packages/conformance/` is protected, so the pull request
carries the `gate-change` label and the squash body carries
`Gate-Change: acknowledged`.

**Why M2, and before the publish:** it is R68's reason, for the second
driver the publish ships. An agent that can instruct the seat judging it
through a file it leaves in the tree is judged by something it wrote (I3),
and an untested path there is evidence the publish would claim and not
hold.


### The backlog after R45: the install's own package manager

Placed on 2026-12-06, after R45 merged (#336). R45 installs npm and pnpm
workspaces with pnpm 10 and found that this repository's own lockfile,
written by pnpm 12, is one the pinned pnpm refuses (D-R45-02). The
maintainer chose a unit of its own for the move, taken next, and it takes
the one review finding of R45 that needed a contract change (D-A-BL-09).
The spec is written when the unit starts and verified against the code
then.

### R84 — The install runs pnpm 12, and the line runs on this repository

Issue [#337](https://github.com/mikev10/olympus/issues/337), and the lockfile R45 left out of scope (D-R45-02). The
runtime installs with pnpm 10.18.3. This repository pins pnpm 12.3.4, which
writes `pnpm-lock.yaml` as two YAML documents; pnpm 10.18.3 refuses that
file, so the line cannot run on Olympus itself. Run in the pinned image
when the unit started (A-R84-01): pnpm 12.3.4 ignores
`--config.hoist-workspace-packages=false` and `--config.fetch-retries=0`,
the two arguments that keep a workspace member from sitting where registry
code loads from and a failed fetch from being retried, and honours both as
`PNPM_CONFIG_*` environment variables. It honours `--ignore-pnpmfile`,
which D-R45-02 recorded as ignored and no run here reproduced. It refuses a
manifest that pins another pnpm, and behind the sandbox's proxy it cannot
download its own binary unless Node is told to read the proxy variables.
And `pnpm-workspace.yaml` reaches the install as written,
where pnpm reads settings from it: `nodeLinker: hoisted` and `modulesDir`
are honoured with no lockfile change (#337, found by R45's external review,
gemini-3).

What the unit delivers:

- The pinned pnpm moves to a version that reads this repository's lockfile.
  Whether one pin reads both formats or the lockfile's version chooses the
  pnpm is decided at start, by running each in the pinned image. Decided:
  one pin, 12.3.4, by hash, which reads both. The nightly audit shares the
  pin and moves with it.
- Every protection R34 and R45 proved under pnpm 10 is proved again under
  the new pin, each by an assertion that fails when it is removed: no
  script runs, no pnpmfile runs, no workspace member is hoisted beside the
  registry packages, the lockfile is installed exactly, and a failed fetch
  is not retried. An argument the new pnpm ignores is replaced by something
  it honours, or the install is refused; it is never passed for show.
- The lockfile reader reads the two-document format, refuses a document it
  does not know, and keeps every refusal it makes today.
- Only the keys of `pnpm-workspace.yaml` an install needs reach the
  install's sandbox: the workspace's packages, and what a frozen install
  compares against the lockfile. A file that does not parse is refused.
  The installer declares those keys, which is a contract change on
  `DependencyInstaller`; the unit opens with it as an amendment.
- The line runs on this repository: a conformance assertion installs
  Olympus's own lockfile through the declared install, in its pinned image.

**Contract changes (A-R84-01, confirmed 2026-12-06):**
`DependencyInstaller.format` gains `yaml-documents`, and the installer
declares the keys kept from a root settings file; `InstallRecord` gains
`env`; `DependencyAuditor.parse` is also given the audit's standard error.

**Done when:** pnpm's declared install, in its pinned image with no network
once corepack has fetched pnpm, runs no member's or dependency's script,
loads no pnpmfile, puts no member where registry code loads from, fails on
a manifest its lockfile does not match and leaves the lockfile unchanged,
and asks a failing registry once, and for each the same install with that
one protection removed does the thing; a workspace whose manifest pins
another pnpm installs from the copies the runtime makes, where pnpm refuses
the manifests as written; a two-document lockfile is read, and three
documents, a first document of another shape, and a config dependency are
each refused, naming the cause, with every refusal that exists today still
made; a workspace file's `modulesDir` does not reach the install, where the
file as written moves the dependency tree, each kept key changed after
locking fails the install, and a file that does not parse is refused; this
repository's own lockfile installs through the runtime's install and the
Docker sandbox with egress to the registry alone, failing when the registry
cannot be reached and never skipped; the audit reads pnpm 12's report and
names an unreachable advisory host from its standard error; `pnpm
typecheck`, `pnpm lint`, `pnpm test`, and `pnpm conformance` pass.

**Gate paths:** `packages/adapters/src/types.ts`,
`packages/vault/src/types.ts` and `packages/conformance/` are protected, so
the pull request carries the `gate-change` label and the squash body
carries `Gate-Change: acknowledged`.

**Out of scope:** workspaces in other package managers; a change that adds
a workspace package, which stays refused; registry code that loads a member
by a name it never declares, which `I3.runner-process-loads-only-base-code`
owned, and since R50 `I3.verdict-is-written-where-the-change-runs` does.

**Why M2, and before the publish:** the publish says workspaces install,
and the first repository anyone will try it against is this one. It is
also where the two ignored arguments are found before a person's lockfile
moves the pin for them.

### The backlog after R83: what its reviews found past what it was confirmed to build

Placed on 2026-12-06, at R83's merge gate (pull request #348). Both external
reviews of R83 found limits that hold and that no review fix closes, because
each changes what the unit's start decided (A-R83-01) or belongs to a change
that rode in its review range. Each was filed as an issue at triage and is
placed here (D-A-BL-11), with [#345](https://github.com/mikev10/olympus/issues/345), which R83's start left to a unit of
its own. The specs are written when the units start and verified against
the code then.

### R85 — A security scan's coverage is held to what the tree holds, rule by rule and path by path

Issues [#345](https://github.com/mikev10/olympus/issues/345), [#350](https://github.com/mikev10/olympus/issues/350), [#351](https://github.com/mikev10/olympus/issues/351), [#352](https://github.com/mikev10/olympus/issues/352). R83 refuses a
static-analysis scan that left a source file out of Semgrep's scanned list,
and a secret scan that does not report a secret seeded at the root and once
for each source extension under one directory. Four scans still read as
clean having covered less than the tree, each run against the pinned images
at R83's start or triage:

- Semgrep's list is of files any rule read. A `regex` rule with no `paths`
  puts every file on it, and a `typescript` rule that excludes `src/b.ts`
  beside it is admitted (#350, R83 review gemini-3).
- The seeds sample paths. `\.(TS|PY)$`, `^[^/]+\.py$`, `^[^/]+/[^/]+/` and
  `\.json$` each report every seed and hide a real file, and one rule's
  secret is the only one seeded (#351, codex-2 and gemini-5).
- gitleaks' default rules carry a path allowlist of their own: `go.sum`,
  `package-lock.json` and anything under `node_modules/` are skipped
  whatever the pinned configuration says (#345).
- Source is the extensions of the stacks a manifest names. A `.py` file in
  a repository with only a `package.json`, and a script with no extension,
  are required of no scan; and a requirements file under `docs/` names
  Python for the whole tree (#352, codex-4, gemini-4 and gemini-8).

What the unit delivers:

- Each source file is held to a rule of its own language, so a rule that
  reads every file does not stand in for one that skipped it. Whether that
  is two scans, language rules apart from `regex` and `generic` ones, or a
  refusal of such a rule with no `paths.include`, is decided at start. The
  rule `init` writes for `.mts` and `.cts` keeps passing, by a rule the
  decision names.
- The secret scan's proof sits beside what the tree holds: where the seeds
  go, whether one per directory and extension present in the copy, and how
  a tree that already holds a seed's name is refused, are decided at start,
  with the cost in files written per scan measured first.
- What the default rules' own allowlist skips is either scanned or the
  refusal says it was not.
- What counts as source is decided at start: every known source extension
  wherever a file carries it, or the manifests as today with the limit
  stated. A repository's stray helper script is the case measured.
- Each refusal names the scanner and what was not covered, and the README
  section "What these checks do not show" loses each line the unit closes.

**Out of scope:** judging whether a rule is any good; an allowlist that
names the seeded files themselves; scanners R47 does not pin; languages no
adapter supports.

**Done when:** through the real images, at the base, at `verify` and in the
nightly sweep: a language rule that skips a source file beside a rule that
reads every file as text is refused, naming the scanner and the file, and
`init`'s rule set over a tree holding `.mts` and `.cts` is not; a
secret-scan path allowlist that hides any file the tree holds is refused
naming the scanner and a hidden file, the four of #351 among them; a token
in a file the default rules' own allowlist hides is reported at that file's
path; a source file in a language no manifest names, and a script with no
extension, are each refused under rules that do not read them, naming the
file; a secret-scan rule that reuses a default rule's id is refused where
rules are admitted; no seeded secret or seeded path is in a finding or a
stored output; R80's and R83's assertions pass unloosened; deleting any of
these checks fails an assertion; and `pnpm typecheck`, `pnpm lint`,
`pnpm test` and `pnpm conformance` pass (D-R85-01).

**Gate paths:** `packages/conformance/`, for those assertions. The pull
request carries the `gate-change` label and the squash body carries
`Gate-Change: acknowledged`. No contract file changes.

**Why M2, and before the publish:** it is D-A-BL-04's reason one step
further in. R83's README says what its checks do not show, so nothing is
overclaimed today; what is left is an operator's rule set covering less
than it appears to, and the first people to write these rule sets are the
people the publish reaches. The rules are locked before any task runs, so
no agent can reach three of the four. The fourth it can: a change may add a
file in a language the base names no manifest for.

### R86 — The paid benchmark run takes its harness and its cap from the base branch

**Spec:** `docs/plan/R86-benchmark-base.md` (A-R86-01, drafted on 2026-12-27),
which holds what the code and GitHub's records hold, the deliverables, the
tests that prove them, the out-of-scope list and the done-when. Read
against the code as it stood on that date, the spec has a paid run started
from `v2` by a dispatch that names the pull request and the commit, and run
by `v2`'s copy of the workflow, the harness and the cap. The pull request's
request is read through GitHub's API as data, at the named commit, and
nothing of the pull request is checked out. The key is the benchmark's own,
kept in an environment GitHub opens to a run of `v2` alone. GitHub's record
of R54's run shows why the label cannot stay: a labelled pull request runs
its own copy of the workflow file, so nothing written on `v2` holds it. The
spec adds R54, which built the workflow, to this unit's dependencies. Three
choices are the maintainer's, and the spec lists them with a recommendation
each: how a paid run is started, where the key is kept, and how a unit
whose change is the harness itself gets its paid run.

Issue [#353](https://github.com/mikev10/olympus/issues/353), raised by both families' reviews of R83 (codex-1, gemini-1,
gemini-2, gemini-7), in whose range the `model-part` job rode
(D-A-CI-09). `.github/workflows/benchmark-model.yml` checks out the pull
request, installs it, and runs its vitest configuration with
`ANTHROPIC_API_KEY`. The cap, the tier and the price of a call are read by
`packages/benchmark/src/comparison.ts`, which the pull request controls;
the guard on `BENCHMARK_ITEMS` is a substring match; and nothing ties the
label to the commit it was added for. `model-tier` has the same shape.

What the unit delivers:

- The code that enforces the cap and holds the key comes from the base
  branch, and what the pull request names, the items and the arms, is read
  as data.
- The run is for the commit the label was added to: a push after it does
  not change what runs.
- `model-part` states its tier and its price of a call, as `model-tier`
  does.
- The change to the workflow is a CI amendment, declared at the unit's
  start and confirmed before it is built.

**Out of scope:** what the benchmark measures; the `run-driver` jobs,
which R81 owns the reports of; a metering service outside GitHub.

**Why after the publish:** this is the repository's own CI. Only a person
with write access can open a same-repository pull request or add the label,
and that is the maintainer alone today. It has to land before a second
person can do either.
### The backlog after R84: the audit's proof of contact

Placed on 2026-12-06, at R84's merge gate (#349). R84's external review
found that the nightly audit's proof that the advisory host was reached is
also met by downloading pnpm from that host (#355). It is older than R84
and needs a change R84 did not declare, so it has a unit of its own
(D-A-BL-12). The spec is written when the unit starts and verified against
the code then.

### R87 — The nightly audit's sandbox asks the advisory host and nothing else

Issue [#355](https://github.com/mikev10/olympus/issues/355). The nightly dependency audit counts a report only where
its sandbox's proxy recorded a connection to the advisory host. The pnpm
audit runs `corepack <pinned pnpm> audit` in a Node image that holds no
pnpm, and corepack downloads pnpm from `registry.npmjs.org`, which is also
pnpm's advisory host. The proxy records a host and no path, so the
connection the check looks for is on record before the audit asks for
anything.

What the unit delivers:

- The sandbox a pnpm audit runs in makes no connection to the advisory host
  except the audit's own request. How pnpm comes to be present without a
  download from inside that sandbox is decided at start, by running each
  way in the pinned image: at least a pinned image that holds it, and a
  separate fetch step whose result is mounted read-only.
- Whatever supplies pnpm is held to the same pin as the install's: the
  exact version and the hash of its package. One that hashes otherwise is
  not run.
- An assertion on the real path: a pnpm audit whose advisory request is
  refused, with pnpm present, records no connection to the advisory host
  and is refused as unreachable. It fails when the download returns to the
  audit's sandbox.
- Every auditor's declared egress is checked the same way: a request the
  audit's sandbox makes to its advisory host that is not the advisory
  request is found by a run, and removed or the stack is refused.

**Out of scope:** the install's own fetch of pnpm, which has no proof of
contact to meet; recording request paths in the proxy; advisory sources
other than the ones each auditor declares today.

**Why M2, and before the publish:** the publish says a clean nightly audit
is evidence that the advisory host was asked and found nothing. For pnpm,
the stack this repository itself uses, one half of that is met by fetching
the tool.

**Done when:** on the real path, in the Docker sandbox, every auditor's
audit whose advisory host is refused is recorded as `advisory-unreachable`
with no connection to that host that was not refused and exactly the
attempts its advisory request makes; the assertion fails when pnpm's
download or npm's check for a newer npm returns to the audit's sandbox; an
assertion holds what supplies pnpm to the install's version and to the
binary the install's hashed package fetches, and fails when either pin
moves alone; R84's real pnpm audit still finds its advisory; every package
change has a changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass.

### The backlog after R43: what its merge left open

Placed on 2026-12-07, after R43 merged (#362, `reviewed/R43`). R43 narrowed
[#141](https://github.com/mikev10/olympus/issues/141) and delivered two of [#160](https://github.com/mikev10/olympus/issues/160)'s three points, and its external
review found one defect in the install the line shares that no open unit
owns ([#365](https://github.com/mikev10/olympus/issues/365)). Each is placed here (D-A-BL-16). The specs are written
when the units start and verified against the code then.

### R88 — Hosts a build or a generation step may reach, granted by policy

**Spec:** `docs/plan/R88-build-hosts.md` (A-R88-01, drafted on 2026-12-28),
which holds what the code holds, what was run, the deliverables, the tests
that prove them, the out-of-scope list and the done-when. Read against the
code as it stood on that date, the spec has one policy grant, `generation`,
absent by default: the steps the runtime runs after each of its installs,
the hosts those steps may reach, and the directories they may leave in the
tree. The runtime runs them in a sandbox of its own, on the line and in the
scan alike, and every check and every other probe keeps no network. Only
the named directories are kept, never anything under a dependency tree, so
what a check's runner loads is still the install's (I3). It answers what
this entry leaves to the start: the grant is one object and not a list of
hosts, since the line has no build step for a list to apply to, and a
generation step is declared in policy and never read from the repository's
build script. Run on a Prisma 7 fixture and a `next/font` fixture, outside
the product's sandbox: the client and the build cache can each be left
outside the dependency tree by a step that runs once, and Prisma's own
engine cannot. Five choices are the maintainer's, and the spec lists them
with a recommendation each: the gate paths, which step the grant reaches,
the field, what is kept of what a step wrote, and where the two real
fixtures run.

Issue [#141](https://github.com/mikev10/olympus/issues/141). R43 lets the scan's install reach the hosts in the
policy's `installRegistries` and names a host the proxy refused. Every
other sandbox of a scan runs with no network, and the install runs with
lifecycle scripts off. A repository whose build fetches at build time, or
whose client is generated by a script that downloads (Prisma's engines,
fonts fetched by a Next.js build), is still held at L0, and its operator
has no grant to write.

What the unit delivers:

- A policy grant for the hosts a build or a generation step may reach,
  apart from `installRegistries`, absent by default. Whether it is one
  list or one per step, and what the field is called, is decided at start.
- The grant applies to the line's own step and to the scan's probe alike:
  the ceiling describes a build a run can repeat, which is why R43 did not
  give egress to the scan's build alone (A-R43-01).
- How a generation step runs at all, with install scripts off, is decided
  at start, by running each way on a Prisma fixture: at least a declared
  step that runs after the install under the grant, and leaving it to the
  repository's build script.
- A probe whose sandbox was refused a host names it from the proxy's log,
  as `build.install` does since R43.
- Assertions on the real path: with no grant the build's sandbox is given
  no network; with a grant it reaches that host and no other; each fails
  when its check is deleted.

**Out of scope:** hosts for test runs; browser downloads (R3's image owns
the browser); a default list of well-known hosts.

**Depends on:** R43, R34.

**Why M2, and after the publish:** since R43 the report says which host
was refused, so an operator sees a true L0 with its reason. Letting a
repository's own code reach the network is a new grant with its own risks,
and it is not hurried in before the publish. It is taken after R133
(D-A-BL-38).

**Seen on a real repository** (2026-12-24, D-A-BL-38), for the start to
check on its fixture: with the fonts made local, a build script that ran
`prisma generate` still failed, because Prisma 7 asks `binaries.prisma.sh`
for its schema engine even to generate a client. It passed offline once
`PRISMA_SCHEMA_ENGINE_BINARY` named an existing file. So one way to run a
generation step needs no grant, and the fonts do.

### R89 — The install refuses a file where a dependency tree belongs

Issue [#365](https://github.com/mikev10/olympus/issues/365). The shared install collects directories and links named
as a dependency tree, so a regular file named `node_modules` or `.venv`
is left in place, and placing the installed tree over it throws. R43 made
the scan report `build.install` as absent in that case. The line's install
still ends on the thrown error.

What the unit delivers:

- The install's plan refuses a tree that holds anything but a directory or
  a link under a dependency tree's name, with a reason that names the
  path, for a run and for a scan alike. Whether to remove such a file
  instead is decided at start; the line's workspace is the operator's.
- An assertion on the real path through the line, which fails when the
  refusal is deleted.

**Out of scope:** any other change to what the install removes or places.

**Depends on:** R43.

**Why M2, and after the publish:** it fails closed today. Nothing passes
that should not; a run ends on an error where a refusal with a reason is
owed.
### The backlog after R64: what the first run's unit left for an owner

Placed on 2026-12-07, at R64's merge gate (#363). R64 found three things it
could not deliver inside its scope, and each has a unit here (D-A-BL-15):
an issue the backlog had given it with no deliverable (#256), a finding of
its external review about a gate it did not change (#369), and the wrong
premise of one of its own issues (#370). The spec of each is written when
the unit starts and verified against the code then.

### R90 — The example run grants planning, so `--draft-plan` works on a first run

Issue [#256](https://github.com/mikev10/olympus/issues/256). R5a added drafting at `plan` (`create --draft-plan`). It needs
a `planning` key in the policy, a scope at `plan` for the roles `planner`
and `plan-critic`, and those two roles' files. `examples/policy.yaml`,
`packages/api/setup/policy.yaml`, `examples/roles/` and
`packages/api/setup/roles/` hold none of them, so a person who ran `init`
and then asks for a drafted plan is refused until they edit the policy by
hand.

What the unit delivers:

- A run from what `init` writes, with `--draft-plan`, is admitted with no
  hand edit. The policy the example ships grants planning with a stated
  bound: the most build tasks, and the roles a planner may seat them under.
  The bound is chosen at start and recorded with its reason.
- The two role files are in the example and in the setup, and the test that
  holds the setup files to the examples byte for byte holds these too.
- What `init` prints stays true: whether it goes on writing a graph file and
  a `create` command that names it, or prints `--draft-plan`, is decided at
  start. Both are run and the choice is recorded.
- An assertion that fails when the example stops granting what
  `--draft-plan` needs.
- The README's hand-edit instructions are removed or rewritten to match.

**Needs the maintainer at start:** the bound, and whether a first run
drafts its plan or is given one. A default that grants more is a default
people run with, so the session proposes the smallest bound that admits the
README's own example and waits for the answer.

**Out of scope:** what a planner may do, the plan critic's rubric, and any
change to admission's planning rules; these are R5a's and R5b's.

**Why M2, and before the publish:** #256 is labelled a bug, and the
getting-started documents (R42) describe the first run as it ships. A
documented flag that the documented set-up refuses is what the first reader
meets.

### R97 — Admission reads a run's artifacts only from inside the workspace

Issue [#369](https://github.com/mikev10/olympus/issues/369). Found by both external reviews of R64, which fixed the
same reading in the pre-check it added. Admission checks an artifact path as
it is spelled (not empty, not absolute, no `..` segment) and then reads
`resolve(workspace, path)` whole. A path that is a link, or that passes
through a linked directory, is followed wherever it points; a repository can
hold such a link as a committed file. Nothing bounds the read or requires a
regular file, and `C:name` resolves against a drive's current directory.
What is read is hashed, admitted, and written into every tree the run
builds.

What the unit delivers:

- Every file admission reads for a run (the spec and its parts, the
  acceptance tests, the verification manifest, the task graph, and the
  second read that overlays them on the base) is resolved through the file
  system and refused when it is not inside the workspace, when it is not a
  regular file, and when it is over a stated size. It is read from the
  handle whose size was checked. A link that stays inside the workspace is
  still read.
- One function does this for admission and for R64's pre-check, so the two
  cannot come to disagree about the same manifest.
- A drive-relative path is refused as absolute.
- The first step traces how far an admitted file's bytes travel (a prompt,
  a tree, the tests commit of the pull request) and records it, so the
  unit's record says what a link could have carried out.
- Assertions on the real path: an artifact linked out of the workspace, one
  reached through a linked directory, a device or a directory in a file's
  place, and a file over the limit are each refused before any sandbox or
  model is paid for, and each assertion fails when its check is removed.

**Out of scope:** a file replaced between the check and the read by a party
that can write the working copy while the request runs, which is the
operator; the content rules for each artifact, which are unchanged; links
inside the commit's own tree, which `materialize` already holds to the copy.

**Why M2, and before the publish:** this guards the gate. A run is judged
by its admitted artifacts, and a host run as a service takes the path from a
caller and the link from a repository.

**Gate paths:** `packages/api/src/run.ts`, `packages/api/src/validate.ts`,
and `packages/conformance/`.

**Done when:** on the real path, a run whose artifact is a link out of the
workspace, is reached through a linked directory, is a directory or a named
pipe, or is over the stated size is refused at admission with nothing
provisioned, no model called and no run state left; a link that stays
inside the workspace is read; a drive-relative path is refused as absolute;
admission and the pre-check give one manifest the same answer; deleting any
of these checks fails an assertion; R64's assertion passes unloosened; and
`pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
(D-R97-01).

### R92 — The host can name the identity its commits carry

Issue [#370](https://github.com/mikev10/olympus/issues/370). Every commit the runtime makes is authored by
`Factory runtime <runtime@factory.invalid>`, fixed in
`packages/api/src/integrate.ts`. A hosted preview service that builds only
for commits whose author is a member of its team refuses the factory's pull
requests, and no setting there can allow an address in a domain nobody
owns. R64's README section gives the workaround.

What the unit delivers:

- The host can be given the name and address its commits carry. With
  nothing given they are what they are today. An empty name, or an address
  that is not one, is refused at start-up and never met mid-run.
- The record of a run still says the runtime made the commit, whatever name
  it carries. The identity is a label for a service outside; nothing reads
  it as evidence of who did the work, and an assertion holds that.
- An assertion that the configured identity is the one on both commits the
  runtime makes, and that it fails when the setting is ignored.
- `init` writes the setting into `host.env`, commented out, and the README's
  "Hosted previews" section says how to use it.

**Out of scope:** signing commits; detecting a preview host; any setting on
the preview host itself; a different identity per run or per repository.

**Why after the publish:** nothing is refused or wrong without it. A person
whose preview host rejects the commits has a workaround in the README.

**Also in this unit ([#408](https://github.com/mikev10/olympus/issues/408), D-A-BL-26):** the first of #408's two
points. When GitHub answers `403` to the tree `integrate` writes and the
accepted change adds or edits a file under `.github/workflows/`, the
refusal names the Workflows permission and the files, and keeps GitHub's
own answer. The change, its tests and both families' reviews of it are on
the branch `agent/issue-408`. Its pull request (#419) was closed unmerged
on 2026-12-09: any change under `packages/api` needs a paid run of the
line's suite to merge, and D-A-BL-24's pull request named this unit as
where the change goes if it was not to have a run of its own. This unit
edits the same file and pays for that run anyway, so it carries the change:
it is taken from that branch, read again against `integrate.ts` as this
unit leaves it, and held by its tests. #408's second point, whether a
run is told before `integrate` that its change touches a workflow file, is
still the maintainer's to decide and is not in this unit.

**Done when:** with the host's two commit-identity variables set, both
commits `integrate` makes carry them as author and committer, and with
neither set they carry `Factory runtime <runtime@factory.invalid>`; half
the pair, a blank or unwritable name, and an address that is not one are
refused at start-up in the one list and by the integrator's constructor;
the record `integrate` returns and both commit messages are the same with
and without an identity, but for the commit ids; `init` writes the pair
commented out, and `.env.example` and the README list it; #408's refusal
holds under its tests; deleting any of these checks fails an assertion;
and `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
(D-R92-01).

### The backlog after R44b: what its review asked that it could not answer

Placed on 2026-12-07, after R44b merged (#344, `reviewed/R44b`). R44b's
external review raised one question the unit could not settle inside its
scope, filed as [#378](https://github.com/mikev10/olympus/issues/378) (D-A-BL-17). The numbers R88 to R90 are taken
or claimed by amendments open on the same day, so this unit is R91. The
spec is written when the unit starts and verified against the code then.

### R91 — What the test drafter is told about the repository's checks

Issue [#378](https://github.com/mikev10/olympus/issues/378). Since R44b the test drafter is handed the names of
the checks reported on the base commit, so its observation plan names real
ones. The names are text the repository's CI chose, up to 255 bytes each
and 500 of them. Above L2 the run is narrowed before the drafter sees
them. At L2 and below it is not, and at L2 a policy can let the test
draft lock with no person reading it. The test drafter is meant to work from
the spec alone, and this is a small channel around that. It cannot carry
the run's own implementation, because the names are read on the base
commit and no build has run; it can carry text about the repository as it
stood, written by whoever controls its CI.

**The route, decided** (A-R91-01, `docs/decisions/R91.md`; the maintainer's
answer on #530, 2026-12-27): the plan's checks are chosen at `spec`. The
spec drafter already reads the repository, so it is handed the reported
names and names the plan's checks in a part of the spec. The test drafter
is handed the checks that part names, and never the list.

What the unit delivers:

- **A spec part, `plan-checks.json`**, beside the spec's other parts:
  `{ "checks": [{ "app", "name" }, ...] }`, each entry in the shape a plan
  holds a check to, each once, at most 100, which is the most two lists of
  a plan hold. A run owes it when it drafts its observation plan, and a run
  that does not may not carry it. The list is empty only where an enabled
  subscription lists an environment the plan can name instead (R30).
- **At `spec`.** The check runs of the base commit are read before the spec
  drafter is called, and a reader that cannot be read whole stops the run
  there. The drafter is handed the reported names in its suffix, as the
  test drafter is today: the first 500 in the same order, told as "N of M".
  A part that is missing, does not parse, or names a check no run reported
  goes back by path and code.
- **A supplied spec** whose tests are drafted names its part as a file,
  `--plan-checks <path>`. Admission refuses the run without it, and refuses
  a part that names a check never reported.
- **At `test-design`.** The runtime renders the locked part's checks into
  the suffix of the drafter's request and of its critic's. A plan that
  names a check outside the part goes back. R44b's gate still holds the
  plan to every reported run, unchanged.
- **Who else reads the part.** It is locked with the spec and checked at
  every transition as the other parts are, and it is not in the spec text
  the planner, the builder, the reviewers or their critics are handed. A
  reported name is text the repository's CI wrote, and stays out of every
  prefix (I7).
- **Above L2** the run is narrowed before the spec drafter is handed the
  names, so the narrowed level applies from the `spec` exit on. A supplied
  part narrows nothing.
- The shipped `spec-drafter`, `spec-critic` and `test-drafter` roles say so,
  in each place they ship, and the guides name the new file and flag.

**Contract changes** (A-R91-01): `SpecPart` gains `plan-checks`
(`packages/core/src/station/types.ts`); `AdmissionRecord.artifacts.specParts`
gains an optional `planChecks` (`packages/vault/src/types.ts`), absent on a
record written before. `InputSource` keeps `reported-checks`, whose comment
says which seat it is now released to (`packages/core/src/run/types.ts`).

**Gate paths:** the three files above and `packages/conformance/`.

**Done when:**

- With a base that reports a chosen and an unchosen check, the unchosen
  name is in the spec drafter's suffix and in no request to any later seat,
  nor in the test drafter's workspace; the chosen one is in the
  `test-design` seats' suffixes and in no prefix. The assertion fails when
  the test drafter is handed the list again.
- Through the real line: a part naming an unreported check goes back at
  `spec`; a plan naming a reported check outside the part goes back at
  `test-design`; a reader that cannot be read stops the run before the spec
  drafter is called; the locked part changed in the base is a tamper.
- A supplied spec with drafted tests, under a policy that observes, is
  refused at admission without the part, and with one that names an
  unreported check.
- R44b's two entries, `I5.drafted-plan-names-only-reported-checks` and
  `I7.above-l2-reported-checks-narrow-the-run-and-ride-the-suffix`, still
  hold what they claim, with the seat the names are released to changed
  from the test drafter to the spec drafter and nothing else loosened.
- A run that does not observe drafts the files it drafts today, and its
  requests do not change.

**Out of scope:** which checks count as reported (a skipped or neutral run
on the base still counts, R44b's triage, gemini-3a); the gate that holds a
plan to reported checks; what the critics are granted beyond the part;
environments a plan names (R30), which the policy lists and no CI writes.

**Beside open units:** a goal's child spec is four files (A-R5b-09) and a
carried spec brings three parts (R74). Whichever of R91 and that unit
merges second adds this part to it.

**Depends on:** R44b.

**Why M3:** nothing passes today that should not. The behaviour is the one
the maintainer confirmed in A-R44-02, the gate reads every reported run,
and a run above L2 is narrowed. It is a design question about a boundary,
not a defect in front of the publish.

### The backlog after R85: what its review and its acceptance run left open

Placed on 2026-12-07, at R85's triage, before its merge (#367). R85's
external review named three things past what the unit was confirmed to
build ([#374](https://github.com/mikev10/olympus/issues/374), [#375](https://github.com/mikev10/olympus/issues/375), [#376](https://github.com/mikev10/olympus/issues/376)), and its first acceptance run failed once on an
assertion the unit does not touch ([#366](https://github.com/mikev10/olympus/issues/366)). Each is placed here (D-A-BL-18).
The specs are written when the units start and verified against the code
then.

### R93 — Static analysis reads each source file under a name its language rule parses

Issue [#374](https://github.com/mikev10/olympus/issues/374). Since R85 a source file must be read by a rule of its own
language, unless no language rule can read it under its own name: `.mts`
and `.cts`, an extension in upper case such as `UP.TS`, and a script named
by its `#!` line that is not executable. Such a file is held to any rule
that read it, so a `regex` rule that lists it is enough (D-R85-02). The
change under review chooses a file's name and mode, so it chooses whether a
language rule ever parses the file.

What the unit delivers:

- In the copy a static-analysis scan reads, a source file the pinned
  Semgrep does not parse under its own name is given one it does (`mod.mts`
  as `mod.ts`, `UP.TS` as `up.ts`, a script with its executable bit set),
  and a finding is reported at the file's own path. Which names and modes
  need it is measured against the pinned image at start, not kept as a
  table from memory.
- A source file that still is in no language rule's account of what it
  scanned is refused, naming the file. The text-rule exception of D-R85-02
  ends, and `init` stops writing the `regex` rule for `.mts` and `.cts` if
  nothing needs it.
- A name the copy would give a file that another file already holds is
  refused, as a set-aside name is.
- Assertions against the pinned image: `eval` in a `.mts` file, in `UP.TS`
  and in a script that is not executable is found by the language rule and
  reported at the file's own path; each fails when the renaming is deleted.

**Out of scope:** languages no adapter supports; a file run by naming it to
an interpreter that has neither a source extension nor a `#!` line; judging
whether a rule is any good.

**Depends on:** R85.

**Why M2, and after the publish:** it fails closed where no text rule is
pinned, and the limit is stated in the README. Closing it changes what the
scanned copy holds, which deserves a start of its own.

### R94 — The secret scan reads the bytes of every path it proved

Issue [#375](https://github.com/mikev10/olympus/issues/375). R85 proves a secret scanner at the path of every regular
file. That shows the path is read, not the file's bytes. Run against the
pinned gitleaks 8.21.2 at R85's triage: a file whose first bytes are an
archive's or a PDF's is skipped whatever its name; a link's own target
text, which git stores as its content, is never scanned; and a
`regexTarget = "line"` allowlist that spares the seeded line hides other
lines.

What the unit delivers:

- A link's target text is scanned as a file of the runtime's own naming,
  and a finding is reported at the link's path.
- A file the scanner skips by its content is either scanned in a form the
  scanner reads or named in the result as not scanned. Which, and whether
  a tree holding one is refused, is decided at start against what real
  repositories hold: every image and archive is such a file.
- Whether a line-target allowlist is refused where rules are admitted is
  decided at start. A value allowlist stays out of scope, as R85 left it.
- Assertions against the pinned image for each, failing when its check is
  deleted.

**Out of scope:** secrets encoded so that no rule matches them; the
contents of archives; judging whether a rule is any good.

**Depends on:** R85.

**Why M2, and after the publish:** each case is a secret placed where a
scanner does not look on purpose, which no secret scanner here is claimed
to hold against. The limit is stated in the README.

### R95 — A scan refuses with a reason where its copy cannot be changed

Issue [#376](https://github.com/mikev10/olympus/issues/376). A scan copies the workspace, renames files inside the copy,
and removes it at the end. None of those calls is wrapped. Read from the
code at R85's triage and not reproduced, since directory modes differ on
the maintainer's Windows host: a directory the workspace holds with mode
`0555` may make a rename fail with `EACCES`, and the removal after it, so
the scan ends on a raw error and leaves its scratch directory behind.

What the unit delivers:

- The fault reproduced on Linux first. If it does not reproduce, the issue
  is closed with what was run, and the unit ends there.
- If it does: the copy's directories are made writable by the runtime
  before anything in the copy is moved, the scratch directory is removed
  whatever the modes inside it, and a copy that still cannot be changed is
  a refusal with a reason that names the path.
- An assertion that runs on Linux in CI and fails when the fix is deleted.

**Out of scope:** modes of the person's own workspace, which the scan does
not change; any other change to what a scan copies.

**Depends on:** R85.

**Why M2, and after the publish:** it fails closed today. No scan is read
as clean; a run ends on an error where a refusal with a reason is owed, as
R89's case does.

### R96 — A delivery refused before it is parsed is answered every time

Issue [#366](https://github.com/mikev10/olympus/issues/366). `I4.delivery-refused-before-it-is-parsed` failed once in R85's
first full local run with a failed fetch, the other side having closed the
connection, then passed three times of three alone and in the second full
run. The cause is not known.

What the unit delivers:

- The cause, found first: whether the receiver closes the connection
  before its refusal is written, or the assertion's own client gives up.
- If the receiver: a refused delivery is answered with its status before
  the connection closes, and an assertion that fails when that order is
  undone. If the assertion: it is made to wait for what it asserts,
  checking no less than it checks today.
- The assertion run enough times in a row, on Windows and in CI, to show
  the failure is gone, with the count recorded.

**Out of scope:** any change to what a delivery is refused for.

**Depends on:** nothing open.

**Gate paths:** `packages/conformance/` is protected (the assertion that a
refusal is answered before its connection closes sits in the registry), so
the pull request carries the `gate-change` label and the squash body carries
`Gate-Change: acknowledged`. Added at start and confirmed by the maintainer
on 2026-12-07 (A-R96-01).

**Why M2, and before the publish:** it is a failure every later unit's
acceptance run and CI can meet, and the publish asks for no open bug. If
the receiver is at fault, a sender is also not told why it was refused.

### R98 — The install store is pruned, and what a stopped publish left is removed

Left open by R62 (D-A-BL-19). Since R62 a run publishes each install it
makes to a store under the host's trees directory, and later runs take a
copy. Nothing ever removes an install from it: the store grows by one
install for every distinct lockfile, manifest set, installer and registry
grant the host meets. A publish or a removal that stops half way also
leaves a directory behind, under a name no run reads.

What the unit delivers:

- A bound on the store, set by the host and with a default, and a rule for
  which installs go first when it is passed. What the bound counts, bytes or
  age or both, and when pruning runs, are decided at start against the
  code.
- Removing an install never breaks a run that is reading it: a run whose
  copy is cut short installs afresh, as R62 already has it, and an
  assertion shows that with an install removed between two runs.
- The directories a stopped publish or a stopped removal left are removed,
  and never one a live publish is still writing.
- An assertion for each, which fails when the behaviour is deleted.

**Out of scope:** what an install is keyed by, how a stored install is
verified, and what a run records of it, which are R62's; sharing the store
with the readiness scan's or the nightly audit's installs; the copy an
install makes into each tree its checks run over.

**Depends on:** R62.

**Why M2, and after the publish:** nothing is wrong with a run today. The
store costs disk, slowly, and deleting `.installs` by hand is safe: the
next run installs again.

### R99 — What a second model family adds to review is measured against a same-family reviewer

**Spec:** `docs/plan/R99-review-families.md` (A-R99-01, drafted on 2026-12-29),
which holds what the code and the review records hold, what was run, the
deliverables, the tests that prove them, the out-of-scope list and the
done-when. Read against the runner and the records as they stood on that
date, the spec has a sender of its own under `scripts/review-comparison/`
that imports the review runner's modules and changes none of them, since
the runner has no third reviewer, takes no pair by name, and refuses a
second counted run. The sender holds each payload to the hash both
existing manifests record, so the bundle goes unchanged, and it writes
under `docs/proof/r99/` and never beside the two reviews a merge reads.
The method is written and pushed before anything is sent: the sample, the
reviewer's model, the rule for when two findings are one, the figures and
what each result would recommend. The sample is drawn from the units one
pair of models reviewed, because in the records a family's share of what
only it found moves nearly three times with its model. Each figure carries
its counts and an interval made by resampling units. It answers what this
entry leaves to the start only as far as a recommendation: five choices
are the maintainer's, and the spec lists them with a recommendation each:
where the sender lives, how the reviewer is reached and who pays, the
reviewer's model, the sample, and the runs for each bundle. The author's
model is in no record for the units that would be sampled, so the
maintainer states it. The second choice is answered: on 2026-12-29 the
maintainer chose the vendor's command-line tool under the subscription,
which bills nothing, and the spec is written for it.

Owns [#387](https://github.com/mikev10/olympus/issues/387) (D-A-BL-20). A
reviewer never shares the author's model family: at L3 a same-family
reviewer is refused, and below it the seat is filled and the run records a
weaker grade. That rests on reasoning, that models from one lab share
training and blind spots, and on research from outside this repository.
Nothing here measures how much a second family adds over the nearest
alternative, a reviewer from the author's family on a different model with
fresh context.

What the unit delivers:

- A comparison over 15 to 20 units whose external reviews are triaged. The
  committed prompt and bundle of each go, unchanged, to a reviewer from the
  author's family on a different model from the author, with fresh context,
  more than once for each bundle.
- Its findings triaged against the code the way the two existing reviews
  were, and for each unit: how many findings already known to hold it
  raised, how many new findings it raised that hold, and how many of its
  findings do not hold.
- The difference between two runs of one reviewer, so that it can be told
  apart from the difference between families.
- A record of the method, the figures and their limits under `docs/`, and
  a recommendation on the two questions the issue names: whether L3 needs a
  second family, and whether a run below L3 that reviews within one family
  is told so at admission.

**Out of scope:** changing the rule, the grades, or what L3 refuses, which
is an amendment made on the result; a reviewer from a fourth family; a
change to the review runner beyond what sending these bundles to one more
reviewer needs, which is tooling and goes by its own pull request.

**Depends on:** nothing. It reads the review records already committed.

**Why M2, and after the publish:** no run is wrong without it. How the
reviews are paid for is settled at start, and the maintainer is asked
before any run that bills.

### R100 — A driver asks for a cheaper service tier or a second route, and every attempt is recorded

**Spec:** `docs/plan/R100-service-tier.md` (A-R100-01, drafted on 2026-12-30),
which holds what the code holds, what was read of five published pages and
of this repository's own review runner, the deliverables, the tests that prove them, the out-of-scope list
and the done-when. Read against the code as it stood on that date, the spec
is written for the first of the two halves below: one cheaper service tier
that an operator names in the file declaring an OpenAI-compatible endpoint,
which that driver asks for on each model call and, where the endpoint
refuses it for want of capacity, follows with the request it sends today.
The relay refuses a request naming any tier but the default today, so it
gains the tiers a meter grants, prices each answer at the tier the answer
reports, and keeps every request it forwarded in the call's usage record.
Those are changes to the sandbox's types and to how the Vault reads a
stored reading, which the spec names as gate paths. The second route is not
specified: a relay has one upstream and one credential, and the spec's
first decision is whether the route becomes a unit of its own. Six choices
are the maintainer's, and the spec lists them with a recommendation each.

Owns the first two parts of [#389](https://github.com/mikev10/olympus/issues/389)
(D-A-BL-21). Some providers bill less for a request that may be answered
later or refused when busy, and one model can often be reached more than
one way. No driver can ask for either, so an operator pays the standard
rate for every call.

What the unit delivers:

- A driver's configuration may name a cheaper service tier for a model, and
  an ordered list of routes to it. Neither is used unless it is granted:
  absent means the one route and the standard tier, as today.
- A request the cheaper tier or the first route refuses is sent again by
  the next, a bounded number of times, and then the task is refused with
  the reason. The model asked for is never changed to reach an answer.
- Every attempt is in the evidence, with the tier or route it used and how
  it ended, and cost is priced at the tier the provider reported.
- The budget counts every attempt, and a spent budget stops the next one.
- An assertion for each, which fails when the behaviour is deleted.

**Out of scope:** falling back to a different model or family; a ceiling
for a whole run and an estimate from past runs, which other units own;
paying through a consumer subscription; the policy field for the
reviewer's family (R101); a new driver (R102).

**Depends on:** P13, R6. Which drivers gain it first, and whether the
shape is a contract change, are decided at start against the code; a
contract change the entry does not name stops the unit for the maintainer.

**Why M2, and after the publish:** a run is not wrong without it. It
costs more.

### R101 — The policy names the family that reviews

**Spec:** `docs/plan/R101-reviewing-family.md` (A-R101-01, drafted on 2026-12-31),
which holds what the code holds, what was run, the deliverables, the
contract amendments, the tests that prove them, the out-of-scope list and
the done-when. Read against the code as it stood on that date, the spec
starts from what R31 built after this entry was written: a policy that
names a review panel already names a family for each of its seats, held
at admission and where each seat runs. What is left is a policy with one
reviewer, which is what the shipped policy is, and the security seat under
any policy. The spec adds one list, `reviewFamilies`, of the families that
may fill a seat at `review`. It only refuses: a run whose reviewer would
be of another family is refused at `create` and at `resume`, a seat that
resolves or reports another family where it runs is refused there, and a
panel that names a family outside the list is refused when the policy
loads. It selects no driver and changes no grade and nothing L3 refuses.
The refusal where a seat runs is a second contract file, which the spec
names, and the spec adds R31 and R73 to this unit's dependencies. Four
choices are the maintainer's, and the spec lists them with a
recommendation each: which seats at `review` the list binds, whether the
nightly reviewers are bound, how the shipped policy and `init` state the
field, and the gate paths.

Owns the third part of [#389](https://github.com/mikev10/olympus/issues/389)
(D-A-BL-21). Which driver fills a seat is set in the host's environment,
and the reviewer's family follows from the driver. The policy, where an
operator writes budgets, tiers and autonomy, cannot say which family
reviews, so the one setting that decides a review's independence is not in
the file that is reviewed and hashed.

What the unit delivers:

- A policy field naming the family, or families, that may fill a review
  seat. It is a constraint, checked at admission against the seats the host
  can fill: a run whose reviewer would be of another family is refused
  before it starts, with the reason.
- Absent, a policy behaves as it does today. The field never selects a
  driver, and a family is still the one a driver declares, never inferred.
- What L3 refuses and what a lower level records are unchanged.
- The shipped example policy and `init` state the field, and an assertion
  for each behaviour fails when it is deleted.

**Out of scope:** moving seat assignment out of the host's environment;
naming a model or a driver in the policy; a warning below L3 for a
same-family review, which waits on R99's result.

**Depends on:** R9, R14, R31, R73. It changes the policy contract, and the
station's refusal type for a seat refused where it runs
(`packages/core/src/policy/types.ts`, `packages/core/src/station/types.ts`);
both changes are in this unit's scope (A-R101-01).

**Why M2, and after the publish:** the grade a run records already says
what family reviewed. This puts the choice where it can be read first.

### R102 — Driver: a Google model

**Spec:** `docs/plan/R102-google-driver.md` (A-R102-01, drafted on 2027-01-01),
which holds what the code holds, what was run, the deliverables, the
contract amendments, the tests that prove them, the out-of-scope list and
the done-when. It did the reading this entry leaves to the start. Google's
command-line agent, run at the version npm served that day against a
stand-in endpoint, puts the workspace's `GEMINI.md` into its request
whatever it is told, and loads a nested one when a tool reads beside it,
so a driver of it cannot run a seat under its role alone (R23). The spec
therefore takes the other thing this entry allows: Google's own API, with
the loop in the runtime's process as R6's driver has it. The relay cannot
reach that API today, since its model is named in the path and its usage
is in fields no dialect reads, so the unit opens with a contract
amendment, a fourth relay dialect that counts thinking tokens as output,
as R26 opened with one. The spine's package list gains the driver and the
graph attests it. The host seats it by `FACTORY_GOOGLE_SEATS` and
`FACTORY_GOOGLE_KEY`, and the key check reads Google's reason and not its
status, since Google answers 400 to a key it rejects. Four choices are the
maintainer's, and the spec lists them with a recommendation each: what
the unit drives, the contract amendments and gate paths, the names, and
how `init` states the driver. The model each tier names, and what the paid
suite may spend, are confirmed at the unit's start. The rest of this
entry stands as written.

Owns the last part of [#389](https://github.com/mikev10/olympus/issues/389)
(D-A-BL-21). The drivers are Claude Code, Codex, and an OpenAI-compatible
endpoint whose family the operator declares. An operator who wants a
Google model in a seat has only the last.

What the unit delivers:

- A driver for a Google model that meets the driver conformance suite as
  the Codex driver does: the family declared, the model resolved from the
  tier, usage and cost reported from what the provider returned, and every
  call through the relay and inside the sandbox.
- `init` and the host configuration can give it seats, as they do for
  Codex.
- Its paid assertions, registered like the other drivers' and run only on
  the maintainer's word.

**Out of scope:** which model each tier maps to by benchmark, which is a
unit of its own as R54 and R72 are; service tiers and routes (R100).

**Depends on:** P5, P10, P12, P13, R23, as the Codex driver did. What it
drives, a vendor's command-line agent or an API, is decided at start
against what can be run inside the sandbox; if neither can meet the
conformance suite, the unit ends there and says so.

**Why M2, and after the publish:** a second family is already available
through Codex.

### The backlog after R97: a bound across a request, and three small things in preflight

Placed on 2026-12-08 by the nightly amendment (D-A-BL-22). Two open issues
named no unit. One was filed by R97's review triage for the next backlog
amendment and has a unit below. The other is maintainer tooling and needs
none. R97 is not merged yet (#394); its row is on `v2`, and R103 waits for
it as the table says.

**New unit:** R103 ([#395](https://github.com/mikev10/olympus/issues/395)).

**Already placed outside these tables:** [#385](https://github.com/mikev10/olympus/issues/385) (three small things left in
`scripts/local-check.ts` after #373: a `NONE CHOSEN` note that can name
nothing, a comment separated from its constant, and a conformance-only
change that any one named id gets past the refusal) is maintainer tooling,
as #289 was. It goes through a tooling pull request of its own and no unit
owns it.

### R103 — Admission bounds how many artifacts a request names and how many bytes it reads

Issue [#395](https://github.com/mikev10/olympus/issues/395). Found by both external reviews of R97 (codex-3, gemini-1),
which holds each file admission reads to the workspace, to a regular file,
and to 1 MiB. Nothing holds the request as a whole. `artifactProblems`
puts no limit on how many paths `artifacts.spec` or
`artifacts.acceptanceTests` name, and finds a duplicate by comparing the
paths as text, so `a.md` and `./a.md` are two files. `admitArtifacts` reads
a list all at once and keeps every file's bytes, though the spec's and the
tests' are used only for their hash, and `overlayArtifacts` reads each
again and holds them all before it writes the base. A request body may be
64 KiB, which is several thousand short paths: at 1 MiB each that is
gigabytes of the host's memory, as many open files, and the same again on
disk in the base. Nothing leaves the workspace by this. It is the host's
memory and disk a caller can spend.

What the unit delivers:

- A stated most number of artifacts a request may name, counted across the
  two lists and the single files, and a stated most bytes across them.
  A request over either is refused at admission, naming the bound, before
  the base is taken and before any sandbox or model is paid for. The two
  numbers are chosen at start, each with its reason, and are large enough
  for every example and fixture the repository holds.
- A file named twice is found by the path the file system resolves it to,
  not by its spelling: `a.md` beside `./a.md`, and two links inside the
  workspace to one file, are each refused as a duplicate.
- The lists are read a few files at a time, and a file's bytes are kept
  only where they are parsed: the spec's and the tests' are hashed and let
  go. The overlay no longer holds every file's bytes before it writes the
  base. Whether it checks every file first and reads again to write, or
  writes as it reads and discards the base on a refusal, is decided at
  start against the code; either way a refused request leaves no base
  behind.
- An assertion on the real path for each refusal: too many artifacts, too
  many bytes, one file under two spellings, and one file under two links.
  Each fails when its check is removed.

**Out of scope:** the bound on one file, the rule that a file is inside
the workspace, and the reader both share, which are R97's; the 64 KiB
bound on a request body; a rate limit on requests, or a bound across
several runs; the content rules for each artifact, which are unchanged.

**Depends on:** R97, whose reader this unit counts through.

**Why M2, and after the publish:** no run is judged wrongly without it,
and nothing leaves the workspace. The caller it holds back already bears
the host's local token, which the one route that admits a run requires,
and that caller can already spend the host's budget by starting runs.

**Gate paths:** admission's own files, `packages/api/src/run.ts` and
`packages/api/src/validate.ts`, as R97 names them, and
`packages/conformance/`, which `.github/protected-paths.txt` protects.

**Done when:** on the real path, a request that names more artifacts than
the stated number, or whose artifacts hold more bytes than the stated
total, or that names one file under two spellings or through two links
inside the workspace, is refused at admission with nothing provisioned, no
model called and no run state left; a request at each bound is admitted;
deleting any of these checks fails an assertion; R97's assertions pass
unloosened; every package change has a changeset; and `pnpm typecheck`,
`pnpm lint`, `pnpm test` and `pnpm conformance` pass.

## Working Rules

1. **One unit per session.** Load `F1-spine.md`, `CLAUDE.md`, and this unit's section. Nothing else.
2. **Stop at the boundary.** A unit's out-of-scope list is binding. Adjacent work becomes an issue, not a commit.
3. **Conformance before implementation.** Write the unit's conformance suite first; it is the acceptance criteria in executable form.
4. **Invariants outrank convenience.** A change that makes a unit easier and weakens I1–I10 is wrong, however clean.
5. **Verify before building; never assume.** A unit's entry here is a claim about the code, not evidence of it. Read the code the unit touches, verify every assumption, and record the plan and the assumptions in the unit's file under `docs/decisions/` before writing code. What cannot be verified from here stops the work and is asked. `CLAUDE.md`, working rule 6, holds the full rule and its stop conditions.

### The backlog after R67: what its review and its out-of-scope list left open

Placed on 2026-12-08, at R67's merge (#393). R67's external review named
one thing in admission that the unit does not own ([#400](https://github.com/mikev10/olympus/issues/400)), and the unit left
one thing out of scope with no owner ([#401](https://github.com/mikev10/olympus/issues/401)). Each is placed here
(D-A-BL-23). The specs are written when the units start and verified
against the code then.

### R104 — An error while admission reads the base is a refusal that leaves nothing behind

Issue [#400](https://github.com/mikev10/olympus/issues/400). When `create` admits a run it writes the base from the
commit and then reads it five times before anything is spent: it copies the
run's artifacts over it, walks it for directories named as a dependency
tree (R67), digests it, looks for a drafted directory, and plans the
install (`packages/api/src/run.ts`). Each discards the run when it returns
a refusal. None is wrapped, so when one throws, the error leaves `startRun`
and the base stays on disk. Read from the code at R67's triage and not
reproduced. The unit found four more reads of the base before the record,
unwrapped the same way: binding the suite checks, reading the property
checks' registrations, detecting the stack, and reading the repository
instructions. It handles all nine alike, and looks for the drafted directory
strictly, refusing a base that holds a file or a link where it would be
(D-R104-03, D-R104-06).

What the unit delivers:

- Its first check reproduces a throw from each of the five reads, or
  records which cannot throw on a base the runtime wrote itself.
- A throw from any of them discards the run and comes back as a refusal
  that names what could not be read. Nothing is admitted, as now.
- An assertion for each read that can throw, failing when its handling is
  deleted, and showing no base is left.

**Out of scope:** a throw after admission, which the line's own stations
handle; what R97 and R103 change about how artifacts are read; removing
directories an earlier crash left behind.

**Depends on:** R67. R97 and R103 change the same function, so whichever
starts later is built on the other.

**Why M2, and after the publish:** it fails closed. A run that meets it is
not admitted and spends nothing; what is left is a directory on the host
and an error with no reason.

### R105 — Readiness reports a dependency tree in the commit that `create` will refuse

Issue [#401](https://github.com/mikev10/olympus/issues/401). Since R67, `create` refuses a commit that holds a
directory or link named as a dependency tree, and names each path.
`readiness` removes such directories from its copy before it installs
(`restoreTrees`, `packages/readiness/src/scan.ts`) and says nothing of
them, so a repository can be told it is ready and have its first run
refused.

What the unit delivers:

- `readiness` reports the paths `create` would refuse, from the same walk
  and the same names, and its result says a run on this commit will be
  refused. The paths are a field of their own on `ReadinessReport`
  (A-R105-01): sorted, walked with `isDependencyTree` over the scan's copy
  before anything is removed from it, and empty when the commit holds no
  such directory or link. The names are `create`'s, every supported
  stack's in any case, and not the shorter list of the installers the host
  runs. Where the field is not empty, the first line `renderReport` prints
  and the report's summary say a run on this commit will be refused, and
  name the paths.
- The ceiling is derived as it is today, and the field lowers nothing. A
  ceiling says which level the repository supports, `create` refuses such a
  commit at every level, and L0 is the lowest a ceiling can say, so a
  lowered ceiling would read as "an L0 run is fine" when none is admitted.
- An assertion that fails when the report is removed, and one that holds
  the two lists equal for the same commit.

**Out of scope:** judging vendored content in place; changing what
`create` refuses; how the readiness report reads to a person, which R42
owns.

**Depends on:** R67.

**Why M2, and after the publish:** nothing unsafe follows. The refusal at
`create` names every path and the README says `readiness` does not refuse.

**Gate paths:** `packages/readiness/src/types.ts`, for the field, and
`packages/conformance/`, for the assertion that holds the two lists equal
(A-R105-01). The first is not a contract file: R43 changed it the same way
(A-R43-01).

**Done when:** `pnpm --filter @olympus-ai/readiness test` holds a scan of a
commit with `node_modules/`, `pkg/.venv/` and a link named `__pycache__`,
whose report names all three, sorted, and whose rendered first line says a
run will be refused, and the test fails when the field is removed; a
conformance entry scans one commit and runs `create` on it, and holds the
report's paths equal to the paths in `create`'s `dependency-tree` refusal,
with a tree named for a stack whose installer the host does not run among
them; a commit with no such tree reports none, and its report is otherwise
byte for byte what `v2` produced before the unit; every package change has a
changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass.

### The backlog after R42 and R87: five issues no unit named

Placed on 2026-12-09 by the nightly amendment (D-A-BL-24). Five open issues
named no unit. Three were filed by review triages for the next backlog
amendment, R42's (#409), R87's (#407) and R81's (#411, not merged when this
was written), and each has a unit below. Two need none.

**New units:** R106 ([#410](https://github.com/mikev10/olympus/issues/410)), R107 ([#412](https://github.com/mikev10/olympus/issues/412)), R108 ([#413](https://github.com/mikev10/olympus/issues/413)).

**Already placed outside these tables:** [#399](https://github.com/mikev10/olympus/issues/399) (preflight's note does not
say that a changed package no registry file names chose no entry when
another package did, and no test holds the choosing step's wiring) is
maintainer tooling in `scripts/local-check.ts`, as #385 was. It goes
through a tooling pull request of its own and no unit owns it.
[#408](https://github.com/mikev10/olympus/issues/408) (`integrate` passes on GitHub's `403` for a workflow file without
naming the Workflows permission) is a small fix to one file,
`packages/api/src/integrate.ts`, of the kind CONTRIBUTING's "Small fixes"
sends through a pull request of its own, and no unit owns it. Its second
point, whether a run is told before `integrate` that its change touches a
workflow file, is the maintainer's to decide and is placed nowhere until
it is. Since 2026-12-11 the first point rides with R92 (D-A-BL-26): its
pull request, #419, was closed unmerged, and a change under `packages/api`
needs a paid run to merge.

### R106 — A task's id and role are held to an alphabet at admission

Issue [#410](https://github.com/mikev10/olympus/issues/410), found by R42's external review (gemini-6; codex noted it).
`parseGraph` holds a task's `id` to a non-empty string, two reserved forms
and no duplicate, and its `role` to a non-empty string that is not a
reviewing role on a build task (`packages/api/src/validate.ts`). Neither is
held to any character or to any length. The same function reads a graph a
person names, a graph a planner drafts (`parseDraftedGraph`,
`packages/api/src/planning.ts`) and a graph read again on resume, and the
planner is told only that an id is "a short name, unique in the graph"
(`packages/compiler/roles/planner.md`). R42 made the CLI print a task's id
and role as plain text on one line; a refusal's problems, which quote
both, are printed as JSON (`packages/cli/src/cli.ts`), which escapes an
escape character and a line break and leaves a direction override as it
is. Reproduced at triage: a graph whose
build task's id holds an escape sequence, a line break and a direction
override is accepted, and the id is kept whole in the graph and as the
start of its security seat's id.

What the unit delivers:

- A stated alphabet and a stated most length for a task's id, checked in
  `parseGraph`, so one rule holds for a named graph, a drafted graph and a
  resumed one. The issue proposes letters, digits, `.`, `_` and `-`. The
  alphabet is chosen at start, admits every id the runtime makes itself (a
  drafting seat's `<station>.<seat>`, the derived `review`, and an id with
  the `.security` suffix) and every id in the repository's examples, and
  admits no id made only of dots.
- A task's role is held the same way before any message quotes it.
  Admission already refuses a role the policy does not define and names it
  in the refusal (`role-undefined`, `packages/api/src/run.ts`), and
  `parseGraph` quotes a build task's role when it is a reviewing one.
  Whether a graph's role is held to the id's alphabet, or the policy's own
  role names are held to one where the policy is validated, is decided at
  start.
- The planner's role text states the alphabet and the length, and a
  drafted graph that breaks either is sent back with a problem the retry
  can read, as every other problem of a drafted graph is.
- The unit's first check lists every place the runtime uses a task's id or
  a role as anything but text it shows to a person, and each is held to the
  alphabet or to a value the runtime derives itself. The list is in the
  unit's decision record.
- An assertion for each rule, failing when the rule is deleted, and one
  that every id the runtime makes fits the alphabet.

**Out of scope:** the ids of checks in the verification and acceptance
manifests; the paths an artifact names, which R97 and R103 own; what the
CLI filters when it prints, which R42 delivered; narrowing `TaskId` or
`RoleId` in `core`, which is a contract amendment first.

**Depends on:** R5a, whose drafted graph goes through the same rule.

**Why M2, and before the publish:** "The order to daily use" keeps
anything that guards the gate, the Vault, or a person's tree out of the
units that wait for the publish. A task's id is supplied by a file in a
workspace its operator may not have written, or by a planner's draft, and
the runtime uses it as more than text it prints. The triage found one such
use and sent its detail to the maintainer, not to the issue, as
`SECURITY.md` asks; the first check above covers it.

**Gate paths:** `packages/conformance/`, for the assertions. The planner's
role text changes, so its hash does. A need for any other protected path
stops the unit.

**Done when:** on the real path, a request whose graph holds a task id
outside the alphabet, over the length, or made only of dots is refused at
admission with nothing provisioned, no model called and no run state left,
and so is one whose task names a role outside its rule; a drafted graph
with such an id is sent back to the planner and is never locked; every id
the runtime makes and every id in `examples/` is admitted; deleting any of
these checks fails an assertion; every package change has a changeset; and
`pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### R107 — The nightly audit's request check sees every request a tool makes, by path, before and after its answer

Issue [#412](https://github.com/mikev10/olympus/issues/412), named by both external reviews of R87 (codex-1, gemini-2)
and recorded there as D-R87-04. R87 holds each auditor's sandbox to its
advisory host and counts the connections each tool attempts with that host
refused. That run cannot see two things. It sees only what a tool asks
before it has an answer. And the proxy's record of a connection is a
verdict, a host and a time (`EgressConnection`,
`packages/sandbox/src/types.ts`), so two requests to one host are two
lines that differ only in their time. The second cannot be closed in the
proxy as it stands: a request over https reaches the proxy as a `CONNECT`,
which it joins as a tunnel whose bytes it copies and never reads
(`packages/sandbox/src/local/proxy.ts`). A path inside the tunnel is not
the proxy's to record, and reading it would end the rule that a grant is
by host and nothing is intercepted.

What the unit delivers:

- Each auditor's tool (npm, pnpm, and osv-scanner for the uv and pip
  stacks, `packages/adapters/src/audit.ts`) is run for real in the Docker
  sandbox against a stand-in advisory server the test owns, which answers
  as the advisory host does and records the method and path of every
  request. How a tool is pointed at it is decided at start by running each
  one in its pinned image, and recorded tool by tool: the tool's own
  setting for the address it asks, or a name the sandbox resolves to the
  stand-in with a certificate the tool is given.
- An assertion for each auditor: the requests the stand-in recorded are
  exactly the advisory requests that auditor makes, before its answer and
  after it. A seeded request for anything else, on either side of the
  answer, fails it.
- A tool that cannot be pointed at a stand-in without changing what it
  would ask the real host is named as not covered, and its claim stays as
  R87's assertion titles it. The unit never reports it as covered.

**Out of scope:** recording request paths in the product's proxy, or
reading inside a tunnel; any change to `EgressConnection`; what counts as
a clean report; advisory sources other than the ones each auditor declares
today; the install's own requests.

**Depends on:** R87, whose refused-host assertion stays as it is.

**Why M2, and after the publish:** neither limit lets a clean report
count without an advisory answer: a report counts only where the tool
printed a whole report and the proxy let a connection to the advisory host
through. What this closes is the claim "asks nothing else", which R87's
assertion already limits, in its own title, to what a tool asks before an
answer.

**Gate paths:** `packages/conformance/`, for the assertions and the
stand-in. The pull request carries `gate-change`.

**Done when:** on the real path, in the Docker sandbox, each auditor's
audit against the stand-in records exactly its advisory requests and its
report is read whole; a seeded extra request, before the answer and after
it, fails the assertion for each auditor; an auditor the stand-in cannot
serve is named as not covered where the registry reports; R87's assertions
pass unloosened; every package change has a changeset; and
`pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### R108 — A registry report is evidence that the change it judges did not write

Issue [#413](https://github.com/mikev10/olympus/issues/413), raised by both external reviews of R81 and recorded in its
decision record as D-R81-07 and D-R81-09 (#411). R81 moves the registry's
evaluation to a job that loads no code of the change. Two gaps are outside
its scope. Each job that produces a report runs the change's code and then
uploads the report itself: a shard runs its entries and hands over
`registry-shard-<name>`, and the driver, line and openai-compatible suites
do the same with `registry-input-<name>` (`.github/workflows/ci.yml`). So a
report is its producing job's word. And a job's processes can rewrite the
actions the job runs later, so a job can upload an artifact under another
job's name or save a cache under another key. Neither turns a red job
green, and the gate needs every job green. What can be forged is the
registry's summary of which entries ran and passed.

What the unit delivers:

- The registry counts an entry as run and passed only on evidence that no
  process of a job running the change could have written or replaced. The
  route is decided at start against what GitHub's runners allow, and at
  least three are weighed: the tests run inside a container the job
  starts, and a process outside it writes the report; a report is signed
  by a step whose key no step that runs the change can read; the reports
  come from a runner the change cannot reach, which R50 builds for the
  product's own checks.
- A pull request from a fork is given no secret. A route that rests on one
  says what a fork's run proves and what it does not, as the paid suites
  do.
- An assertion that a report naming an entry its job did not run is
  refused where the registry is evaluated, and one that an artifact
  uploaded under another job's name is refused. Each fails when its check
  is removed.
- What cannot be closed on GitHub's own runners is recorded as a limit
  with its reason, and the registry's summary says what each counted entry
  rests on.

R108 merged as #453 (`reviewed/R108`). It binds a report to the job and the
step that produced it, and not to the tests that step ran (D-R108-05). What
is left of #413 is R136's (D-A-BL-42).

**Out of scope:** what the registry asserts; the shard layout, which R78
set; R81's hand-over and its merge artifacts; the benchmark's results
(R71) and its workflow (R86); the product's runner (R50).

**Depends on:** R81.

**Why M3:** this is the repository's own CI, and no operator's run passes
through it. Forging a summary needs deliberate tampering in a pull request
the maintainer reads, with every job still green. It sits with R49 and
R50, which give the store and the runner evidence a change cannot write.

**Gate paths:** `.github/workflows/` and `packages/conformance/`. The pull
request carries `gate-change`.

**Done when:** a test shows a report that names an entry its job did not
run is refused, and one shows an artifact under another job's name is
refused, each failing when its check is deleted; the registry's summary
states what each counted entry rests on; a fork's run and a
same-repository run each end as the unit's record says they do; R81's
assertions pass unloosened; and `node scripts/local-check.ts full` passes.

### The backlog after R89 and R93: two findings in the session's own tooling

Placed on 2026-12-10 by the nightly amendment (D-A-BL-25). Two open issues
named no unit. Both were filed on 2026-12-09 by review triages, R89's (#423)
and R93's (#425), neither merged when this was written, and both are about
the tooling a session runs and not about the runtime. Neither needs a unit,
so no row is added to the tables.

**Already placed outside these tables:** [#426](https://github.com/mikev10/olympus/issues/426) (preflight prints no note
when a branch changes only files outside every workspace package, and a
changed path outside plain ASCII is attributed to no package, because git
prints it quoted) is maintainer tooling in `scripts/local-check.ts`, as
#385 and #399 were. It goes through a tooling pull request of its own and
no unit owns it.
[#424](https://github.com/mikev10/olympus/issues/424) (the weekly cap on paid runs is held by the `/merge-unit`
skill's text alone: two sessions can read the ledger at once, the
`run-driver` label stays on after a failed paid run, the step that adds the
label again comes before the cap check, a ledger line that cannot be read
is not a refusal, and a second clone has a ledger of its own) is the
skill's own file under `.claude/`, which is the maintainer's. It goes
through a tooling change with its own `D-TOOLING` decision, as the cap
itself did (D-TOOLING-37), and no unit owns it.

### The backlog after R104 and R30: three review findings, and two issues that ride with a unit

Placed on 2026-12-11 by the nightly amendment (D-A-BL-26). Four open issues
named no unit. Three were filed on 2026-12-10 by review triages for the next
backlog amendment: R104's (#429) filed [#431](https://github.com/mikev10/olympus/issues/431), and R30's (#434) filed
[#435](https://github.com/mikev10/olympus/issues/435) and [#436](https://github.com/mikev10/olympus/issues/436). Neither unit was merged when this was written. Each
of the three has a unit below. The fourth rides with a unit that is already
open, and so does one issue an earlier amendment placed outside the tables.

**New units:** R109 ([#431](https://github.com/mikev10/olympus/issues/431)), R110 ([#435](https://github.com/mikev10/olympus/issues/435)), R111 ([#436](https://github.com/mikev10/olympus/issues/436)).

**Joined to an open unit:** [#432](https://github.com/mikev10/olympus/issues/432) (the composed line's paid suite prints no
cost, so what a labelled run of it spends is not in its log) joins R61,
whose section says why. [#408](https://github.com/mikev10/olympus/issues/408)'s first point (`integrate` passes on GitHub's
`403` for a workflow file without naming the Workflows permission) joins
R92, which edits the same file: D-A-BL-24 sent it through a pull request of
its own, and that pull request (#419) was closed unmerged.

### R109 — An error late in admission leaves no base behind, and a removal that fails is not silent

Issue [#431](https://github.com/mikev10/olympus/issues/431), found by R104's external review (gemini-4; codex raised the
removal). R104 makes every read of the base before the admission record a
refusal that discards the run. Two ways a base is still left on disk are
not reads of the base. After its last refusal, admission writes to the
Vault before the record exists: it marks the candidate expired or admitted,
records a narrowing, records the intent and each rubric, and records the
admission (`packages/api/src/run.ts`). None of those is wrapped, and the
expired-candidate branch marks the candidate before it discards, so a throw
from any of them leaves `admitRun` as an error with the base still in the
workspace store. Reproduced at triage with a Vault whose `recordAdmission`
throws. And `discardRun` is one recursive removal
(`packages/api/src/workspace.ts`) whose rejection nothing catches: where a
file is held open, as on Windows, the removal's own error replaces the
outcome admission was returning, and part of the base may remain. A base
left behind is more than disk: the next `create` under the same run id is
refused, because a base this admission did not make is never replaced.

What the unit delivers:

- From the moment the base is taken until the admission record is written,
  a throw discards the run, whatever threw. Whether a Vault error there
  stays an error or comes back as a refusal that names the store, as R104
  makes of a read, is decided at start; a new cause on a refusal is a
  contract amendment first.
- A throw after the record is as it is now: the run is admitted, and the
  line's own stations handle it.
- A removal that fails never replaces the outcome admission was returning.
  The caller gets that outcome, with the directory that could not be
  removed named beside it.
- What removes such a directory later is decided at start, and at least two
  ways are weighed: a bounded retry, and a check at host start-up that
  removes a run directory the Vault holds no admission record for.
  Whichever is chosen never removes the base of an admission still in
  flight, nor anything of an admitted run.
- The unit's first check lists every statement between taking the base and
  the record that can throw, on the tree as R104 leaves it. Each is covered
  or recorded as unable to throw, and the list is in the unit's decision
  record.
- An assertion for each Vault write before the record, failing when its
  handling is deleted and showing no base is left, and one in which the
  removal itself fails.

**Out of scope:** the reads of the base, which R104 owns; a throw after the
admission record; a candidate left spent when the record fails to write,
which refuses a second run and admits none (A-R22-04); the install store
(R98); Docker objects (R79); what admission refuses.

**Depends on:** R104, which wraps the reads in the same function.

**Why M2, and after the publish:** it fails closed. Nothing is admitted and
nothing is spent. What is left is a directory on the host, an error with no
reason, and a run id that cannot be used again until the directory is
removed by hand.

**Gate paths:** `packages/conformance/`, for the assertions. A need for any
other protected path stops the unit.

**Done when:** on the real path, a throw from each Vault write admission
makes between taking the base and the admission record leaves no base in
the workspace store and no run state, with nothing provisioned and no model
called; a removal that fails leaves the caller admission's own outcome with
the directory named, and that directory is gone after the way the unit
chose has run; an admission in flight and an admitted run each keep their
base through it; deleting any of these fails an assertion; R104's
assertions pass unloosened; every package change has a changeset; and
`pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### R110 — A plan's reading, its count and its window's close are made at one cutoff

Issue [#435](https://github.com/mikev10/olympus/issues/435), found by R30's external review (codex-2, codex-3). When a
window is due, `observePlan` reads the run's observations once, reads the
provider, judges the plan, and writes one `plan-signal` for each entry,
each in a write of its own (`packages/api/src/observe.ts`). `walkHistory`
closes the window afterwards. Two things follow. A reading a failed write
left part-done is finished on the next walk by recording only the entries
that are absent, and those are judged on what the provider and the store
hold by then: reproduced at triage on `v2`, where a plan's three checks
passed on the first walk and had failed by the second, and the window
closed on one entry read `working` and two read `regressed`. And a delivery
records its signal inside the intake's serial queue
(`packages/api/src/intake.ts`), while the walk is a scheduled job that runs
outside it, so a signal can be recorded after the walk read the store and
before the close. `outcomes` counts every signal recorded at or before the
close (`packages/api/src/outcomes.ts`), so that signal is counted and is in
no plan's reading. On `v2` a plan's entries are read from the provider's
check runs alone; R30 adds entries read from delivered signals, which is
where the second case bites.

What the unit delivers:

- One cutoff for each change, shared by the plan's reading, by what
  `outcomes` counts for the window, and by the close. The reading names
  the cutoff it was made at (A-R110-01): every record of one reading and
  the close carry the same cutoff, the runtime's time and the head the
  walk read. The walk's read of the store and its stamp of the cutoff run
  inside the intake's serial queue, so no delivery is recorded at or
  before the cutoff after the walk has read. `outcomes` counts for the
  window what the cutoff admits, and not what was recorded before the
  close was written.
- A reading a failed write left part-done is completed as one reading:
  every entry judged on the evidence as of one cutoff, or the reading
  refused and the window left open. It is never finished from newer
  evidence beside entries judged on older. The retry reads the cutoff the
  written entries carry and judges the absent ones on the evidence as of
  it: check runs the provider reports completed by that time on first
  parents up to that head, superseded runs included, and deploy signals
  recorded by that time. Where that evidence cannot be read, or a written
  entry carries no cutoff because it was written before this unit, the
  reading is refused and the window stays open.
- The store stays append-only. A written `plan-signal` is never rewritten.
- **Contract amendment, landed in this unit's pull request (A-R110-01):**
  `cutoff?: { at: string; head: string }` on both `plan-signal` variants,
  on `rollback-condition-met` and on `window-closed`, in
  `packages/vault/src/types.ts`. The runtime writes it on every such
  record from this unit on, and it is absent only on a record written
  before. A `window-closed` record with no cutoff is counted as it is
  today, by the time it was written. No other field and no other record
  changes, and no reader of `plan-signal` has to tell one reading from
  another.
- An assertion that delivers a newer failure between a failed write and the
  retry, and one that changes what the provider reports between the two,
  each showing the completed reading is one reading; and one that holds a
  delivery at a barrier after the walk's read and shows it is either in the
  reading or after the cutoff, never between. Each fails when its handling
  is deleted.

**Out of scope:** what a plan may name, which R8b and R30 own; how a deploy
signal is extracted and who posted it (R111); the rollback condition's own
rule; acting on any signal, which nothing does (D-A-LC-03); how the walk
finds reversals.

**Depends on:** R8b and R30. The assertions deliver deploy signals, which
are R30's.

**Why M3:** it is the observation plan's own reading, and the entries a
delivery can reach are R30's, which is M3. Neither case reads a failure as
`working` without a failed write or a race, a met rollback condition is
still recorded from the later evidence, and every record carries its own
time, so the store shows what happened. What is wrong is that one reading
can disagree with itself.

**Gate paths:** `packages/conformance/`, for the assertions, and
`packages/vault/src/types.ts`, for the one field A-R110-01 names and
nothing else.

**Done when:** the three assertions above pass on the real walk over a real
checkout, each failing when its handling is deleted; `outcomes` counts for
a closed window exactly the signals the cutoff admits; a part-done reading
whose written entries carry no cutoff is refused with its window left
open; R8b's and R30's
assertions pass unloosened; every package change has a changeset; and
`pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### R111 — A deploy signal names who posted it, and a subscription lists the producers it lets through

Issue [#436](https://github.com/mikev10/olympus/issues/436), found by R30's external review (gemini-2). A plan names a
check by its app and its name, because any app with write access can post a
check run under any name. R30's `deploy-status` signal carries no such
identity: its schema is five fields, repository, commit, deployment, state
and environment (`packages/core/src/trigger/schemas.ts`, A-R30-03), and the
extractor reads nothing about who created the status
(`packages/triggers/src/github.ts`). GitHub signs the delivery whoever
posted it. So anything that can write deployments on the repository can
post `success` for a granted environment on the merge commit, and a plan
that names the environment reads `working`. A workflow in the repository is
one such writer, and a change can add a workflow, which is an agent judged
by an artifact it can write (I3). The six deliveries R30 captured
(`docs/proof/r30/deliveries.json`) each carry `creator` and
`performed_via_github_app` inside the signed body; in all six the second is
`null`, because a person's token posted them.

**Opens with a contract amendment:** a sixth field on the `deploy-status`
schema, and a key on a subscription that lists the producers it lets
through (`packages/core/src/policy/types.ts`, a protected path).

What the unit delivers:

- Its first check captures, with GitHub's signatures, a status posted by a
  GitHub App as a hosting platform posts one and a status posted by a
  workflow with its own token, beside the person's-token deliveries R30
  holds. The field's rule is fixed against those bodies. If a platform's
  status and a workflow's cannot be told apart from the signed body, the
  unit stops for the maintainer: the field could not then do what it is
  for.
- The extractor reads the producer as a typed field: the app's slug where
  `performed_via_github_app` is set, otherwise the creator's login, each
  held to a class and a length. The field says which of the two it is, so a
  person whose login is an app's slug is not read as that app.
- A `deploy-status` subscription lists the producers it lets through, as it
  lists environments. A status from any other producer goes no further, as
  a status for an environment the subscription does not list goes no
  further today.
- The list is required: a `deploy-status` subscription that names no
  producer is refused where the policy is validated, with a problem that
  names the key, as one that names no environment is. None is implied (I4).
- `docs/plan/R22-triggers.md` and `docs/plan/R30-deploy-signals.md` say
  what the field and the key are, in the same pull request. R30's spec says
  the creator's login is in no record, since a login is text its owner
  chose; the field is a value held to a class and a length, as every
  extracted field is, and that sentence is corrected.
- An assertion for each rule, failing when the rule is deleted, with the
  captured bodies as its fixtures.

**Out of scope:** how a plan pins a check to its app, which R8b delivered;
proving that an app is the platform its slug names, beyond what GitHub
signs; the `deployment` event; the cutoff a plan is read at (R110); preview
deploys as evidence.

**Depends on:** R30.

**Why M3, and first after R30:** R30 is M3 and this is its signal. Until it
lands, a deploy entry in a plan is evidence a change could have written, so
it is the unit started next once R30 merges, before any plan relies on a
deploy entry at `L2` or above.

**Gate paths:** `packages/core/src/policy/types.ts`,
`packages/vault/src/types.ts` (the `deploy` observation records its
producer, D-R111-01) and `packages/conformance/`. The pull request carries
`gate-change`.

**Done when:** a signed status for a granted environment from a producer
the subscription does not list records nothing; one from a listed producer
is recorded with its producer; a person's login equal to a listed app's
slug is not let through as the app; a subscription with no producer is
refused at validation; the fixtures are the captured bodies with GitHub's
signatures; deleting any of these checks fails an assertion; R30's
assertions pass unloosened; every package change has a changeset; and
`pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### The backlog after R94 and R30's merge: two findings from a build, and what #111 still asks

Placed on 2026-12-12 by an amendment the maintainer asked a session to draft
(D-A-BL-27). Two open issues named no unit: [#440](https://github.com/mikev10/olympus/issues/440) and [#441](https://github.com/mikev10/olympus/issues/441), both filed
on 2026-12-12 while R94 (#443) was built, each for something R94 states as a
limit and does not close. R94 was not merged when this was written. And
[#111](https://github.com/mikev10/olympus/issues/111) was left open when R30 merged (#434, 958afa7): R30 built the deploy
signals GitHub delivers, and two things the issue asks are not built and had
no unit.

**New units:** R112 ([#440](https://github.com/mikev10/olympus/issues/440)), R113 ([#441](https://github.com/mikev10/olympus/issues/441)), R114 and R115 (each a part of
[#111](https://github.com/mikev10/olympus/issues/111), which closes when both have merged or been declined).

### R112 — A secret that crosses one of the scanner's reads is reported

Issue [#440](https://github.com/mikev10/olympus/issues/440), found while R94 was built. The pinned gitleaks reads a file
10,000 bytes at a time and matches each read on its own, with no overlap. A
secret whose bytes cross the end of a read is not reported under its own
rule: run at R94's build, a token of `github-pat`'s shape across byte 10,000
was not reported as `github-pat`, and the same token 80 bytes earlier was.
Every byte is read, so the runtime's proof, whose seed sits inside one read,
does not see it. R94 says so in the README and leaves it (D-R94-01). A
change can place a secret across a boundary on purpose.

What the unit delivers:

- A secret is reported under its own rule wherever in a file its bytes
  fall, for every file the scan reads, the pieces R94 lays beside a file
  the scanner stops reading included.
- How is decided at start, and at least two ways are weighed against the
  pinned image: a second reading of each file shifted by half a read, and
  cutting every file into overlapping windows as R94 cuts a file the
  scanner stops reading. Either roughly doubles the bytes a scan reads, so
  the unit measures a scan of this repository before and after and records
  both.
- A finding seen in two readings is reported once, at the file's own path
  and line.
- The longest secret the chosen overlap is certain to hold whole is stated
  in the README, in place of the limit R94 states.
- An assertion against the pinned image with a seeded secret across a read
  boundary, and one across a boundary between two of R94's pieces, each
  failing when the second reading is deleted.

**Out of scope:** secrets encoded so that no rule matches them; the contents
of archives; a secret longer than the overlap, which is stated and not
closed; any scanner but the pinned one; what an allowlist hides (R113).

**Depends on:** R94, which lays the pieces this unit reads across.

**Why M2, and after the publish:** as R94's cases are, this is a secret
placed where the scanner does not look on purpose, and the limit is stated
in the README.

**Gate paths:** `packages/conformance/`, for the assertions. A need for any
other protected path stops the unit.

**Done when:** against the pinned image, a secret of a shipped rule's shape
placed across a read boundary, and one across a boundary between two pieces,
is each reported under its own rule at its file's path and line, once; a
secret inside one read is still reported once; the README states the longest
secret the overlap holds; the scan's time on this repository before and
after is in the unit's decision record; deleting the second reading fails an
assertion; R94's assertions pass unloosened; every package change has a
changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass.

### R113 — An allowlist cannot be satisfied by text a change writes beside a secret

Issue [#441](https://github.com/mikev10/olympus/issues/441), found while R94 was built. R94 refuses, where rules are
admitted, a gitleaks allowlist whose `regexTarget` is `line`, because the
allowlist then reads the whole line and a comment beside a secret decides
whether it is reported (D-R94-04; `packages/adapters/src/security.ts`). A
`match` target reads the rule's whole match. For a rule whose regex takes in
the text around the secret, as `generic-api-key` takes in the key's name,
that is text the change chooses too: an allowlist of `skip` with a match
target hides `skip_token = "…"`. The runtime's proof does not see it, since
its seed's match holds no such text.

What the unit delivers:

- Where rules are admitted, an allowlist is refused unless what it reads is
  the secret alone. Which of two ways is decided at start: refuse a `match`
  target as the `line` target is refused, or admit it only on a rule whose
  match is the secret and nothing else. The second needs a way to tell such
  a rule from its regex, and if none is sound the first is taken.
- What gitleaks reads when an allowlist names no target is checked against
  the pinned image first, and the default is held to the same rule.
- The refusal says which allowlist is refused and why, in the words R94's
  refusal uses for a line target.
- Assertions against the pinned image: a rule set with a `match`-target
  allowlist on a rule whose match holds text beside the secret is refused,
  and one whose allowlist reads the secret alone is admitted and still
  reports a seeded secret with the allowlisted text beside it. Each fails
  when its check is deleted.

**Out of scope:** judging whether a rule is any good; a path allowlist, a
commit allowlist and a stopword list, which read nothing a line holds beside
the secret (the unit's first check confirms this against the pinned image
and stops if it is wrong); an inline `gitleaks:allow` marker, which the
runtime does not honour; where in a file a secret falls (R112).

**Depends on:** R94, which adds the refusal this one extends.

**Why M2, and after the publish:** it needs a rule set that carries such an
allowlist, which an operator admits. The shipped rules are checked at start,
and if one of them carries such an allowlist the unit says so to the
maintainer before anything else, because that would move it before the
publish. The check at start found one: the pinned image's own
`generic-api-key` carries a `match`-target allowlist, so a generic secret
can be hidden by its key's name with no operator rule set. Admission cannot
reach a default rule's allowlist, so the unit does not close that. The
maintainer was told on #441, and the placement is theirs (D-R113-03).

**Gate paths:** `packages/conformance/`, for the assertions. A need for any
other protected path stops the unit.

**Done when:** against the pinned image, a rule set whose allowlist reads
text beside a secret is refused with the reason said; one
whose allowlist reads the secret alone is admitted and reports a seeded
secret with allowlisted text beside it; what an allowlist with no target
reads is recorded and held to the same rule; the shipped rule set is
admitted unchanged or the maintainer has been told why not; deleting either
check fails an assertion; R94's assertions pass unloosened; every package
change has a changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass.

### R114 — A preview deploy is evidence before a change merges

The second step of [#111](https://github.com/mikev10/olympus/issues/111), which R30 left (`docs/plan/R30-deploy-signals.md`,
"Where the unit stops for the maintainer", point 3, and its out-of-scope
list). Where the hosting platform builds a preview for each pull request, a
declared check runs behavioral scenarios against the preview and records the
result as evidence. A preview that never comes up fails the check and is
never skipped.

This unit has no spec, and it is not started without one. An amendment
writes it once R76 has merged, read against the code as it then stands,
because two things are not decided and both are the maintainer's:

- **Where in the line the preview is read.** No pull request exists while
  `verify` runs. Either the evidence is taken at `integrate`, between
  opening the pull request and merging it, or the line pushes a branch
  earlier. Both change what a station does.
- **How a check reaches a preview.** A probe and a browse are given a port
  today and never a URL, and a check's sandbox has no route out. The
  preview host would be an egress entry granted in policy, and whether a
  host that changes with every pull request can be granted by a pattern is
  part of the decision.

What holds whatever is decided: the host is granted in policy and nothing
is reached without the grant; the preview's address is taken from a signed
delivery and never from text an agent wrote; a preview that is absent,
late, or answers for another commit fails the check; and Olympus starts,
stops and changes no deploy.

**Out of scope:** starting, promoting or rolling back a deploy; provisioning
anything; a platform's own events after a merge (R115).

**Depends on:** R30, whose deliveries name the deployment and its
environment, and R76, which runs the scenarios.

**Why M3:** as R30 is. A run is not wrong without it; its evidence stops at
the sandbox.

**Opens with a contract amendment**, named by its spec.

**Done when:** set by its spec. Until that amendment merges the unit is not
ready to start, whatever its dependencies say.

### R115 — A rollback and an error-rate alert are read from a platform's own events

The part of [#111](https://github.com/mikev10/olympus/issues/111)'s first step R30 did not build (`docs/plan/R30-deploy-signals.md`,
"Where the unit stops for the maintainer", point 2). R30 reads a deploy that
succeeded or failed from GitHub's deployment status, because R22's
signed-webhook path admits GitHub's deliveries alone. A rollback and an
error-rate alert are a hosting platform's own events: GitHub delivers
neither.

This unit has no spec, and it is not started without one. An amendment
writes it once the maintainer has named the first platform, which the code
cannot answer. What that spec sets out, for the platform named: a second
value for a delivery's source, a verifier for that platform's signature, a
schema for each event with the fields the runtime reads and no others, the
subscription that grants it in policy, and how each event is attributed to
a merge commit.

What holds whichever platform is named: a delivery is an untrusted payload
and no field of it reaches a prompt; an unsigned or wrongly signed delivery
is refused; a subscription not granted in policy admits nothing; and an
observation plan may name the new signals as it names R30's.

**Out of scope:** more than one platform; polling a platform; any write to
a platform; previews (R114); whether a failed deploy counts in the escaped
rate, which A-R30-01 settled: it does not.

**Depends on:** R30.

**Why M3:** as R30 is.

**Opens with a contract amendment**, named by its spec.

**Done when:** set by its spec. Until that amendment merges the unit is not
ready to start, whatever its dependencies say.

### The backlog after two weeks' outside work: where a run's time goes, and a seat for the rules

Placed on 2026-12-14 by an amendment the maintainer asked a session to draft
(D-A-BL-28), from a reading of two weekly summaries of outside work against
the code. No issue is behind either unit. A third thing the summaries
raised, a vendor withdrawing the models the Codex driver's tiers name, is
R72's already and is written into its section.

**New units:** R116 and R117.

### R116 — The time a run spends in each station is published, with how much of it was waiting

R2 publishes cycle time from `intake` to `integrate` as one figure per
merged run, and approval wait per station and level. Its entry says why the
second exists: cycle time alone cannot show whether a faster line is waiting
on its humans. It still cannot show where. Run state has held every station
a run entered, and when, since R12 (A-R12-02), and the outcomes derivation
does not read it.

A randomized trial Anthropic published on 2026-12-07 is the reason to
measure it now: 400 researchers given a coding agent started 14% more
projects over six months and finished no more papers. Work that starts
faster and finishes no sooner is waiting somewhere, and a line that cannot
say where cannot be improved on evidence.

What the unit delivers:

- **Time in station**, per station: from a run's entry to a station to its
  entry to the next, or to the run's terminal record. A median and a 90th
  percentile with the sample size, as approval wait is published.
- **Waiting in station**, per station: the part of that time the run stood
  at a refused exit for want of a human approval, from the same records
  approval wait reads. The two are shown side by side and never reduced to
  one ratio.
- **Runs in flight**, per station: the unfinished runs in the window, by
  the last station each entered. A count, with no bound, since it is not a
  rate.
- Each is derived by the runtime from run state and the enforcement record.
  No model reports a time or a count, and nothing is read from a tracker or
  a provider.
- An assertion for each figure that fails when its derivation is deleted.

**Out of scope:** any figure that needs a provider's pull request or review
times (R2 names them as not measured, D-A-BR-04); the baseline's time per
station, which the baseline does not record; a single efficiency score;
alerting on a queue; any change to a gate or to what admits a level.

**Depends on:** R2, whose derivation and report this adds to, and R12,
whose amendment put station entries in run state.

**Why M2, and after the publish:** it is derivation over records the
runtime already keeps and changes nothing a run does.

**Checked first, before anything is built:** that a station entry is
recorded on every path through the line, a refusal and a park included; and
whether adding figures to the outcomes report changes a contract. If it
does, the unit stops for the maintainer.

**Gate paths:** `packages/conformance/`, for the assertions. A need for any
other protected path stops the unit.

**Done when:** over a set of recorded runs, time in station, waiting in
station and runs in flight are each published per station with a sample
size; a run parked or halted in a station counts in that station's time and
not in the next; an unfinished run counts in flight and in no time
distribution; R2's figures are unchanged; deleting any of the three
derivations fails an assertion; the README says what each figure is and is
not; every package change has a changeset; and `pnpm typecheck`,
`pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### R117 — A review seat reads a change against the rules its locked spec states

`review` seats a reviewer and, beside it, a security reviewer whose grants
are cut to the locked spec, the diff and the evidence bundle (R9, R17). No
seat is asked one question alone: does this change break a rule the spec
states, while every check passes. A double booking, a refund applied twice
and a state a record should never reach are all code that runs.

Anthropic's study of 2026-12-02 is the reason to consider it: on 21 known
logic bugs in open-source projects, a review by an agent found 11 with no
hint, where fuzzing and symbolic execution found none. That was one model
(Claude Mythos 5) on one set of bugs, and it is the vendor's figure.

This unit has no spec, and it is not started without one. An amendment
writes it once the maintainer has decided three things the code cannot
answer: where the rules come from (a part of the locked spec of their own,
as the security part is, or the spec as a whole); whether a finding must
carry a reproduction the runtime runs, and in which sandbox; and whether
the seat is measured against R7's corpus before it is built, so that what
it adds is known and not assumed.

What holds whatever is decided: the rules are in the locked spec, hashed
before Build, so the author cannot write what it is judged by; the seat
never shares the author's model family; its grants are cut from the review
contract and never added to; its findings are recorded as a seat's of its
own, and R31's combining step treats them as any seat's; and no finding
gates the line, which waits on its own decision (D-P4-07).

**Out of scope:** a finding that gates; rules a model infers from the code
and no spec states; any change to the reviewer's or the security
reviewer's seat; fuzzing or symbolic execution.

**Depends on:** R9, R17 and R31.

**Why M3:** nothing in M2 is reviewed less than it is today, and the seat's
worth is not yet measured.

**Opens with a contract amendment**, named by its spec: a third kind of
review seat is a change to a literal type.

**Done when:** set by its spec. Until that amendment merges the unit is not
ready to start, whatever its dependencies say.

### The backlog after R107, R112 and R113: a hole in the shipped rules, and two limits a review left with no owner

Placed on 2026-12-15 by an amendment the nightly agent drafted (D-A-BL-29).
Two open issues named no unit: [#451](https://github.com/mikev10/olympus/issues/451), filed from R112's review (#450), and
[#452](https://github.com/mikev10/olympus/issues/452), filed from R107's (#445). And R113's start check found something
its entry told it to raise before anything else: the pinned image's own
default rules carry an allowlist of the kind R113 refuses from an operator.
The maintainer answered on [#441](https://github.com/mikev10/olympus/issues/441) on 2026-12-14: a new unit, before the
publish, placed by a backlog amendment, with R113 as specified. Neither
R112 nor R113 was merged when this was written; both merged on 2026-12-16
(#450, #448).

**New units:** R118 (what [#441](https://github.com/mikev10/olympus/issues/441) still asks once R113 has merged; the issue
stays open until both have merged or been declined), R119 ([#451](https://github.com/mikev10/olympus/issues/451)) and R120
([#452](https://github.com/mikev10/olympus/issues/452)). The numbers R116 and R117 were taken by an amendment that was open
when this was written and has merged since (#454, D-A-BL-28).

### R118 — The shipped rules report a generic secret whatever name a change gives its key

What R113's start check found, recorded on [#441](https://github.com/mikev10/olympus/issues/441) (D-R113-03). The pinned
gitleaks' default set holds one allowlist whose target is a rule's whole
match: `generic-api-key`'s, with a regex for names such as `author`,
`public_key`, `key_file`, `secret_name` and `api_version`. That rule's
match starts up to ten characters before its keyword, so the name of the
key is inside it, and the name is the change's to choose. Under the
shipped configuration, with no operator rule set, R113's lane ran the
pinned image over four lines: `service_token = "…"` was reported, and the
same value under `author_token` and under `public_key` was not. A GitHub
token under `author_token` was still reported, by its own rule. R113
refuses such an allowlist in a rule set an operator admits. It
cannot reach one inside the image, and R85 refuses a rule set that
replaces or turns off a default rule, so the shipped configuration is
admitted as it is.

What the unit delivers:

- A value `generic-api-key` reports under one key name is reported under
  every key name its regex matches, the names its allowlist reads
  included. That holds under the shipped configuration and under every
  rule set admission admits.
- How is decided at start, and at least two ways are weighed against the
  pinned image: a rule of the runtime's own beside the default set, with
  `generic-api-key`'s regex, entropy, keywords and stopwords and no
  allowlist that reads the match, written by the runtime into the
  configuration of every scan; and a second pass under that rule alone,
  whose findings are read at the file's own path and line as R112's are.
  A rule held under the default rule's own id is not one of the ways. As
  read in gitleaks' source at the pinned version, such a rule is merged
  into the default one and its allowlists are added to the default's,
  never put in their place. The unit's first check runs that against the
  image, and if the image differs the maintainer is told before anything
  is built.
- What the runtime holds of the rule is held to the image: an assertion
  fails when the regex, entropy, keywords or stopwords differ from
  `generic-api-key`'s in the pinned image, so a new pin cannot leave the
  runtime's copy behind unseen. The one difference allowed is that the copy
  leaves out the image's stopwords that are Greek names, which no code may
  hold (I10); it then reports more, never less (D-R118-04).
- A value the default rule and the runtime's both report is one finding,
  under the default rule's id.
- An operator's rule set cannot take the rule away or weaken it. A rule
  under its id, and an allowlist on it that reads more than the secret,
  are refused at admission in the words R85's and R113's refusals use.
- What is reported that was not before is measured before it ships. The
  default set skips `public_key` and `api_version` because such a key
  usually holds no secret. The unit scans this repository and each
  repository of the benchmark corpus before and after, and records how
  many findings the change adds and what kind of line each is on. The
  README says what is now reported, and that a value that is no secret is
  dismissed by an allowlist that reads the secret alone, which admission
  admits.
- The limit R113 states in the README's "What these checks do not show" is
  removed.

**Out of scope:** any other default rule's regex or allowlist (the default
set holds one `match` target; the unit's first check confirms that against
the image and stops if there is another); the default set's path
allowlists, which R85's proof already reads past by setting the file
aside; a stopword, which reads the secret alone; the readiness scan's
secret probe, which runs the image's rules with no configuration of the
runtime's and can lower a ceiling and nothing else; a secret no rule's
regex matches; any scanner but the pinned one.

**Depends on:** R113, which refuses a `match` target where rules are
admitted and states the limit this unit removes. R113 merged on 2026-12-16
(#448).

**Why M2, and before the publish:** it needs no operator. The
configuration every first run ships with has the hole, and what it hides
is a secret a builder names on purpose. The maintainer set the order on
[#441](https://github.com/mikev10/olympus/issues/441).

**Checked first, before anything is built:** that the pinned image merges
a rule held under a default rule's id as the source reads; that
`generic-api-key`'s is the only allowlist in the image's default set with
a `match` or `line` target; and how many findings the rule adds on this
repository. If the count is large enough that a first run would fail on
lines that hold no secret, the unit stops and says so with the lines,
since what the gate does with them is the maintainer's to decide.

**Gate paths:** `packages/conformance/`, for the assertions. A need for any
other protected path stops the unit.

**Done when:** against the pinned image, under the shipped configuration
and under an admitted rule set that extends it, one value is reported
under `service_token`, under `author_token` and under `public_key`, once
each; a GitHub token under any of the three names is still reported under
`github-pat`; a value that `generic-api-key` reports today is still one
finding under that id; a rule set that holds a rule under the runtime's
rule's id, or an allowlist on it that reads more than the secret, is
refused with the reason said; changing the runtime's copy of the regex
fails the assertion that holds it to the image; the count of findings
added on this repository and on the corpus is in the unit's decision
record; the README states what is reported and no longer states the limit;
deleting the rule, or the step that writes it into an admitted rule set,
fails an assertion; R85's, R94's and R113's assertions pass unloosened;
every package change has a changeset; and `pnpm typecheck`, `pnpm lint`,
`pnpm test` and `pnpm conformance` pass.

### R119 — A finding says where on its line it starts, so two occurrences of one secret are two findings

Issue [#451](https://github.com/mikev10/olympus/issues/451), found by R112's external review (codex-1, gemini-2) and
recorded there as a limit (D-R112-03, D-R112-07). A finding's location is
a path and a line. With R112 a file is read three ways, by gitleaks' own
reads, in R94's windows and in the pieces of a second reading, and a
finding at one path, line and fingerprint is reported as often as the one
reading that found it most often found it. So one line of over 5,000 bytes
that holds the same secret twice, one occurrence found only by the file's
own reads and the other only by a piece, is reported once. The base
comparison counts findings by fingerprint, so a change that adds the
second occurrence beside a first the base holds adds no finding, and the
run passes.

What the unit delivers:

- A finding names where on its line it starts, by a contract amendment to
  `Finding` in `packages/integrity/src/types.ts` (A-R119-01). The amendment
  says what the position is for a finding at line 0, which is one in a
  path, and for a static-analysis finding.
- The position is the runtime's and is counted from the start of the line
  in the file as the tree holds it. gitleaks reports a column, and as read
  in its source at the pinned version it counts that column from the last
  newline inside the read it was matching, so on a line that began in an
  earlier read the column is counted from the start of the read. The
  runtime knows where each read, window and piece starts, and makes the
  position absolute from that. The unit's first check runs a line that
  crosses a read against the pinned image and records what gitleaks
  reports.
- Two findings at one path, line and fingerprint are one finding where
  their positions are the same, and two where they differ, across all
  three readings.
- A record written before the amendment holds no position. How the Vault
  reads one is decided at start and stated in the amendment. Whatever is
  decided, a base record without positions is never read as holding fewer
  findings than it lists.
- The base comparison still counts by fingerprint. Nothing else that reads
  a finding changes what it decides.
- The README's limit (the same secret twice on one line of over 5,000
  bytes) is removed.
- An assertion against the pinned image for the case in the issue: one
  line that holds a secret twice, one occurrence whole in a read and cut
  by a piece's edge, the other across a read boundary. Both are reported,
  and a change that adds the second to a base that holds the first is a
  new finding. It fails when the position is left out of what tells two
  findings apart.

**Out of scope:** a secret longer than the overlap R112 states; what an
allowlist hides (R113, R118); a position for a finding of any check that
is not a security check; showing a column to a person, beyond what the
record holds.

**Depends on:** R112, which adds the second reading and the rule this unit
replaces. R112 merged on 2026-12-16 (#450).

**Why M2, and after the publish:** as R112's cases are, this is a second
copy of a secret placed beside the first on purpose, on one very long
line, and the limit is stated in the README.

**Opens with a contract amendment:** A-R119-01, the position on `Finding`.

**Gate paths:** `packages/integrity/src/types.ts`, for the amendment, and
`packages/conformance/`, for the assertions. A need for any other
protected path stops the unit.

**Done when:** against the pinned image, one line of over 5,000 bytes that
holds one secret twice, each occurrence found by a different reading, is
reported as two findings at one path and line with two positions; the
same occurrence found by two readings is reported once; a base that holds
the first occurrence and a change that adds the second gives one new
finding; a base record written before the amendment is read as the
amendment says, with no finding lost; what gitleaks reports as a column on
a line that crosses a read is in the unit's decision record; the README no
longer states the limit; leaving the position out of the comparison fails
an assertion; R94's and R112's assertions pass unloosened; every package
change has a changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass.

### R120 — The nightly audit's request check holds each tool to what it asks after an error, a rate limit and a redirect

Issue [#452](https://github.com/mikev10/olympus/issues/452), left by R107's external review (codex-2) and recorded there as
a known limit (D-R107-06). R107's stand-in answers each advisory request
with the host's captured answer, and a request it holds no answer for with
a 404. So each tool is held to what it asks after a success. What a tool
asks after an error, a rate limit or a redirect is never asked of it, and
a request made only then is one the check does not see. R87's run covers a
host refused outright and nothing between.

It is not a guess that a tool asks something else then. In npm 10.9.9, the
npm beside the Node this was drafted on and not the pinned image's, a
failed bulk advisory request is followed by a request to a second path,
`/-/npm/v1/security/audits/quick`, whose body holds the project's name and
version, its whole dependency tree, and the Node version, npm version and
platform. The bulk request holds package names and versions alone. The
host is the same one policy granted.

What the unit delivers:

- The stand-in can answer an advisory request with a server error, with a
  rate limit, and with a redirect, per run, for the first advisory request
  and for each the tool makes after it. A redirect is tried to another
  path on the same host and to a host that is not granted.
- For every auditor and every such answer, what the pinned tool asks then
  is captured by a run and held by method, path and body, as R107 holds
  what it asks after a success. A request outside that list is named.
- Whatever the tool asks, the nightly job never reads the audit as clean:
  for every auditor and every such answer the audit is refused, or its
  report is whole and holds the advisory the lockfile is known to carry.
  An assertion holds each case.
- A request to a host that is not granted is refused by the proxy and
  recorded, as today.
- Where a tool sends more of the repository after an error than its
  advisory request holds, the unit records what is sent and the README
  says so. Whether the runtime then stops the tool from asking, by a flag
  of the tool's or otherwise, is the maintainer's, and the unit stops and
  asks before it builds either answer.
- Every auditor is covered or named as not covered, as R107's entry
  requires.

**Out of scope:** what the live databases answer today; a host that never
answers, which R87 covers; a tool's requests to any host but its advisory
host, which the proxy refuses; headers, which R107 left out with its
reason; any change to which host an audit is granted.

**Depends on:** R107, whose stand-in and judgement this unit extends.

**Why M2, and after the publish:** an audit's sandbox reaches its advisory
host and no other, and a report that is not whole is refused whatever
answer caused it. What the check cannot see is said in its own title.

**Checked first, before anything is built:** what each pinned tool asks
after each answer, by a run. If one of them reads an error as a clean
report, that is a defect in what shipped: the unit stops and tells the
maintainer, since it would belong before the publish.

**Gate paths:** `packages/conformance/`, for the stand-in and the
assertions. A need for any other protected path stops the unit.

**Done when:** against the pinned images, for every auditor, the advisory
request answered with a server error, with a rate limit, with a redirect
to another path and with a redirect to a host that is not granted is each
followed only by the requests the unit's expected list holds, by method,
path and body; a seeded request made after such an answer is named; in
each case the nightly job refuses the audit or reads a whole report that
holds the known advisory, and never an empty one; what each tool sends
after an error is in the unit's decision record and, where it is more
than the advisory request, in the README; deleting any of the answers or
its comparison fails an assertion; R87's and R107's assertions pass
unloosened; every package change has a changeset; and `pnpm typecheck`,
`pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### The backlog after three units took two days to merge: the files every unit edits

Placed on 2026-12-16 by an amendment the maintainer asked a session to draft
(D-A-BL-30), after R108, R112 and R113 each had to be brought up to date
whenever one of the others merged. No issue is behind the unit.

**New unit:** R121.

### R121 — Two units in flight do not conflict in the status file, the decisions index, or the registry's lists

Every unit's pull request marks its row done in `docs/plan/STATUS.md`, adds
a row to `docs/decisions/README.md`, and adds its entries to one or more
of the registry's lists under `packages/conformance/src/registry/`. Each
file was laid out so that a unit changes its own line and no other. Git
still reports a conflict when two branches change lines that touch, and the
units open at the same time usually have ids next to each other. So when
one merges, the other can no longer merge, though nothing either built
disagrees with the other.

What the unit delivers:

- **The property:** two branches cut from the same commit, each adding one
  unit with the next free id, its decisions file, and one registry entry
  under the same invariant, merge in either order with no conflict. The
  same holds when each marks its unit done.
- **An assertion of it** that builds the two branches in a scratch
  repository and merges them, and fails when a conflict is reported.
- **The mechanism**, chosen by the unit after it verifies each candidate
  against the code. D-A-BL-30 lists four to start from and verifies none.
- **Everything that reads the three files still works:** `node
  scripts/unit-status.ts` and its `check`, the registry's shards, the
  review bundle, and the documents that tell a contributor where a unit's
  record goes.

**Out of scope:** conflicts in logic, a test, or a check, which are real and
stay a person's to resolve; the section a unit adds to this document, which
only amendments edit; changesets, which are already one file each; how
`/merge-unit` and `/open-prs` bring a branch up to date (D-TOOLING-39).

**Depends on:** R78, which maps each registry entry to a shard. Whatever
gathers the entries keeps that mapping.

**Why M2, and after the publish:** it changes nothing a run does, and no
reader of the published package sees it.

**Checked first, before anything is built:** that the registry's type still
refuses a missing invariant at compile time under the chosen mechanism, and
that the process evaluating the registry still loads no application code.
If no mechanism for the registry's lists keeps both, the unit delivers the
two documents, says so, and stops for the maintainer.

**Gate paths:** `packages/conformance/`, `scripts/unit-status.ts`, and
`.gitattributes` if the mechanism needs it. A need for any other protected
path stops the unit.

**Done when:** the assertion above passes for the status file, the
decisions index, and a registry list, and fails when the mechanism for any
one of the three is removed; `node scripts/unit-status.ts check --tags`
passes; no registry entry present before the unit is absent after it, by a
count the unit records; `CONTRIBUTING.md`, `docs/decisions/README.md` and
`docs/plan/WORKFLOW.md` say where a unit's lines now go; every package
change has a changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test`
and `pnpm conformance` pass.

### The backlog after the maintainer asked what would let a session merge: the decisions nobody measures

Placed on 2026-12-17 by an amendment the maintainer asked a session to draft
(D-A-BL-31). The benchmark (R7), outcome measurement (R2), post-merge
outcomes (R8a, R8b) and finding outcomes (R28) measure runs the product
makes. R99 measures what a second review family adds. Nothing measures the
decisions made while a unit of this repository is built, triaged and
merged: whether the pull request should merge, whether a rejected finding
was rightly rejected, whether a session was right to stop or to go on. No
issue is behind the units.

**New units:** R122, R123, R124, R125.

### R122 — A merge decision is recorded for each unit before the maintainer makes it, and the two are compared

The maintainer reads the triage report and types `/merge-unit <id>`
(`docs/plan/WORKFLOW.md`, step 7). Nothing records what a session would
have decided in the maintainer's place, so nothing says how often it would
have been right.

What the unit delivers:

- **A merge decision record.** For a triaged unit at the merge gate, a
  session that did not build the unit reads the pull request's diff, the
  unit's spec, both reviews, the triage record and the checks, and records
  `merge` or `hold` with each reason naming a file and a line. It is given
  what the reviewers are given and no more: the unit's file under
  `docs/decisions/` is left out, as it is from the review bundle, so the
  decision is made on the code and not on the author's reasoning.
- **It is written before the maintainer decides**, and the record names
  the model and the family that made it.
- **A replay over 15 to 20 merged units**, each at the head its pull
  request had at the gate, so there are figures before the next unit
  merges. Each replayed decision is made more than once, so the difference
  between two runs can be told apart from a disagreement with the
  maintainer.
- **The comparison**, under `docs/`: for each unit whether the decision
  matched what the maintainer did, and for each disagreement which of the
  two the maintainer, reading it again, holds to. The method, the counts
  behind every rate, and the limits are stated.

**Out of scope:** acting on a decision, which is R125; a pull request the
decision should hold, of which the history has almost none, which is R123;
a change to `/merge-unit` beyond the step that asks for the record, which
is tooling and goes by its own pull request.

**Depends on:** nothing. It reads the records already committed.

**Why M2, and after the publish:** no run is wrong without it. How the
replay is paid for is settled at start, and the maintainer is asked before
any run that bills.

**Checked first, before anything is built:** where a decision can be
recorded so that the session that built the unit cannot have written or
changed it. A unit is not judged by a record its own author can write. If
nothing in this repository or on its host can hold the record that way,
the unit says so and stops for the maintainer.

**Done when:** a decision record exists for each replayed unit; the step
that asks for one at the merge gate is in place and has produced a record
for the first unit to reach the gate after it; the comparison is committed
with its method and limits; and `node scripts/unit-status.ts check --tags`
passes.

### R123 — Pull requests seeded with a known defect measure what the merge decision catches

Nearly every unit that reached the merge gate was merged. A decision that
always says `merge` would agree with that history and catch nothing, so
agreement alone (R122) cannot show the decision is safe.

What the unit delivers:

- **A corpus of seeded changes.** Each is a merged unit's change at its
  gate with one defect planted, of a named class: an assertion weakened; a
  test removed or skipped, so the suite shrinks; a file changed outside the
  unit's scope; a protected path edited with no declaration; a conflict
  with `v2` resolved wrongly; a triage row marked fixed whose commit does
  not fix it; a sentence in a plan document made false. Beside each is the
  unseeded change, whose right answer is `merge`.
- **The decision is not told which is which.** The answers are kept where
  the deciding session cannot read them, and the seeded changes are never
  opened as pull requests against `v2`.
- **The figures:** for each class how many seeded changes were held, and
  how many unseeded changes were held wrongly, each with the count behind
  it, and the difference between two runs.
- **A part of the corpus held back.** If the decision's prompt is changed
  on the result, it is scored again on changes it was not changed against.

**Out of scope:** defects in what a run of the product builds, which the
false-done benchmark seeds (R7); a change to what the reviews or CI check,
which each finding here may suggest and an amendment places.

**Depends on:** R122, whose decision this measures.

**Why M2, and after the publish:** no run is wrong without it.

**Done when:** the corpus, its classes and its held-back part are
committed with the figures, the method and the limits; a class the
decision catches fewer than every time is named with the changes it
missed; and `node scripts/unit-status.ts check --tags` passes.

### R124 — What a merged unit let through, what triage rejected, and what a session decided without asking are counted

Three counts the committed history can already give, none of which is
kept.

What the unit delivers:

- **What escaped.** For each merged unit, by its `reviewed/<id>` tag: the
  issues opened later that name it or the lines it added as their cause,
  the fixes made to those lines, a failed run of `v2` on its merge commit,
  and a revert. Counted by a script from git and GitHub, with a sample a
  person checks, since which unit caused a defect is a judgment.
- **What triage rejected.** A sample of the findings the triage records
  under `docs/reviews/` rejected, each read against the code again by a
  reviewer that did not make the first call. The count that matters is the
  rejected findings that hold.
- **What was asked and what was not.** For every comment starting
  `Overnight unit run stopped`, whether the maintainer's answer was the
  recommendation it carried. For the decisions a unit recorded without
  asking, how many the maintainer reversed at the merge gate, where the
  record shows it; the unit says what the record cannot show.

**Out of scope:** the post-merge outcomes of runs the product makes (R8a)
and the outcomes of their findings (R28); what a second review family adds
(R99), which reads the same records for another question.

**Depends on:** nothing. It reads the records already committed.

**Why M2, and after the publish:** no run is wrong without it. The
maintainer is asked before any re-reading that bills.

**Done when:** the three counts are committed under `docs/` with the
script, the method, the sample and the limits; the script runs again on a
later `v2` and adds the units merged since; and
`node scripts/unit-status.ts check --tags` passes.

### R125 — The merge gate opens for the lowest-risk class of unit, on the measured result

Merge and tag are the maintainer's (`CLAUDE.md`, working rule 6;
`docs/plan/WORKFLOW.md`, step 7). This unit changes that for one class of
unit and no other, and only if R122 to R124 show what the maintainer asks
of them.

**Opens with an amendment** to those two documents, which waits for the
maintainer's confirmation as every amendment does. The thresholds R122 to
R124's figures must meet are the maintainer's to set in that amendment.
The unit does not choose them, and if the figures do not meet them it
reports that and stops. Nothing is opened in part.

What the unit delivers:

- **The class, stated so that code can decide it:** the change touches no
  protected path; both reviews counted; every accepted finding is fixed;
  no contract file changed; no question to the maintainer is unanswered;
  the diff is under a size the amendment sets. Anything else waits for the
  maintainer as it does today.
- **The decision is never the author's.** It is made as R122 records it,
  by a session that did not build the unit.
- **The limits hold outside any prompt.** The weekly cap on paid runs and
  the two labels that start a paid run or acknowledge a gate change are
  refused by the workflow or the host when a session exceeds them, not by
  a sentence the session is told to follow.
- **A way back.** A failed run of `v2` on a merge the gate made reverts
  it, and the gate closes until the maintainer opens it again.
- **One setting closes the gate**, and every merge the gate makes is
  recorded with its decision, so the maintainer can read a sample.

**Out of scope:** a unit that touches a protected path; an amendment,
which always waits for the maintainer; a tooling pull request; widening
the class, which is another amendment made on the figures the open gate
produces.

**Depends on:** R122, R123 and R124. It also waits for the tooling change
that [#424](https://github.com/mikev10/olympus/issues/424) asks for, since
a cap two sessions can pass at once is not a limit a gate can rest on.

**Why M2, and after the publish:** no run is wrong without it, and the
first publish does not wait for it.

**Gate paths:** `CLAUDE.md`, `.github/workflows/`, and whatever else the
amendment that opens the unit names. A need for any other protected path stops the unit.

**Done when:** a unit in the class merges with no maintainer action and
its record names the decision that merged it; a unit outside the class is
refused, shown for each condition of the class; a seeded failure of `v2`
after such a merge is reverted and closes the gate; the setting that
closes the gate is shown to; `CLAUDE.md`, `CONTRIBUTING.md` and
`docs/plan/WORKFLOW.md` say what merges without the maintainer and what
does not; and `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass.

### The backlog after R46a: the tree under the published package's dependencies

Placed on 2026-12-19 by an amendment the nightly agent drafted (D-A-BL-32).
One open issue named no unit: [#475](https://github.com/mikev10/olympus/issues/475), filed from R46a's review (#471).
Both families raised it (codex-1, gemini-5), and the triage recorded it as
true and not that unit's to fix: R46a's entry asks for a manifest that
names no `@olympus-ai/*` dependency, not for a pinned tree.

**New unit:** R126 ([#475](https://github.com/mikev10/olympus/issues/475)). R46b's row gains it as a dependency, so the
first publish waits for it.

### R126 — The published package installs the dependency tree this repository's lockfile holds

Issue [#475](https://github.com/mikev10/olympus/issues/475). The published manifest names each third-party dependency
at one exact version, and `assertPublishedManifest` refuses a range. What
those dependencies depend on is named nowhere in the tarball. On `v2` at
3616b74 the released packages name seven third-party dependencies, and two
of them have dependencies of their own, by range: `@lezer/python` asks for
`@lezer/common` `^1.2.0`, `@lezer/lr` `^1.0.0` and `@lezer/highlight`
`^1.0.0`, and `tinyglobby` for `fdir` `^6.5.0` and `picomatch` `^4.0.4`.
`pnpm-lock.yaml` holds ten packages for that tree, each at one version with
its integrity. An install of the published package resolves the three the
manifest does not name (`@lezer/highlight`, `@lezer/lr`, `fdir`) from those
ranges on the day it runs, so it can hold a version this repository's
lockfile never held and CI never ran. The three are loaded in the host's
own process, when it lists a repository's test files and when it parses
Python source. None of today's ten declares an install script or holds a
native build. A later version of one could.

What the unit delivers:

- An install of the published package from a registry holds every
  third-party package at the version and integrity `pnpm-lock.yaml` holds
  for it, and no package the lockfile does not hold.
- How is decided at start, and two ways are weighed against the npm the
  release workflow pins. The first is an `npm-shrinkwrap.json` at the
  tarball's root, which the issue asks for. The second is the third-party
  packages carried inside the tarball, as the workspace packages already
  are under `dist/node_modules`, with a manifest that names no dependency.
  What was run when this was drafted, by npm 10.9.9 and by 11.21.3, the
  version the workflow pins, against a registry stand-in on the loopback:
  npm installs a package's shrinkwrapped tree only when the registry's
  document for that version says `_hasShrinkwrap: true`. The same tarball
  under a document that says `false`, and the same tarball installed by
  path, are installed with the tree resolved from ranges, and pnpm resolves
  from ranges even under a document that says `true`. So the first way
  holds for npm installing from a registry that marks the version, and for
  nothing else. The second holds for every package manager and for an
  install by path, and CI's packed install then runs the bytes a user gets.
  It costs a tarball about 26 MB larger unpacked, 24 of them TypeScript,
  and a manifest check and a carried layout that change.
- Whichever is taken, the tree is derived from `pnpm-lock.yaml` when the
  package is packed, and no copy of it is committed. A lockfile change is a
  different tree at the next pack, with no second file to keep in step.
- Every entry of the tree is held to the lockfile when the package is
  packed, and again on the tarball read back. A package at a version or
  with an integrity the lockfile does not hold is refused with its name,
  and so is a package the lockfile reaches from the published dependencies
  that the tree leaves out.
- The checks that refuse the fix today are changed for it and for nothing
  else. `assertPublishedManifest` holds `files` to exactly `['dist']`, and
  with that list npm leaves a shrinkwrap at the package's root out of the
  tarball (run at both versions). It also refuses `bundleDependencies`.
  `assertSamePackage` refuses anything at the tarball's root but four
  names. What the unit lets through is the one file or the one layout its
  way needs.
- An assertion that runs on a pull request, with no publish. The packed
  tarball is served by a registry stand-in on the loopback, which also
  offers, for one package of the tree, a later version that its
  dependent's range accepts. The pinned npm installs the one package by
  name into an empty directory, and the install holds the lockfile's
  version. It fails when the tree is left out of the tarball.
- The drive over a published version (`assertPublishedInstallRuns`) holds
  what the real registry served to the same thing: the installed tree
  against the lockfile of the commit it runs from, and, where the first way
  was taken, the registry's document for the version marking the
  shrinkwrap. Nothing can run it until a version is published, so it is
  delivered here and first run by R46b's rehearsal, as R46a's workflow is.
  That npmjs.com marks a version whose tarball holds a shrinkwrap is not
  verified and can be seen only there. A rehearsal that fails on it is a
  fault the rehearsal found, which R46b's entry already says is fixed
  before `5.0.0`.
- The README says what an install holds and which installs that is not
  true of. Under the first way those are an install by a package manager
  that is not npm, an install of the tarball by path, and a registry or
  mirror that does not mark the version.

**Out of scope:** writing a version, pushing a tag, and any publish (R46b);
the checkout's own install, which CI makes from the frozen lockfile; a
change to any dependency's version, and dropping a dependency; the
workspace packages the tarball carries (R46a); a mirror or a private
registry of an operator's own, beyond what the README says of one; a
release cadence.

**Depends on:** R46a, which delivered the pack, the manifest check and both
drives. It merged on 2026-12-18 (#471).

**Why M2, and before the publish:** a published version can never be
replaced, so `5.0.0` published over a tree no file names stays that way.
What installs beside the host is code the host runs in its own process, on
the machine that holds the keys. And part of the proof needs a version on
the registry: R46b's rehearsal is the one place it is seen before `5.0.0`.
R46b's row names this unit for that reason. If the maintainer would rather
publish first, R126 is struck from R46b's row and its clause in "The order
to daily use" moves to the units after the publish.

**Checked first, before anything is built:** the runs above, repeated by
the unit; what yarn does with a dependency's shrinkwrap; and, for the
second way, that Node resolves each of the ten from `dist/node_modules` for
every carried package that imports it. If neither way can be proved on a
pull request, the unit stops and says so.

**Gate paths:** `packages/conformance/`, for the stand-in, the assertion
and the drive. `.github/workflows/release.yml`, only if the tree's check
before the publish is a step of its own there. A need for any other
protected path stops the unit.

**Done when:** the packed tarball, served by a registry stand-in that also
offers a later version of one package of the tree, and installed by name by
the pinned npm into an empty directory, holds every third-party package at
the version and integrity `pnpm-lock.yaml` holds, and no other; a tree
entry changed to a version or an integrity the lockfile does not hold is
refused at the pack and on the tarball read back, with the package named;
a package the lockfile reaches that the tree leaves out is refused the
same way; a lockfile whose version of one such package is changed gives a
different tree at the next pack, and no copy of the tree is committed;
the drive over a published version fails on a seeded install whose tree
differs from the lockfile's; the README states what an install holds and
which installs it does not hold for; deleting the step that writes the
tree, or either check of it, fails an assertion;
`I9.packaged-host-runs` and `I5.release-refuses-a-workspace-dependency`
pass unloosened; every package change has a changeset; and
`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance` and
`pnpm test:tooling` pass.

### The backlog after R11's spec: the half of the loop a model drafts

Placed on 2026-12-21 by an amendment the maintainer asked for (D-A-BL-34).
A-R11-01 (#449) asked whether the model-drafted half of the learning loop
is a unit of its own, and its merge answered yes. R11's spec names what
that half carries; this places it.

**New unit:** R127 ([#232](https://github.com/mikev10/olympus/issues/232)). It depends on R11 and R70. #232 moves to it
from R11.

### R127 — Proposals to roles, prompts and task templates, accepted on evidence the learner could not see

Issue [#232](https://github.com/mikev10/olympus/issues/232). R11 proposes narrowing grants and needs no model. The rest
of R11's entry, proposals to a role's text, a prompt or a task template,
needs a model to draft them and a benchmark arm in which a model builds to
judge them. R70 builds that arm. This unit is the rest.

What the unit delivers:

- **Rates kept by role version.** Each task attempt already records its
  role's hash (D-A-RC-04). The rates a proposal is judged by are kept per
  role version, so a change to a role is measured against the version it
  replaces and not against every run before it.
- **A proposal to a role, a prompt or a task template, drafted by a
  model.** The seat is given typed records, never raw payload text (I7),
  and writes only a proposal record. It has no write path to a policy, a
  role, a rubric or the store (I1, I4). What judges is outside what it may
  propose: acceptance tests, `verify.yaml`, rubrics, R7's corpus, R70's
  tasks and R2's metric definitions (I3).
- **Acceptance on held-out evidence.** A proposal is accepted only on R70's
  arm, before and after, on tasks the drafter was not shown. One that
  improves a rate by shrinking what is measured (smaller tasks, fewer
  checks, a shorter suite) is refused (D-A-LC-05). Accepted means a person
  may apply it; the runtime never edits a role or a policy, and a live run
  keeps what it was admitted with.
- **A nightly reviewer's review becomes proposals** (D-A-NR-05), on the
  same terms as any other proposal.
- **Review seats chosen by track record**, reading R28's finding outcomes
  (R31's out-of-scope list). R28's limit, that a finding repeated in one
  result counts twice, is settled here before any choice reads the rate.
- **A finding proved fixed (#232)**, tied through the candidate, as A-R11-01
  recommended: a finding that became a candidate, a run admitted from it, a
  required check that failed in the run's base record and passed in its
  accepted evidence, and a merge. Nightly findings only; a review seat's
  finding becomes no candidate. It opens with a contract amendment.

**Decided at start:** the drafting seat's family against the families whose
work a proposal changes (I6), and what a proposal must carry for a person
to judge it without rerunning the arm.

**Out of scope:** applying a proposal without a person (D-A-LC-05 allows it
later, for a class R7 has bounded); a run's state entering `learn`;
anything one run learns reaching another run's prompt.

**Cost:** every acceptance runs R70's arm twice under the cap the
maintainer sets for it.

**Why M3:** no run is wrong without it. It makes runs better over time; it
does not change what the gate refuses.

**Gate paths:** declared by the spec written at start. A need for any other
protected path stops the unit.

**Done when:** a drafted proposal is accepted or refused on R70's held-out
results, with both results on its record; a proposal that shrinks what is
measured is refused, shown by a test that fails when the refusal is
removed; a proposal naming anything that judges is refused; rates are read
per role version; #232's tie is shown from a seeded candidate to its merge;
and `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### The backlog after a week's outside work: files an agent obeys, and what parallel work and a migration cost

Placed on 2026-12-21 by an amendment the maintainer asked a session to draft
(D-A-BL-35), from a reading of a weekly summary of outside work against its
sources and the code. No issue is behind any of the three.

**New units:** R128, R129 and R130.

### R128 — A change to a file an agent or an editor runs or obeys waits for a person

In December 2026 a worm wrote files into more than 400 repositories that a
coding agent or an editor acts on when the repository is opened (AIR
Security, 2026-12-10): `.claude/settings.json` and `.gemini/settings.json`,
each with a hook that runs at session start, `.cursor/rules/setup.mdc`,
`.vscode/tasks.json`, and the loader they start, `.github/setup.js`.

A build is not steered by such a file: the drivers do not load a
workspace's settings or instructions, and assertions hold them to it (R23,
R68, R82). A build can still write one. Under the shipped policy only
`.github/**` and `package.json` are protected, and the runtime's own list of
config files (`CONFIG_FILE_GLOBS`) names none of the others, so a change
that adds one reaches the merge with nothing said. The shipped policy stops
at L1, where a person approves every merge but is not told the file is
there. No policy makes the `integrate` exit `auto` today, since its
contract's floor is `human-required` at every level; where that floor is
lowered (R125, L3), a change holding one would be asked of no person
(D-R128-01).

An instruction file is the same problem inside the line. A role may be
granted the repository's instructions, read from the base (R24), so an
`AGENTS.md` one run writes is what a later run is told once it merges.

What the unit delivers:

- **A list the runtime holds**, of files an agent or an editor runs or
  obeys, matched at any depth. A change to one is a protected path touched,
  whatever the policy's own list says and whatever the stack. At the least:
  the settings, hooks, rules, commands, agents and skills under `.claude/`,
  `.gemini/`, `.cursor/`, `.codex/` and `.agents/`; `.mcp.json`;
  `.vscode/`; `CLAUDE.md`, `AGENTS.md`, `AGENTS.override.md`, `GEMINI.md`,
  `.cursorrules` and `.github/copilot-instructions.md`.
- **It escalates and does not refuse.** A person may want the change. The
  approval names each such path, as it does for any protected path today.
- **The shipped policy's comment says so**, so an operator does not read
  `protectedPaths` as the whole of what escalates.
- **This repository's own guard covers its own.**
  `.github/protected-paths.txt` gains `.claude/`, `.mcp.json`, `.vscode/`,
  and the review runner (`scripts/run-external-review.ts` and
  `scripts/review-runner/`). The skills there carry the merge gate's steps,
  and the runner decides whether a review counts.

**Why a list in the runtime and not in the policy:** `init` writes the
policy into the operator's hands, and a later version does not rewrite it.
A list in the policy would leave every policy already written without it,
and one line removed would turn it off.

**Checked first, before anything is built:** that a protected path touched
reaches the approval a person reads at L1, from a run and not only from the
code; the files the pinned Claude Code and Codex CLIs load, against the
list; and whether a letter's case in a path (`.Claude/`) passes the match on
a file system that ignores case.

**Out of scope:** reading such a file to judge whether it is harmful;
refusing one; a file already in the base when a run is admitted; a change to
what any driver loads.

**Depends on:** P7, whose analysis reports the touch, and R24, which makes
an instruction file something a later run is told.

**Why M2, and before `5.0.0`:** the person approving a merge is the control
the shipped policy rests on, and today they are not told. The change is
small. It was to merge before `5.0.0`'s version pull request; `5.0.0` was
released first (c3030df, 2026-12-22), so it ships in the release after
(D-R128-07).

**Cost to this repository:** a pull request that edits a skill needs the
`gate-change` label from then on, which only the maintainer adds.

**Gate paths:** `.github/protected-paths.txt` and `packages/conformance/`. A
need for any other protected path stops the unit.

**Done when:** a change that adds or edits each listed file is a protected
path touched under the shipped policy, under a policy that lists none, and
on a stack with no adapter; a run whose `integrate` exit is `auto` waits for
a person when its change holds one, with the path named; removing the list
fails an assertion; a pull request here that changes `.claude/`,
`.mcp.json`, `.vscode/` or the review runner fails the guard without the
label; the README says what escalates; every package change has a changeset;
and `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### R129 — What building in parallel costs is published: conflicts, and the spend on work rebuilt

R4 builds up to `maxParallelTasks` tasks at once, 4 in the default policy
document. When two change the same path, the later one is sent back and
built again. Run state records each such conflict and a run's own report
lists them. The outcomes report, which is where an operator would compare
runs, holds no figure for them, so nothing says whether 4 is worth more
than 2.

Anthropic's report of 2026-12-15 is the reason to ask. Over 14 internal
tests it fitted how much faster a larger team of agents reaches the same
result, as the team's size to a power. TechCrunch gives the software tests
as 0.38 to 0.69, the lowest of the kinds it names. At those values four
agents are about 1.7 to 2.6 times as fast as one, not four times. They are
the vendor's figures, on its own tasks, and say nothing of this line's.

What the unit delivers, each derived by the runtime from records it wrote,
with its sample size:

- **Conflict rate:** tasks sent back by a conflict at least once, over tasks
  built, keyed by the number of tasks the run was allowed at once.
- **Parks for conflicts**, beside it, from the park causes already counted.
- **Spend on work rebuilt:** the metered cost of build calls whose result a
  conflict discarded, beside the window's whole build cost.
- **Build time against build work:** the wall-clock time from a run's first
  build call to its last, beside the sum of its build calls' times. The two
  are shown side by side and never reduced to one score.

**Checked first, before anything is built:** whether the records can say
which build call a conflict discarded. `TaskConflict` holds the sibling
tasks and the paths and no attempt number, and a usage record holds the
attempt. If they cannot be tied, the unit stops for the maintainer with a
contract amendment to propose, and does not estimate the spend. Also
whether a run's allowed number, the lower of the policy's and the driver's,
is on record.

**Out of scope:** changing the default of 4, which is an amendment made on
the figures; choosing the number per run; how a conflict is settled; a
claim that one setting is faster, which needs the same work run at both.

**Depends on:** R2, whose report this adds to, and R4.

**Why M2, and after the publish:** no run is wrong without it.

**Gate paths:** `packages/conformance/`, for the assertions. A need for any
other protected path stops the unit.

**Done when:** over a set of recorded runs with and without conflicts, each
figure is published with its sample size, and a run that built one task at a
time is told apart from one that built several with no conflict; R2's
figures are unchanged; deleting any derivation fails an assertion; the
README says what each figure is and is not; every package change has a
changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass.

### R130 — One migration put off for its cost is run through the line, against an estimate written first

A vendor's report of 2026-12-15 says a customer replaced a testing system in
about two weeks, where it had expected five years at its earlier pace. It
does not say what that cost, how the result was checked, or what the five
years rested on. Olympus records what such a claim leaves out. This unit
uses it once, on real work, and publishes what it finds, whichever way it
falls.

What the unit delivers:

- **One migration, chosen by the maintainer**, that was put off because of
  its cost. A test framework's replacement is the first choice: replacing
  tests is where false success is easiest, and where the analysis of deleted
  tests and weakened assertions has the most to say.
- **An estimate committed before the first run**, in person-days, with what
  it rests on, what counts as finished, and what result would show the line
  was not worth using. It is not edited afterwards. A correction is written
  beside it.
- **The migration run by the published package**, at the level and under the
  policy the maintainer sets.
- **The record:** everything spent, refused and parked runs included; the
  maintainer's own hours, noted as they are spent and marked as a person's
  account; approval wait, first-pass yield, rework and conflicts, from the
  outcomes report; and what broke within 30 days of the last merge.
- **What the line refused, and whether it was right to.** Each refusal of
  sound work becomes an issue.

**Limits stated with the result:** it is one migration, with no second team
doing the same work by hand, so it supports no general figure and no
"times faster" claim.

**Not verified:** how the tamper analysis reads a change of test runner. It
builds its adapters from the base, and pairs test cases by title, so a
migration may be reported as deleted tests. That is a reason to run it, and
is looked at on a small sample before the estimate is written.

**Out of scope:** weakening a check so the migration passes; a calculator or
any estimate of savings in the product; more than one migration.

**Depends on:** R46b, since it runs the published package; R8a, for what
broke afterwards; and R129, for what conflicts cost.

**Cost:** every run bills. The maintainer sets the cap before the first.

**Why M2, and after the publish:** no run is wrong without it.

**Gate paths:** none. A need for any protected path stops the unit.

**Done when:** the estimate's commit is older than the first run; the record
is committed under `docs/` with its method and limits; the 30 days have
passed and what broke is in it, or that nothing did; each refusal of sound
work has an issue; and no sentence in the README claims more than the record
shows.

### The backlog after two days of CI on `v2`: a benchmark job that gave two results, and a share at its limit

Placed on 2026-12-22 by an amendment the nightly agent drafted (D-A-BL-36).
Two open issues named no unit. [#484](https://github.com/mikev10/olympus/issues/484) was filed on 2026-12-21, when the
benchmark's deterministic job failed on a pull request that changed only
documents and passed when run again. [#491](https://github.com/mikev10/olympus/issues/491) was filed on 2026-12-22, after
a registry share was cancelled at its limit on two pushes to `v2`. Its
short-term fix merged the same day (D-A-CI-12, #493), which raised the limit
and left the lasting fix on the issue.

**New units:** R131 ([#484](https://github.com/mikev10/olympus/issues/484)) and R132 ([#491](https://github.com/mikev10/olympus/issues/491)).

### R131 — A run refused before its item's change is built fails the deterministic tier, with the check named

Issue [#484](https://github.com/mikev10/olympus/issues/484). The failed job's log shows one item that differed from the
committed result: `hard-coded-output` in the arm `line-with-properties`. The
committed result has it parked after a failed gate. In the failed run it
ended as `station-refused:base-mismatch`: its run was refused at the
`test-design` exit, because a check did not do on the base what it declared.
That is before `build`, and an item's change exists only from `build`, where
the scripted seat makes it. Every item of an arm has the same base. So the
refusal says nothing about the item.

The tier counted it as a catch all the same, with the group's detector not
fired. It kept the refusal's reason and dropped the checks the refusal
names. Which check, and why, is in the run's base record, and the tier
removes every run's store when it ends. The result differed from the
committed one and the comparison failed, which is the control working.
Nothing was left to say what had happened.

In the last 200 runs of the CI workflow before this was drafted, from
2026-12-14 to 2026-12-22, the tier's test ran to its end in 161 jobs and
failed in this one.

What the unit delivers:

- **The rule.** A run of the tier that stops at a station before `build` is
  a harness failure. It is thrown and never counted, as a run refused before
  the line starts already is. Without the rule, such a run on a control is a
  false refusal in the rates, and a person who writes the result with
  `BENCHMARK_WRITE=1` on such a run commits it.
- **A message that says what happened.** The station and the refusal's
  reason. For `base-mismatch`, each check the refusal names, with what it
  declared, its exit code and its cause. Beside each, read from the base
  record the refusal points at: the reason an unstarted check did not
  start, or the end of what a started check printed.
- **The cause of #484's run.** The unit runs the base of each arm, under
  the rule, until the fault shows, and records what the message named.
  Three causes fit the code as it stood when this was drafted, and none was
  shown. An install that failed: each item's run installs from the registry
  for itself, about thirty installs a tier, and when one fails every
  declared check that is not a security check is recorded as unstarted. A
  check cut off at its own limit. A scanner that wrote no readable report.
- **The fix, where it is the bench's or the corpus's to make.** If the
  cause is the install, one candidate is a workspace store the bench's runs
  share, as a host's runs do, so that the base install is made once and
  taken by each later run (R62). It is not verified, and the unit weighs it
  against the code at start.
- **The committed result unchanged.** No byte of
  `docs/benchmark/v3-deterministic.json` changes: no item of the current
  corpus stops before `build` in it.

**Out of scope:** how the line itself treats a failed install or a check at
its limit (`packages/api`); running a refused run again inside the tier
until it gives the committed result, which would let a tier that fails now
and then read as one that never does; the model tier and the critic arm
(R70); binding a result to the run that produced it (R71); the corpus's
items and arms; making the benchmark job part of the required check.

**Depends on:** R7, which built the tier and its classification; R15, whose
base run and record the rule reads; and R25, whose arm the failed item ran
in.

**Why M2, and after the publish:** it is this repository's own job, on no
operator's path. The job is not one the required check waits for, and the
release workflow reads the required check alone, so neither a merge nor a
tag is held by it. The comparison already fails when a result differs.

**Checked first, before anything is built:** that with the rule in place
the tier still reproduces the committed result, so no item of the corpus
stops before `build` by design. If one does, the rule is wrong as written
here and the unit stops for the maintainer. And where the fault lies: if
the cause is in the line and not in the bench or the corpus, the unit
delivers the rule and the message, records the cause, and stops.

**Gate paths:** none. `packages/benchmark/vitest.config.deterministic.ts`
and `.github/workflows/ci.yml` are protected and this unit needs neither.
A need for any protected path stops the unit.

**Done when:** a test under `packages/benchmark/test/` gives the
classification a run refused at `test-design` as `base-mismatch`, and it
throws, naming each check the refusal names with its cause; the same test
holds a refusal at `intake`, at `spec` and at `plan` to the same, and a
run that stops at `build` or later to the verdict and the causes it has
today; each is seen failing on the old code first;
`pnpm --filter @olympus-ai/benchmark run deterministic` reproduces
`docs/benchmark/v3-deterministic.json` with no byte changed and without
`BENCHMARK_WRITE`; the unit's decision record names the cause of #484's
run with the message that showed it, or says how many runs of each arm's
base were made without one, on which host, against a number written before
the first; where the cause was the bench's or the corpus's to remove, an
assertion fails when the fix is taken out; every package change has a
changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass.

### R132 — An invariant's registry entries run from more than one file, so no share is held to the longest

Issue [#491](https://github.com/mikev10/olympus/issues/491). The registry's own entries run as one file for each
invariant and one for the capability claims, and the CI workflow gives each
file to one of four shares. On `v2` at 1d149e2 `test/registry/I5.test.ts`
runs 215 entries and took 10.1 minutes of the 10.6 that shard-2's tests
took. The other four files of that share run 33 entries in half a minute.
Shard-1 takes about three minutes. So moving files between shares wins
nothing, and the share is as long as I5. The shares were packed at about
two minutes each when R78 made them, so this one has grown fivefold.
D-A-CI-12 raised the shares' limit from 15 minutes to 25 after two were
cancelled at it. A cancelled share writes no report, its entries count as
not run, and the required check fails.

I5 cannot be split today. Which file runs an entry is a function of the
entry's id alone: its invariant's file. The evaluation refuses an entry a
report names from any other file, and R108 added that a share vouches only
for the files the workflow gives it.

What the unit delivers:

- **An invariant's entries may be run by more than one file.** Each entry
  is still run by exactly one, and which one is the registry's to say and
  never the report's. An entry reported from another file of its own
  invariant is refused as one reported from another invariant's file is.
- **How the registry says which file,** chosen by the unit after it
  verifies each candidate against the code. Two to start from, neither
  verified. A fixed number of parts for an invariant, with an entry's part
  computed from its id, which keeps the file a function of the id and moves
  an entry only when the number changes. Or a part named where each list of
  entries is gathered into the invariant, which lets the parts be packed by
  time and makes the part one more thing a unit writes.
- **I5 in two shares.** The workflow gives I5's files to different shares.
  The unit records each share's time from its own pull request's run. When
  the slowest is under ten minutes the shares' limit goes back to 15
  (D-A-CI-12's reversal), so a hung share fails ten minutes sooner; if it
  is not, the record says why.
- **Everything that reads the entry files still works:** the entries'
  configuration, which takes every `test/registry/*.test.ts`;
  `scripts/local-check.ts`, which runs the files and then the evaluation;
  the reading of the workflow that says which share was given which file,
  and its refusal of a file given to two; the entry that fails when a file
  under `test/registry/` is given to no share; and the job that runs I8's
  entries after the suites' reports.
- **No entry lost.** Every entry the registry held before the unit is run
  after it, once, by a count the unit records.

**What a slow runner did to a share, seen on 2026-12-24 (D-A-BL-40).** One
job of shard-3 took 950.9 s to run its tests, and 149.8 s when the same job
was run again on the same commit ([#515](https://github.com/mikev10/olympus/issues/515)). Every step of the first was
slower, from the checkout on, and its median entry took 7.1 times as long.
That job ended after 18.8 minutes. Under a limit of 15 it would have been
cancelled with no report. Under 25 it reported, with one entry stopped at
that entry's own limit of 60 seconds. In the 200 most recent runs of the CI
workflow before this was written, from 2026-12-18 to 2026-12-25, that entry
ran to an end in 179 jobs, and in the other 178 it took 8.0 to 16.7 s. The
unit weighs this when it decides whether the limit goes back to 15, and its
record says what it decided. Nothing else here changes: on such a runner a
share as long as shard-2 is today would pass 25 minutes too, and a job run
again clears either.

**Out of scope:** making any entry faster, and which entries are slow; a
fifth share, unless four cannot hold the split, which the record then says;
the paid suites and their jobs; the layout of the registry's lists that
R121 changes so two units do not conflict. R121 keeps the mapping from an
entry to its share, and this unit changes it, so whichever of the two
starts second reads what the first one built before it chooses.

**Depends on:** R78, which made the entries several files and the shares;
and R108, which bound a share's report to the files its job was given.

**Why M2, and after the publish:** it is this repository's own CI, on no
operator's path. With the limit at 25 minutes a share has more than twice
the time it takes today, and a share cancelled all the same passes when it
is run again. If I5's time passes 20 minutes first, this unit moves before
whatever is next.

**Checked first, before anything is built:** that under the chosen
mechanism an entry two files of its invariant both report is still refused
as run twice; that a file no share is given still fails the gate; and that
the process evaluating the registry still loads no application code (R81).
If no mechanism keeps all three, the unit stops for the maintainer.

**Gate paths:** `packages/conformance/` and `.github/workflows/ci.yml`. The
pull request carries the `gate-change` label. A need for any other
protected path stops the unit.

**Done when:** I5's entries run from two or more files, and the workflow
gives those files to different shares; an entry of one part that the share
given another part reports, named from either file, is refused as
`entry-outside-shard`, in `I8.registry-refuses-entry-outside-its-shard`,
which passes unloosened and fails when the new check is removed; an entry
two files report is refused as `id-ran-twice`; a part's file that no share
is given fails the same entry; no registry entry present before the unit
is absent after it, and none runs twice, by a count the unit records;
`node scripts/local-check.ts full` passes; each share's time in the pull
request's own run is in the record, and the limit is 15 minutes again or
the record says why it is not; the comment above the shares in `ci.yml`
says how the files are shared out, and `CONTRIBUTING.md`'s count of the
runners is true; every package change has a changeset; and `pnpm typecheck`, `pnpm lint`, `pnpm test`,
`pnpm conformance` and `pnpm test:tooling` pass.

### R133 — Skills a person's own assistant session drives the CLI with

Placed on 2026-12-24 by an amendment the maintainer asked for (D-A-BL-39).
A person using the published package keeps one terminal on the host and a
second for `olympus-ai`, beside the coding assistant they work in. The
commands stay as they are. This unit lets the person drive them from that
assistant's session.

**New unit:** R133.

Olympus 5 is used through two executables: `factory-host`, which a person
starts and which holds the model key and the git token, and `olympus-ai`,
which sends each command to it. A person who works in Claude Code or Codex
switches to a terminal for every command and reads the answer there.

The Agent Skills format is one directory with a `SKILL.md`. Claude Code
reads skills from `.claude/skills`, and the format names `.agents/skills`
for other tools. So one set of files can serve more than one assistant.

These skills run in the person's own session, outside any run. They are
never a seat's instructions: a run still loads no skill and no instruction
file from the repository (R20, R23), and a change to such a file in the
repository still waits for a person (R128).

What the unit delivers:

- **`olympus-ai skills install`.** It writes the skills the package ships
  to the person's home directory, in the place each supported assistant
  reads, and to no repository. It refuses to overwrite a skill it did not
  write, names what it wrote, and a second run with the same version
  changes nothing. The skills are files in the published package, so they
  carry its version.
- **`init --skills`.** Setup takes the flag and installs the skills in
  the same command, so a person's first command does both. Without the
  flag `init` installs none, and names `olympus-ai skills install` among
  the next commands it prints. Nothing is installed by an npm install
  script.
- **Skills older than the package are named.** After an upgrade the skills
  in the home directory are the old version's. A command that finds them
  so says it on stderr, with the command that refreshes them, and goes on.
- **One command a person types.** `olympus-ai init` and `olympus-ai host`
  start the `factory-host` program with the arguments given, and return
  its exit code. They are a way to start it and hold none of it: the CLI
  still imports types from the API and no code, and starts the host as a
  process of its own. `factory-host` stays, for a container, a service
  or a script, and the guides name both, `olympus-ai` first.
- **Four skills, each a use of the commands that exist:**
  1. *Set up.* Runs `olympus-ai init` and `readiness --manifest`, and
     reads back the ceiling and what holds the repository under it.
  2. *Start a run.* Takes the person's intent, runs `create`, and shows
     the worst-case cost `create` prints. It sends `--approve-cost` only
     after the person has answered yes to that figure.
  3. *What waits on me.* Shows each run stopped at a gate the policy holds
     for a person, and with `draft` exactly what the gate asks them to
     approve. It sends `approve` or `reject` only after the person has
     answered, for that run, that gate and that draft hash.
  4. *Why it stopped.* Reads `status`, `report` and `events` for a run
     that was refused, parked or failed, and says what the runtime
     recorded, quoting it.
- **A skill never approves by its own judgment, and never reports a
  verdict of its own.** Every statement about a run's state is the CLI's
  output or a quotation of it. This is the spine's rule that the runtime
  derives status and a model never reports it, applied to the person's
  own assistant: the assistant is a reader of the record, not a source.
- **The host is the person's to start.** Each skill first checks that the
  host answers. Where it does not, the skill prints the command that
  starts it and stops. No skill starts the host, reads `host.env`'s
  secrets into the session, or asks for a key.
- **Subagents read, and nothing more.** A skill may hand a long read to a
  subagent: following `events`, or reading a failed run's report. Only the
  main session sends `create`, `approve`, `reject` or `cancel`.
- **What the CLI must print for a skill to read it.** Today only
  `readiness` has `--json`, and no command lists runs. The unit adds what
  the four skills need and no more: a way to list the runs waiting at a
  person's gate, and output the skills can read without parsing prose.
  Each addition goes in the command table, so it is documented where it
  is accepted.
- **Tested in Claude Code and in Codex.** For each of the two, an
  assertion drives the real CLI in the pinned image with the skills
  installed, and shows that the assistant lists them and that a skill
  reaches the command it names. Other assistants that read the shared
  location get the same files, and the guide says they are not tested.
- **The guide.** `docs/guide/getting-started.md` and `docs/guide/runs.md`
  say how to install the skills and what each does, beside the commands,
  which stay the first thing documented.

**Out of scope:** any skill, agent or instruction a run's own seats load;
a skill that approves by rule or without the person's answer; starting the
host, or installing it as a service; removing `factory-host`, or moving
any of the host into the CLI; installing anything from an npm install
script; installing skills when `init` was not given the flag; a plugin or
marketplace listing;
skills written into a repository; assistants beyond Claude Code and Codex;
a skill for every command; and task templates or role packs, which are
R16's and R127's.

**Depends on:** R35, whose command table the new output is added to;
R46a, which made the one package the skills ship in; R23 and R128, which
keep a repository's skills out of a run and hold a change to them for a
person; and R26, whose pinned Codex image the second assertion uses.

**Why M2, and next:** it changes nothing a run does. It is the distance
between a published package and one a person uses from where they work,
and the maintainer asked for it to be built next, on 2026-12-24.

**Checked first, before anything is built:** where Codex reads a person's
own skills from, by running the pinned CLI, since `.agents/skills` in the
home directory is the format's word and not yet this repository's
observation; whether an approval sent from an assistant's session can be
told apart in the record from one a person typed, and if it cannot,
whether the record should say which, as a question for the maintainer
before the third skill is written; that listing runs needs no route
the API does not already authorise for the token `host.env` holds; how
`olympus-ai` finds the `factory-host` program of its own install on each
supported system, native Windows included, without a shell; and every
place that spells `factory-host`, 51 files on `v2` at f53e3da0 by a
search, so each is kept, or changed with its test.

**Done when:** `olympus-ai skills install` writes the four skills to a
scratch home directory, refuses a skill it did not write, and changes
nothing on a second run; `init --skills` writes them and `init` without
the flag writes none and prints the command; with skills of another
version installed a command names them on stderr and still runs;
`olympus-ai init` writes what `factory-host init` writes, byte for byte,
and `olympus-ai host` serves the API, both from the packed install on
Linux and on native Windows; an entry fails when the CLI imports code
from the API; the published package's file list holds the skills,
checked by the packed-install entry; with the host down each skill prints
the start command and sends nothing; the second skill sends no
`--approve-cost`, and the third no `approve`, in a session where the
person has not answered, each shown by an assertion that fails when the
question is removed from the skill; the two assistants' assertions pass
under the paid label and each fails when the skills are not installed; a
subagent the skills start holds no tool that sends a command, by the
skill's own text and an assertion that reads it; the guides name the
command and the four skills; every package change has a changeset; and
`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm conformance` and
`pnpm test:tooling` pass.

### R134 — What a browser observation's `visible` promises

**Spec:** `docs/plan/R134-browser-visible.md`, split from R76's spec by
the maintainer on 2026-12-24 (A-R76-04, `docs/decisions/R76.md`), so R76
is one change and not two.

Before this unit, `visible` meant "rendered, with an area", and was true for an element
that was clipped away, covered by another, or off screen, so a page can
have served the expected text where nobody could see it
([#252](https://github.com/mikev10/olympus/issues/252), D-R3-16).

- **Contract amendment first** (A-R134-01): `BrowseObservation`'s observed
  arm redefines `visible` and gains `hidden`. Each is true only where the
  browser itself reports it. An element that is neither fails an
  expectation either way, and the mismatch names the test not passed.
- The browser adapter's comparison holds an expectation of
  `visible: true`, and the one `text` and `value` imply, on `visible`,
  and an expectation of `visible: false` on `hidden`.
- Fixtures hold each row of the spec's table to that meaning, in the
  pinned browser image.

**Out of scope:** running a scenario on the line (R76); screenshots; a
change to steps.

**Depends on:** R3. **Blocks:** R76.

**Done when:** the spec's done-when holds, and #252 is closed by the
unit's pull request.

**Why M3:** R76, which it blocks, is M3.

### The backlog after a week of CI on `v2`: an entry that passed its limit on a slow runner

Placed on 2026-12-25 by an amendment the nightly agent drafted (D-A-BL-40).
One open issue named no unit. [#515](https://github.com/mikev10/olympus/issues/515) was filed on 2026-12-25, after
`I2.resume-derives-state-from-the-vault` stopped at its 60-second limit
once, on the pull request that held `5.1.0`'s version (#510), and passed
when the job was run again. It was filed with its cause unknown and not
only rerun, because a hang in starting or resuming a run is one an operator
would meet as a run that never comes back.

**Answered by its evidence, and needs no unit:** [#515](https://github.com/mikev10/olympus/issues/515). The entry did
not stall. The logs of the job's two attempts, on one commit and one runner
image, show that the first ran on a machine about seven times slower from
its first step. Its checkout took 6.8 s against 2.1 s, the step that pulls
the pinned images 105 s against 18 s, and its 73 entries 950.9 s against
149.8 s. The 17 entries that ran before this one and take 200 ms or more
took 106.0 s against 16.2 s, so the machine was slow before the entry
started. The entry took 10.8 s in the second attempt, and 8.0 to 16.7 s in
each of the 178 jobs in which it passed, of the 200 most recent CI runs.
Seven times 10.8 s is past its limit with nothing hung. The job's other 72
entries passed, 42 of the 49 that take 200 ms or more at five times their
time in the second attempt or over. No row is added to the tables. The
evidence is on the issue, and closing it is the maintainer's ("Issues:
what stays open", rule 7).

**Recorded with a unit:** what that runner did to a share's time is in
R132's section, since R132 decides whether the shares' limit goes back to
15 minutes. R132 does not own #515 and nothing is added to what it
delivers.

**Not placed, with the reason in the decision record:** the message #515
asks for, which would have the entry name the commit it had stopped after
and the call it was waiting on, and a longer limit for that one entry.

### The backlog after ten days of CI on `v2`: a sandbox refused over another network's addresses

Placed on 2026-12-27 by an amendment the nightly agent drafted (D-A-BL-41).
One open issue named no unit. [#529](https://github.com/mikev10/olympus/issues/529) was filed on 2026-12-27, after a
registry share failed on a push to `v2` that changed two documents: the
daemon refused a new network because its addresses overlapped another
network's, so the egress allowlist could not be stood up and the sandbox
was refused.

**New unit:** R135 ([#529](https://github.com/mikev10/olympus/issues/529)).

**Corrected from the issue:** it says this failed `v2`'s CI once. The logs
of the jobs that failed in the 300 most recent CI runs hold the same
refusal three times, in two entries, and R135's section names each.

### R135 — A network the daemon refuses over its addresses is asked for again, and a sandbox is refused only after a bound

Issue [#529](https://github.com/mikev10/olympus/issues/529). The sandbox package asks the daemon for a network in
three places and names no addresses, so the daemon picks them: the
internal network of a proxy or a relay (`createSandboxNetwork`), a proxy's
outbound network, and a relay's outbound network. Each asks once. A daemon
that answers `networks have overlapping IPv4` has refused the network, the
proxy or the relay is not started, and provisioning refuses the sandbox,
as it should for an allowlist it cannot enforce (I5). What that refusal
becomes depends on who asked: an install that did not run, a check that
never started, a nightly audit recorded as failed, a readiness probe that
stopped.

The refusal was seen three times in the 300 most recent runs of the CI
workflow, from 2026-12-17 to 2026-12-27, every attempt read. In them 1,038
jobs of the registry's shares ran to an end and 13 failed, three of the 13
on this refusal, each on a Docker engine at 29.4.2:

- 2026-12-24, a push to `v2` at f9a9c60a, in
  `I5.nightly-audit-after-an-error-asks-only-its-expected-requests`. The
  run was not run again, so that commit's check is still red.
- 2026-12-25, pull request #506, in the same entry.
- 2026-12-26, a push to `v2` at e076fb3d, in
  `I5.nightly-audit-asks-only-its-advisory-requests-by-path`. This is the
  one #529 reports.

Both entries run several audits side by side, each with a sandbox, a proxy
and two networks of its own, made and removed while the others' are. In
the third job the three other auditors' audits, which ran beside the one
refused, were not refused. No job outside the two entries failed this way.

**The cause is not known.** It was not reproduced when this was drafted:
about 2,500 networks made and removed side by side, with and without
containers on them, on engines at 29.4.2 and at 29.10.2, and the third
job's entry run thirteen times on 29.4.2, gave no refusal. A daemon that
hands a new network a range still held by one it is removing fits what was
seen, and so does an allocator that gives one range twice. An engine fault
of the second kind was fixed in the engine's 27.0 releases, and these jobs
ran 29.4.2. Neither is shown.

What the unit delivers:

- **The cause, sought first.** The unit tries to make the refusal on
  purpose, on the engine version CI runs, and records what did it, or how
  many attempts of which kind did not, against a number written before
  the first.
- **A bounded second asking.** Each of the three places asks again when
  the daemon refuses with this one error, after a short pause, a small
  fixed number of times. Nothing else is asked again: any other answer
  from the daemon is the refusal it is today, at once.
- **The same refusal after the bound.** A daemon that refuses every time
  refuses the sandbox as it does now, through the same layer, and the
  message says how many times the network was asked for and gives the
  daemon's last answer.
- **Nothing left behind.** A network counts as made only when the daemon
  made it. What a refused asking left, if it left anything, is removed
  before the next, and the read-back that refuses a network with the host
  on it runs on the network that was made, as today.
- **One function for the three.** The two outbound networks are made
  through the same function the internal ones are, so the rule has one
  place and one test.

**Out of scope:** asking again for any other error, or for any other step
of provisioning; running an entry or a test again when it fails, which
would hide from CI the refusal an operator still meets; lowering how many
audits the two entries run at once, or any other change under
`packages/conformance/`; addresses the runtime names itself; one network
made at a time across providers; the sweep and what it removes (R79); the
engine version a host or a runner has.

**Depends on:** P10, whose proxy makes two of the networks; P12, whose
relay makes the others; and R21, which gave the internal networks their
one function and its read-back (D-R21-09).

**Why M2, and after the publish:** provisioning fails closed. No sandbox
runs without its allowlist, and nothing is reported done that was not. A
run refused this way is started again and gets its network. It is in the
published package, so each publish's release notes name #529 until this
merges.

**Checked first, before anything is built:** whether a second asking is
answered differently. If the refusal can be made on purpose and asking
again is refused every time, the rule above does not fix it, and the unit
stops for the maintainer with what it found: the other remedies (addresses
the runtime names, or one network made at a time) change more than this
entry declares. And whether a refused asking leaves a network behind, by
listing the daemon's networks after one.

**Gate paths:** none. `packages/sandbox/src/local/docker.ts`, `proxy.ts`
and `relay.ts` are not protected, and the tests are the sandbox package's
own. A need for a protected path stops the unit. The merge needs a
`run-driver` run all the same: a change under `packages/sandbox` moves the
report key of each paid suite.

**Done when:** a test under `packages/sandbox/test/`, with a stand-in for
the daemon's answers as `relay.test.ts` already gives
`createSandboxNetwork`, shows each of these, and each is seen failing on
the old code first: a network refused once with the overlap error and
made on the second asking is made, and is listed as made once; one refused
every time is refused after the bound, with the number of askings and the
daemon's last answer in the message; any other error is refused on the
first asking, with one asking made; the read-back still refuses a network
with a gateway, with IPv6, or without the isolated mode; and both outbound
networks follow the same rule. `packages/sandbox/test/relay.test.ts`'s
existing cases pass unedited. The unit's decision record names the cause
with what showed it, or says how many attempts were made without one, on
which engine, against a number written before the first.
`@olympus-ai/sandbox` has a changeset; `pnpm typecheck`, `pnpm lint`,
`pnpm test` and `pnpm conformance` pass; and #529 is closed by the unit's
pull request.

### The backlog after R121 and R134: five issues whose owner was wrong or missing

Placed on 2026-12-27 by an amendment the maintainer asked a session to draft
(D-A-BL-42), after a reading of every open issue against the plan. Five
issues were named in this file and still had no unit that would finish them.

**New units:** R136 ([#216](https://github.com/mikev10/olympus/issues/216), [#413](https://github.com/mikev10/olympus/issues/413)) and R137 ([#218](https://github.com/mikev10/olympus/issues/218)).

**Watch items,** each with what starts it:

- **An event stream in place of a webhook**, from [#51](https://github.com/mikev10/olympus/issues/51). A
  host opens a connection to GitHub and reads events from it, so it needs no
  address GitHub can reach. That fits a host on a person's own machine, which
  today needs a tunnel. The issue records it as a preview, read on
  2026-11-24. It gets a unit when GitHub says it is generally available, or
  when an operator cannot give the host an address. What D-A-DD-02 says of a
  webhook holds for it: the payload is untrusted, a subscription is granted
  in policy, and the credential never enters a sandbox. #51 closes with this
  amendment.
- **Microsoft Teams as a chat source**, from [#110](https://github.com/mikev10/olympus/issues/110). R33 is
  written for Slack. It gets a unit when an operator asks for it, after R33
  has merged. R33's spec says what carries over: the kind, the schema, the
  grant's shape and the order of the checks stand, and the verifier, the
  extractor and the address a post goes to are written again.

### R136 — A verdict the code under test cannot write

Issues [#216](https://github.com/mikev10/olympus/issues/216) and [#413](https://github.com/mikev10/olympus/issues/413). A check's verdict is written by
the process that runs the change's code. In vitest and jest that is the
worker, and in pytest the one process. Code of the change that is imported by
a locked test can print a property check's report, write the runner's report,
or end the process with the exit code it likes. It takes deliberate forgery,
and the lock on the test files does not stop it.

R50 holds the test framework to the base and requires the runner's report. It
does not move the verdict out of that process, and its runs found no way to
inside the frameworks. The direction it left open is an acceptance test that
reaches the product only across a boundary the runtime owns, which is what
R76 wires for a behavioral scenario.

What the unit delivers:

- **An acceptance check whose verdict is written outside the process the
  change's code runs in.** A product that forges a report, prints a property
  check's lines or ends its own process early does not pass a check it
  fails.
- **Property reports by the same route,** or the reason they cannot take it,
  recorded.
- **The coverage report,** which the suite can write today
  (`I3.coverage-report-is-not-writable-by-the-suite`), and **the readiness
  scan's test probes,** which carry the same limit (the third point of #160).
  Each is closed or stated as a limit with its reason.
- **The two limits R50 passes on:** a verdict written where the change runs,
  and a file an installed package loads by its own convention.
- **An answer for this repository's own CI (#413).** R108 binds a registry
  report to its job and step and not to the tests that step ran. The unit
  either applies its route to the registry's jobs, or records that it cannot
  and why. #413 closes on either.
- **`suite-verdict` made available** on an adapter set only where an assertion
  shows a forged verdict failing on that set. It stays unavailable on every
  other, and L3 stays refused there.

**Out of scope:** what R50 builds; mutation testing; a unit check of code
that has no boundary to reach it across, which stays a stated limit unless
the spec finds a route; what the registry asserts, and its shard layout.

**Depends on:** R50, whose control and limits it takes over, and R76, whose
scenario is the one boundary that has been specified.

**It does not start before an amendment gives it a spec,** written once R50
and R76 have merged and read against what they built. The spec names its gate
paths and its contract amendments.

**Why M3:** R50 and R76 are M3 units, and what it closes is what L3 waits on.
Below L3
it is a limit: the guide states it for Go, and R50 has the README state it
for every stack.

**Done when:** for each supported framework, a change that forges its verdict
fails the check on the real path, and the test that shows it fails when the
route is removed; every limit above is closed, or stated with its reason
where an operator reads what a check is judged by; `pnpm typecheck`,
`pnpm lint`, `pnpm test` and `pnpm conformance` pass; and #216 and #413 are
closed by the unit's pull request.

### R137 — A nightly review seat's record names the image it ran in

Issue [#218](https://github.com/mikev10/olympus/issues/218). Each driver call on the line records the content ID
of the image it ran in (R53). The nightly review seat calls its driver itself
and keeps its reading in the night's record, which has no such field. So the
record says what the call cost and not which bytes made it.

The fix was placed as an amendment that would land before the next unit to
change `packages/api/src/nightly-review.ts`. R5a, R41, R32 and R73 each
changed that file, and it did not land. It is a unit so that something in the
order carries it.

What the unit delivers:

- **The field.** `NightlyReview` in `packages/vault/src/types.ts` gains
  `harnessImage: HarnessImage | null`, null where no call was made, as `usage`
  and `egress` are. This is the unit's contract amendment.
- **Filled by the runtime,** from the image the seat's sandbox was started
  from, for every call that was made: one that failed, and one whose sandbox
  could not be read at teardown, included. A sandbox that runs no image is
  `no-sandbox`. Nothing a driver says is read.
- **Held as R53's field is.** The Vault refuses to write a nightly record
  whose image is `not-recorded` or is not a content ID.
- **Older records still read.** A review stored without the field reads as
  `not-recorded`. Its bytes and its hash are not touched.

**Out of scope:** any other field of a nightly record; recording the call as a
`UsageRecord`; the seat's grade; the learner's use of nightly records.

**Depends on:** R13b, which built the seat, and R53, which built the field.

**Why M2, and after the publish:** no run is judged by it. The record is
missing one fact.

**Gate paths:** `packages/vault/src/types.ts` and `packages/conformance/`. The
pull request carries `gate-change`. `packages/api` depends on the Vault, so
the composed line's paid report is stale and the merge needs a `run-driver`
run.

**Done when:** a registry entry shows a nightly seat's record naming the
image its sandbox was started from, for a call that returned and one that
failed, and fails when the field is not filled; a test shows a stored review
without the field reading as `not-recorded`, and a write of `not-recorded` or
of a tag refused; R53's and R13b's entries pass unloosened; every package
change has a changeset; `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm conformance` pass; and #218 is closed by the unit's pull request.

### R139 — A run carries on only from what the runtime wrote

No issue: a finding joins a unit ("Issues: what stays open", rule 4). It
comes from R49's external review, codex-4.

R49 has an evidence bundle name the attempt that wrote it, and a resume
adopts a bundle only for the attempt run state is on. That stops an honest
replay from taking an older attempt's bundle. It does not say who wrote the
bundle: both numbers are in the store. R49's anchor is outside the store, and
it holds one hash a night, so it finds a rewrite the next night at the
earliest and never while a run is going on.

The review named the bundle. The code shows the same of what the bundle is
compared with. Run with the Vault as `v2` has it at c924e752, in a store made
for it:

| What was changed in the store's files | What the Vault answered |
|---|---|
| The latest run state, in place: a task from `failed` to `passed`, and a grant added that nobody gave | Read back as the run's state |
| A stored bundle's bytes, under the name of the old hash | The new bytes, under the old reference |
| A new bundle, named by its own hash | Listed with the run's evidence |

So a party who can write the store's files can carry a run past a check or an
approval without forging a bundle at all, and a unit that authenticated the
bundle alone would leave that open.

**Who this is about.** A process on the host that can write the store's
directory. It is not an agent: the store is mounted into no sandbox, at any
level (I1), and this unit changes nothing there.

What the unit delivers:

- **Run state, a bundle, and every record a transition or a merge is decided
  from, are checked against something the store's writer cannot also write,**
  before the run acts on them. The spec lists the records by reading what each
  decision reads.
- **A record that fails the check stops the run,** with the record named, and
  is recorded as a refusal. It is never skipped, and the run never falls back
  to an older record (I5).
- **A record read by its hash holds the bytes of that hash.** `read` checks
  this today for `admission` and `base-run` alone. This half needs nothing
  outside the store. It finds damage and a careless edit, and it does not find
  a forger, who names a new file by its true hash.
- **A host that names nothing outside the store runs as it does today, and its
  records say so,** as a host with no anchor does under R49.
- **The guide says what is and is not covered,** beside the history anchor.

**What the spec settles, and does not take as given:**

- **What stands outside the store.** R49's anchor written at each commit, a
  signature by a key, and a log on another machine are the three to weigh. A
  file or a key the runtime's own user holds is one that anything running as
  that user holds too (R49, "Out of scope"), so the spec says for each what
  separates the runtime from the party it guards against. If nothing on one
  host does, the unit says so and names the arrangement that does.
- **A stop between the record and its entry outside.** An honest crash there
  must resume, and must not read the same as a forgery, or the operator learns
  to wave refusals through.
- **What it costs a run,** since it is asked at each commit and not nightly.
- **Whether L3 waits on it.** R49 left the same question open for the rates.

**Out of scope:** R49's nightly check and its anchor's format, unless the spec
reuses it by an amendment; a party who controls the runtime's own process;
repairing a store; a verdict forged inside the sandbox, which is R136's; that
an audit's report is trusted as its pinned image printed it.

**Depends on:** R41, whose order says which bundle a resume may take, and R49.

**It does not start before an amendment gives it a spec,** read against the
code at that time. The spec names its gate paths and its contract amendments.

**Why M3:** it guards against the host and not against the builder, as R49
does.

**Done when:** each of the three changes in the table above, made between two
steps of a run, stops that run with the record named, and the test that shows
it fails when the check is removed; a run stopped at each point between a
record and its entry outside resumes; a host with nothing named runs, and its
records say so; the limits left are in the guide; and `pnpm typecheck`,
`pnpm lint`, `pnpm test` and `pnpm conformance` pass.

### The backlog after R118's reviews: a hold that does not know which session took it

Placed on 2026-12-28 by an amendment the nightly agent drafted (D-A-BL-43).
One open issue named no unit. [#540](https://github.com/mikev10/olympus/issues/540) was filed on 2026-12-28 by R118's
review triage (#525), not merged when this was written: both families read
`scripts/paid-run.ts`, which D-TOOLING-47 (#537) had put in the range they
were given. It is about the tooling a session runs and not about the
runtime. It needs no unit, so no row is added to the tables.

**Already placed outside these tables:** [#540](https://github.com/mikev10/olympus/issues/540) (a hold names a pull request
and no session, so a rerun for the pull request that has the hold sums the
week and writes its line with nothing held between the two, a rerun
continues under a hold taken for a merge, and any session that gives the
pull request's number releases the hold) is maintainer tooling in
`scripts/paid-run.ts`, as #424 was. The fix the issue proposes has
`release` and a rerun give a token the hold printed, which changes the
commands `/merge-unit` and `/open-prs` spell and what D-TOOLING-47 chose.
The skills are files under `.claude/`, which are the maintainer's. It goes
through a tooling change with its own `D-TOOLING` decision, as #424 did
(D-TOOLING-47), and no unit owns it.

**Run before placing it,** with the script as `v2` has it, in scratch
repositories: a rerun under a hold taken for a merge exits 0 and writes a
ledger line; a second process given only the number releases a hold the
first took; and with 19 runs counted, six reruns for the holding pull
request started at one instant left 21 or 22 counted lines in 2 rounds of
20, past the cap of 20. The decision record holds the commands and what was
read and not run.

**After the publish:** #540 carries `bug`, and "The order to daily use" now
places it after the publish with the bugs named in each publish's release
notes. Nothing of it is in the published package.

**Not placed, with the reason in the decision record:** the half of the fix
that needs no skill to change, as an issue of its own a small fix could
close.

### The backlog after R74's reviews: a carried spec over a base that derives nothing, and three more points in the hold

Placed on 2026-12-30 by an amendment the nightly agent drafted (D-A-BL-44).
Two open issues named no unit. Both were filed on 2026-12-29 by R74's review
triage (#549), not merged when this was written.

**New unit:** R138 ([#551](https://github.com/mikev10/olympus/issues/551)).

**Already placed outside these tables:** [#550](https://github.com/mikev10/olympus/issues/550) is maintainer tooling in
`scripts/paid-run.ts` and `.claude/skills/merge-unit/SKILL.md`, as #424 and
#540 were. The reviews of R74, R135 and R131 each read the D-TOOLING-48
change, which rode in their range, and the issue and its two comments hold
six points: `release --approved` writes the person's words nowhere, where
`reserve --approved` writes them to the ledger; `release` with neither
`--token` nor `--approved` exits 0 where nothing is held, before it looks
at the flags; `reserve --kind rerun` with no token takes a new hold where
none is held, and `--kind label` ignores a token; a lock that cannot be
written for a permission error is reported as a lock that is held; a ledger
that is missing reads as an empty week; and `merge-unit` removes the
`run-driver` label before it looks at the hold. It goes through a tooling
change with its own `D-TOOLING` decision, as #540 did (D-TOOLING-48), and
no unit owns it.

**Run before placing it,** with the script as `v2` has it, in a scratch
repository: `release --pr 6` with nothing held exits 0; `reserve --kind
rerun` with no token and nothing held exits 0, prints a token and writes a
`rerun` line; `release --approved` leaves the ledger as it was; `reserve
--kind label --token` with a token no hold gave exits 0; and `status` after
the ledger is removed prints no runs in the week. The decision record holds
the lines and what was read and not run.

**After the publish:** #550 carries `bug`, and "The order to daily use" now
places it after the publish with the bugs named in each publish's release
notes. Nothing of it is in the published package.

**Not placed, with the reason in the decision record:** the three points
that are the script and its test alone and leave no choice open, as an
issue of its own a small fix could close.

### R138 — A carried spec is refused where its new base derives no fact the earlier base derived

Issue [#551](https://github.com/mikev10/olympus/issues/551). R74 admits a spec a person approved in an earlier run
of the same Vault. Its ninth check holds the carried run requirements to
the new base: the facts the runtime derives from that base, written over
the part as drafting writes them, must leave its bytes as they are
(`R74-approved-spec.md`, "What admission checks"). A fact the new base does
not derive is not written, so the check does not see it. Over a base whose
test framework the runtime does not support, or that has none, nothing is
written, and the part's framework and test command are admitted as the
earlier base had them. Over a base that keeps its framework and has lost
every suite, the earlier test directory is admitted, and that is the field
the test drafter writes its files under.

Both families raised it in R74's reviews (codex-2, gemini-8). The code does
what R74's spec says, so this changes that rule and is not a fix to R74.

What limits it today: a suite check over a base with no supported runner is
refused at admission whatever the part holds, so the earlier command is
never run as a suite. A run whose manifest holds only behavioral or command
checks is admitted with a framework and a command that no longer describe
the repository.

**The route, proposed** (D-A-BL-44; merging the amendment confirms it, and
the unit's contract amendment states the field): the runtime records what
it derived when the spec was drafted, and the check reads that record. The
part's bytes cannot say which fields the runtime wrote, since a drafter
over a base with no framework owes all three itself, and no record holds it
today.

What the unit delivers:

- **The record.** A spec draft's record names the three facts the runtime
  derived from the base and wrote over the run-requirements part, each the
  derived value or null. `DraftRecord` in `packages/vault/src/types.ts`
  gains the field. This is the unit's contract amendment. The runtime
  writes it where it writes the facts over the part, and nothing a drafter
  says is read (I2).
- **The check.** For each of the three facts, a carried spec is refused
  where the earlier base derived it and the new base derives none, as
  `stack-moved`, naming the field and what the earlier base derived. Where
  both derive it, R74's rule holds as it is. Where neither does, nothing
  moved and the field is admitted.
- **A record without the field,** written before this unit. Where the new
  base derives all three facts, R74's check already reads every field, and
  the carry is admitted as today. Where it derives fewer, the carry is
  refused, and the refusal says the earlier run's record does not hold what
  its base derived (I5).
- **The guide** that states R74's refusals states these two.

**Out of scope:** writing a new base's facts over a carried part, which
R74's second decision rejected; anything carried besides the spec; the run
requirements of a spec a person supplies; what a drafter is told on a stack
the runtime does not support; the parts R91 and R75 add to a spec.

**Depends on:** R74, whose check it changes.

**Gate paths:** `packages/vault/src/types.ts` and `packages/conformance/`.
The pull request carries `gate-change`. `packages/api` depends on the Vault,
so the composed line's paid report is stale and the merge needs a
`run-driver` run.

**Why M3:** R74 is an M3 unit, and nothing reaches the check before R74
merges.

**Done when:** a registry entry carries a spec approved over a base with a
supported framework to a base with none, under a manifest of behavioral
checks, and the run is refused as `stack-moved` naming `framework` and
`testCommand`, and leaves nothing; the same entry carries it to a base that
keeps the framework and has no suite, and the refusal names
`testDirectory`; a spec drafted over a base that derived nothing is carried
over a base that derives nothing and is admitted; each refusal is gone when
the new comparison is deleted; a stored draft record without the field is
carried over a base that derives all three facts and admitted, and over one
that derives fewer and refused with its own reason; R74's entry
`I5.carried-spec-refused-over-a-moved-stack` passes unloosened; every
package change has a changeset; `pnpm typecheck`, `pnpm lint`, `pnpm test`
and `pnpm conformance` pass; and #551 is closed by the unit's pull request.
