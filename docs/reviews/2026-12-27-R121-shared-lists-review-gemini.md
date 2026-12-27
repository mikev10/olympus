reviewed/R132
89c203e9
scripts/unit-status.ts
2dbea5d5ee341face0786258a3ae0456

Prior context: none. Lookups performed: none.

---

### Findings (ordered by severity)

#### 1. `packages/conformance/src/registry/evaluation.ts:301-307` — factually wrong — **high**

**Bypass:** `globbed()` uses `readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))`. In Node.js, `Dirent.isFile()` returns `false` for symbolic links (even when the link target is a regular `.ts` file). Vite's `import.meta.glob` (backed by `tinyglobby`/`fast-glob`) follows symbolic links by default.

**Concrete construction:** A pull request adds a symlink at `packages/conformance/src/registry/units/R999.ts` pointing either to a sibling file inside `conformance` that has a top-level value import of `@olympus-ai/vault`, or directly to a file outside `packages/conformance/` (e.g., `../../../../vault/src/index.ts`).
- At evaluation time, Vitest's compiled `import.meta.glob('./units/*.ts', { eager: true })` follows the symlink and eagerly loads the target module.
- `globbed()` silently drops the symlink because `entry.isFile()` is `false`, so `closureProblems()` never queues or inspects it and reports `[]` (pass).
- Even if `units/` itself were a symlink pointing outside `packages/conformance/`, `resolve()` does not dereference symlinks, so `key.startsWith(inside)` in `closureProblems()` would still pass.

**Resolution:** Treat any `entry.isSymbolicLink()` inside a globbed directory as a refusal (fail closed), and check `realpathSync(directory)` against `realpathSync(inputs.conformanceDir)` so a symlinked directory cannot escape the package boundary.

---

#### 2. `packages/conformance/test/kit/units.test.ts:53-58` — factually wrong — **medium**

**Tautological check / silent drop:** The test `'every file in the directory is gathered, so the glob and the directory cannot drift apart'` runs its *own* `import.meta.glob('../../src/registry/units/*.ts', { eager: true })` rather than checking what `src/registry/units.ts` actually gathered.
- **Concrete construction 1:** If `src/registry/units.ts` is changed to `import.meta.glob('./units/R120.ts', { eager: true })` (or filters `modules`), this test still passes, and the following test (`each invariant asserts every entry gathered for it`, lines 60-66) also passes because it only iterates `UNIT_ENTRIES` and asserts R120's ID is present. Every unit added after R120 is silently dropped from the registry.
- **Concrete construction 2:** Both `import.meta.glob('./units/*.ts')` and `readdirSync(...).filter((name) => name.endsWith('.ts'))` ignore subdirectories (e.g., `src/registry/units/R122/index.ts`) and non-`.ts` files (e.g., `R122.mts`). A misfiled unit in a subdirectory or with a `.mts` extension is silently ignored by both the gather and the test, leaving its assertions absent.
- Relatedly, `gatherUnitEntries({})` in `packages/conformance/src/kit/units.ts:48` returns empty arrays without throwing when given an empty module map (fails open if the glob ever matches nothing).

**Resolution:** Have `src/registry/units.ts` expose the set of gathered module paths (or have `gatherUnitEntries` return `{ entries, files }` and refuse an empty `modules` map), and in `units.test.ts` compare `src/registry/units.ts`'s actual gathered filenames against the *unfiltered* `readdirSync` of `src/registry/units/` (refusing any subdirectory or non-`.ts` entry).

---

#### 3. `scripts/test/unit-status.test.ts:229-230,285-295,306-321` — factually wrong / tradeoff I would have made differently — **medium**

**Passes while the property is false, and fails on harmless changes:**
1. **Only `i5.ts` is checked, via a brittle substring match:** `scenario()` only reads `packages/conformance/src/registry/i5.ts` and decides whether the gather is active via `i5.includes('    ...UNIT_ENTRIES.I5,')` (line 286).
   - *Passes while false:* Removing `...UNIT_ENTRIES.I1` from `i1.ts` (or any of `i1.ts`–`i4.ts`, `i6.ts`–`i10.ts`) leaves all four tests passing, even though two neighbouring units adding assertions to that invariant would conflict in the real repository. Even in `i5.ts`, commenting the line out as `//     ...UNIT_ENTRIES.I5,` still satisfies `i5.includes(GATHER)`.
   - *Fails on a harmless change:* Reformatting `i5.ts` (e.g., changing 4-space indentation to 2 spaces, dropping the trailing comma, or putting `...UNIT_ENTRIES.I5` on the same line as `assertions: [`) makes `i5.includes(GATHER)` false, forcing `scenario({})` down the non-gather branch and failing the test with a merge conflict.
2. **Merged output is not validated against `unit-status` checks:** Lines 318-321 only check two `.toContain(...)` substrings on the concatenated `STATUS.md` and `README.md` from `merge(first, second)`. A layout change that causes git to merge cleanly into an invalid state (e.g., duplicate lines, missing filler row, misplaced index entry) would pass `.toContain(...)` while failing `unit-status.ts check`.
3. **Environment-sensitive `git()` helper (line 253, 306-307):** `git()` concatenates `ran.stdout + ran.stderr`, and line 307 passes `tree.out.trim()` directly to `git show <oid>:<path>`. Any benign git stderr message (e.g., a hint or system gitconfig warning) corrupts the OID and breaks the test. Also, `removed.fillers` and `removed.anchors` (lines 258-259) hardcode the exact comment strings (`| <!--` and `/^<!-- [A-Z]\d+[ab]? -->$/u`), so a harmless format change to either separator breaks the negative tests.

**Resolution:** Check every `i1.ts`–`i10.ts` (verifying `...UNIT_ENTRIES.<id>` via AST or whitespace-tolerant non-comment match, or checking all 10 files in `scenario`), run `problemsOf` and `indexProblems` on the merged `STATUS.md` and `README.md` trees in both merge orders, and keep `stdout` separate from `stderr` in `git()`.

---

#### 4. `CLAUDE.md:62` — unclear / factually wrong — **medium**

**Bypass of working rule 8 as written:** The widened rule now reads:
> A session never pushes a `v*` tag, never approves a deployment to the `npm` environment, and never runs `npm publish`, `npm unpublish`, `npm dist-tag` or `npm deprecate`, or publishes by any other command or workflow.

The new catch-all (`"or publishes by any other command or workflow"`) closes alternative publishing paths (`pnpm publish`, `changeset publish`, `gh workflow run release.yml`), **but does not widen the other registry- and release-mutating actions**. A session following the literal wording is not barred from changing what is published via:
- `pnpm dist-tag` / `yarn npm tag` / direct npm registry API calls (e.g., moving `latest` to an already-published prerelease);
- `pnpm unpublish`, `npm undeprecate`, `npm access`, or `npm owner` (changing visibility, deprecation, or who can publish);
- `gh release create` / `gh release edit` / `gh release upload` (creating a tag/release or altering published release assets on GitHub).

**Resolution:** Widen the catch-all to cover all registry and release mutations, not only publishing — e.g.: `"never runs npm publish, npm unpublish, npm dist-tag, or npm deprecate, and never publishes, unpublishes, re-tags, deprecates, or alters a package or release by any other command, API, or workflow."`

---

#### 5. `packages/conformance/src/registry/evaluation.ts:303` — factually wrong — **low**

**Fails open on missing glob directory:** `if (!existsSync(directory)) return [];` silently treats a nonexistent glob target directory as matching zero files. By contrast, `resolveRelative` (line 352) reports a problem when a static import resolves to no file. A typo in a glob path would pass the isolation check without error.

**Resolution:** Report a problem in `closureProblems()` when a glob's target directory does not exist (or matches no `.ts` files).

---

#### 6. `packages/conformance/src/kit/units.ts:36-38` — unclear — **low**

**Escape hatch (loose type predicate):** `isAssertion` narrows `unknown` to `Assertion` by checking only `isRecord(value) && typeof value.id === 'string' && (value.kind === 'local' || value.kind === 'external')`. Because `import.meta.glob` returns `Record<string, unknown>` and `defineUnitEntries` is optional, a unit file exporting `export const ENTRIES = { I5: [{ id: 'I5.stub', kind: 'local' }] }` (missing `run`, `title`, `level`, or `package`/`file`) passes `gatherUnitEntries` with a forged `Assertion` type. (Confidence: medium that downstream `evaluateRegistry` or the runner catches this before a green run, since `evaluateRegistry` is not in the bundle; verify against `evaluateRegistry`.)

**Resolution:** Check the required shape for each `kind` in `isAssertion` (`title`, `level`, and `run` for `local`; `title`, `level`, `package`, `file` for `external`).

---

#### 7. `scripts/unit-status.ts:226,228` — unclear — **low**

**Self-inconsistency on split units beyond `b`:** `INDEX_ANCHOR` (`/^<!-- ([A-Z]\d+[ab]?) -->$/u`) and `RECORD_STEM` (`/^([A-Z]\d+[ab]?)\.md$/u`) — and `UNIT_FILE` in `packages/conformance/src/kit/units.ts:30` — only allow a trailing `a` or `b`. If a unit in `DECOMPOSITION.md` is ever split into a third part (`R5c`), `renderIndex()` emits `<!-- R5c -->`, which `parseIndex()` then rejects as `"a line the index does not read"`.

**Resolution:** Derive or share the unit-id pattern with `parseUnits()` (or allow `[a-z]?`).

---

### Assessment of Sound Mechanisms

- **`scripts/unit-status.ts` (`render`, `fillerRow`, `parseIndex`, `renderIndex`, `indexProblems`, `listedProblems`):** Sound for its stated property. Every unit row in `STATUS.md` is separated by a unique, unchanged filler row (`| <!-- <id> --> | | | | |`), and `problemsOf` enforces byte-for-byte equality with `render()`. In `docs/decisions/README.md`, `parseIndex` rejects unreadable lines, mismatched link labels/targets, wrong-block entries, and duplicates; `listedProblems` enforces a bijection between `docs/decisions/` (minus `README.md`) and indexed lines; and `indexProblems` enforces byte-for-byte equality with `renderIndex()`. An index that drops a record, omits an anchor, or places a line under the wrong unit cannot pass `check`.
- **`packages/conformance/src/kit/units.ts` (`gatherUnitEntries` validation of exports, keys, and invariant prefixes):** Aside from the empty-`modules` and `isAssertion` gaps noted above, the core validation is sound: non-unit filenames, extra or missing exports, non-invariant keys, empty invariant maps/lists, and assertions whose ID prefix does not match the invariant key are all collected and thrown rather than skipped.
- **`packages/conformance/src/registry/evaluation.ts` (glob pattern restriction in `loadsOf`):** Restricting `import.meta.glob` to a literal `./<dir>/*.ts` pattern (with `[\w-]+` segments preventing `..`) and walking matched files even when the glob appears inside a function (`atLoad: false`) is a sound design; only the filesystem expansion in `globbed()` has the symlink and missing-directory gaps above.

---

### Assessment of the Framing

The adversarial framing is the right question for `evaluation.ts` and `kit/units.ts`, because both are part of the conformance gate (I5/I8) where a silently skipped file or dropped assertion directly invalidates the gate.

For `scripts/unit-status.ts` and the scratch-repository test in `scripts/test/unit-status.test.ts`, the adversarial framing is only half the story: `STATUS.md` and `docs/decisions/README.md` are parallel-workflow coordination files, not security boundaries, and a party gains nothing by inducing a merge conflict. The sharper question there is the maintenance/drift one you also asked: which realistic changes leave the test green while real branches conflict (e.g., removing the gather from `i1.ts`–`i4.ts` or `i6.ts`–`i10.ts`), and which benign edits break the test (e.g., reformatting `i5.ts`) and create pressure to weaken it.

For `CLAUDE.md`, reviewing the prose for literal-compliance loopholes is useful because coding sessions follow instructions literally, but it is worth keeping in mind that `CLAUDE.md` is a behavioral rule rather than a technical control; the actual enforcement against unauthorized publishing rests on GitHub environment approvals and npm token scoping.