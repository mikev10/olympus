# Triage of the external reviews of R62, 2026-12-07

Two reviews, both counted on their first run; no rerun was made.

- **codex** (`gpt-6-astra`): 2 findings, the second a table of four parts.
  All hold; one part of codex-2 holds only in part. None did not hold.
- **gemini** (`gemini-4-neon`): 7 findings. All hold. None did not hold.
- **Raised by both families:** three (codex-2a with gemini-1, codex-2b with
  gemini-2, codex-2c with gemini-3), and a fourth in part (codex-2d with
  gemini-5).

Each finding was checked against the code by a reader with fresh context
that was given the claim and the files and not told who wrote them, and
then by a test wherever one could be written. Where the two disagree the
test is what is recorded.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A stored record and the trees beside it are read from one path in two steps, and removal takes whatever is at that path, so a run can name the wrong run as its install's maker | codex | Holds; the consequence is the maker's name, never the bytes | Fixed |
| codex-2a, gemini-1 | No assertion checks the two fields computed against a run's own base | both | Holds | Fixed: new assertion |
| codex-2b, gemini-2 | The store assertion would pass if a copy were a hard link | both | Holds | Fixed: assertion writes every copy in place |
| codex-2c, gemini-3 | The key assertion varies only the lockfile, which the record checks too, and never checks the store was populated | both | Holds | Fixed: manifest and registry cases |
| codex-2d | The damaged-entry assertion does not vary installer identity; it hard-codes the fixture's text; counting installs by image is a convention | codex | Holds in part | Fixed in part, rejected in part |
| gemini-4 | A key's directory with no record is never replaced, and every later run installs and fails to publish | gemini | Holds; reached only by damage from outside | Fixed |
| gemini-5 | The record sub-case never checks the damaged record was replaced | gemini (codex-2d in part) | Holds | Fixed |
| gemini-6 | The registries policy grants are not in the key | gemini | Holds | Fixed |
| gemini-7 | A stored record is cast from parsed JSON with no check that it is an object | gemini (codex noted it) | Holds; no consequence, since the caller catches | Fixed for the stored record; the run's own left as it is |

## codex-1: the record and the trees could be two publications'

**Checked.** `adopt` read `install.json` from `.installs/<key>` and then
copied `.installs/<key>/root`, two steps on one shared path. `discard`
renamed whatever directory was at that path. So: a reader reads run B's
record; another run, which had rejected an earlier entry, removes B's;
run D publishes the same bytes; the reader copies D's trees, the digest
matches B's record, and the reader records `madeInRun: B`. The fresh
reader confirmed the interleaving. The bytes are never wrong: a copy whose
digest differs is refused. What is wrong is which run's sandbox and egress
record the evidence points at.

**Options.** (1) Read the record again after the copy and refuse on a
change: narrows the window and leaves the case where the same record is
published twice. (2) A lock per key: a lock held by a run that stopped
needs a rule for breaking it, and that rule is a second race. (3) Each
publication in a directory of its own, under a name never reused, never
written after it is renamed in, and removed by that name.

**Chosen: (3).** A path then names one publication for good, so a record
and the trees read from it are one publication's or the copy fails, and a
removal can only remove the publication that was rejected. It also needs
no lock. `packages/api/src/install.ts`: `publications`, `adopt`, `copied`,
`discard`, `publish`.

**Proof.** `I5.only-the-stored-install-that-failed-is-removed` puts a
damaged publication naming another run beside the sound one. The run takes
the sound one with no install sandbox, names the run that made it, the
damaged one is gone and the sound one is where it was. Against the code as
reviewed it failed; with the removal deleted it fails with "the damaged
install is still published".

**Limit.** The overlap itself is not run: nothing in the rig pauses a run
between two file reads. The assertion shows the property the fix rests on,
that a publication is addressed by a path of its own.

## codex-2a, gemini-1: the base-relative fields were never checked

**Checked.** No assertion read `baseLockfileSha256` or `lockfileDiff`, and
every pair of runs shared a base. Holds.

**Fixed.** `I3.reused-install-records-its-own-runs-base`: the first run's
base pins a package; the second run's base pins nothing and its change adds
the package, so its verified tree has the first run's key. The second run's
evidence must name the first run as maker, record the package as added, and
carry its own base's lockfile hash. With the two fields taken from the
publisher it fails: "a reused install recorded the diff
{"added":[],"removed":[],"changed":[]} against a base that pins nothing".

