# Triage of R45's external reviews, 2026-12-05

Two reviews counted, one per family, each on its first run: Codex
(gpt-6-astra, 60,062 input tokens against a floor of 34,722) and Gemini
(gemini-4-neon, 50,618). Neither was rerun. Both replies matched their
manifests' `replySha256` before a header was added.

**Counts.** Codex raised 6 findings: 4 hold, 2 hold in part, none failed.
Gemini raised 8: 4 hold, 2 hold in part, 2 do not hold. Four findings were
raised by both families. Five fixes were applied, two findings became
issues, and one is the known limit the unit already recorded.

**How each was checked.** Every finding went to a reader with no context of
the unit, who was given the claim and the files and answered confirmed,
not in the code, or partly right. The findings that predict what npm or pnpm
does were then run in the unit's pinned image with no network (npm 10.9.8,
pnpm 10.18.3): fifteen cases, named `p0` to `p11` and `n0` to `n3` below.
Where a reading and a run disagreed, the run decided.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-2 | The name rule trusts the lockfile's dependency fields, which the change writes | both | holds | fixed, 37f2beb |
| codex-2, gemini-1 | Registry code can load a member through a root-level link by a name no manifest declares | both | holds | known limit, already recorded; owner `I3.runner-process-loads-only-base-code` |
| codex-3 | The member-script assertion passes when no base run was recorded | codex | holds | fixed, 37f2beb |
| codex-4 | The evidence names links from the lockfile without checking they were written | codex | holds | fixed, 37f2beb |
| codex-5 | The name rule refuses sound workspaces; a member's `bin` gets an npm workspace refused | codex (the `bin` half with gemini-6) | holds in part | the rule is a recorded choice; the `bin` half does not hold |
| codex-6, gemini-7 | The browse test misses leaks on error paths and can fail on a slow host | both | holds in part | not R45's; #338 |
| gemini-3 | `pnpm-workspace.yaml` reaches the install as written, and pnpm reads settings from it | gemini | holds in part | needs a contract change; #337 |
| gemini-4 | A pnpm importer key outside the tree is read as the root | gemini | holds | fixed, 935ec5d |
| gemini-5 | The runner check accepts a runner under a linked `node_modules` | gemini | holds | fixed, b8b7264 |
| gemini-6 | pnpm's `.bin` shims are files the link check never sees | both (with codex-5) | does not hold | none |
| gemini-8 | The pre-run cost estimate may understate a `medium` run | gemini | does not hold | none |

## codex-1, gemini-2: the name rule trusted the lockfile

**Holds, and it was a way through.** `depends()` and `shadows()` in
`packages/adapters/src/install.ts` took the names a registry package
depends on from that package's entry in the lockfile, and nothing read the
installed package. Run (`n1`): a workspace whose base links member `m`, a
packed package `pkg` whose own manifest depends on `m`, and a lockfile with
`dependencies` deleted from `pkg`'s entry. `npm ci`, with the declared
arguments, exited 0 and `pkg` resolved `m` to `packages/m/index.js`. The
reader admitted that lockfile, and the base already held the link.

**Fix.** After the install, `dependsOnALink` in `packages/api/src/install.ts`
reads the manifest of every package the install wrote and refuses where one
names a linked member under dependencies, optional or peer. Those bytes are
the ones the lockfile's hash covers. Three options were weighed and are
recorded in D-R45-04; having each installer declare how to read its
packages was rejected here because it is a contract change.

**Shown failing first.** The new case in
`I3.workspace-link-never-reaches-hashed-code` failed against the unfixed
code: the check was left unstarted for `''`, where it now names
`node_modules/host depends on @w/a`.

## codex-2, gemini-1: a root-level link is reachable by an undeclared name

**Holds. It is the known limit A-R45-01 records**, which the maintainer
confirmed with the rule. Run for pnpm (`p0`): with the root importer
depending on `@w/a`, code inside the installed `dep` resolved `@w/a` to
`packages/a/index.js`, by Node's walk up from `node_modules/.pnpm`. Without
that root dependency (`p1`) it resolved nothing. Gemini is right that the
conformance probe's root does not depend on the member, so it proves the
second case only.

