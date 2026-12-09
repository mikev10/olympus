# External review of R103, codex, 2026-12-08

The Codex family's review of R103 (admission bounds how many artifacts a request names and how many bytes it reads). Its findings are triaged, with the Gemini review's, in `2026-12-08-R103-admission-bounds-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-3 (a path named `draft` skipped for fields that cannot be drafted) is gemini-1; codex-5 (no assertion on concurrency, retention, early stop, or the overlay) is gemini-2; codex-7 (the `'spec'` substring check) is gemini-3; codex-1 (the zero-file-id fallback misses hard links) pairs with gemini-7 (the same fallback misses case). codex-2, codex-4 and codex-6 were raised by Codex alone.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R103-admission-bounds-review-bundle.txt`, SHA-256 `ee0350e29c00707bea63db03e687417b3df6e6472679255ab6acf5c8959ee5e3` (the manifest's `bundleSha256`), base `a776f30` (`reviewed/R97`), head `6c42765` (the unit branch's tip when R103 was shipped as #405). It held every changed file under `packages/`, the changeset and `README.md`, each new file in full and each modified one as a function-context diff; `docs/decisions/`, `docs/reviews/` and `docs/plan/` were excluded by construction. Prompt: `2026-12-08-R103-admission-bounds-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior project context and performed no lookups or test execution. This is a self-report and cannot be verified independently.
- **Coverage, and any gap:** items 1, 3 (sparse arrays, the case probe), 4 (sparse arrays as the language-level issue), 5 (the resource assertions), 6 and 7 were answered. Item 2 was answered in the negative ("not wholly tautological").
- **Citations:** line numbers refer to positions in the bundle's diffs, not the repository; the triage located each cited construct by name.

---

BASE: a776f30
HEAD: 6c42765
packages/conformance/src/registry/i5.ts
6a8bbf689b3ac4a0581e91aa625eeefa

I have no prior project context. I performed no lookups or test execution; this review uses the supplied text.

1. **packages/api/src/workspace-file.ts:75 — factually wrong — medium — Zero file IDs silently weaken duplicate detection.**  
   When `ino === 0n`, two hard links have different resolved paths and therefore different identities. Naming both admits the same file twice if the backing filesystem exposes hard links but supplies zero IDs. Resolving symlinks does not resolve hard-link identity.

   Refuse files whose identity cannot be established, or use a reliable platform identity mechanism. Add a test exercising zero IDs with distinct hard-link paths. Confidence is high about the conditional bypass; whether a supported deployment exposes this combination requires checking its filesystem capabilities.

2. **packages/api/src/validate.ts:338 — factually wrong — medium — The count guard itself allocates memory proportional to unbounded input.**  
   A direct caller can supply `specParts` with millions of enumerable keys holding strings. Before returning the single `too-many` problem, `Object.values(...).filter(...)` allocates two arrays proportional to that input. Values of `undefined` still cause the first allocation but evade `partCount`; validation subsequently allocates `Object.keys` and produces a problem for every unknown key.

   This needs neither getters nor code execution inside the runtime. The HTTP limit mitigates HTTP requests, but does not protect the exported entry points described in the question.

   Validate the allowed part keys with bounded enumeration and stop immediately on excess or unsupported fields. Bound diagnostic production too. The original caller-owned object is already allocated; the defect is additional unbounded work and allocation during validation.

3. **packages/api/src/run.ts:617 — factually wrong — medium — `draft` is silently discarded for fields that name ordinary files.**  
   The common `parsed` helper excludes the string `'draft'` for **every** single-file field. Validation, however, accepts it as a pathname for supplied `acceptanceManifest` and spec parts.

   For example, supply `specParts.questions: 'draft'` and create a file named `draft` containing invalid JSON. The helper omits it, `parsedPart(undefined, ...)` returns without checking it, and the admitted questions artifact becomes `null`. A supplied acceptance manifest named `draft` likewise becomes absent. Missing files under those names also escape the read.

   Recognize the drafting sentinel only for fields that support drafting. Add tests for optional files literally named `draft`, including missing and malformed files. This is a demonstrated omission in the shown artifact-admission path; unrelated downstream admission requirements are not shown.

4. **packages/api/src/validate.ts:290; packages/api/src/run.ts:614 — factually wrong — medium — Sparse arrays bypass the required-list check.**  
   A direct caller can supply `spec: new Array(1)`. It is an array with nonzero length, but `forEach` visits no entries. Admission also visits none, and `flatMap` subsequently produces an empty supplied spec.

   This defeats the shown check that a required list names at least one file. TypeScript’s declared element type does not enforce density at runtime; this construction requires no overridden methods or hostile executable object.

   Reject holes or validate every numeric index, then require the validated list to contain entries. Add direct-entry-point tests. Confidence is high about the local validation bypass; the bundle does not establish whether another downstream guard rejects the empty admitted spec.

5. **packages/conformance/src/registry/admission-bounds.ts:84; packages/api/test/admission.test.ts:263 — factually wrong — medium — The assertions leave resource-control regressions undetected.**  
   These realistic changes would leave the shown tests passing:

   - Increase reader concurrency from four to 256.
   - Retain every successfully read buffer until admission finishes.
   - Remove the running-total stop condition, read everything, then return `too-large`.
   - Restore the previous overlay implementation that accumulates all buffers.
   - Read the oversized count fixture before returning its existing count refusal.

   The tests inspect final outcomes and artifacts left behind, not peak reads, buffer retention, or whether reads started before rejection. The nonexistent-name test also cannot distinguish “never read” from “attempted reads, then returned only the count error.”

   Add deterministic reader instrumentation for active reads, starts after threshold crossing, and zero reads for excessive counts. Test overlay sequencing and a later overlay refusal after an earlier write. Use allocation instrumentation or a focused retention test for memory. These are missing regression protections, not evidence that the current four-reader loop is broken.

6. **packages/conformance/src/registry/admission-bounds.ts:148 — factually wrong — low — Any case-probe error skips coverage successfully.**  
   The `stat(...).then(() => true, () => false)` probe treats every error as proof of case sensitivity. An access or I/O error therefore makes the assertion return successfully without exercising case aliases.

   Only the expected missing-path result should select the case-sensitive branch; unexpected errors should fail. Establish that the lowercase control file exists before interpreting the uppercase lookup.

7. **packages/conformance/src/registry/admission-bounds.ts:143 — a tradeoff I would have made differently — low — Diagnostic wording is mistaken for identity evidence.**  
   Requiring the message to contain `'spec'` does not prove that it names the first artifact: the *second* location, `artifacts.spec[...]`, already satisfies it. Conversely, a harmless structured diagnostic or wording change can fail the test despite correct duplicate rejection.

   Assert structured first/second artifact locations if identifying both is contractual. Otherwise assert the duplicate code and offending location without the substring heuristic.

The core byte accumulator looks sound: each completed read updates `total` synchronously, and any total above the limit refuses admission. Four reads can remain in flight, so physical bytes read can exceed 16 MiB by up to four per-file limits; **16 MiB is an accepted-payload ceiling, not a strict I/O ceiling**. Retaining only the seven possible parsed single-file buffers keeps payload retention constant rather than proportional to the artifact count.

Nonzero bigint device/inode identities correctly avoid numeric rounding and detect hard links across all named fields. The overlay hashes and writes the same buffer sequentially. However, its caller, `writeFiles`, and the body of `recorded` are absent: I cannot verify cleanup after partial writes, thrown errors, or all run-record persistence from this bundle.

The three new assertions are not wholly tautological: they invoke admission, require specific refusals, and include successful boundary controls. I found no demonstrated declaration-merging, generic-erasure, or module-augmentation bypass within the stated threat model. Sparse arrays are the concrete language-level issue here.

The adversarial framing is appropriate, with two qualifications: distinguish admitted payload bounds from peak allocation/I/O bounds, and distinguish executable outcome checks from evidence about resource use and cleanup. A strict guarantee about leaving no base requires reviewing and testing the missing cleanup caller.