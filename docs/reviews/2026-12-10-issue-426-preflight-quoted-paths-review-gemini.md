# External review of issue-426, gemini, 2026-12-10

The nightly cross-family review of PR #430 (closes #426), which makes preflight read changed paths with git's `-z` option from standard output alone, runs the entry-choosing step for a change outside every workspace package, and names those files in the step's note. The triage of both reviews is `2026-12-10-issue-426-preflight-quoted-paths-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition. The pre-run listing is the manifest's `cleanRoom`, `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for, and not a name Google's API service reported. Nothing was billed.
- **Cross-family agreement:** gemini-1 was raised by codex too (codex-1), gemini-2 by codex (codex-3), gemini-3 by codex (codex-5), and gemini-8 by codex (its boundary point as codex-6, its exact-prose point as codex-7); gemini-7 was mentioned in codex's closing prose. gemini-4, gemini-5 and gemini-6 were raised by gemini alone.
- **Date:** 2026-12-10
- **Bundle:** `2026-12-10-issue-426-preflight-quoted-paths-review-bundle.txt`, SHA-256 `153916cb7762962e5f9bfcc6fc55aed530a2b4a60d91cdc73bac2063476b939d` (the manifest's `bundleSha256`), base `c45c2a7` (the merge base of PR #430 with `v2`; this work has no `reviewed/` tag of its own, since it is a tooling fix with no unit), head `460f317` (the tip of `agent/issue-426` as the nightly issue agent opened it). It held `scripts/local-check.ts` and `scripts/test/local-check.test.ts`, each as a function-context diff; nothing under `docs/decisions/`, `docs/reviews/`, or `docs/plan/` changed in the range, so nothing was excluded. Prompt: `2026-12-10-issue-426-preflight-quoted-paths-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated it had no prior context and performed no lookups. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 2, 3 and 5 answered through the numbered findings; item 4 answered (no escape hatches found); item 6 answered (four mechanisms assessed sound); item 7 answered (right for the path-reading half, partly mismatched for the note half, where the question is whether a reader of the log is told the truth).
- **Citations:** Line numbers are positions on the new side of the bundle's diffs, not located repository lines; each was resolved against the named construct during triage.

---

c45c2a7
460f317
scripts/test/local-check.test.ts
cf15dabe0f00767eda8e4e5bb78c890a

Prior context: none. Lookups performed: none.

---

### Findings

1. **`scripts/local-check.ts:747` — factually wrong — high**
   - **Issue (bypass / fails open):** `changedPaths` runs `git diff --name-only <mergeBase> -z` without `--no-renames`. With git's default rename detection (`diff.renames=true`), moving a file out of a workspace package (e.g., `git mv packages/api/test/security.test.ts docs/security.test.ts`, or deleting it and creating a similar file outside the package) causes `git diff --name-only` to emit **only** the destination path (`docs/security.test.ts`). The source package (`packages/api`) never reaches `changedPackages`, so its tests are skipped and no conformance entries for it are chosen; `choiceNote` only reports one file outside every workspace package, with no indication that `packages/api` lost a file (violating the "shrunken test suite is a refusal" invariant as well).
   - **Resolution:** Pass `--no-renames` to `git diff` (`['diff', '--no-renames', '--name-only', mergeBase]`) so both the deleted source path and the added destination path are emitted.

2. **`scripts/local-check.ts:409,742` — factually wrong — medium**
   - **Issue (log/note spoofing):** Reading paths with `-z` removes git's quoting not only for non-ASCII UTF-8, but also for ASCII control characters (`\r`, `\n`, `\x1b` ANSI escapes), which are legal in POSIX filenames. `choiceNote` interpolates `outside.slice(0, NAMED_OUTSIDE).join(', ')` directly into the printed note. A contributor-controlled filename outside every package containing `\r` or ANSI cursor/erase sequences (e.g., `\x1b[2K\r...`) can visually overwrite or obscure `NONE CHOSEN:` and the outside-package warning in a terminal, or inject forged lines via `\n`.
   - **Resolution:** Escape control characters (at minimum `[\x00-\x1f\x7f]` / ANSI escapes) when formatting paths for display in `choiceNote` (while keeping raw paths for prefix matching).

3. **`scripts/test/local-check.test.ts:194-213` — factually wrong — medium**
   - **Issue (tautological under common host config & untested #426 requirements):**
     - `git init` inherits the runner's global/system git config. If `core.quotepath=false` is set globally, this test passes even if `-z` is completely removed from `gitPaths`.
     - Several core properties of the #426 reader change are untested and can be broken while all tests still pass: (a) switching `gitPaths` from `ran.stdout` back to `ran.output` (nothing triggers a `git` stderr warning), (b) reverting `Buffer.concat(out).toString('utf8')` to chunk-by-chunk decoding (45 bytes arrives in one chunk), and (c) removing the `ran.status !== 0` throw so git errors fail open as `[]` (no test passes a bad ref/cwd).
     - Conversely, `expect(paths).toEqual([...])` on line 208 is order-sensitive, so a harmless refactor (e.g., sorting or deduplicating `changedPaths`) would break it.
   - **Resolution:** Set `git('config', 'core.quotepath', 'true')` (and/or isolate git config via env) in the temp repo; add a filename with a character git quotes even when `core.quotepath=false` (e.g., a tab or quote on POSIX); add tests for `changedPaths` throwing on a nonexistent ref, for stderr noise not leaking into `gitPaths`, and compare `paths` order-independently (or document sorted order).

4. **`scripts/local-check.ts:389-391,457` — a tradeoff I would have made differently — low**
   - **Issue (fails open on omitted optional fields):** `outside` is optional on both `ChoiceInputs` (line 457) and `Choice` (line 391), and `own` is optional on `Choice` (line 389). A caller of `chooseEntries` or `choiceNote` that forgets to pass `outside` silently defaults to `[]`, omitting outside-package files from the note with no compile-time error. A caller of `choiceNote` that passes `outside` with `named: []` and omits `own` hits `choice.own === 0` -> `false`, falsely reporting `no workspace package but @olympus-ai/conformance changed`.
   - **Resolution:** Make `outside` required on `ChoiceInputs` and both `own` and `outside` required on `Choice` (updating existing unit-test call sites once).

5. **`scripts/local-check.ts:498-501,512-514` — unclear — low**
   - **Issue (inconsistent state / fails open):** `Changed` takes both `gate: boolean` and `own: number`. If a caller passes `{ named: [], gate: false, own: 2, outside: [] }`, `choosingFor` returns `null` and skips the step despite `own > 0`; if `{ gate: true, own: 0 }`, it emits `0 changed file(s) of @olympus-ai/conformance`. In `preflight`, `gate` is derived from `changedPackages` (`pkg.dir`) while `own` is derived from `CONFORMANCE_DIR`; if those ever diverged, `gate` and `own.length > 0` would disagree.
   - **Resolution:** Drop `gate` from `Changed` and derive it from `own > 0` (or assert consistency).

6. **`scripts/local-check.ts:747` — factually wrong — low**
   - **Issue (duplicate paths):** If a tracked file is removed from the index (`git rm --cached <file>`) and modified on disk, it is reported by both `git diff --name-only <mergeBase> -z` and `git ls-files --others --exclude-standard -z`. `changedPaths` concatenates both lists without deduplication, double-counting the file in `outside.length` / `own.length` and repeating its name in `choiceNote`.
   - **Resolution:** Deduplicate in `changedPaths`: `[...new Set([...diffPaths, ...untrackedPaths])]`.

7. **`scripts/test/local-check.test.ts:229,230,235,236,242,246,252,257,262` — factually wrong — low**
   - **Issue (stated invariant violation):** The newly added tests contain `@olympus-ai/...` (Mount Olympus, a Greek mythological name), violating the stated invariant ("No Greek mythological names appear in code — not in types, paths, config keys, or policy fields"). Confidence: high that the name is Greek mythological; note that it appears to be the repository's pre-existing package scope (as `CONFORMANCE` resolves to `@olympus-ai/conformance`), so this is likely inherited rather than newly introduced.
   - **Resolution:** Rename the workspace scope if the invariant applies to package names, or clarify the scope of the invariant.

8. **`scripts/test/local-check.test.ts:227-275` — a tradeoff I would have made differently — low**
   - **Issue (brittle exact-string assertions & untested boundary):**
     - All `choosingFor`, `choiceNote`, and `chooseEntries` tests assert the exact full formatted prose string. Any harmless wording change (e.g., singular/plural `1 changed file` vs `1 changed file(s)`, punctuation) breaks 6+ tests at once, encouraging rote copy-paste updates.
     - The `NAMED_OUTSIDE = 5` boundary (`outside.length > NAMED_OUTSIDE` at `scripts/local-check.ts:408`) is tested at 1, 3, and 7 files, but not at 5; changing `>` to `>=` (producing `... and 0 more`) passes every test.
   - **Resolution:** Add a boundary test with exactly 5 outside files, and consider asserting key semantic invariants (presence of `NONE CHOSEN`, counts, named files, absence of `CONFORMANCE`) rather than duplicating the full boilerplate string in every test.

---

### Language Escape Hatches (Check 4)

None found in the diff: no `any`, `unknown`, type assertions (`as`), declaration merging, module augmentation, or unsafe type predicates were introduced.

---

### Mechanisms Assessed as Sound

- **`run` (`scripts/local-check.ts:628-636`):** Collecting `child.stdout` chunks in a `Buffer[]` and decoding once on `close` with `Buffer.concat(out).toString('utf8')` prevents split multi-byte UTF-8 corruption and isolates `stdout` from `stderr`, while preserving `output` for existing callers. Mapping `code ?? 1` ensures signal-killed processes do not return status `0`.
- **`gitPaths` (`scripts/local-check.ts:739-743`):** Using `-z`, throwing on `ran.status !== 0` (fail closed), and splitting `ran.stdout` on `'\0'` eliminates git path quoting and stderr pollution.
- **`outsidePackages` (`scripts/local-check.ts:587-589`):** Normalizing `\` to `/` and checking `path.startsWith(\`${pkg.dir}/\`)` avoids directory-prefix collisions (e.g., `packages/apix` vs `packages/api`).
- **`choiceNote` & `chooseEntries` core branching (`scripts/local-check.ts:406-424,491`):** Appending `stray` to both the `chosen > 0` and `chosen === 0` return paths and distinguishing `own === 0` from conformance-only changes accurately covers the intended branches when all fields are supplied.

---

### Framing Assessment (Check 7)

The adversarial framing ("how does a changed file get through preflight without tests/entries running and without the note saying so?") is **well-suited to the path-reading half** of #426 — it directly surfaces the `git diff --name-only` rename-detection bypass (`--no-renames` missing), which affects even non-malicious refactors.

It is **partially mismatched for the outside-package half** of #426. Because preflight is explicitly designed to *pass* (exit 0) on outside-package changes and only print a note, an automated agent taking the easiest path does not need to fool the note — exit 0 already satisfies it. For that half, the right question is **human/downstream observability**: whether the note is unambiguous, complete, and resistant to spoofing (e.g., control characters in filenames, omitted optional fields) for whoever reads the log afterward.
