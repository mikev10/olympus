# Triage of the external reviews of R46a, 2026-12-18

Two reviews, both counted on their first run, no rerun:
`2026-12-18-R46a-one-package-review-codex.md` (gpt-6-astra, 7 findings) and
`2026-12-18-R46a-one-package-review-gemini.md` (gemini-4-neon-medium, through
the subscription route, 8 findings). Bundle
`2026-12-18-R46a-one-package-review-bundle.txt`, base `reviewed/R116`
(7ae930c), head 31144ec.

**Counts.** Codex: 7 findings; 3 hold, 3 hold in part, 1 rejected as a
preference, 0 do not hold. Gemini: 8 findings; 2 hold, 3 hold in part, 2 do
not hold as established, 1 rejected as a preference. Both families raised
four things: the tag choosing the workflow, the tree under the pinned
dependencies, a native build with no script, and assets a package ships
beside its code.

Every finding was read against the code by a checker with fresh context,
given the two replies and the cited files and nothing of how the code came to
be, before any fix. Where it and an executed test disagree, the test is what
is recorded.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-3, gemini-1 | A tag runs the workflow file of the commit it names, so the checks in it do not bind a tag on an unmerged commit | both | holds in part | comment corrected; the boundary recorded with R46b (D-R46a-02) |
| codex-1, gemini-5 | Exact direct dependencies do not pin the tree under them | both | holds; not this unit's | issue #475 |
| codex-2, gemini-2 | A root `binding.gyp` is built on install with no script; the manifest check is a denylist | both | holds in part | fixed |
| codex-5, gemini-7 | A directory dropped from a package's `files`, or a package that stops being released, is dropped silently | both | holds | fixed |
| codex-4 | The packed version is never compared with the version the tag was checked against | codex | holds | fixed |
| codex-6 | The tarball is compared with the stage by file name, not content | codex | holds | fixed |
| codex-7 | Assertions match on message wording | codex | holds as described; a preference | rejected |
| gemini-3 | A CI rerun leaves a failed check run that blocks the publish for good | gemini | does not hold as established | none |
| gemini-4 | The `latest` refusal and the dist-tag are never tested; `readPacked`'s refusals are not either | gemini | holds | fixed |
| gemini-6 | The registry install's retries can keep reading a stale cached packument | gemini | does not hold as established | none |
| gemini-8 | A cast on `manifest.bin` | gemini | holds; cosmetic | removed with the codex-2 fix |

## codex-3, gemini-1: the tag chooses the workflow

**Checked.** `release.yml` runs `on: push: tags`, and GitHub runs the copy of
a workflow file in the commit the pushed ref names. The ancestry step and the
CI step are steps of that file. So a tag on a commit that is not on `v2` can
carry a copy with both removed, under the same file name and environment
name, which is all npm's trusted publisher is configured by. That part holds.

**What does not follow.** Whether such a tag can be pushed, and whether it
then publishes. The repository has one collaborator, the maintainer
(`gh api repos/.../collaborators`); a fork cannot push a tag here. No ruleset
covers tags, and the `npm` environment does not exist yet (`gh api
.../rulesets`, `.../environments`, 2026-12-18). Gemini's statement of what the
approval screen shows was not established.

