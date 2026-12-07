# External review of R84, codex, 2026-12-06

The pnpm 12 install and audit (R84), with two changes that rode in the range: a benchmark workflow and README wording. Every finding is verified and answered in `2026-12-06-R84-pnpm-12-install-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** gemini raised codex-1 (as gemini-5), codex-2 (gemini-1), codex-3 in part (gemini-2, which gave the construction), codex-4 (gemini-3), and parts of codex-5 and codex-6 (gemini-6). codex-7 was raised by codex alone.
- **Date:** 2026-12-06
- **Bundle:** `2026-12-06-R84-pnpm-12-install-review-bundle.txt`, SHA-256 `84b6decf38d28b601afc683f0f0cd95b914622b52d2575b4d8c982222f075f63`, base `reviewed/R45`, head `514677e` (the unit as shipped, before any review fix). It held 22 sections: every new file in full and every modified file as a function-context diff. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-12-06-R84-pnpm-12-install-review-prompt.txt`.
- **Prior context and lookups:** it reported no prior project context, and lookups of upstream pnpm source, a YAML parser's documentation, and GitHub's documentation, with no search for this project or its author. That is a self-report and is not independently verifiable. It said local execution was blocked.
- **Coverage, and any gap:** items 1, 3, 5, 6 and 7 were answered. Item 2 (tautological checks) was answered in one sentence, that the probes are not wholly tautological. Item 4 (language escape hatches) was answered as none found.
- **Citations:** line numbers refer to the bundle's diffs, not the repository, and were treated as hints: each finding was located by the construct it names.

---

BASE: reviewed/R45  
HEAD: 514677e  
packages/vault/test/local.test.ts  
bf9b1ac608ea26476b207023ee34076c

No prior project context. I performed upstream pnpm, YAML-parser, and GitHub documentation/source lookups; I did not search for this project or its author. I read the inline bundle through its end marker. Local execution was blocked, so I did not run tests or independently verify the attachment’s SHA-256.

