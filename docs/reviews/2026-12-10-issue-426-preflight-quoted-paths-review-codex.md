BASE: c45c2a7
HEAD: 460f317
scripts/test/local-check.test.ts
cf15dabe0f00767eda8e4e5bb78c890a

No prior project context; no external lookups. I reviewed the inline bundle. Runtime verification was unavailable.

1. **scripts/local-check.ts:746 — factually wrong — high — Rename detection can hide the source package’s change.**

   Move a tracked file from `packages/api/src/x.ts` to another package or outside all packages, preserving its contents. When Git recognizes the rename, `git diff --name-only` reports the destination alone. The deletion from `api` never reaches package selection. Its tests and entries can be skipped, with no note identifying that omission.

   Moving it to an outside directory produces an outside-file warning, but still says nothing about the unchecked source package.

   **Resolution:** use `--no-renames` for this inventory, or parse a format that preserves both rename endpoints. Test a cross-package move and a move outside packages. Confidence: high.

2. **scripts/local-check.ts:588 — factually wrong — medium — Backslash replacement misclassifies legal POSIX filenames.**

   A root file literally named `packages\api\hidden.ts` is outside `packages/api`. Replacing its backslashes produces `packages/api/hidden.ts`, so `outsidePackages` excludes it from the outside-file count and warning.

   This violates the new classification property independently of how the omitted `changedPackages` body handles backslashes. Git’s path separators already use `/`; a backslash in a Git path can be part of a filename.

   **Resolution:** preserve Git paths unchanged throughout classification, including the corresponding normalization of conformance paths in `preflight`. Test literal backslashes on a platform that supports them. Confidence: high.

3. **scripts/local-check.ts:409 — factually wrong — medium — Filenames can obscure the coverage warning.**

   Outside filenames are inserted into the note without escaping. On POSIX, an untracked filename can contain carriage returns, newlines, and terminal escape sequences. For example, a name containing ESC followed by `[2K`, then a carriage return and replacement text, can erase the warning’s current terminal line and display replacement text.

   This directly affects the stated adversarial surface: what the contributor reads from the note. Exact rendering depends on the output consumer.

   **Resolution:** render filenames with an escaping scheme such as `JSON.stringify`, including the existing unplaced-file list. Test control characters and embedded line breaks. Confidence: high for unsafe interpolation; medium for the precise display effect because the final renderer is absent.

4. **scripts/local-check.ts:636 — factually wrong — low — Whole-buffer UTF-8 decoding still cannot preserve every Git filename.**

   Git on POSIX can hold non-UTF-8 filename bytes. A tracked pathname containing byte `0xff` becomes a string containing U+FFFD when decoded here. Different byte sequences can therefore collapse to the same string, and the result need not name the actual file.

   This does not necessarily skip package tests when the package-directory prefix is ordinary ASCII. It does violate the promised exact-path property and can corrupt file-level conformance matching.

   **Resolution:** either preserve bytes through the relevant operations or refuse output that is not valid UTF-8. Add a POSIX byte-filename fixture. Confidence: high.

5. **scripts/test/local-check.test.ts:207 — factually wrong — medium — The reader test does not protect stdout isolation or chunk-safe decoding.**

   Changing `gitPaths` back to reading `ran.output` passes the shown fixture whenever Git emits no stderr. Likewise, building `stdout` by decoding each chunk separately passes whenever these tiny outputs arrive without splitting a multibyte character. Both edits remove protections explicitly added by this change.

   The fixture also never exercises a failed Git command or malformed NUL framing. At line 741, empty records are discarded and an unterminated final record is accepted rather than refused. Trusted Git should produce valid framing, so that is a robustness gap, not a demonstrated filename-controlled exploit.

   **Resolution:** add controlled reader tests for stderr, split multibyte characters, nonzero exit after partial output, and malformed framing. Retain the real-Git fixture. Confidence: high; claims concern the tests supplied in this bundle.

6. **scripts/test/local-check.test.ts:228 — factually wrong — medium — The outside-only activation test misses the common single-file case.**

   The only outside-only activation assertion supplies three files. An erroneous threshold that skips selection when there are fewer than two outside files would pass every shown `choosingFor` assertion. A lone `package.json` change would then skip the new explanatory step.

   The note tests also omit the combination of a named package, zero chosen entries, and outside files. A refactor that drops the outside suffix specifically in that branch would escape these new assertions.

   **Resolution:** add the single-outside-file case and the missing note combination. Confidence: high for the supplied tests.

7. **scripts/test/local-check.test.ts:241 — a tradeoff I would have made differently — low — Exact prose assertions make harmless wording changes fail.**

   Changing “file(s)” to correctly pluralized “files,” for example, breaks these assertions without weakening coverage disclosure. That encourages weakening large string assertions when editing copy.

   **Resolution:** retain focused formatting checks, but separately assert the semantic obligations: omitted coverage, affected names, counts, truncation, and the absence of unsupported coverage claims.

The stdout buffering and separation are sound for valid UTF-8: stdout chunks are retained independently, concatenated before decoding, and Git nonzero exits throw. Spawn errors reject, and signal termination becomes a nonzero status. Existing callers retain the same `output` behavior. The new assertions are not tautological, and the shown casts do not bypass runtime checks.

The normal outside-only path is also wired correctly: `preflight` supplies `outside` to both activation and selection, and both successful note branches append it. Optional fields deliberately preserve older behavior, but cannot establish facts a caller never supplied. The added tests repeat the existing `@olympus-ai` namespace; whether the naming prohibition includes that inherited namespace needs clarification.

The adversarial framing is appropriate for path fidelity and honest coverage disclosure. It is too strong if interpreted as requiring this selector to run every defect-catching test: the stated contract explicitly permits indirect entries and outside changes to remain unchecked with disclosure. The useful criterion is whether every omitted check is accurately disclosed and every changed path is faithfully accounted for.