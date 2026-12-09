# External review of R69, codex, 2026-12-08

The external review of R69 (a Python build runs its tests in its own sandbox) by the Codex family. The triage is `2026-12-08-R69-python-builder-tests-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 (gemini-1), codex-2 (gemini-3), codex-3 (gemini-4), and codex-4 (the brittleness half of gemini-3) were all raised by Gemini too. No finding was Codex's alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R69-python-builder-tests-review-bundle.txt`, SHA-256 `7e469d23f0abbeccd00d070d607180e1962d82b9bcdb26f7ed03d431d9fc921c`, base `a776f30` (`reviewed/R97`), head `1992640` (the R69 branch after v2 was merged in and STATUS.md marked). It held the 13 changed files: the changeset, both builder roles, `line.ts`, the conformance registry files, and both drivers' Dockerfiles, `image.ts` and image tests. `docs/decisions/`, `docs/reviews/` and `docs/plan/` were excluded by construction. Prompt: `2026-12-08-R69-python-builder-tests-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and made no lookups. That is its own report and cannot be checked from here.
- **Coverage, and any gap:** items 1, 2 (no tautology found), 3, 4 (none in builder-reachable code), 5, 6 and 7 were all answered.
- **Citations:** line numbers are positions in the bundle's new-side hunks, not the repository. They are hints, and each was located in the code before a verdict was given.

---

BASE: reviewed/R97  
HEAD: 1992640  
packages/drivers/codex/test/image.test.ts  
8edac1edac5652c124bd05f8f2218b30

I have no prior project context and performed no lookups. This is a source-only review of the supplied bundle; I did not run tests.

1. **packages/drivers/claude-code/image/Dockerfile:60; packages/drivers/codex/image/Dockerfile:73 — factually wrong — medium — Cache settings are defaults, not an enforced exclusion.**

   The builder can run:
   ```sh
   env -u PYTHONPYCACHEPREFIX PYTEST_ADDOPTS= .venv/bin/python -m pytest
   ```
   This restores ordinary cache behavior. Project code can also create `.pytest_cache` directly. Under the stated classification, bytecode writes are recorded and excluded, but pytest cache files can enter the carried change. Neither environment variable prevents that.

   The Docker assertion exercises only the cooperative invocation at `packages/conformance/src/registry/stacks.ts:457`, so it passes despite this construction.

   **Resolution:** Describe these settings as preventing incidental cache writes. If “no pytest caches carried” is an adversarial requirement, enforce it during change extraction and test an explicit cache write. This does not require reclassifying `__pycache__`. **Confidence: high.**

2. **packages/conformance/src/registry/stacks.ts:403 — factually wrong — medium — The static assertion does not establish the effective image configuration it claims.**

   Keeping every required line while appending:
   ```dockerfile
   ENV PYTEST_ADDOPTS=""
   ```
   passes the assertion while restoring pytest’s cache provider. In the Codex Dockerfile, this also escapes the new Docker entry, which builds only Claude Code’s image (`stacks.ts:427,467`).

   Likewise, the PATH check at line 414 misses:
   ```dockerfile
   ENV TASK_BIN=/workspace/bin
   ENV PATH=${TASK_BIN}:${PATH}
   ```
   That introduces the expressly prohibited workspace search path without matching the regex. Required copy instructions could also remain in an intermediate stage while a later final stage discards their results.

   **Resolution:** Inspect and exercise both final images: effective environment, resolved PATH, and interpreter behavior. Retain source checks as wiring checks, with narrower claims. **Confidence: high.** These are regression constructions, not powers available to the builder under the supplied threat model.

3. **packages/conformance/src/registry/stacks.ts:444,488 — unclear — medium — The Docker entry does not challenge dependency replacement, failed installation, or denied egress.**

   The stub changes only product code and uses the installed environment normally. Consequently, each of these regressions could leave this entry passing:

   - Verify stops replacing the builder’s dependencies: this builder leaves them intact.
   - Build installation errors are swallowed: the fixture’s successful installation never exercises that branch.
   - The builder sandbox receives broader network access: no denied connection is attempted or effective network configuration asserted.

   Empty `notCarried` is useful evidence about this cooperative run, but does not establish that a deliberately modified virtualenv is recorded and excluded.

   **Resolution:** Keep this entry as a positive integration test. Establish the stronger properties with targeted controls: modify an installed dependency and distinguish builder execution from verify execution; force a build install failure and assert the attempt is spent without invoking the builder; assert the builder’s effective egress restriction. Existing entries may already supply some coverage, but their implementations are not shown here. **Confidence: high about this entry’s limits; uncertain about overall coverage.**

4. **packages/conformance/src/registry/stacks.ts:405–412 — a tradeoff I would have made differently — low — Exact-line matching rejects harmless Dockerfile refactors.**

   Splitting the combined `ENV` into two equivalent instructions, or using equivalent multiline `COPY` syntax, fails conformance without changing image behavior. This creates pressure to weaken a check whose semantic coverage is already limited.

   **Resolution:** Prefer effective-image assertions for behavior and reserve literal matching for intentionally fixed source conventions. **Confidence: high.**

The following mechanisms appear sound within the supplied boundary:

- Both `imageTag()` implementations include the Python digest, and both `ensureImage()` implementations pass it as the build argument. This connects a changed interpreter pin to a changed image identity.
- `installForBuild` at `packages/api/src/line.ts:1727` removes the stack bypass and routes an unsuccessful install through `spendRetry`; the caller returns before invoking the builder. This supports fail-closed behavior for returned installation failures. The omitted installer implementation prevents assessing thrown-error accounting.
- The new Docker entry requires an actual builder invocation, successful pytest output, the expected integrate refusal, and an evidence bundle. Missing evidence and unsuccessful outcomes throw. Neither new entry is tautological, and no shown catch converts its errors into success.
- The `unknown` assertion and `RoleId` cast in the trusted test harness do not grant the builder runtime authority. I found no new builder-accessible TypeScript cast, augmentation, or predicate escape.

The adversarial framing is appropriate for **carriage and capability boundaries**, but it overstates what this change’s positive tests establish. Builder-run pytest is explicitly a convenience, not judgment. With trusted sandbox enforcement and verify replacing dependencies as stipulated, adding Python does not itself demonstrate a new judgment or privilege bypass.

The sharper questions are whether both images can execute the installed environment, whether ordinary test execution leaves incidental files, and whether existing boundaries still reject deliberate dependency tampering and unauthorized operations. The supplied source establishes part of the first two; it does not independently prove the broader security claims.