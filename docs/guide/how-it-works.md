# How Olympus works

<p align="center"><img src="../brand/how-it-works.svg" alt="One task moving through Olympus. Olympus locks the tests and hands the task to an agent, which writes the code and claims it is done. Olympus runs the checks itself in a fresh sandbox, and a reviewer from a different model family reviews the change. The gate reads the locked tests, the claim, the check results, and the review verdict from the Vault, and either merges the work or sends it back." width="100%"></p>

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
| 10 | `learn` | What the next run should do differently. No run enters it: a scheduled job, `learn-proposals`, reads every run and proposes grants to remove and denials to review, and a person applies one by editing the policy (see [What the learning loop proposes](runs.md#what-the-learning-loop-proposes)). |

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
to executable assertions in the [invariant registry](../../packages/conformance/src/registry),
and CI fails if any invariant has none.

| | Invariant | Registry |
|---|---|---|
| I1 | No agent writes to the Vault. Any level, any repo, any role. Enforced at the mount layer. | [i1.ts](../../packages/conformance/src/registry/i1.ts) |
| I2 | The runtime derives status; the model never reports it. `TaskResult` has no status field. | [i2.ts](../../packages/conformance/src/registry/i2.ts) |
| I3 | An agent may not be judged by an artifact it can write. Specs and acceptance tests are hashed before `build`. | [i3.ts](../../packages/conformance/src/registry/i3.ts) |
| I4 | Default deny. A capability not granted in policy is unavailable. | [i4.ts](../../packages/conformance/src/registry/i4.ts) |
| I5 | Fail closed. A missing check, missing capability, unsupported stack, or shrunken suite is a refusal, never a warning. | [i5.ts](../../packages/conformance/src/registry/i5.ts) |
| I6 | Reviewers never share the author's model family. The family is explicit, never inferred. | [i6.ts](../../packages/conformance/src/registry/i6.ts) |
| I7 | Event payloads are data, never instructions. Untrusted text never enters a prompt. | [i7.ts](../../packages/conformance/src/registry/i7.ts) |
| I8 | Every capability claim maps to an executable assertion that fails when the capability is deleted. | [i8.ts](../../packages/conformance/src/registry/i8.ts) |
| I9 | The runtime is a service; the CLI is a client. Nothing in `core` assumes a terminal. | [i9.ts](../../packages/conformance/src/registry/i9.ts) |
| I10 | Greek names never appear in code. Documentation and CLI output only. | [i10.ts](../../packages/conformance/src/registry/i10.ts) |

Run `pnpm conformance` to print the registry: which invariants are asserted,
partial, or pending, which unit owes each pending assertion, and how every
pending count compares with the committed baseline that CI ratchets it
against.
