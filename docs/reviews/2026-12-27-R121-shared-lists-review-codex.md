# External review of R121, codex, 2026-12-27

The external review of R121 (Two units in flight do not conflict in the status file, the decisions index, or the registry's lists), by the OpenAI family. The triage is `2026-12-27-R121-shared-lists-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-1 = gemini-2 (files under `units/` the gather does not load); codex-3 = gemini-6 (the loose `isAssertion`); codex-5 = gemini-3, part 1 (the test's gather detection); codex-6 = gemini-4 (working rule 8). Raised by codex alone: codex-2, codex-4.
- **Date:** 2026-12-27
- **Bundle:** `2026-12-27-R121-shared-lists-review-bundle.txt`, SHA-256 `b74ea36b335e64c7f9b06ce3d24186a91935d337893987d69b368e085b5e3553` (the manifest's `bundleSha256`), base `aa85ba73` (`reviewed/R132`), head `89c203e9` (R121's branch tip at ship). It holds 22 sections: the R121 changes to `scripts/`, `packages/conformance/`, `CONTRIBUTING.md` and the changeset, plus the `CLAUDE.md` edit from amendment #528, which rode in the range. Left out by construction: `docs/decisions/`, `docs/plan/` (so the generated `STATUS.md` itself) and `docs/reviews/`. Prompt: `2026-12-27-R121-shared-lists-review-prompt.txt`.
- **Prior context and lookups:** the reviewer reported none used and no lookups. This is its own report and cannot be checked independently.
- **Coverage, and any gap:** items 1 to 5 are answered across the six findings. Item 6 is answered in the paragraph after them. Item 7 is answered in the closing paragraph, on what layout checks can and cannot prove about an assertion.
- **Citations:** the links name a scratch path on the runner's host. Line numbers are positions in the bundle's sections, not in the repository, and are hints.

---

BASE: reviewed/R132  
HEAD: 89c203e9  
scripts/unit-status.ts  
2dbea5d5ee341face0786258a3ae0456

Prior context: none used. Lookups: none.

1. **[packages/conformance/src/registry/units.ts](/C:/Users/Mike/AppData/Local/Temp/factory-codex-scratch-Od2e93/work/packages/conformance/src/registry/units.ts:9)** — factually wrong — **high** — The gather sees only direct `units/*.ts` matches. Put a valid `ENTRIES` export in `units/R121/entries.ts` or `units/R121.tsx`: neither is loaded, and the directory comparison test also filters for direct `.ts` files. Its assertion is absent without a gather failure. Scan the directory recursively for unsupported files and refuse them, or constrain additions to the supported path with an independent check.

2. **[scripts/test/unit-status.test.ts](/C:/Users/Mike/AppData/Local/Temp/factory-codex-scratch-Od2e93/work/scripts/test/unit-status.test.ts:220)** — factually wrong — **medium** — `placed()` always tests two newly appended **R** units. A layout that puts filler rows and index anchors only under R units passes this assertion and its removal controls, while two neighbouring F, P, or I units in the real files conflict. Test neighbouring IDs from each unit family already in the decomposition, using the committed layout.

3. **[packages/conformance/src/kit/units.ts](/C:/Users/Mike/AppData/Local/Temp/factory-codex-scratch-Od2e93/work/packages/conformance/src/kit/units.ts:31)** — unclear — **medium** — `isAssertion` accepts any object with a string `id` and `kind: 'local' | 'external'`. A unit can use a cast to place `{ id: 'I5.example', kind: 'local' }` in `ENTRIES`; the gather accepts it without establishing that it can execute. Whether the *whole gate* then refuses it depends on registry validation not shown here. Confirm that validation checks every required field and add a malformed-entry test at that boundary. Confidence: high for the gather bypass, unresolved for the gate outcome.

4. **[scripts/unit-status.ts](/C:/Users/Mike/AppData/Local/Temp/factory-codex-scratch-Od2e93/work/scripts/unit-status.ts:237)** — factually wrong — **low** — `parseIndex` checks only the first four marker occurrences and preserves everything outside their blocks as prose. A second record-looking line outside the blocks can coexist with the canonical line and pass `check`, leaving a misleading extra index entry. Refuse duplicate markers and record-shaped lines outside the blocks.

5. **[scripts/test/unit-status.test.ts](/C:/Users/Mike/AppData/Local/Temp/factory-codex-scratch-Od2e93/work/scripts/test/unit-status.test.ts:214)** — factually wrong — **low** — The negative registry control relies on the exact string `    ...UNIT_ENTRIES.I5,`. A harmless indentation or equivalent syntax change leaves the gather in place, so that control fails for an unrelated formatting reason and invites weakening the test. Build the negative fixture from parsed code or test the registry files directly.

6. **[CLAUDE.md](/C:/Users/Mike/AppData/Local/Temp/factory-codex-scratch-Od2e93/work/CLAUDE.md:63)** — unclear — **medium** — The revised rule bars a session from *performing* publication, including through another workflow. It does not require the maintainer’s approval to change `release-pack.ts`, the release workflow, or package contents that determine the eventual tarball. If approval is meant to cover *what* is published, require review of the release artifact or its packaging changes as well. The direct publication ban itself is clear.

The ordinary direct `.ts` gather, its per-invariant spread, the static walk of the literal glob’s matched files, and the status/index byte comparison appear sound for the files they actually cover. I found no thrown error or skipped test in the shown paths that turns into a pass. The filesystem-versus-glob test is not tautological, though it shares the gather’s direct-`.ts` boundary.

The adversarial framing is too strong for assertion **meaning**: a party allowed to author an executable registry entry can supply a passing assertion that does not fail when its claimed capability is deleted. Layout and enumeration checks can catch omissions; proving that deletion makes an assertion fail requires a separate behavioral check, such as a targeted mutation test.