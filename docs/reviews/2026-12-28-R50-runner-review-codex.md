# External review of R50, codex, 2026-12-28

The OpenAI family's review of R50, a runner the change cannot reach: the report gate, the framework's packages held to the base's lockfile, the own-process files read from the base's configuration and protected, the `suite-verdict` control, and the paid-run hold that rode in the range. Its triage, with Gemini's, is in `2026-12-28-R50-runner-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run (Codex CLI 0.155.1) under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-2 (aliased loaders past the import guard) was raised by gemini as gemini-4.2; codex-3 (a configured package behind a pnpm alias) as gemini-1; codex-4 (the paid-run hold released or rerun by a non-holder) as gemini-5; codex-5 (entries narrower than their titles) as gemini-7. codex-1 (a forged valid report) gemini gave as its answer to item 7, not as a numbered finding.
- **Date:** 2026-12-28
- **Bundle:** `2026-12-28-R50-runner-review-bundle.txt`, SHA-256 `79569bb7a974403a64a40506051efc3b7d9703bec0b4559b0ca2ff6ff4bf7506` (the manifest's `bundleSha256`), base `reviewed/R134`, head `4a6b96bc` (the unit branch after the full local check passed and R50 was marked done). It held every changed file but `docs/decisions/`, `docs/reviews/`, `docs/plan/`, the lockfile and changelogs: R50's code, tests, fixtures and changeset, and two changes merged into `v2` since the base, the paid-run hold (`scripts/paid-run.ts`, its test and the skill files that call it) and the publishing amendment's edit to `CLAUDE.md`. Prompt: `2026-12-28-R50-runner-review-prompt.txt`.
- **Prior context and lookups:** the reviewer says it had none and made none, and that an attempted local file read was blocked; a self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 (codex-1 to codex-3), 2 ("none of the six entries is wholly tautological"), 3 (no path found that yields a pass), 4 (the aliased loader), 5 (the registry sensitivity table), 6 and 7 answered.
- **Citations:** line numbers are positions on the new side of the bundle's diffs, not repository lines; each was located by construct before it was checked.

---

BASE: reviewed/R134  
HEAD: 4a6b96bc  
scripts/test/paid-run.test.ts  
5532c81ff67b85a8e451d72c0e1f4429

I had no prior project context. I reviewed only the supplied bundle; I made no project, author, or web lookups. An attempted local file read was blocked.

### Findings

1. **packages/api/src/gate.ts:43 — factually wrong — high** — A passing report is treated as proof that the named tests ran. Code in a test or product module can read the report path from the runner’s arguments, write a valid all-passed report, and exit 0 before the tests run. `reportedPassing` accepts that report, so the task can pass verify at L1 or L2. The code explicitly withholds L3, but that does not close this verify bypass. **Resolve:** have a process outside the change’s reach produce or authenticate the verdict. Confidence: high.

2. **packages/adapters/src/discovery.ts:117 — factually wrong — high** — The import guard recognizes calls spelled `require(...)` and `import(...)`, but misses an alias. An unchanged base config can use `createRequire(import.meta.url)`, assign it to `load`, then call `load('./tools/plugin.cjs')`. The changed tree can rewrite that plugin; the reader sees no repository import, and `analyzeTamper` does not protect the plugin path. **Resolve:** refuse calls the static reader cannot resolve as safe, including aliased loaders, or establish their targets statically. Confidence: high.

3. **packages/adapters/src/lock-edges.ts:65 — factually wrong — high** — Framework roots are matched to lockfile entry names. With a pnpm alias, a base config can name reporter package `my-reporter` while the lockfile entry is keyed under the actual package name. `frameworkSet` then finds no reporter root in either tree. Repinning that reporter in the changed lockfile can pass `frameworkPackagesDiffer`, although the framework loads the changed package. **Resolve:** resolve configured package names through importer aliases to installed lockfile entries and refuse a configured root that cannot be located. Confidence: medium-high; confirm against a pnpm install using an aliased reporter.

4. **scripts/paid-run.ts:129 — factually wrong — high** — `release` checks only the PR number. A second session working on the same PR can release the first session’s hold, then another PR can reserve while the first still believes it holds the run or merge. The same PR-number check also lets another session enter the `rerun` path without owning the hold. **Resolve:** give each reservation an unguessable ownership token and require it for release and rerun; verify ownership at the mutation. Confidence: high.

5. **packages/conformance/src/registry/runner.ts:98 — unclear — medium** — The new entries exercise useful examples, but do not establish the breadth of their titles. In particular, the package entry misses the alias construction above, the protected-file entry misses aliased config loaders, and the report entries test missing or malformed reports rather than a valid forged report. These mutations can leave the entries green while their stated properties are broken. **Resolve:** add those adversarial cases and make each title match what it actually asserts. Confidence: high.

### Registry sensitivity

| New entry | Property-breaking change that can stay green | Harmless change that can fail or hang it |
|---|---|---|
| `I3.framework-packages-are-the-bases` | Miss pnpm aliases for configured packages. | Change the fixture’s pinned versions or hashes; the entry expects specific lockfile contents and error text. |
| `I3.own-process-file-is-a-protected-path` | Miss files loaded through an aliased config loader. | Change refusal wording for repository imports. |
| `I5.own-process-setting-that-cannot-be-read-is-refused` | Stop reading a different own-process setting, such as Jest’s `testSequencer`; its three cases remain green. | Add safe static support for one of its currently refused forms. |
| `I5.every-suite-is-in-the-report` | Exempt property checks from the report rule; it tests acceptance and unit checks. | Change the stand-in runner’s report-writing statement; `alteredRunner` requires an exact source string. |
| `I5.exit-zero-without-a-report-fails` | Accept a well-formed forged report after an early exit; this entry only tests *no* report. | A temporary Docker or registry failure fails or hangs the real-framework run. |
| `I5.suite-verdict-is-a-missing-control` | Bypass `adapterAdmission` in the run’s actual admission path; the direct call in this entry still refuses. | Change the reason’s wording while preserving the refusal. |

None of the six entries is wholly tautological. Their main weakness is that passing examples are narrower than the claims. I found no skipped, empty, missing, or thrown-report path in the shown gate rule that itself yields a pass: those paths return no passing outcome. The TypeScript casts in the registry’s fabricated adapter set affect the test fixture, not runtime security; the concrete language escape here is the aliased Node module loader.

The adversarial framing is appropriate for whether a run can pass **verify**. For L3 admission, the code deliberately declares `suite-verdict` unavailable, and that part is sound in the shown `missingControls` path. The sound narrower mechanisms are rejection of absent or non-passing reported outcomes in `reportedPassing`, and refusal of a directly detected framework package hash change. Neither authenticates a report or covers package aliases and indirect config loading.