**Outcome.** Nothing inside a tag-triggered workflow can close this, so no
code fix is claimed. The file's header said the checks make what is published
"reviewed and merged"; it now says they stop a mistake and names what stands
outside the file. The boundary itself is repository settings, which are the
maintainer's, and R46b is the first run: D-R46a-02 records that R46b's "Needs
the maintainer" gains the `npm` environment with the maintainer as required
reviewer and a ruleset limiting who may create a `v*` tag. Moving the publish
to a manual run from `v2`, with the environment restricted to that branch, is
structurally stronger and contradicts the entry ("on a tag the maintainer
creates"), so it is an amendment and is put to the maintainer at the merge
gate.

## codex-1, gemini-5: the tree under the pinned dependencies

**Checked.** No shrinkwrap is written or packed (`grep` over `scripts` and
the registry code). `assertPublishedManifest` holds each direct dependency to
one exact version and says nothing of what those depend on. Holds as a fact.

**Outcome.** The entry asks that the published manifest name no
`@olympus-ai/*` dependency. It does not ask for a pinned tree, and no document
this unit changed claims one. A shrinkwrap checked against `pnpm-lock.yaml` is
a deliverable of its own, and no open unit owns it: issue #475, for the next
backlog amendment to place.

## codex-2, gemini-2: a native build with no script, and a denylist

**Checked.** npm's own documentation (11.3.0, `scripts.md`, `package-json.md`)
says a `binding.gyp` at a package's root makes `node-gyp rebuild` the install
script where none is given, and that the files `main` and `bin` name are
packed whatever `files` says. `assertPublishedManifest` refused a fixed list
of fields and passed every other, `gypfile` and `publishConfig` among them.
No path puts such a field or file in the tarball today: `publishedManifest`
writes from a fixed list and the CLI's `main` is `./dist/cli.js`. So the
defect is a check that fails open on what it has not heard of, not a present
bypass.

**Options.** (1) Refuse `binding.gyp` by name. (2) Pass only the fields the
release writes, hold `main`, `types` and every command under `./dist/`,
require `files` to be `dist` alone, and refuse anything at the tarball's root
but the manifest, README, LICENSE and `dist`. Chosen: 2. It refuses the file
by where it would have to be, and the next field npm gives a meaning to.

**Not taken.** Requiring the name to be the CLI's own: `packRelease` already
holds the read-back manifest equal to the one it wrote, and the property the
check exists for is "not in a scope". The scope is now compared without
regard to case.

**Shown failing first.** `gypfile`, `publishConfig`, `exports`, a `main` or a
command outside `dist`, `files` beyond `dist`, and the scope in capitals each
passed the old check (`pnpm test:tooling`, 20 failures before the fix, with
the tests of the other findings below). `I5.release-refuses-a-workspace-dependency`
drives four of them through the command.

## codex-5, gemini-7: what is dropped silently

**Checked.** Five carried packages ship a directory beside `dist`: `api`
(`rubrics`, `setup`), `compiler` (`roles`), and the two model drivers
(`image`). The staged-against-tarball comparison starts after each package is
packed, so a directory taken out of `files` is missing from both sides. The
drive reads roles from the checkout's `examples/roles` and starts nothing
that reads the five. And the released packages are whichever have a `build`
script, with only the unscoped one counted.

**Fixed.** The drive, for the packed tarball and for a published version
alike, requires each of the five directories in the install, non-empty, from
a list written in the registry code and not read from the manifests. A
tooling test writes out the thirteen released packages by name.

## codex-4: the version that comes out of the pack

**Checked.** `releaseTag` reads the source manifests before the build.
`pnpm pack` runs a package's `prepack`, and nothing compared the packed
version with the tag's or the carried packages' versions with the CLI's. No
package has such a script today.

**Fixed.** The workflow passes the tag's checked version to the pack, and
`publishedManifest` refuses any package, the CLI or a carried one, packed at
another version than the one asked for.

**Corrected once.** The first form of the fix also refused, with no version
asked for, a carried package at another version than the CLI's. That rested
on an assumption nobody had checked: the carried packages are at 0.0.0 and
the CLI at 4.5.16 until the first release writes their versions, so the
local release, which every pull request runs, refused. The preflight caught
it (`I9.packaged-host-runs` failed with "the local release failed"). The
check is now made only against a version asked for, which is what the
finding described; `releaseTag` already holds every source manifest to the
tag's version before the build.

## codex-6: names, not bytes

**Checked.** Only `package.json` was compared by content. **Fixed:** every
file is compared by SHA-256, and a staged entry that is neither a file nor a
directory refuses.

## gemini-4: untested branches

**Checked.** The test's tag was `'v5.0.0-latest.0 '`, with a trailing space,
which the pattern refuses before the `latest` branch is reached; no test
asserted a returned dist-tag; `readPacked` was not exported. **Fixed:** the
`latest` refusal, both dist-tags, a manifest at another version, and the four
`readPacked` refusals are tested against a workspace written to a temporary
directory. The trailing-space case stays, as a tag that is not a version.

## gemini-3: reruns and the gate check

**Checked.** The step requires every matching check run's conclusion to be
`success`. Whether a rerun leaves the failed attempt in the answer was not
established: the endpoint's `filter` defaults to `latest`, and no commit of
`v2` in the last sixty CI runs has a second attempt to read. If the finding
were right the step would refuse a good commit; it would not pass a bad one.
**No change.** R46b's first tag is the first run of this step.

## gemini-6: a stale packument

**Checked.** The retry loop passes no `--prefer-online`. That npm would keep
serving a cached packument without the new version across ten tries and five
minutes was not established, and a failure there is a false alarm after a
good publish, not a bad publish. **No change**; the rehearsal is where it
would show.

## codex-7 and gemini-8

codex-7 describes the tests correctly: they match on words. The scripts have
no error identifiers to match on instead, every refusal test in this
repository's tooling is written this way, and a refusal that stops naming
what it refused is a change worth a failing test. Rejected. gemini-8's cast
went with the codex-2 change, which gives `publishedManifest` a typed `bin`;
the casts over `JSON.parse` are how an `unknown` is read here and stay.

## How the fixes were committed

Four commits, and not one per finding. The first three are by file, since
the pack script and its tests share lines across five findings; each names
the findings it answers. The fourth corrects codex-4's fix, as above. The
tooling tests were run after each.

The rule is a preflight passed before each fix is committed. That was not
kept: the three were committed and then one preflight was run over them, and
it failed on the fault the fourth commit corrects. After the fourth, the two
entries the unit owns (`I9.packaged-host-runs` and
`I5.release-refuses-a-workspace-dependency`) were run on their own and
passed, and the full local check was run once over everything.
