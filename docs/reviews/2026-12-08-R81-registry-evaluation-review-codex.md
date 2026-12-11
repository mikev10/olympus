# External review of R81, codex, 2026-12-08

An adversarial review of R81, the registry evaluated where no code of the
change runs, by a second model family working from the bundle alone.
The findings are weighed in `2026-12-08-R81-registry-evaluation-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under
  a read-only sandbox, with recorded approval policy `never`, in an empty
  scratch working directory and a scratch config home holding only
  `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run
  listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (the lockfile the install trusts) is
  gemini-1; codex-2 (report integrity claimed past the producing jobs) is
  gemini-3; codex-3 (an `import()` inside a function) is gemini-4's first
  part; codex-4 (the configuration denylist) is gemini-5; codex-5 (the
  job's commands do not fix what runs) is gemini-6's first part. codex-6
  was raised by this family alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R81-registry-evaluation-review-bundle.txt`, SHA-256
  `688ffc97867e9be0b86ea005ffeeb32b887694b11dcf7b3f56c3dfcacbf701c3`, base
  `a776f30` (`reviewed/R97`), head `9ae72ac` (the unit's tip when the
  bundle was built). Seventeen changed files: each new file in full, each
  modified file as a diff showing every changed function whole. Excluded:
  `docs/decisions/`, `docs/reviews/`, `docs/plan/`. Prompt:
  `2026-12-08-R81-registry-evaluation-review-prompt.txt`.
- **Prior context and lookups:** it reported no prior context and no
  lookups, and that its shell was denied, so its findings are reasoning
  from the source, not runs. This is its own account and cannot be checked
  independently.
- **Coverage, and any gap:** items 1 to 7 are answered.
- **Citations:** line numbers are positions in the bundle's diffs, not in the
  repository. Each was treated as a hint and the construct it describes was
  read in the code.

---

BASE: a776f30
HEAD: 9ae72ac
scripts/test/ci-merge-report.test.ts
c358a1a3d449817b993054b52d23120b

I had no prior project context and performed no external lookups. I reviewed the complete inline bundle. Local shell access was denied, so these findings are source analysis, not executed reproductions. I could not verify the attachment’s SHA-256.

1. **`packages/conformance/src/registry/evaluation.ts:34` — unclear — high — The allowed install trusts a lockfile the PR can change.**

   Filtering installation to conformance and removing the dependency cache does not establish that its dependencies are trusted. Conformance loads `vitest` and `typescript`; their implementations are outside the checked import closure.

   The construction to test is to retain the lockfile’s importer specifiers and package versions while replacing a loaded dependency’s tarball resolution and integrity with those of attacker-controlled bytes. Those bytes can execute when Vitest or TypeScript loads, rewrite downloaded reports, or alter evaluation itself. No application alias or dependency install script is necessary. Hashing the modified lockfile binds reports to that selection; it does not authenticate the selected implementation.

   **Confidence: medium.** The bundle lacks the lockfile and package-manager policy needed to verify whether this precise substitution survives the frozen install. Resolve this by testing that mutation with the pinned package manager and enforcing trusted dependency resolutions—or installing the evaluator and its dependencies from a trusted revision independently of the PR lockfile.

2. **`packages/conformance/src/registry/i8.ts:46` — factually wrong — high — The claimed end-to-end report integrity exceeds the isolation provided.**

   Application code still executes with write access to reports and reporting machinery in the producing jobs, including `registry-after-reports`. Separating the consumer does not authenticate what the producer uploads.

   An unprotected setup or test file can start a child process that watches for report creation and replaces its outcomes before upload. More deterministically, it can modify the reporting implementation on the runner before that implementation is loaded. It can retain or recompute the correct tree hash while changing reported results. Protected *repository paths* do not make those files unwritable to processes on the runner.

   This does not require changing assertion content, the shard layout, or a protected file in the PR. The after-reports runner also gives application code access to downloaded suite reports before I8 reads them.

   **Resolution:** treat producer integrity as a separate required boundary. Run application code without write access to the trusted assertion runner, reporting implementation, and final evidence, and have trusted infrastructure produce the evidence. If that is intentionally outside this change, narrow the claim to protecting reports **after download into the isolated evaluator**. This is a remaining architectural gap, not necessarily a newly introduced regression.

3. **`packages/conformance/src/registry/evaluation.ts:131` — factually wrong — high — Function nesting is not an execution boundary.**

   This registry-module initializer executes application code during evaluation but passes the import walker:

   ```ts
   const initialize = async () =>
     import('../../../sandbox/test/evaluation-hook.ts');
   await initialize();
   ```

   The import has a function ancestor, so `runsAtLoad` ignores it. An immediately invoked async arrow produces the same result. A relative path also bypasses the protection attributed to removing package aliases.

   This requires an initial protected registry change, but it can look like ordinary initialization refactoring. Thereafter, an unprotected edit to the hook controls evaluation.

   **Resolution:** enforce a restricted, verifiable module-initialization pattern, or reject application loads except within specifically validated assertion callbacks. Merely distinguishing function bodies from module scope cannot prove that those bodies remain uncalled.

4. **`packages/conformance/src/registry/evaluation.ts:43` — factually wrong — high — The configuration blacklist misses executable configuration.**

   Adding this configuration leaves the static check passing:

   ```ts
   test: {
     include: ['test/registry.test.ts'],
     reporters: ['../sandbox/test/registry-reporter.ts'],
   }
   ```

   `reporters` is not forbidden, and its string is not an import declaration. A custom reporter executes application-controlled code during evaluation.

   There is also a syntax bypass independent of which keys the blacklist contains:

   ```ts
   test: {
     include: ['test/registry.test.ts'],
     ['setupFiles']: ['../sandbox/test/evaluation-hook.ts'],
   }
   ```

   `propertyName` ignores computed property names, including this constant one.

   **Resolution:** validate a narrowly allowed configuration shape, reject unsupported syntax, and account for every supported code-loading option. Add negative fixtures for custom reporters and computed keys.

5. **`packages/conformance/src/registry/evaluation.ts:228` — factually wrong — high — Allowed command text does not establish what executes it.**

   The workflow reader checks `run`, `uses`, and cache lines but ignores execution context. A registry-job change can retain both exact allowed commands while adding:

   ```yaml
   env:
     NODE_OPTIONS: --import=./packages/sandbox/test/evaluation-hook.mjs
   ```

   Node processes started from the checkout then execute that unprotected hook. It can act before installation or evaluation and arrange report modification. The assertion still passes. A custom `shell` is another unchecked execution path.

   This is a protected-workflow regression scenario, not an attack achievable by changing that workflow without authorization.

   **Resolution:** parse the workflow structurally and validate effective environment, shell, working directory, action inputs, and inherited defaults alongside commands. In particular, explicitly constrain preload mechanisms.

6. **`packages/conformance/src/registry/evaluation.ts:43` and `:71` — a tradeoff I would have made differently — medium — Harmless configuration changes are rejected while executable alternatives pass.**

   Explicitly setting `environment: 'node'` fails because every `environment` property is forbidden, even though this selects a built-in environment. Replacing the exact include filename with a glob that selects the same file also fails: the checker treats the glob as a literal filesystem path.

   These are ordinary configuration edits that create pressure to weaken the assertion. The strictness is not consistently buying isolation, given the unchecked cases above.

   **Resolution:** define and test a small supported configuration language. Accept known-safe built-in values and either resolve include patterns consistently with Vitest or clearly require literal filenames.

The following parts are sound within their narrower boundaries:

- Moving I8 execution and the sandbox setup off the final evaluator’s runner removes the specific shared-runner paths shown in the bundle.
- Moving the vault value imports into the shown assertion helpers prevents those imports from executing merely because those modules load.
- The three merge-upload conditions now cover labelled cache hits as well as fresh runs. They retain `overwrite: true` and 30-day retention.
- Adding the lockfile to `packageTreeHash` invalidates reuse when dependency-selection bytes change. It is useful freshness checking, though not provenance.
- The checker explicitly rejects missing configuration, missing workflow jobs, empty discovered includes, missing traversed files, and recognized unresolved imports. Its wrapper throws on reported problems; no shown catch converts that exception into a pass.

I found no newly added check that is strictly tautological, and no demonstrated cast, `any`, declaration-merging, or type-predicate bypass in this unit. The significant language escapes are runtime execution and incomplete syntax interpretation. The added fixtures test selected textual constructions; they do not demonstrate actual evaluation isolation.

The adversarial framing is appropriate, but it combines two distinct properties: **preserving evidence during transport and evaluation**, and **ensuring the producer’s evidence truthfully describes execution**. This change improves the former. Under the stated same-runner write capabilities, it does not establish the latter, and the new assertion does not yet reliably establish even the narrower evaluator boundary.