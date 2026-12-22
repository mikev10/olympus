# Triage of the R126 reviews, 2026-12-21

Both families counted on the first run; no rerun. Codex (gpt-6-astra) raised
4 findings, Gemini (gemini-4-neon-medium, through the subscription) raised 11.
Two mechanisms were raised by both: the resolution check's gaps (codex-1 with
gemini-2 and gemini-11) and the `--prefer-online` test (codex-4 with gemini-3).

Each finding was checked by a subagent with fresh context against the cited
code, and the ones that predict behaviour were run (the new tests in
`scripts/test/release-tree.test.ts` and the conformance entry, each shown
failing against the code as reviewed).

| Family | Findings | Hold | Hold in part | Do not hold | Fixed here | Recorded with an owner | Rejected |
|---|---|---|---|---|---|---|---|
| codex | 4 | 4 | 0 | 0 | 2 | 2 (R46b) | 0 |
| gemini | 11 | 6 | 4 | 1 | 6 in whole or part | 3 in part (R46b) | 3 in whole or part |

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | The resolution check skips optional dependencies, and skips a required peer that is absent | codex, gemini (gemini-2, gemini-11) | holds | fixed, 0e68632 |
| codex-2 | Deleting the integrity comparison leaves the conformance entry green | codex | holds | fixed, 7315e3e |
| codex-3 | The packaged drive configures the host from the checkout's examples | codex | holds; predates this unit | recorded with R46b |
| codex-4 | The `--prefer-online` test checks the array, not the retry; the loop retries every failure | codex, gemini (gemini-3) | holds | recorded with R46b |
| gemini-1 | Nothing inspects the one package's own root for an added `node_modules`, or resolution from its build | gemini | holds | fixed, 0e68632 |
| gemini-2 | The workspace scope is skipped: a nested `node_modules` or a stray scoped package goes unseen; optional dependencies unchecked | gemini, codex (optional part) | holds in part | nested `node_modules` and optional dependencies fixed, 0e68632; stray scoped package recorded with R46b |
| gemini-3 | The `--prefer-online` test is tautological | gemini, codex (codex-4) | holds in part (not wholly tautological: removing the flag fails it) | recorded with R46b |
| gemini-4 | The seeded installs miss the stray-package, resolution and non-manifest-file refusals; a shrunk tree would pass both sides | gemini | holds in part (the shrink is caught by the tooling test that pins the ten packages) | seeds fixed, 7315e3e |
| gemini-5 | `assertPublishedManifest` still accepts third-party `dependencies` | gemini | holds as a fact; not a defect | rejected |
| gemini-6 | The published drive's retry window is 270 s against a 300 s max-age, and reuses an unisolated directory | gemini | holds in part | recorded with R46b |
| gemini-7 | ~61 registry fetches per run; the pinned npm runs with no pinned integrity; the workflow regex is brittle | gemini | holds in part | npm integrity recorded with R46b; fetch count kept as a tradeoff; regex rejected |
| gemini-8 | A symlinked install path makes the resolution check fail falsely | gemini | does not hold here (tested) | rejected |
| gemini-9 | The tree is read for the source manifests, not the packed ones | gemini | holds | fixed, 0e68632 |
| gemini-10 | Carrying loses file modes | gemini | holds | fixed, 0e68632 |
| gemini-11 | Empty roots pass; fixed bookkeeping names; peers without `peerDependenciesMeta`; global npm config; double-quoted keys | gemini | holds in part | empty roots, peers and global config fixed (0e68632, 7315e3e); bookkeeping names and double-quoted keys rejected |

## codex-1: the resolution check skips optional dependencies and absent required peers

**Checked.** `assertInstalledTree` read `dependencies` and `peerDependencies`
only, and kept a peer only when a directory for it existed; it never read
`optionalDependencies` or `peerDependenciesMeta`. The lockfile walk does
follow optional dependencies, so the two disagreed.

**Changed (0e68632).** A carried optional dependency is resolved like any
other; an absent one is allowed. A peer is resolved when carried, allowed
absent only when `peerDependenciesMeta` marks it optional, and otherwise
refused: "`<pkg>` requires the peer `<peer>`, which the one package does not
carry". Tests: "refuses a required peer that is not carried, and passes an
optional one that is not" and "resolves a carried optional dependency…",
the first failing against the reviewed code. `findPackageJSON` throws, rather
than returning undefined, for a name it cannot find; the throw is now the
named refusal. The real install of today's ten passes (fdir's peer picomatch
is marked optional and is carried).

## codex-2: deleting the integrity comparison leaves the entry green

**Checked.** Confirmed: every fetch in the entry went to the real registry, so
wrong bytes never reached `verifiedEntry` there; only the tooling test caught
the deletion.

**Changed (7315e3e).** After the seeded installs, the stand-in serves the
lockfile's own version of one tree entry with other bytes (a package.json-only
tarball, with a registry integrity that matches it, so npm accepts it), and
the entry runs the install check with npm pointed at the stand-in and a fresh
cache. The check must refuse with "the tarball fetched for `<name>@<version>`
has the integrity `<that integrity>`". Shown: with the comparison in
`verifiedEntry` disabled, the entry fails, "the install check refused other
bytes for @lezer/common@1.5.5 without naming its integrity".

## codex-3: the packaged drive reads the checkout's examples

**Checked.** Holds. `drivePackagedInstall` sets `FACTORY_POLICY_FILE` to
`examples/policy.yaml` in the checkout and copies `examples/roles` from it.
This predates the unit (R35, R46a), and the policy and roles are operator
inputs the host is pointed at by variables, which the drive supplies as an
operator would. The bins themselves are checked not to resolve into the
checkout. **Recorded with R46b**, whose rehearsal drives the published
version: whether that drive should configure the host from what the package
ships (`factory-host init`) rather than from the checkout is a question about
the publish, outside this unit's list.

