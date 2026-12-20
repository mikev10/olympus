# Decisions: nightly-placement-2026-12-19 (amendment)

## Amendment: the backlog after R46a

### D-A-BL-32: #475 becomes R126, and the first publish waits for it

Drafted by the nightly agent on 2026-12-19 and not confirmed by the
maintainer before it was written: merging this amendment is the
confirmation, and nothing is built from it before then. `v2` at 3616b74
holds unit ids up to R125 and decision ids up to D-A-BL-31. Two `amend/*`
pull requests are open: #470 (`amend/r49-spec`) takes A-R49-01 and names
A-R49-02 and A-R49-03 for the unit, and #477 (`amend/r46b-who-may-publish`)
takes A-R46-04. Neither takes a unit id or a D-A-BL id. The open unit
branches with a pull request (R5b, R32, R119, R120) and the open tooling
pull request #476 (D-TOOLING-40) take neither. So this one is 32, and its
unit is R126.

- **Problem:** one open issue is named nowhere under `docs/plan/`. #475 was
  filed on 2026-12-19 from R46a's review, where both families raised it
  (codex-1, gemini-5 in
  `docs/reviews/2026-12-18-R46a-one-package-triage.md`), and its last line
  asks for a unit from the next backlog amendment. An issue with no owner
  is not triaged (`docs/plan/WORKFLOW.md`, "Issues: what stays open", rule
  1). #383, the pinned merge queue, is not placed by rule.
- **Verified before deciding, on `v2` at 3616b74:** (1) The published
  manifest's dependencies are each held to one exact version
  (`scripts/release-pack.ts:76`, `:129-133`), and nothing in the script
  writes or reads a shrinkwrap: `grep -n shrinkwrap` over `scripts/`,
  `.github/workflows/release.yml` and
  `packages/conformance/src/registry/release.ts` matches nothing. (2) The
  check holds `files` to exactly `['dist']` (`release-pack.ts:126`) and
  refuses `bundleDependencies` and every other kind of dependency (`:79`,
  `:113-115`), and `assertSamePackage` refuses anything at the tarball's
  root but `package.json`, `README.md`, `LICENSE` and `dist` (`:229`,
  `:236-238`). (3) The pack reads the manifest back out of the tarball and
  compares every file with what was staged (`:329-331`), and the workflow
  reads the manifest back once more before `npm publish`
  (`.github/workflows/release.yml:131-132`, `:140`). (4) The packed drive
  installs the tarball by path (`scripts/local-release.ts:34-36`, run from
  `packages/conformance/src/registry/release.ts:182`), and the drive over
  a published version installs by name and exact version from the registry
  (`release.ts:208-210`); the workflow's second job runs that drive
  (`release.yml:166`). (5) The released packages are the workspace
  packages with a `build` script (`release-pack.ts:41-52`). Their
  third-party dependencies, read from each `package.json`, are seven:
  `@lezer/common` 1.5.5, `@lezer/python` 1.1.19, `picomatch` 4.0.7,
  `smol-toml` 1.9.1, `tinyglobby` 0.2.17, `typescript` 6.0.3 and `yaml`
  2.9.1. (6) As installed from the lockfile, `@lezer/python` 1.1.19 asks
  for `@lezer/common` `^1.2.0`, `@lezer/lr` `^1.0.0` and `@lezer/highlight`
  `^1.0.0`; `@lezer/highlight` 1.2.5 for `@lezer/common` `^1.3.0`;
  `@lezer/lr` 1.4.12 for `@lezer/common` `^1.0.0`; `tinyglobby` 0.2.17 for
  `fdir` `^6.5.0` and `picomatch` `^4.0.4`; and `fdir` 6.5.0 names
  `picomatch` as an optional peer. The other four name no dependency. (7)
  `pnpm-lock.yaml` holds each of the ten at one version with an integrity
  (`:533-543`, `:908-909`, `:1130-1131`, `:1178-1179`, `:1199-1200`,
  `:1224-1225`, `:1338-1339`) and the edges between them (`:1537-1551`,
  `:1911-1913`, `:2146-2149`). (8) The three the manifest does not name
  are loaded in the host's process: `tinyglobby`, which imports `fdir`, is
  imported where the adapters list a repository's test files
  (`packages/adapters/src/discovery.ts:21`,
  `packages/adapters/src/python/discovery.ts:14`), and `@lezer/python`,
  which imports `@lezer/lr` and `@lezer/highlight`, where they parse
  Python source (`packages/adapters/src/python/parse.ts:8`).
  `discovery.ts:16-17` says why that matters: "the host is enumerating a
  tree an agent wrote". (9) None of the ten declares `install`,
  `preinstall` or `postinstall`, holds a `binding.gyp`, or names an
  optional or bundled dependency, read in each installed `package.json`.
