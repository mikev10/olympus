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