## codex-2b, gemini-2: a hard link would have passed

**Checked.** The assertion compared mount sources and the stored digest
after an honest run. A copy that shared a file with the store would change
neither. Holds.

**Fixed.** After the second run the assertion opens every regular file in
every dependency directory under the workspace store, outside the install
store, and writes it in place; the stored install must still hash as it
did. With one file of the run's copy hard-linked to the store it fails:
"writing a run's copy of the install changed the stored install". This was
chosen over comparing inode numbers because it tests the property, a write
reaching the store, on every filesystem.

## codex-2c, gemini-3: only the lockfile was varied

**Checked.** The stored record checks the lockfile's hash on its own, so
the lockfile case passed with the lockfile left out of the key. The
manifests and the installer's `stripped` and `kept` are guarded by the key
alone. Nothing checked the first run published. Holds.

**Fixed.** `I5.install-with-another-key-installs-afresh` now runs four
runs: another lockfile, then the same lockfile under another
`package.json`, then the same files under a policy granting one registry
more. Each must install for itself, and the store must hold four keys.
With the input files left out of the key it fails at the manifest case;
with the registries left out it fails at the registry case.

**Not done.** `stripped`, `kept`, `env` and `steps` are not varied one at a
time: each needs a second installer declared in the rig, and the manifest
case already shows a difference only the key holds is honoured.

## codex-2d: installer identity, the hard-coded text, counting by image

- **Installer identity in the record: holds, fixed.** A sub-case rewrites
  the stored record's `image`; the run must install afresh and replace it.
- **The hard-coded fixture text: holds, fixed.** `EXTRA_SOURCE` is exported
  beside the helper that writes it and used in both places.
- **Counting installs by the stand-in's image: rejected.** It is how every
  install assertion since R34 recognises an install sandbox
  (`packages/conformance/src/registry/install.ts`,
  `I4.install-egress-is-the-granted-registries-alone`). A change to the
  stand-in's image changes the constant all of them read.
- **Copy and read failures injected: not done.** They need a filesystem
  that fails on request, which the rig does not have. The damaged-trees and
  damaged-record cases reach the same branch.

## gemini-4: a key's directory with no record was never replaced

**Checked.** `adopt` returned before `discard` when there was no record,
and `publish` then failed its rename onto the directory and said nothing.
Holds. Nothing in the code leaves such a directory; it takes damage from
outside.

**Fixed** by the layout chosen for codex-1. Every directory under a key
whose name holds no dot is treated as a publication; one with no readable
record does not verify and is removed by name, and a new publication never
needs the name of an old one.

## gemini-5: the record sub-case did not check the record

**Checked.** Only the trees were read back, and that sub-case had not
changed them. Holds, by reading: with the removal deleted, that sub-case would still have passed.

**Fixed.** Every sub-case now reads the stored record after the second run
and requires it to name the second run, the lockfile and the image.

## gemini-6: the registries policy grants were not in the key

**Checked.** The reviewer asked whether the plan refuses a lockfile that
names a host policy does not grant. It does not: `planInstall` refuses
only an empty list, and the lockfile readers check that an address is
`https`. Hosts are enforced by the install sandbox's proxy alone. So a run
granted host X could take an install another run fetched from host Y. The
bytes are the lockfile's either way, each verified against its hash. But
the run would hold an install it could not have made under its own grant,
and a capability policy did not grant is not available.

**Fixed.** The sorted `installRegistries` are part of the key. This
corrects D-R62-04, which left them out on the mistaken ground that the
plan checked the grant.

## gemini-7: a parsed record was cast without a check

**Checked.** `storedFor` destructured the parsed value, and JSON `null`
threw, caught by `adopt`. No wrong outcome followed. Holds as written.

**Fixed** for the stored record: a value that is not an object is not a
record. A sub-case stores `null` as the record and requires a fresh
install. Deleting the guard does not fail it, because the catch in
`copied` still refuses; the guard is the second of two refusals.

**Left:** `ownRecord` reads the record in the run's own directory, which
the runtime wrote and no sandbox mounts. One that does not parse throws,
and the run stops.

## Not findings

Both reviewers named functions the bundle did not show (`inputFiles`,
`runInstall`, `installedDigest`, `dependencyTrees`, `placeDependencyTrees`)
and drew no conclusion about them. All five are unchanged by this unit.
Neither answered the prompt's fifth item.
