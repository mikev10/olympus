BASE: reviewed/R60
HEAD: f8c64a2
===== scripts/test/local-check.test.ts =====
0624bbc0fb9a92f4f8f4558e04047547

I have prior context about this project's structure from earlier conversations, but per instructions, I have set it aside and performed no external lookups. 

### 1. Places where the mechanism can succeed while the property it protects is violated

**packages/conformance/vitest.config.entries.ts:16** — factually wrong — high
The mechanism allows untrusted application code to run with full control in the `registry` job right before evaluation, granting a complete bypass. 
Because `vitest.config.entries.ts` configures `globalSetup: ['../sandbox/test/sweep-setup.ts']`, the `registry` CI job executes this script when running `I8.test.ts`. An adversary controlling the pull request to application packages can modify `sandbox/test/sweep-setup.ts` to register a `process.on('exit')` hook or write immediately to disk, overwriting the downloaded suite/shard `.json` reports with forged passing results and correct tree hashes—or they can simply overwrite `packages/conformance/test/registry.test.ts` to be a dummy passing test. CI will go green without any actual tests running against the new code.
*Resolution:* The conformance package's own evaluation process must not execute files from the untrusted `sandbox` package or any other application directory. Remove the `sweep-setup.ts` dependency from `vitest.config.entries.ts` or sandbox its execution.

**.github/workflows/ci.yml:195, 290, 423** — factually wrong — medium
Command injection vulnerability in the artifact download queries. The variables defining the tree hash are directly interpolated into a double-quoted bash string: `id="$(gh api "repos/.../artifacts?name=driver-report-${HASH}&per_page=100" ...)"`. Because the adversary controls the application script `scripts/driver-report-key.ts` which generates `HASH`, they can output a value containing double quotes (e.g., `foo" --method POST ... -f malicious="`) to break out of the string and execute arbitrary flags/requests via `gh api`. While `GH_TOKEN` is constrained to read-only actions, it breaks the isolation of the workflow.
*Resolution:* Pass the hash output safely into the script environment and validate that the output of `driver-report-key.ts` strictly matches a hex string format before injecting it into shell commands.

### 5. Ways the configuration can be satisfied without doing what it appears to do

**packages/conformance/src/kit/run-report.ts:129** — a tradeoff I would have made differently — medium
`workspaceTreeHash` excludes repository root files. It iterates exclusively over `workspacePackages(root)`, meaning root-level configurations (like `.github/workflows/ci.yml`, `pnpm-workspace.yaml`, or root `package.json`) and arbitrary scripts in `scripts/` are not hashed. If a local entry asserts properties about these files, modifying them will not invalidate the shard report; an old (or forged) shard report will still carry the matching hash and falsely prove the assertion.
*Resolution:* Ensure that `workspaceTreeHash` includes all relevant repository tracking files, not just the contents of workspace packages.

### 6. Sound Mechanisms

The **shard report reconciliation** itself (`reconcile.ts`) is conceptually sound (assuming the execution environment isn't compromised via the `sweep-setup.ts` backdoor). It correctly fails closed on duplicated IDs, skipped tests, missing reports, unmatched title/IDs, or mismatched tree hashes, blocking the reuse of older passing tests on modified trees. 

The **CI job graph** properly enforces the "fail closed" property. The usage of `if: ${{ !cancelled() }}` correctly allows the `registry` job to print the owed entries summary even if a suite fails, but the `gate` job's comprehensive jq check (`select(.value.result != "success")`) correctly catches any skipped or failed suite dependency, preventing an empty run from turning CI green.

The prevention of **credential leakage** in non-paid steps is robust at the workflow level; the free test steps are explicitly separated and execute without secrets in their environment, fulfilling the invariant that tests calling a model without credentials refuse loudly. 

### 7. Framing
The adversarial framing is correct and entirely appropriate. A robust conformance layer relies heavily on strict boundaries between the trusted evaluator (`conformance`, `workflows`) and the untrusted evaluated code (`packages`). Viewing the system through the lens of an adversary finding the easiest path correctly exposes assumptions, such as the vital realization that `globalSetup` in vitest was bridging that boundary and executing untrusted package code within the evaluator's own job context.