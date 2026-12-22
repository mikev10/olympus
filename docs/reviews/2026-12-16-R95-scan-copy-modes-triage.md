# Triage of R95's external reviews, 2026-12-16

Two reviews, both `counted` on their first run, no rerun:
`2026-12-16-R95-scan-copy-modes-review-codex.md` (gpt-6-astra, family codex)
and `2026-12-16-R95-scan-copy-modes-review-gemini.md` (gemini-4-neon-medium,
family gemini, through the subscription). Each reply's SHA-256 matched its
manifest's `replySha256` before its header was added; the untouched replies
are in 0f5ae948.

**Counts.** Codex: 4 findings. 2 hold, 1 holds in part, 1 is a tradeoff
rejected. Gemini: 5 findings, plus one point in its item 7. 1 holds,
2 hold in part, 1 does not hold, 1 is a tradeoff rejected, and the item 7
point holds. Raised by both families: 4 (codex-1 with Gemini's item 7,
codex-2 with gemini-4, codex-3 with gemini-2, codex-4 with gemini-5). Every
finding was checked against the code by a subagent with fresh context and
against the branch, and each fix was shown failing on Linux before it was
trusted.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A file or directory of the tree the runtime cannot read stops the copy with a raw `EACCES`, not a refusal | both (Gemini in item 7) | holds; it predates the unit | fixed, d4d18446 |
| codex-2 | No test refuses a change after the walk; deleting `changing` at those sites leaves the tests passing | both (gemini-4) | holds | fixed for the two renames, 1ecbdc7c; the rest recorded |
| codex-3 | Every new test is skipped as root or on Windows; the mocked ones need not be | both (gemini-2) | holds in part | fixed for the mocked tests, 1ecbdc7c; the rest rejected |
| codex-4 | Exact reason text makes a harmless rewording fail | both (gemini-5) | tradeoff | rejected |
| gemini-1 | If the scanner's uid differs from the copy's owner, owner-only modes hide files from the scanner while the proof passes | gemini | does not hold | none |
| gemini-2 | Same as codex-3 | both | holds in part | as codex-3 |
| gemini-3 | `nameForLanguage`/`renamed`, `ownDirectories`'s `lstat`/`readdir`, and `scanNames`'s writes are not wrapped | gemini | holds in part | rejected: one part not in the code, two not reachable |
| gemini-4 | A link to a directory outside the tree is untested; "before any sandbox" is not asserted; per-site refusals untested | both (codex-2) | holds | fixed, 4dddd796 and 1ecbdc7c |
| gemini-5 | Exact reason text, and the `vi.mock` coupling, make harmless changes fail | both (codex-4) | tradeoff | rejected |
| gemini item 7 | The copy itself should refuse with a reason, not throw | both (codex-1) | holds | fixed, d4d18446 |

## codex-1, and Gemini's item 7: an unreadable workspace entry stops the copy

**Checked.** `copyScanned` calls `fs.cp`, which reads every source file and
directory. `scanTree` caught only `CopyRefused`, so a source file of mode
`0000` made `fs.cp` throw `EACCES` out of the scan. Shown on Linux
(`node:24-slim`, user `node`) with a new test: before the fix it failed on
`EACCES: permission denied, copyfile '.../tree/src/sealed.txt' -> ...`.

**Verdict.** Holds. It predates R95. It is in the unit's scope: the entry
asks for a refusal with a reason where the scan now ends on a raw error
because of a mode in the workspace, and a refusal changes neither the
person's workspace nor what is copied, which are the two things out of
scope.

**Fix.** Options: (a) refuse with a reason naming the path the file system
refused and its code; (b) make the source readable first. (b) changes the
person's workspace, which is out of scope, so (a). `notCopied` names the
path only where the error's `path` is inside the tree, so no host path is
stored. The test asserts the exact outcome
(`its copy of the tree could not be made at src/sealed.txt: EACCES`, at
`provision`), that no sandbox was provisioned, and that the scratch
directory is gone.

## codex-2 and gemini-4 (third part): per-site refusals untested

**Checked.** Confirmed: the only refused call was `chmod` in the walk.
Taking `changing` off any later site left every test passing.