1. **packages/api/src/install.ts:60 — factually wrong — high — YAML merge keys can hide the package inventory from the runtime.**

   `parseAllDocuments(text)` uses the default YAML schema, which leaves `<<` unexpanded. `pnpmProject` ignores unknown top-level keys and accepts an absent `packages` section. The original bytes subsequently reach pnpm, whose upstream reader uses a parser that expands merge keys. [JavaScript parser defaults](https://eemeli.org/yaml/), [pnpm lockfile reader](https://github.com/pnpm/pnpm/blob/v12.3.4/pnpm/crates/lockfile/src/load_lockfile.rs), [merge behavior](https://docs.rs/serde-saphyr/latest/serde_saphyr/).

   Concrete construction: take a valid single-document lockfile without a leading `---`, leave `lockfileVersion`, `settings`, and `importers` at the top, and move its entire `packages` and `snapshots` mappings beneath:
   ```yaml
   <<:
     packages:
       # Original package entries
     snapshots:
       # Original snapshots
   ```
   The runtime sees no registry packages; pnpm sees the original inventory. Existing permitted workspace links can remain visible to the runtime, so this need not produce an entirely empty package list. Removing integrity fields from the hidden entries also escapes the runtime’s hash validation.

   **Resolution:** reject merge keys and unsupported tags before conversion, or canonicalize the validated document into the exact bytes pnpm consumes. Add an end-to-end test comparing admitted inventory with installed packages.

   **Confidence:** high in the inventory-validation bypass; the unhashed-install variant needs execution in the pinned image. I have not demonstrated tree-authored code execution through this construction.

2. **.github/workflows/benchmark-model.yml:100 — factually wrong — high — the $3 authorization is enforced by code receiving the unrestricted spending credential.**

   The new job checks out PR code, installs its dependencies, and runs its Vitest configuration with `ANTHROPIC_API_KEY`. A same-repository PR can replace that configuration or test with direct API calls that disregard `BENCHMARK_CAP_USD`. Even an accidental additional client bypasses the intended meter. A comment containing `BENCHMARK_ITEMS` satisfies the grep without implementing selection.

   The label condition limits ordinary execution to the named label and same-repository PRs; it does not make PR code trustworthy. For a `pull_request` workflow, GitHub ordinarily checks out the PR merge ref. A contributor able to modify the workflow can also modify its condition; the label check is not an independent authorization boundary. [GitHub event semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).

   **Resolution:** keep authorization and spending enforcement outside PR-controlled code. Give the workload access only to a trusted, capped relay, and bind approval to an immutable commit. Validate selectors using a trusted implementation.

3. **packages/adapters/src/audit.ts:161 — factually wrong — medium — a report-shaped object is accepted without evidence that it is a complete report.**

   This returns a successful empty result:
   ```ts
   PNPM_AUDITOR.parse(
     '{"advisories":{},"metadata":{"vulnerabilities":{"critical":1}}}',
     0,
     lockfileText,
     ''
   )
   ```
   So does `{"advisories":{},"metadata":{}}`. Metadata is checked only for being an object; contradictory counts, missing coverage fields, and an incomplete report are accepted.

   Nightly’s connection check does not establish report completeness: downloading pnpm from `registry.npmjs.org` also satisfies its host-contact predicate.

   **Resolution:** validate the pinned version’s report schema and count consistency, and test malformed, contradictory, and incomplete reports. Establish audit coverage separately from bootstrap registry contact.

   **Confidence:** high for parser behavior. This alone does not establish that tree-controlled inputs can make honest pnpm emit those exact bytes.

4. **packages/adapters/src/audit.ts:74 — factually wrong — medium — generic network text is attributed to the advisory endpoint.**

   With empty stdout, stderr containing `error sending request` or `dns error` produces `advisory-unreachable`, regardless of which operation failed. A failed pnpm binary bootstrap, or a configured request to another host, can therefore become a refusal claiming that the advisory host was unreachable. An unrelated diagnostic containing those words has the same effect.

   **Resolution:** require an audit-specific diagnostic and validate its endpoint against the declared advisory host. Classify bootstrap failures separately. Test bootstrap DNS failure and unrelated diagnostics alongside the existing advisory-request fixture.

   This remains a refusal, but its stated cause is wrong.

5. **packages/conformance/src/registry/pnpm-install.ts:136 — factually wrong — medium — declaration probes do not prove that the runtime applies those declarations.**

   `probe` invokes Docker directly with `installer.steps[0]` and `installer.env`; `asTheInstallReads` invokes `installInput` separately. Consequently:
   
   - Removing environment forwarding from the real `install` function leaves these probes passing.
   - Bypassing `installInput` in the actual copy loop leaves the sanitization probes passing.
   - A benign repository install does not necessarily expose either regression.
   - The nightly assertion uses scripted output, so deleting `NODE_USE_ENV_PROXY` from nightly execution leaves its report and stderr assertions passing.

   These tests have useful negative controls, but their claims exceed the execution paths they cover.

   **Resolution:** run hostile fixtures through `installInto` and the real nightly execution path. Mutation-test the actual copy, environment forwarding, and command dispatch.

6. **packages/conformance/src/registry/pnpm-install.ts:136 — factually wrong — medium — probe execution has no subprocess timeout or guaranteed container cleanup.**

   The Docker subprocess receives `maxBuffer` but no execution timeout. A change that waits for input, or restores long network retries, can leave the probe running after the assertion’s advertised timeout unless unseen harness code explicitly terminates it. The generated container has no recorded identifier for cleanup.

   Separately, the failing registry’s readiness is assumed after `sleep 1`. A slow runner can produce no recorded request and fail a correct installation.

   **Resolution:** give each container a known name, enforce subprocess deadlines, terminate it in `finally`, and replace the fixed sleep with a bounded readiness probe.

   **Confidence:** high about the missing local controls; whether the outer harness terminates subprocesses is not shown.

7. **packages/api/src/install.ts:60 — factually wrong — medium — accepting a single document with a leading marker does not establish pnpm compatibility.**

   The runtime treats a project document with and without leading `---` identically, and the added unit test expressly asserts that equivalence. The upstream pnpm splitter treats a file beginning `---\n` with no subsequent separator as having no main document. Thus a harmless YAML formatting change can pass admission but become a missing lockfile at installation. [pnpm document splitter](https://github.com/pnpm/pnpm/blob/v12.3.4/pnpm/crates/lockfile/src/yaml_documents.rs).

   **Resolution:** normalize document framing before installation, or refuse unsupported framing explicitly. Test both forms against the pinned binary, rather than only comparing the runtime reader’s outputs.

   **Confidence:** high from upstream source; not executed locally.

Several narrower mechanisms are sound in the shown code:

- Parsing every document and rejecting parser errors prevents silently skipping malformed later documents.
- Rebuilding manifests and workspace settings from selected entries avoids copying prohibited top-level settings verbatim.
- The install path refuses nonzero exits and caught execution failures; nightly converts uncaught failures into a refused record.
- Audit exit-code consistency rejects abnormal exits and findings accompanied by exit zero.
- Advisory prose is discarded before the shown nightly finding records are produced.

I found no standalone TypeScript cast, declaration-merging, or generic-erasure exploit within the stated trust boundary. The component arguments and cached records are runtime-controlled; treating arbitrary injected implementations as attacker-controlled would contradict the prompt. Nor are the behavioral probes wholly tautological—their negative controls matter—but declaration equality does not prove actual execution.

The adversarial framing is appropriate. The crucial property is agreement between what the runtime validates and what pnpm consumes. Matching a setting to an attacker-written lockfile is insufficient by itself; its permitted semantics must also be safe.

The supplied code does not include the GitHub integration implementation, so I cannot verify the README’s human-approval, branch-head, or merge-method claims against it. I found no demonstrated reason here to recommend broader token permissions.