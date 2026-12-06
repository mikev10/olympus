# External review of R44a, gemini, 2026-11-28

A review of R44a, what a drafted check may be judged by: the failure code a
behavioral check carries, the shape of a drafted command, the property rule,
the matcher rule, and the registry assertions for them. The findings are
verified and decided in `2026-11-28-R44a-judged-checks-triage.md`. Everything
below the line that begins `reviewed/R78` is the reviewer's reply, as the
runner wrote it. The reply numbers its three findings; the triage cites them
as gemini-1 to gemini-3, and its answer on the framing by name.

## Source

- **Reviewer:** gemini-4-neon. Family: gemini.
  A direct `generateContent` API call to `gemini-4-neon`, offering no tools.
  `cleanRoom` is `null` because an API call loads no local configuration.
  The request asked for `low` thinking (D-TOOLING-27); the response reports
  9,916 thinking tokens. This is the family's fourth run on this bundle and
  the first that counted. Two were cut off at the output limit with no reply
  (`.attempt-1`, `.attempt-2`), at the model's default thinking level, and one
  was refused for want of credit before anything was read (`.attempt-3`).
- **Cross-family agreement:** gemini-3 was also raised by codex, as codex-3.
  Its answer on the framing was also raised by codex, as codex-2. gemini-1 and
  gemini-2 were raised by gemini alone.
- **Date:** 2026-12-05, on the bundle of 2026-11-28.
- **Bundle:** `2026-11-28-R44a-judged-checks-review-bundle.txt`, SHA-256
  `f98a10e898e9b709ae2a999b9d41f3f2c4c0857e0b7dbc63c6678a3674a2e8bb`, base
  `50dda4a` (`reviewed/R78`), head `e49fda4` (the unit branch after its full
  run and a merge of `v2`). It held 30 files: every new file in full and every
  modified file as a function-context diff. `docs/decisions/`,
  `docs/reviews/`, `docs/plan/` and `pnpm-lock.yaml` were excluded. The range
  also carried review-runner and skill files merged to `v2` since R78, which
  are not R44a's. Prompt: `2026-11-28-R44a-judged-checks-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior context and
  performed no lookups. That is its own report and cannot be checked
  independently.
- **Coverage, and any gap:** items 1 to 3 are answered by the three findings.
  Item 6 is answered for each of the four named mechanisms. Item 7, the
  framing, is answered with one caveat on the exit code. Items 4 and 5,
  language escape hatches and configuration, are not answered; that silence
  is recorded and is not a clearance.
- **Citations:** line numbers refer to the bundle's diffs, not to the
  repository. Each finding was located by the function it names.

---

reviewed/R78
e49fda4
scripts/run-external-review.ts
16b7dde5dfc425db8deb43e74287c242

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/api/src/drafting.ts:768-775` — factually wrong — medium**
   `isFileIn(root, path)` checks `(await lstat(join(root, ...path.split('/')))).isFile()` to ensure a drafted command operand is a regular file of `base` and not a symlink. However, `lstat` only inspects the final path component and follows symbolic links in intermediate directories. If the base repository contains a directory symlink (e.g., `links/out -> /some/dir` or a relative symlink), `isFileIn(base, 'links/out/file.txt')` returns `true` even though the path traverses a link.
   *Confidence:* Medium — whether `base` is already guaranteed to be free of directory symlinks at admission is not visible in this diff; check the snapshot/admission code to confirm.
   *Resolution:* Walk each path prefix with `lstat` (or verify `realpath` stays within `root` and no prefix is a symlink) before accepting the operand.

2. **`packages/conformance/src/registry/judged-checks.ts:367-412` — unclear — low**
   In `DRAFTING_STOP_NEVER_ADVANCES_ON_HALF_WRITTEN_EVIDENCE`, the grant-stop and rejection-stop cases pass `stoppingAtCommit(base.vault)` to `approveStation` and `rejectDraft` and only assert `if (granted.ok) throw ...` / `if (rejected.ok) throw ...`. Unlike `driveIntoStop` (which asserts `thrown === STOPPED`), these two cases do not assert that `stoppingAtCommit` actually fired or that the decision record was written before `commitRunState` threw. (The subsequent un-wrapped call succeeding does show the inputs were valid, so the test is not tautological, but it does not prove the stop landed *between* the decision record and the state commit rather than before the decision was recorded.)
   *Resolution:* Have `stoppingAtCommit` expose a `fired()` counter (as `stoppingAfter` does) and assert both `fired() === 1` and that the decision record is present in the vault before resuming.

3. **`packages/adapters/src/assertions.ts:230` — factually wrong (edge case) — low**
   `isUniformPrimitive` treats the literal text `'undefined'` as a uniform primitive. Unlike `null`, `true`, and `false`, `undefined` is not a reserved keyword in JavaScript and can be shadowed by a local binding (e.g., `const undefined = sharedObj; expect(x).toBe(undefined);` changed to `expect(x).toStrictEqual(undefined);`), where identity and strict equality differ.
   *Resolution:* This is a very narrow edge case; if strict fail-closed semantics are desired, omit `'undefined'` or accept `'void 0'` only, or document the assumption that `undefined` is not shadowed.

---

### Assessment of Mechanisms (Item 6)

- **`baseMismatches` (`packages/api/src/base.ts`) and `propertyBaseCause` (`packages/api/src/property.ts`):** Sound for their stated scope. Behavioral checks carrying `failsWith: 40` and declared `onBase: 'fails'` are accepted only on exit 40, with any other non-zero exit classified as `did-not-load` and exit 0 as `contrary`. Property checks with `evidence.runs.length === 0` and non-zero exit are now refused as `did-not-load` rather than accepted. `parseManifest` in `packages/api/src/validate.ts` restricts `failsWith` to `behavioral` checks and the literal `40`, preventing a manifest from naming a crash code like `1`.
- **`isDraftedCommand` (`packages/api/src/declarations.ts`), operand check (`packages/api/src/drafting.ts`), and `frameworkSuitesAmong` (`packages/api/src/verification.ts`):** Sound apart from the intermediate-symlink note in Finding 1. `isDraftedCommand` forbids flags, paths as programs, whitespace, backslashes, absolute paths, and non-normalized paths. `frameworkSuitesAmong` fails closed (returns all paths) if `enumerateSuites` throws.
- **`atLeastAsStrong` and `isUniformPrimitive` (`packages/adapters/src/assertions.ts`):** Sound apart from the `undefined`-shadowing edge case in Finding 3. Numeric literals exclude `0`, `-0`, `NaN`, and non-finite values; string and template literals properly reject concatenation and `${...}` interpolation.
- **Conformance assertions (`packages/conformance/src/registry/judged-checks.ts`, `tamper.ts`, `property.ts`):** Non-tautological; each tests both the refusal and a passing control, and would fail if the corresponding rule were deleted.

---

### Framing (Item 7)

The framing is mostly right, with one important caveat on the first adversarial question (*"get a check accepted as failing on the base when nothing of it showed the behavior absent"*):

`failsWith: 40` defends against *unhandled* load failures and crashes (exit 1/2/127/137), not against a drafter that catches its own load error and exits 40. In fact, the updated drafter role prompt (`packages/compiler/roles/test-drafter.md`) tells the drafter: *"catch what fails and call the exit yourself."* A drafter taking the easiest path can write `try { require('./missing'); ... } catch { process.exit(40); }` and be accepted on the base even though the check never loaded or exercised the behavior. Because the drafter controls the script body, exit-code-only behavioral checks cannot close this at `baseMismatches`; closing it belongs to the critic (explicitly out of scope as R44b) or runtime-owned runners (also out of scope).