- **Run, in scratch directories outside the checkout, nothing committed.**
  A package with `files: ["dist"]`, one dependency (`tinyglobby` at
  0.2.17) and an `npm-shrinkwrap.json` that holds `picomatch` at 4.0.4,
  where the registry's latest that `tinyglobby`'s range accepts is 4.0.7.
  Each step by npm 10.9.9, the npm beside this container's Node, and by
  npm 11.21.3, the version the release workflow pins
  (`release.yml:103-104`), with one result at both. (10) `npm pack` leaves
  the shrinkwrap out of the tarball. With `npm-shrinkwrap.json` added to
  `files`, or with no `files` field, it is packed. (11) The tarball that
  holds it, installed by path into an empty directory: `picomatch` 4.0.7,
  beside the package and not under it. The shrinkwrap is not followed.
  (12) The same tarball served by a stand-in registry on the loopback,
  which answers for this one package and redirects every other request to
  registry.npmjs.org, with `_hasShrinkwrap: true` in the version's
  document, installed by name: `picomatch` 4.0.4, `fdir` and `tinyglobby`
  under `node_modules/<the package>/node_modules`. The shrinkwrap is
  followed. (13) The same with `_hasShrinkwrap: false`: `picomatch` 4.0.7.
  (14) pnpm 10.28.0, the pnpm this container runs outside a repository
  that pins one, against the document that says `true`: `picomatch`
  4.0.7.
- **Read in npm 10.9.9's source, beside this container's Node:** (15) a
  node has a shrinkwrap when its manifest says so
  (`@npmcli/arborist/lib/node.js:162`, `pkg._hasShrinkwrap`), such a
  node's dependencies are skipped while the tree is built
  (`lib/arborist/build-ideal-tree.js:776-786`) and read from the unpacked
  package's own file afterwards (`lib/arborist/reify.js:668-695`); `pacote`
  19.0.2 never sets the field (`grep -rn _hasShrinkwrap pacote/lib`
  matches nothing), so it comes from the registry's document or not at
  all. The registry's document for a version does carry the field:
  `npm view tinyglobby@0.2.17 _hasShrinkwrap` prints `false`.
- **Not verified:** that npmjs.com writes `_hasShrinkwrap: true` for a
  version whose tarball holds the file. No published package was found
  with it set, and nothing can be published from here. What yarn does with
  a dependency's shrinkwrap. What pnpm 12 does, as against 10.28.0. That
  Node resolves each of the ten from `dist/node_modules` for every carried
  package that imports it, which the second way needs. The sizes are `du`
  over the installed packages, not over a packed tarball.
- **Chosen:** R126, M2, depending on R46a, in the fourth group of "The
  order to daily use" between R46a and R46b, with R46b's row gaining R126
  as a dependency. Its section fixes what must be true of an install and
  names two ways without taking one.
- **Why before the publish.** Three reasons, in the order they weigh. A
  published version can never be replaced (`release.yml:4`), so `5.0.0`
  published over a tree no file names stays that way, and the fix would be
  a version R46b's entry puts out of its scope. What installs is code the
  host runs in its own process while it reads a tree an agent wrote (8),
  and the order's own test is that nothing which guards a person's tree
  is left for after the publish. And (12) and (13) show the proof depends
  on a field only the registry writes, so the first time it can be seen
  for the real package is R46b's rehearsal: a unit that lands after
  `5.0.0` has no rehearsal to show it. Against: it is one more unit before
  the publish, the exposure today is three packages behind caret ranges,
  none with an install script (9), and the issue is typed `enhancement`.
- **Why the section names two ways and takes neither.** The issue asks for
  a shrinkwrap. (11) to (14) show a shrinkwrap pins the tree for npm
  installing from a registry that marks the version, and for no other
  install: not the path install CI's own packed drive makes, and not pnpm.
  Carrying the ten inside the tarball pins it for every install and puts
  every byte under the provenance statement, and costs about 26 MB
  unpacked, a manifest with no dependencies, and a check of how each
  carried package resolves them. Which cost is worth paying is the unit's
  to decide at start against the code, with the done-when the same either
  way. On correctness alone the second is stronger, and the section says
  what each holds for so that the choice is made on that.
- **Why the done-when asks for a stand-in registry.** Without one the only
  proof on a pull request would be that a file is in the tarball, and (11)
  shows that is no proof an install follows it. The stand-in in (12) was
  about twenty lines and needed no publish.
- **Why R46b's section is left as it is.** Its done-when already holds the
  rehearsal to the drive ("installed from the registry into an empty
  directory, passes the drive"), and R126 puts the tree's assertion inside
  that drive. Only its row changes. #477 edits one paragraph of the
  section and this edits none of it.
- **Rejected:** (a) #475 inside R46b. Its entry is the steps on `v2` and
  on npm after the code was reviewed, and it fixes release code only where
  the rehearsal found the fault; this is new release code with assertions
  of its own, and it would be reviewed inside a unit whose pull request
  comes last. (b) Reopening R46a: it merged on 2026-12-18 and its triage
  recorded #475 as not its to fix. (c) R126 after the publish, with the
  units that guard nothing: see "Why before the publish". It is the
  reversal below if the maintainer prefers it. (d) A section that requires
  the shrinkwrap, as the issue words it: (11) to (14). (e) Leaving #475
  unplaced until the order is decided: the order is one row and one
  clause, and merging decides it.
- **Reverse:** to publish first, strike R126 from R46b's row and move its
  clause in the fourth group of "The order to daily use" to the units
  after the publish. To undo the placement, delete the backlog section,
  R126's section, its table row and that clause, and restore R46b's row.
  Then run `node scripts/unit-status.ts write`.
- **The ids:** R126 and D-A-BL-32. A-R49-01 to A-R49-03 are #470's and
  A-R46-04 is #477's. All three amendments add or change rows in the same
  table of `docs/plan/DECOMPOSITION.md` and lines in
  `docs/decisions/README.md`, at different places, so whichever merges
  later needs `v2` merged in and `node scripts/unit-status.ts write` run
  again.