## codex-4 and gemini-3: the `--prefer-online` test

**Checked.** Holds in part. `registry-install.test.ts` reads the exported
array, so it fails if the flag is removed from the array (not wholly
tautological) and passes if `assertPublishedInstallRuns` stopped using the
array. The retry loop retries every non-zero exit. This is #483's change,
which rode in the range; it belongs to R46b, which made it. **Recorded with
R46b**: a stand-in that serves the version list with `max-age` and adds the
version between tries, and a loop that gives up early on a failure no retry
can mend.

## gemini-1: the one package's own root

**Checked.** Holds. Nothing looked at `node_modules/<one>/` beyond `dist`, so
a `node_modules` an install put there passed, and resolution was checked only
from carried packages.

**Changed (0e68632).** The install check refuses anything at the one package's
root but its manifest, README, LICENSE and `dist` (the set the pack already
holds the tarball to, now shared), and resolves every carried third-party
package from the one package's build to the carried copy. Test: "refuses
anything at the one package's root…", failing against the reviewed code.

## gemini-2: the workspace scope

**Checked.** Holds in part. A nested `node_modules` inside a carried package
of the workspace's scope went unseen, and Node finds it before the tree; that
is third-party code outside the tree and in scope. A stray package of the
workspace's own scope is the carry R46a built and this unit's out-of-scope
list names.

**Changed (0e68632).** `assertCarriedTree` refuses a `node_modules` directory
anywhere inside any carried package, the workspace's included, naming it. The
optional-dependency part is codex-1. **Recorded with R46b:** an installed
copy's set of workspace packages is held to the released set.

## gemini-4: what the seeds reach

**Checked.** Holds for the three refusals no seed reached (a carried package
the lockfile does not reach, a nested copy that shadows an entry, a changed
file other than the manifest). The fourth part does not hold:
`scripts/test/release-tree.test.ts` pins the exact ten packages read from the
lockfile, so a tree that shrank on both sides fails there.

**Changed (7315e3e).** The changed-file seed now changes a JavaScript file of
the entry, not its manifest; two seeds are added, a stray package under
`dist/node_modules` and a workspace package holding its own copy of an entry;
each must be refused, naming it.

## gemini-5: the manifest check still accepts `dependencies`

**Checked.** True as a fact, and decided at the start (D-R126-02): the entry
says the checks that refuse the fix are changed for it and nothing else, and
`I5.release-refuses-a-workspace-dependency` runs unchanged. `publishedManifest`
writes no dependencies, the pack holds the tarball's manifest to the one it
wrote, and a dependency put back would be installed beside the one package,
which the install check refuses (a seed of the entry shows it). **Rejected.**

## gemini-6: the published drive's retry window and isolation

**Checked.** Holds in part. Ten tries thirty seconds apart span 270 s, less
than the 300 s `max-age`; but with `--prefer-online` npm revalidates on each
try, so the `max-age` is not the bound the arithmetic assumes. The reused
directory and the missing `--cache`/`--userconfig` hold. #483's code, outside
this unit. **Recorded with R46b.**

## gemini-7: fetch count, the pinned npm's integrity, the workflow regex

**Checked.** About 61 `npm pack` calls per run hold; they go through npm's
shared cache, so all but the first of each are served locally (not measured).
Kept as a tradeoff: the check fetches what it compares against, and caching
those across checks would be a second copy to trust. The pinned npm is fetched
and run with no integrity of its own pinned: holds, and it is exactly how the
release workflow installs the npm that publishes; **recorded with R46b**, with
the workflow (a gate path). The regex reading the pin fails closed with a
message naming the count; a harmless rewrite of the workflow line fails loudly
rather than passing. **Rejected** as a defect.

## gemini-8: a symlinked install path

**Checked.** Does not hold where it was tested: a real symlink on this
Windows host, `findPackageJSON` returned the path through the link, matching
the expected path built from the same install path. macOS's `/var` →
`/private/var` was not testable here; CI runs Linux and Windows. **Rejected**,
with that limit stated.

## gemini-9: the packed manifests

**Checked.** Holds: `treeRoots` read source manifests, the pack stages packed
ones, and nothing compared them.

**Changed (0e68632).** `assertRootsAgree` refuses a released package packed
depending on other third-party packages than its source manifest names, naming
it; `packRelease` runs it before reading the tree. Test: "refuses a packed
manifest whose third-party dependencies are not the source manifest's".

## gemini-10: file modes

**Checked.** Holds: `carryTree` wrote new files, so a carried executable lost
its mode on a POSIX host.

**Changed (0e68632).** `copyFileSync`, which keeps the mode. Test "carries
each file with its mode", skipped on Windows, where modes are not kept.

## gemini-11: the small edges

- Empty roots: holds; `lockedTree` now refuses to read a tree for no released
  package (0e68632, test added).
- Peers without `peerDependenciesMeta`: codex-1.
- `--globalconfig`: holds; the entry's install and its tampered-bytes check
  now load an empty global configuration as well as an empty user one
  (7315e3e). `npm_config_*` variables do not reach the child: the drive's
  environment is an allowlist.
- The fixed bookkeeping names (`.bin`, `.package-lock.json`): true; the check
  is of an npm install, which is what both drives and the entry make.
  **Rejected** as a defect.
- Double-quoted keys: the reader refuses them, which fails closed. **Rejected.**

## Process note

The script fixes landed as one commit (0e68632) rather than one per finding,
because they change the same two functions and their tests were written and
shown failing together; the commit message names each finding.
