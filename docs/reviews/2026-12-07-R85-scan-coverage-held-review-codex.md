# External review of R85, codex, 2026-12-07

A review of R85 (a security scan's coverage is held to what the tree holds,
rule by rule and path by path) by the Codex family, from the bundle alone.
Each finding is verified in the companion file
`2026-12-07-R85-scan-coverage-held-triage.md`. Everything below the rule is
the reviewer's reply as the runner wrote it, unedited.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded
  approval policy `never`, in an empty scratch working directory and a
  scratch config home holding only `auth.json`, with an environment of
  `CODEX_HOME` alone. The pre-run listing of both is the manifest's
  `cleanRoom`.
- **Cross-family agreement:** codex-2 was raised by Gemini too (gemini-4).
  codex-1 and codex-3 were raised by Codex alone.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R85-scan-coverage-held-review-bundle.txt`, SHA-256
  `d8f41a0298aabc8914c95296206c4dae81426c7685b0467b0a9a6e13e75023d4`, base
  `26c825b` (`reviewed/R43`), head `33fa477` (the unit branch with v2 merged
  in). It held every new file in full and every modified file as a diff
  showing each changed function whole, 26 sections. The decision records,
  earlier reviews, the plan and the lockfile were excluded. Prompt:
  `2026-12-07-R85-scan-coverage-held-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project
  context and made no external lookups, and that it could run no command, so
  its findings are from reading. This is a self-report and cannot be checked.
- **Coverage, and any gap:** items 1, 2, 3, 4, 6 and 7 were answered. Item 5,
  ways the configuration can be satisfied without doing what it appears to
  do, was not answered under its own heading; the reply's notes on rule
  splitting and default-rule ids touch it. Silence on it is not a clearance.
- **Citations:** line numbers refer to positions in the bundle and are hints.
  Each finding was located by the function it names.
- **Ingestion and echo:** 86,510 input tokens reported by the local Codex
  process against a floor of 55,183; all four bundle markers echoed.

---

BASE: reviewed/R43  
HEAD: 33fa477  
packages/conformance/src/registry/security.ts  
3da40004616097e47b37fca7d5ca3f55

I had no prior project context and performed no external lookups. I reviewed the bundle supplied in the prompt. Local command execution was blocked, so these are source-review findings, not reproduced scanner runs.

1. **packages/api/src/scan.ts:380 — factually wrong — high — Scanner omissions become permission to omit language coverage.**

   `uncovered` accepts a source file read only by text rules when the runtime’s language probe does not list it.

   **Construction:** pin a TypeScript language rule plus an unrestricted regex rule matching `zzzneverzzz`. Put executable code in `payload.mts` or `payload.TS`. Alternatively, use an extensionless Node script without its executable bit and invoke it through `node`. Under the scanner behavior described in the supplied bundle, the language probe omits these files, the regex scan lists them, and the scan succeeds without a rule of their language reading them.

   This directly contradicts the stated property that agent-controlled names and modes cannot remove language coverage. It is an intentional implementation exception, but the requested invariant does not permit that exception.

   **Resolve:** refuse source files lacking language coverage, or scan a normalized copy under the appropriate language while preserving original-path attribution. A probe’s omission must not authorize weaker coverage.

   The assertions explicitly preserve this hole: `HELD_TO_ITS_LANGUAGE` accepts `.mts`/`.cts` text coverage. Its extensionless-script fixture is made executable, leaving the mode-based bypass untested.

2. **packages/adapters/src/security.ts:369 — factually wrong — high — Valid `env` arguments can hide an extensionless source script.**

   The interpreter detector skips option tokens but does not consume their arguments.

   **Construction:** create executable `bin/task` beginning with:

   ```text
   #!/usr/bin/env -S -u NODE_OPTIONS node
   ```

   followed by JavaScript. The detector selects `NODE_OPTIONS` as the command and returns false. With TypeScript-only rules and an ordinary covered `.ts` file elsewhere, `bin/task` is absent from the runtime’s source obligations. No text rule is needed to cover for it.

   **Resolve:** parse supported `env` syntax, including arguments to options and `-S` splitting, and refuse ambiguous interpreter declarations instead of classifying them as non-source. Add an actual extensionless-script scan assertion for this construction.

   Confidence is high in the detector error; executable behavior should be confirmed on the target environment’s `env`.

3. **packages/api/src/scan.ts:313 — factually wrong — high — Secret-path coverage explicitly excludes symlinks.**

   `entriesOf` collects links, but `proveEveryPath` removes every link before establishing its obligations. `copyScanned` preserves links, so no later conversion makes their contents ordinary scanned files.

   **Construction:** add a non-source symlink such as `credentials.json`. Its path receives no proof and cannot appear in `unproved`. A particularly relevant case is a symlink whose target string contains a token: Git stores that target string as the link’s content, but this mechanism neither seeds that path nor materializes the target string for scanning.

   Thus the “every file path” assertion excludes an agent-controlled file mode. Source-extension link checks do not protect a `.json` link.

   **Resolve:** refuse links for secret scanning, or scan their stored target bytes as regular files under runtime-controlled names, with original-path mapping. Prove that representation too.

   Confidence is high in the coverage exclusion. Confirm the pinned gitleaks behavior for dangling and ordinary symlinks to establish the exact clean-result reproduction; the bundle supplies no executable assertion for either case.

The adversarial framing is appropriate, but the implementation enforces a weaker contract than the question states. In particular, “a language rule cannot read this representation” currently permits text coverage. That exception is consequential because the agent controls the representation.

Several mechanisms are sound within narrower boundaries:

- Separating text rules from language rules prevents a broad regex rule from covering an ordinary `.ts` file excluded by the language rules.
- For regular files, requiring the proof fingerprint at each path defeats the demonstrated unconditional path allowlists. Moving default-hidden files and re-proving their replacement paths is meaningful protection.
- Rejecting default-rule ID replacement and nonempty `disabledRules` directly protects against those configuration mechanisms.
- Missing scanned-file lists and failed proof reports produce refusals. An invalid actual-scan report produces `findings: null`, not `[]`; the shown nightly consumer refuses it.

I found no demonstrated tautological assertion or exception-to-pass path in the changed assertions. Their limits are nevertheless important:

- **`decisions.ts:231`:** updating the driver sandbox ordinal and increasing the timeout does not itself weaken the asserted decision behavior.
- **`nightly.ts:134`:** the provider synthesizes proof findings from seeded bytes and ignores scanner rules. It cannot establish scanner/configuration correctness; that requires the real-image assertions. The changed deny-all assertion still checks both sandboxes.
- **`scan-coverage.ts:70`:** removing the separate stack-tree scenario is consistent with removing manifest-based source classification. Its positive cases still accept the language-coverage exception identified above.
- **`scanning.ts:267`:** removing the `stack` argument does not weaken the shown comparisons. Unexpected refusals still throw, and malformed reports are distinguished from empty findings.
- **`scan-held.ts`:** the real-image negative cases and finding-bearing controls are useful, but deleting handling for `env` option arguments or continuing to exclude secret-scan symlinks leaves its fixtures passing.

I found no in-scope TypeScript cast, declaration-merging, augmentation, generic-erasure, or type-predicate bypass. Replacing trusted runtime components through such techniques would require control explicitly excluded by the threat model.