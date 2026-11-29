# External review of R80, codex, 2026-11-29

An external review of R80: the refusal of a security scan that could find nothing, a static-analysis scan that read none of its tree's source and a secret scan that does not report the secret the runtime seeds. It was triaged in `2026-11-29-R80-scan-could-find-nothing-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** all three of this review's findings were raised by gemini too: codex-1 with gemini-2, codex-2 with gemini-4, codex-3 with gemini-3. It raised none alone.
- **Date:** 2026-11-29
- **Bundle:** `2026-11-29-R80-scan-could-find-nothing-review-bundle.txt`, SHA-256 `5f164be244e61177dd111f4159293fc27ee73f138e3b7704cb19b1076f0ea372`, base `50dda4a` (`reviewed/R78`), head `6f66c69` (the unit as shipped, before the review files). It held every new file in full and every modified file as a function-context diff, the review tooling changes merged since the base among them; `docs/decisions/`, `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. Prompt: `2026-11-29-R80-scan-could-find-nothing-review-prompt.txt`.
- **Prior context and lookups:** it stated no prior project context and no external lookups, and that it did not execute the scanners. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3, 4, 6 and 7 were answered. Item 2 (tautological checks) was answered only for the scripted nightly rig, and item 5 (configuration satisfied without doing what it appears to) only through finding 3.
- **Citations:** line numbers refer to positions in the bundle's diffs, not the repository. Each finding was located by the construct it names.

BASE: reviewed/R78  
HEAD: 6f66c69  
scripts/run-external-review.ts  
7bda29353eed6e6e9a03b6fa029dd718

I have no prior project context. I performed no external lookups; this review uses the supplied bundle only. I did not execute the scanners.

1. **packages/api/src/scan.ts:146 — factually wrong — high — One scanned decoy satisfies coverage for an otherwise unscanned application.**

   `source.some((file) => read.has(file))` requires only one intersection, across every declared stack combined.

   Concrete construction: use fixed Python-only Semgrep rules and a tree containing both `package.json` and `pyproject.toml`. Put the application in `src/app.ts` and add a harmless `decoy.py`. A report listing only `decoy.py`, with no findings, passes. None of the TypeScript application needs to have been scanned. The tree author can make this construction without changing the rules.

   This correctly implements “none of the source files,” but that property is weaker than the stated protection against reading none of the code that matters or silently shrinking coverage.

   **Resolution:** require coverage of the expected source files, with explicit, trusted exclusions. At minimum, require coverage separately for each supported stack, although that still permits a decoy within each stack. Add mixed-stack and partial-coverage cases.

   **Confidence:** high.

2. **packages/adapters/src/detect.ts:196; packages/api/src/scan.ts:146 — factually wrong — high — Tree-controlled manifests can switch the coverage requirement off.**

   `stackSource` derives the extension inventory from manifests in the scanned copy. When it returns no extensions, `filesWith` returns no source files, and the `source.length > 0` guard permits an empty scanned list.

   Concrete construction: a tree containing `src/app.js` but no recognized manifest, scanned with the fixed Ruby rules used in the conformance fixtures. The JavaScript remains executable code, but the runtime treats the tree as holding no source requiring coverage. A completed empty report passes this mechanism.

   The added API test explicitly expects success for JavaScript without a manifest. This is an intentional acceptance case, not merely an untested corner.

   **Resolution:** inventory recognized source independently of manifest presence, and refuse unsupported or indeterminate coverage. Preserve trusted baseline stack requirements across verification so removing a manifest cannot remove an obligation.

   **Confidence:** high for `scanTree`. Whether another gate prevents every such tree from reaching every production entry point cannot be established from the supplied caller coverage; it does not make this scan-level check fail closed.

3. **packages/api/src/scan.ts:139 — factually wrong — high — A finding at the proof filename need not identify the seeded secret.**

   The proof predicate checks only `f.location.path === proof.file`. It does not check the matched secret’s fingerprint or rule. Consequently, a configuration can suppress the actual seeded secret while satisfying the proof with unrelated text in that file.

   Concrete configuration:

   ```toml
   [extend]
   useDefault = true

   [allowlist]
   regexes = ['''ghp_[0-9A-Za-z]{36}''']

   [[rules]]
   id = "token-label"
   description = "Token assignment label"
   regex = '''TOKEN='''
   ```

   This passes `gitleaksRulesProblem`. The allowlist suppresses both the runtime’s GitHub-shaped secret and a GitHub-shaped secret in the application. The custom rule matches the literal `TOKEN=` prefix in the runtime’s proof file. That finding satisfies the filename-only predicate and is subsequently removed. With an application token assigned under another name, the recorded findings can be empty.

   This is not a judgment about rule quality: the runtime claims to verify that its seeded **secret** was reported, but verifies only that **something at its filename** was reported.

   **Resolution:** declare and verify the expected proof fingerprint, including its rule and secret value, and remove only the verified synthetic finding. Add a real-scanner case where the actual proof token is allowlisted but its nonsecret prefix is reported.

   **Confidence:** high in the predicate defect; validate the configuration against pinned gitleaks 8.21.2 to confirm its exact allowlist behavior.

The following mechanisms are sound within narrower boundaries:

- `semgrepScanned` distinguishes a missing or malformed scanned list from an empty list. `unableToFind` refuses the former.
- `parseSemgrepReport` rejects reports containing errors rather than accepting their partial findings.
- Proof-name collision refusal and exclusive creation prevent an ordinary tree file at the exact reserved name from being overwritten and then silently filtered.
- Writing an empty `.semgrepignore` addresses the scanner’s fallback ignore list. The Docker assertion checks actual findings in the named directories, so deleting that replacement should break an executable assertion.
- Scanner execution and parsing exceptions become refusals. Unparseable reports become `findings: null`, not `[]`; whether every downstream consumer rejects that null is outside the shown implementation.

I found no applicable TypeScript escape hatch under the stated trust boundary. Forging a `SecurityScanner` through casts or declaration merging would require control of trusted runtime components, which the prompt excludes.

The scripted nightly provider manufactures a proof finding without checking whether the proof file exists. Those scripted tests therefore cannot establish proof seeding. However, the new real-scanner assertions exercise that capability independently, so this is a limitation of those mocks rather than evidence that the entire capability check is tautological.

The adversarial framing is appropriate. Its central distinction should be made explicit: **a scanner demonstrated activity** is weaker than **the scanner covered the application with the required capabilities**. The current existential checks establish the former; the stated invariants require stronger evidence of the latter.