**Nothing changed.** With the fix above, a package that *declares* the name
is refused. A package that loads a name it never declares is not something
a lockfile or a manifest can show; closing it means bounding what the
runner's process may load, which is the pending entry
`I3.runner-process-loads-only-base-code`. Refusing root-level links
(Gemini's suggestion) would refuse every npm workspace, since npm links
every member there. The probe was not given a root-importer case: it would
assert the limit, not a property.

## codex-3: the member-script assertion accepted an absent record

**Holds.** `unstartedOnBase` returns `''` for a missing base run, and the
through-the-line part of `I3.workspace-install-runs-no-member-script`
required only that. **Fix:** it now requires the base run's record, an
install in it, and a result for the check (`ranOnBase`). The Docker probes
in the same assertion were never affected.

## codex-4: links recorded from the plan

**Holds.** `record.links` came from the lockfile, and `linkOut` refuses
links it meets without requiring the declared ones. **Fix:**
`linkUnwritten` refuses an install that did not write a declared link, as a
link, to its member. Shown failing first with the fix above; the new case
removes the link after the stand-in's install.

## codex-5: sound workspaces the rules refuse

**Holds in part.**

- *The name rule is global.* True: a member named as any installed package's
  dependency is refused even where that package carries its own nested
  copy. Kept, as a choice: resolving per path puts Node's resolution
  algorithm inside the gate. Recorded in D-R45-04, and the README says what
  is refused.
- *A member with a `bin` gets an npm workspace refused.* **Does not hold.**
  Run (`n0`): a member declaring `bin`, locked by npm, installed with the
  declared arguments. npm wrote no `node_modules/.bin` entry, because the
  install's sandbox holds the manifests and not the file `bin` names. The
  refusal exists for an install that does write one.

## gemini-6: pnpm's `.bin` shims

**Does not hold.** The reviewer asked for this to be run. In pnpm's default
layout, with the member's `bin` file absent as it is in the sandbox, no shim
was written (`p0`, first run); with the file present one was, as a regular
file. So in the install the runtime makes there is no shim to miss. Under
`nodeLinker: hoisted` pnpm writes `.bin` *links* through the member whether
or not the file exists, and the check after the install refuses those. No
change; stripping `bin` from the copied manifests was considered and not
done, because nothing was found for it to fix.

## gemini-3: `pnpm-workspace.yaml` is copied as written

**Holds in part.** The file is copied unchanged, and has been since R34.
pnpm 10.18.3 honours `nodeLinker: hoisted` (`p2`) and `modulesDir` (`p9`)
from it with no lockfile change. It does not honour
`hoistWorkspacePackages` (`p5`), `ignoreScripts: false` with
`onlyBuiltDependencies` (`p6`) or `dangerouslyAllowAllBuilds` (`p7`) over
the declared arguments: no script ran in any case.
`injectWorkspacePackages` fails the frozen install (`p11`).
`configDependencies` was not run; it needs a registry. No bypass was
produced.

**Not fixed here.** Keeping only the keys an install needs means the
installer declares them, which changes `DependencyInstaller`, a contract.
That is not a review fix. Filed as #337, proposed for the unit that moves
the pnpm pin (D-R45-02), which proves every setting again.

## gemini-4: an importer key outside the tree

**Holds.** `inside('', importer) ?? ''` read `../out` as the root.
**Fix:** only `.` is the root; any other key that is not a directory of the
tree is refused, naming it. A case in
`I3.workspace-link-never-reaches-hashed-code` proves it.

## gemini-5: a runner under a linked dependency tree

**Holds for the function; the line already removed such a link.**
`missingRunner` resolved `node_modules` itself, so a `node_modules` linked
to a directory of the tree vouched for the runner inside it. On the line
the install replaces every dependency tree, links included, before a check
starts. **Fix:** the tree is resolved and the dependency tree under it is
not. A case in the same assertion proves it.

## codex-6, gemini-7: the browse test

**Holds in part, and it is not R45's.** The change rode in the range from
#326. Confirmed: error-path tests never count containers, and the wait for
a running container is about ten seconds. Not confirmed: a hang. The
package's 120-second test timeout bounds every Docker call. Filed as #338.

## gemini-8: the cost estimate

**Does not hold as a defect.** The reviewer said the estimate could
understate a `medium` run until one was measured. This review is that
measurement: Gemini's run reported 32,942 thinking and 3,983 reply tokens,
36,925 against the assumed 36,500, and the runner's post-run cost is
computed from the reported counts. Both reviewers found that the change
cannot make a run count without the bundle being taken in.

## What the fixes touch

Commits 935ec5d, b8b7264 and 37f2beb, after the plan in D-R45-04 (3f86692).
37f2beb carries three findings because they change the same two files.
No contract changed. `node scripts/local-check.ts preflight` passed over
the five registry entries the fixes touch before each was committed, and
the full run was made once after the last.
