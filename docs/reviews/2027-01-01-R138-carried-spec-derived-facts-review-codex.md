# External review of R138, codex, 2027-01-01

What was reviewed: R138's change. Spec drafts now record the stack facts the runtime derived, and the carried-spec admission check reads them. The triage is `2027-01-01-R138-carried-spec-derived-facts-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 pairs with gemini-1: a fact neither base derives is admitted. codex-2 pairs with gemini-2: gaps in the conformance entries' coverage. codex-3 pairs with gemini-2, part 4: the Vault-refusal loop counts any rejection.
- **Date:** 2027-01-01
- **Bundle:** `2027-01-01-R138-carried-spec-derived-facts-review-bundle.txt`, SHA-256 `824ca7f36cbc3dbae8165fab91cce7b0124194f1956013f8d4c3c09d4807b094` (the manifest's `bundleSha256`), base `aea4a619` (`reviewed/R135`), head `281649d2` (the unit branch's tip once the unit shipped). Every new file in full and every modified file as a function-context diff. Excluded by construction: `docs/decisions/R138.md`, `docs/decisions/README.md`, `docs/plan/R74-approved-spec.md` and `docs/plan/STATUS.md`. Prompt: `2027-01-01-R138-carried-spec-derived-facts-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project context and made no lookups. This is a self-report and cannot be checked independently.
- **Coverage, and any gap:** items 1, 2, 3, 4 and 6 are answered. Item 7 is answered only indirectly: codex-1 says the guarantee is narrower than the question assumed. Item 5, how the configuration could be satisfied without doing what it appears to do, came back empty.
- **Citations:** line numbers are positions on the new side of the bundle's diffs, not located repository lines.

---

BASE: reviewed/R135  
HEAD: 281649d2  
packages/vault/src/types.ts  
765490494ad8157df41679822a20fdff

I had no prior project context and performed no lookups. I reviewed the supplied bundle only.

- **[packages/api/src/carried-spec.ts:259](packages/api/src/carried-spec.ts:259) — unclear — high:** The broad adversarial question has an admitted case by design. If neither base derives a fact, `derivedMoved` accepts it, and `partMoved` has no new value to compare. A drafter can put `vitest`, `["npm","test"]`, and `tests` in the approved part while both bases have no supported framework or suite; carrying it over the new base succeeds although those requirements do not describe that base. This does not show that the new lost-fact check is broken. It shows that its guarantee is narrower than “carried requirements describe the repository.” Resolve by stating that narrower guarantee, or by adding evidence for facts the runtime cannot derive. **Confidence: high.**

- **[packages/conformance/src/registry/units/R138.ts:85](packages/conformance/src/registry/units/R138.ts:85) — factually wrong — medium:** The entries do not cover every earlier/new derivation combination. They start with all three facts derived, then test loss of the directory and loss of the framework after removing suites. For example, a change to `derivedMoved` that skips a missing `testCommand` whenever the new base still has a framework would leave these entries passing, yet admit a carry from a base with a test command to one whose framework remains and whose command is no longer derived. Add a case that removes the command while retaining the framework and suite, and cases with partially derived earlier facts. **Confidence: medium; confirm that `stackFacts` can derive a framework while returning a null command.**

- **[packages/conformance/src/registry/units/R138.ts:156](packages/conformance/src/registry/units/R138.ts:156) — unclear — low:** The Vault rejection assertion passes on *any* rejected promise. An unrelated storage failure or a harmless new validation rule could make every malformed-record case pass without exercising `isStackFacts`. Check the specific validation error, with a valid-record write as a nearby control. **Confidence: high.**

The production path for the stated **lost runtime-derived fact** property appears sound in the shown code: `readSpecDraft` records the base derivation, the Vault validates its shape, admission rejects a present malformed field, and `derivedMoved` rejects each earlier non-null/new null fact. An absent legacy field is refused when any new fact is null. I found no production fail-open exception path or tautological conformance assertion that independently passes regardless of the check. The casts and type predicates shown do not give the stated party control of Vault records; the tests’ casts only construct fixtures.