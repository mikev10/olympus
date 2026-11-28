# External review of R60, gemini, 2026-11-28

A review of R60, what code can derive from a draft, code writes and checks:
the runtime-built acceptance manifest, the stack facts read from the base, and
the rule that a test that did not load has not failed. The findings are
verified and decided in `2026-11-28-R60-derived-drafts-triage.md`. Everything
below the line that begins `BASE:` is the reviewer's reply, as the runner
wrote it. The reply numbers nothing; the triage numbers its five findings in
the order they appear, gemini-1 to gemini-5.

## Source

- **Reviewer:** gemini-3.1-pro-preview. Family: gemini.
  A direct `generateContent` API call to `gemini-3.1-pro-preview`, offering no
  tools. `cleanRoom` is `null` because an API call loads no local
  configuration.
- **Cross-family agreement:** gemini-1 and gemini-2 were also raised by codex,
  as codex-1 and codex-2. gemini-3, gemini-4 and gemini-5 were raised by
  gemini alone.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R60-derived-drafts-review-bundle.txt`, SHA-256
  `e2d057fad39bd8970315dc0cefd888ac949a9808e6405104072e37b5708e08ef`, base
  `reviewed/R59`, head `183b4c9` (the unit branch after its second full run).
  It held 60 files: every new file in full and every modified file as a
  function-context diff. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and
  `pnpm-lock.yaml` were excluded. The range also carried documentation and
  tooling files merged to `v2` since R59, which are not R60's. Prompt:
  `2026-11-28-R60-derived-drafts-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context
  and made no external lookups. That is its own report and cannot be checked
  independently.
- **Coverage, and any gap:** items 1, 2 and 4 are answered. Items 3 (anything
  that fails open), 5 (configuration satisfied without doing what it appears
  to), 6 (which mechanisms are sound) and 7 (whether the framing is right)
  came back empty. Their silence clears nothing.
- **Citations:** line numbers are positions in the bundle's diffs, not in the
  repository. Each finding was located by the function it names.

---

BASE: reviewed/R59
HEAD: 183b4c9
===== scripts/test/local-check.test.ts =====
e3b788e3fd25f09f74ae527d26a55e72

I have no prior context about this project and performed no external lookups during this review.

**packages/api/src/verification.ts:127** — factually wrong — high — Test code runs in the same process (or process tree) as the test runner and receives the runner's command-line arguments. Because the randomized report path is passed to the runner via arguments (e.g., `--outputFile.json=/tmp/...` for Node or `--junitxml=/tmp/...` for Python), the untrusted test code can read `process.argv` (or `sys.argv`), extract the file path, and write a fabricated JSON or XML report. By immediately terminating the process (e.g., `process.kill(process.pid, 'SIGKILL')` or `os._exit(1)`), the test prevents the runner from overwriting the fake report. The runtime will then parse this fake report, believing the test loaded and failed an assertion, completely bypassing the invariant that status must be independently derived. — Resolve this by writing the report to a directory mounted with permissions that prevent the test user from modifying it, passing the path to the runner via an environment variable the sandbox scrubs before the test executes, or having the runtime's proxy parse standard output streams securely.

**packages/api/src/declarations.ts:114** — factually wrong — high — An attacker can entirely bypass the new `did-not-load` base failure check by declaring a `command` array for their test. When `d.command !== undefined`, `buildManifest` assigns the check `kind: 'behavioral'` instead of `acceptance`. Behavioral checks do not run with a `testReporter` and evaluate strictly on their exit code. If the attacker writes an unloadable test file (e.g., one containing a syntax error or a missing import like `import './does-not-exist'`) and specifies `command: ['node', 'test.js']`, Node will exit `1`. The runtime will see `exitCode !== 0` and correctly match `onBase: 'fails'`, accepting the test as a valid reproduction without ever verifying if it actually loaded. — Resolve this by explicitly refusing test declarations that attempt to define a `command` for a check declared to fail (`onBase: 'fails'`) if it is meant to act as a reproduction, or by moving the `did-not-load` analysis into behavioral checks running Node/Python directly.

**packages/api/src/base.ts:40** — unclear — low — The condition `if (failed !== (check.onBase === 'fails'))` is a mathematical tautology for `property` checks. On line 40, `failed` is explicitly assigned to `check.onBase === 'fails'` when `check.kind === 'property'`. Consequently, the inequality is always false, and the subsequent block is permanently skipped for property checks. While the logic is handled correctly above via `propertyBaseCause`, the structure here is confusing and serves as a tautological check. — Resolve this by restructuring the condition or explicitly short-circuiting non-acceptance checks before this fallback logic.

**packages/api/src/base.ts:50** — a tradeoff I would have made differently — low — Language-specific escape hatch: The explicit cast `(result as Partial<typeof result>).tests` is used to safely fall back to `undefined` for older vault records that lack the `tests` property. While handled correctly downstream by `loadCause`, type casts bypass the compiler's strictness. — Resolve this by updating the `CheckResult` schema definition to explicitly mark `tests` as potentially undefined during migration parsing, rather than casting at the usage site.

**packages/api/src/declarations.ts:79** — a tradeoff I would have made differently — low — Language-specific escape hatch: The code uses `command as unknown as readonly [string, ...string[]]` to satisfy the compiler after dynamically validating the array's contents. — Resolve this by using a TypeScript type predicate function (e.g., `isArgumentVector(cmd)`) to narrow the type safely instead of double-casting via `unknown`.