**Fix.** `scan-copy-refused.test.ts` now also mocks `rename`. Two tests
refuse the set-aside rename (refusal at `provision`, no sandbox) and the move
of a file the default rules hide (refusal at `exec`, one sandbox). Shown on
Linux: with `changing` removed from either site, its test fails.

**Not reached, recorded.** The link-text write, the set-aside directory, a
window's write and the scanner's own in-tree file are wrapped the same way
and have no test of their own. A test would mock `writeFile` and `mkdir`
for paths only those sites write, which adds a mock per call for a pattern
two tests already hold. Recorded in D-R95-06; no owner is needed.

## codex-3 and gemini-2: tests skipped as root or on Windows

**Checked.** Partly right. The mocked tests do not depend on the kernel
refusing anything: the copy of `locked` reports `0555` to `lstat` as root
too, so the walk calls the mocked `chmod`. Shown: as root in the container,
all four mocked tests pass. The two tests that rely on a real mode cannot
run as root, which no mode refuses.

**Fix.** The mocked tests are now skipped only on Windows. CI runs the
package tests on `ubuntu-latest` as the user `runner`
(`.github/workflows/ci.yml:133`, no `container:`), so the tests that rely on
real modes run there. A guard that fails CI where they would be skipped is a
change to `.github/workflows/`, a gate path the unit does not declare. It is
not taken: the precondition is a fixed property of the hosted runner, and
nothing changes it without a change to that file.

## codex-4 and gemini-5: exact reason text, and the mock's coupling

A tradeoff, and rejected. The refusal's reason is what the runtime stores
and an operator reads, and this repository's tests hold a refusal to its
text (`scan.test.ts` throughout). Structured fields on the refusal would be
a change to `ScanOutcome`, an exported type. The `vi.mock` is of the module
`scan.ts` imports from, and a change to how `scan.ts` imports it is a change
the test should notice.

## gemini-1: a scanner uid different from the copy's owner

**Checked.** Does not hold. In production every `scanTree` caller passes
`workspaces.user` (`line.ts:696`, `:2097`; `nightly.ts:413`;
`security-precheck.ts:135`). `localWorkspaceStore` sets it to the runtime's
own uid and gid and refuses any other (`api/src/workspace.ts:60-80`), and
the local provider runs the container with `--user uid:gid`
(`sandbox/src/local/provider.ts:359`). `fs.cp` makes the copy owned by the
runtime, so the scanner, the runtime and the copy's owner are one user. The
walk only adds owner bits and never takes any away. A workspace file the
runtime cannot read now stops the copy with a refusal (codex-1).

## gemini-3: calls not wrapped

- `nameForLanguage` and `renamed`: not in the code. `renamed` catches a
  refused rename and returns a refusal naming the file (R93), and
  `scanTree` returns it. A name too long is already tested
  (`a name the file system will not give is refused naming the file, never
  thrown`).
- `ownDirectories`'s `lstat` and `readdir`: holds in part. They are
  unwrapped, but they cannot fail on a mode. `fs.cp` succeeded, so every
  directory was read; the walk sets a directory's mode before it reads it,
  and a parent's before its children are `lstat`ed. What is left is a race or
  a resource error, which throws: it fails closed and is not silent. In the
  removal's walk the same throw becomes the removal's named error.
- `scanNames`'s writes: hold, but cannot be reached. Its tree is made by the
  runtime the moment before, and holds nothing of the person's.

Rejected for all three. No change.

## gemini-4 (first two parts): a link out of the tree, and "before any sandbox"

**Link.** Holds as a gap in the tests. The walk uses `lstat` and
`Dirent.isDirectory()`, and does not follow a link, but nothing held that.
Fixed: a tree holding a link to a directory of mode `0555` outside it is
scanned, and the directory keeps `0555` and its file. Shown on Linux: with
the walk changed to follow links (`stat`, and recursing on a link), the test
fails (`expected 493 to be 365`).

**Before any sandbox.** Holds in part. `Runs.refuse` returns
`at: 'provision'` only when no sandbox has been destroyed, so the outcome
already implied it, though not directly. Fixed: the tests count
provisions on the stub and assert 0, or 1 where the refusal follows the
proof's sandbox.

## After the fixes

`node scripts/local-check.ts preflight`, then `node scripts/local-check.ts
full`, on the branch with the four fix commits: recorded in D-R95-06.
