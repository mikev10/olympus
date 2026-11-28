# External review of R60, codex, 2026-11-28

A review of R60, what code can derive from a draft, code writes and checks:
the runtime-built acceptance manifest, the stack facts read from the base, and
the rule that a test that did not load has not failed. The findings are
verified and decided in `2026-11-28-R60-derived-drafts-triage.md`. Everything
below the line that begins `BASE:` is the reviewer's reply, as the runner
wrote it.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded
  approval policy `never`, in an empty scratch working directory and a scratch
  config home holding only `auth.json`, with an environment of `CODEX_HOME`
  alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 and codex-2 were also raised by gemini,
  as gemini-1 and gemini-2. codex-3 and codex-4 were raised by codex alone.
- **Date:** 2026-11-28
- **Bundle:** `2026-11-28-R60-derived-drafts-review-bundle.txt`, SHA-256
  `e2d057fad39bd8970315dc0cefd888ac949a9808e6405104072e37b5708e08ef`, base
  `reviewed/R59`, head `183b4c9` (the unit branch after its second full run).
  It held 60 files: every new file in full and every modified file as a
  function-context diff. `docs/decisions/`, `docs/reviews/`, `docs/plan/` and
  `pnpm-lock.yaml` were excluded. The range also carried documentation and
  tooling files merged to `v2` since R59, which are not R60's. Prompt:
  `2026-11-28-R60-derived-drafts-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context,
  made no lookups, and executed no tests. That is its own report and cannot be
  checked independently.
- **Coverage, and any gap:** items 1 and 3 are answered by the four numbered
  findings; items 2, 4, 6 and 7 are answered in the closing paragraphs. Item
  5, ways the configuration can be satisfied without doing what it appears
  to, has no answer of its own; codex-3 is the nearest to one.
- **Citations:** line numbers are positions in the bundle's diffs, not in the
  repository. Each finding was located by the function it names.

---

BASE: reviewed/R59
HEAD: 183b4c9
scripts/test/local-check.test.ts
e3b788e3fd25f09f74ae527d26a55e72

Prior context: none. Lookups: none. This is a static review of the supplied bundle; I did not execute tests.

1. **`packages/api/src/verification.ts:134` — factually wrong — high — The test can forge the report that establishes it loaded and failed.**

   The runtime passes the report’s pathname to the runner, then reads it from the same sandbox. Randomizing that pathname prevents preplacement, but does not prevent the running test from discovering and writing it.

   A concrete pytest construction is a normally named test module containing a test function, plus module-level code that:
   
   - Reads `--junitxml=...` from `sys.argv`.
   - Writes XML naming its own file with a `<testcase>` containing `<failure/>`.
   - Calls `os._exit(1)` before collection completes.

   `junitOutcomes` accepts that structure, and the base gate receives a nonzero exit and `assertion-failed`, although no test case ran. The repository remains unchanged, so checking its hashes does not detect the forged temporary report.

   **Resolution:** establish an execution-evidence boundary inaccessible to test code, including control over the reporter and its inputs. Merely moving the report or reading it with another command does not authenticate it. Otherwise, explicitly limit the guarantee to cooperative tests. **Confidence: high.**

2. **`packages/api/src/declarations.ts:138` — factually wrong — high — A declaration can select its way out of the load requirement.**

   Providing `command` makes the generated check behavioral. `execCheck` collects no test outcomes for that kind, and `baseMismatches` applies the load requirement only to acceptance checks (`packages/api/src/base.ts:66`).

   Write `tests/probe.cjs` containing an unconditional top-level throw, and declare:

   ```json
   {
     "tests": [{
       "path": "tests/probe.cjs",
       "onBase": "fails",
       "command": ["node", "tests/probe.cjs"]
     }]
   }
   ```

   The command names the drafted file, satisfying the visible reference check. Its nonzero exit satisfies the behavioral base rule without any loaded test or assertion. The runtime generates the manifest, but the model determines which enforcement path it receives.

   This passes the mechanical base gate; an independent critic could still reject its meaning.

   **Resolution:** require independently enforced evidence for behavioral reproductions too, or restrict this classification through a trusted declaration rather than the drafter’s choice of `command`. **Confidence: high.**

3. **`packages/api/src/stack-facts.ts:46` — factually wrong — medium — Unsupported or failed derivation delegates the supposedly derived fields back to the model.**

   No supported runner returns `NO_STACK_FACTS`. An enumeration exception is converted to an empty suite list at line 50. Composition then uses the drafter’s value wherever the corresponding fact is null.

   Consequently, a repository with no supported framework allows the spec drafter to supply all three fields. `withStackFacts` preserves that file outright when all facts are null (`packages/api/src/drafting.ts:615`). The conformance case in `derived-drafts.ts` explicitly expects this spec to reach approval. Enumeration failure similarly permits a model-chosen directory.

   This conflates “the runtime cannot establish the fact” with “the model is authorized to choose it,” contrary to the stated unsupported-stack and fail-closed requirements.

   **Resolution:** distinguish absent configuration, unsupported configuration, and failed enumeration. Refuse unsupported or failed derivation; require an explicit trusted authorization for any model-supplied fallback, and record its provenance. **Confidence: high.**

4. **`packages/api/src/base.ts:66` — factually wrong — medium — Checks declared to pass can succeed with no usable execution report.**

   `loadCause` runs only for `onBase: 'fails'`. A passing declaration with exit code zero and sufficient `suiteCount` is accepted even when `tests` is null or reports `did-not-load`. The new unit test explicitly asserts acceptance of `record(0, null)`.

   Supply one legitimate failing reproduction alongside a declared-passing guard. If that guard exits zero without producing a report—for example, through early process termination—the base gate accepts it provided the suite-count check is met. It has established no execution of the guard.

   **Resolution:** require usable outcomes for declared-passing acceptance checks too, with every named file reporting `passed`; missing, skipped-only, and unreadable outcomes must refuse. **Confidence: high for the gate behavior; the complete suite-count implementation is not included in this bundle.**

The following mechanisms look sound within their narrower boundaries:

- **Manifest field ownership:** declaration parsing rejects extra fields; `buildManifest` sets `required`, timeout, test paths, and property case count itself. Timeout and case count come from the validated policy.
- **Artifact coverage:** the generated manifest and composed requirements enter `read.files` before `draftDigest` is computed. The integration assertions separately inspect critic input and locked bytes.
- **Failed-acceptance error handling:** missing outcomes, absent named files, and unreadable reports refuse a declared-failing acceptance check. Execution exceptions become unstarted checks rather than invented failures.
- **Retry disclosure tested here:** the conformance assertion checks the entire retry suffix after the attempt number and requires only the generic base-refusal message. However, the bundle omits the body of `retryParts`, so I cannot certify all retry branches.

On tautologies and TypeScript escapes: an unconditional failing test can satisfy the base requirement regardless of product behavior. Genuine runner evidence cannot establish that an assertion judges the requested change; that remains work for the critic or additional behavioral evaluation. The principal new tests are not tautological, but their stand-in runner cannot establish resistance to report forgery. I found no independent cast, declaration-merging, augmentation, or generic-erasure bypass reachable under the stated attacker control; casting inside sandboxed tests does not alter runtime-process types.

The adversarial framing is appropriate, but stronger than the implementation supports. This code improves deterministic artifact construction and diagnosis of ordinary test failures. It does not authenticate execution evidence against the code producing it. Also, the permitted generic retry signal is inherently a one-bit oracle: a test can make its outcome depend on a repository predicate. The meaningful confidentiality question is whether the runtime discloses **more than that explicitly permitted bit**, rather than whether retries reveal literally nothing.