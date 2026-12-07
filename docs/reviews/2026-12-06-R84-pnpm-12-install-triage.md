# Triage of R84's external reviews, 2026-12-06

Two reviews, both counted on their first run; no rerun was made.

| Family | Model reported | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|---|
| codex | gpt-6-astra | 7 | 6 | 1 | 0 |
| gemini | gemini-4-neon | 6 | 4 | 2 | 0 |

Five mechanisms were raised by both families. No finding failed to hold
outright; three held in part, and the part that did not hold is named below.
Two reproduced as real bypasses when run against pnpm 12.3.4 in the pinned
image, and neither was known when the unit shipped: a lockfile that hides its
packages from the runtime (codex-1, gemini-5), and a workspace file that
makes the nightly audit report nothing (gemini-2).

Every finding was located by the construct it names, not its line. Each was
checked two ways: by a reader with fresh context given the claim and the
code at the reviewed head (514677e) and nothing else, which confirmed all
nine claims put to it; and, wherever it predicts behaviour, by running it.
Where both exist the run is the evidence.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-5 | A lockfile's packages under a YAML merge key are installed by pnpm and unseen by the runtime | both | holds | fixed |
| codex-7 | One document behind a `---` is admitted, and pnpm reads no lockfile in it | codex | holds; the consequence is a failed install, not a bypass | fixed |
| gemini-4 | A config dependency in the project document is not refused, and the README says it is | gemini | holds in part: pnpm ignores it there, so nothing is installed | fixed |
| gemini-2 (first part), codex-3 | The audit hands pnpm the workspace file as written, and `auditConfig` there empties the report; a report that counts a vulnerability and lists none is accepted | both | holds | fixed |
| gemini-2 (second part) | Downloading pnpm satisfies the audit's proof that the advisory host was reached | gemini | holds; older than this unit | recorded, #355 |
| codex-4, gemini-3 (first part) | Any standard error holding "dns error" and the like is read as the advisory host unreachable | both | holds | fixed |
| gemini-3 (second part) | A failed download of pnpm is `audit-failed`, not `advisory-unreachable` | gemini | holds as described; it is the right answer | rejected |
| codex-5 | The probes prove the declaration, not that the runtime applies it; the nightly assertion is scripted | codex, gemini-6 in part | holds | fixed |
| codex-6, gemini-6 | No deadline on a probe's container, no way to remove it, a fixed `sleep 1` | both | holds | fixed |
| gemini-6 | The kept keys are not asserted exactly; no probe of a `devEngines` pin; no real pnpm audit; the repository's manifests are copied from the working tree | gemini | holds | fixed |
| gemini-6 | The documents assertion depends on this repository's lockfile having two documents | gemini | holds as described; it is deliberate | rejected |
| codex-2, gemini-1 | The benchmark workflow runs a pull request's code with the API key and trusts it to hold the cap | both | holds in part; not this unit's change | recorded, #353 |

## codex-1, gemini-5: a merge key hides the packages

**Checked by running.** In the pinned image, with no network: a workspace
was locked by pnpm 12.3.4, and its `packages` and `snapshots` sections moved
under a top-level `<<:`. The frozen install exited 0 and placed the
dependency. The same with the sections under an anchor merged by alias did
the same. The runtime's reader, on the same bytes, returned no package: the
`yaml` library leaves `<<` as an ordinary key unless told otherwise, and
`pnpmProject` skips a missing `packages` section.

**What it breaks.** The rule that no agent is judged by an artifact it can
write rests, for dependencies, on the runtime having read every package an
install will place and found a hash for it. Here the install placed packages
the runtime never listed. codex said it had not shown code execution from
it; nor did this run. The inventory bypass is enough.

**Options checked.** (1) Refuse unknown top-level keys in the project
document (gemini's first suggestion): closes a top-level merge, not one
inside `packages`, and refuses lockfiles pnpm 9 and 10 write with keys this
reader does not list. (2) Parse with merge keys on, as pnpm does: then two
parsers must agree on every corner of YAML 1.1 merging, which is the same
bet again. (3) Refuse any document that uses an anchor, an alias, a merge
key, or an explicit tag: nothing pnpm writes uses one, and without them the
two parsers have nothing to disagree about in structure. (3) was chosen. It
is applied to the lockfile and to the workspace file, in
`packages/api/src/install.ts` (`notPlain`, `plainYaml`).

**Shown failing first.** The new conformance probe runs the merged lockfile
against pnpm and requires that pnpm installs from it, so the refusal is
shown to refuse something real;
`I3.pnpm-lockfile-documents-are-each-accounted-for` then requires admission
to refuse the same shape. The unit tests in `packages/api/test/install.test.ts`
cover the merge key, the anchor, the alias, and the tag, in either document.

## codex-7: one document behind a marker

**Checked against pnpm's source and by running.** `yaml_documents.rs` at
v12.3.4 treats a file that opens with `---\n` as holding the package
manager's document up to the next `\n---\n`, and nothing as the project's
when there is no such line. Run: a valid one-document lockfile behind a
leading `---` fails with `ERR_PNPM_NO_LOCKFILE`. The runtime read it as the
project's document, and a unit test of mine asserted that the two forms were
the same.

**Consequence.** The install fails, so nothing is installed unseen; the
reviewer's "harmless change fails later" is right and "bypass" is not
claimed. But the same disagreement about where documents begin is what a
bypass would be built from: pnpm splits on text, and a YAML parser splits on
syntax (`--- `, `--- # comment`, `...`).

**Fix.** `lockfileDocuments` splits where pnpm splits and nowhere else, then
requires each part to be exactly one plain document. A marker pnpm does not
match leaves a part with two documents, which is refused, as pnpm refuses it
(run: `ERR_PNPM_BROKEN_LOCKFILE`). Byte-order mark and CRLF are normalised
as pnpm normalises them. The wrong unit test is replaced.

## gemini-4: a config dependency in the project document

**Checked by running.** A one-document lockfile whose root importer names a
config dependency installs normally under pnpm 12.3.4 and creates no
`node_modules/.pnpm-config`: pnpm reads config dependencies from the first
document and the workspace file, and the workspace file's key is not kept.
So the finding's consequence does not hold. Its other half does: the README
said such a lockfile is refused, and `pnpmProject` did not refuse it.
`pnpmProject` now refuses a non-empty `configDependencies` at the top level
or under any importer, which makes the sentence true and leaves nothing to
a later pnpm reading it from there.

## gemini-2 (first part) and codex-3: the audit that reports nothing

**Checked by running, with a network.** A target pinning `minimist@1.2.5`:
`pnpm audit --json` reports one critical advisory and exits 1. With a
`pnpm-workspace.yaml` holding `auditConfig.ignoreGhsas` for it, the same
command prints `"advisories": {}` and exits 0, with
`metadata.vulnerabilities.critical` still 1. The parser accepted that as a
clean report. The same setting under `pnpm` in `package.json` is not read by
pnpm 12 (run: one advisory, exit 1), so the manifest is not a route.

My record of the build (D-R84-03) called the unfiltered copy adjacent and
harmless because the audit installs nothing. That was wrong, and the entry is
corrected.

**Scope.** The unit moved the audit to pnpm 12 and is about what of the
workspace file reaches pnpm. The fix needs no contract change: it is in
`packages/api/src/nightly.ts` and `packages/adapters/src/audit.ts`.

**Fix, both layers.** (1) The audit's copy of a settings file goes through
the same filter as the install's: the keys the lockfile's installer keeps.
A file that is not one plain mapping is not copied and the audit is refused
as failed, before any sandbox. (2) The parser refuses a pnpm report with no
advisory unless `metadata.vulnerabilities` is present and every count in it
is zero. (2) alone would miss one advisory ignored among several; (1) alone
would trust that no other setting can do the same. The parser check is the
whole of what codex-3 asked that could be verified: pnpm 12's counts are per
severity, and how they relate to the number of advisories in general was
not verified here, so no equality is asserted.

**Proved on the real path.** `I5.nightly-pnpm-audit-finds-what-the-tree-says-to-ignore`
runs the nightly job with the Docker sandbox against that target, with the
ignoring workspace file and a manifest pinning `pnpm@10.18.3`, and requires
the finding at `pnpm-lock.yaml:17` and egress to `registry.npmjs.org` alone.

## gemini-2 (second part): the proof of contact

Holds: `reached` is any connection to the advisory host, and corepack and
pnpm's wrapper download from that host. It was true under pnpm 10.18.3 too.
Closing it means a pinned image that already holds pnpm, or a proxy that
records paths; either is a gate-path change this unit does not declare.
Recorded as #355 with the options. It needs a unit.

## codex-4, gemini-3 (first part): which failure is "unreachable"

Holds: the pattern matched the words anywhere on standard error. Now both
must be present: pnpm's audit error code and a request that was not sent,
read with pnpm's drawn box removed so a wrapped line still matches. Options:
the code alone was rejected because it also heads an answer the host did
send. A malformed lockfile echoing "dns error" is now a failed audit.

## gemini-3 (second part): a failed download of pnpm

Rejected. It is a refusal either way, and "the audit failed" is the true
cause when what failed was fetching the tool. Matching Node's network errors
on standard error would bring back exactly what codex-4 objected to.

## codex-5: the declaration against the runtime that applies it

Holds. `I3.this-repository-installs-through-the-runtime` did run the
runtime's install, and would fail without the declared environment, but this
repository pins the same pnpm and moves nothing, so a copy step that
bypassed `installInput` would pass. Added:
`I3.pnpm-hostile-workspace-installs-through-the-runtime`, a workspace whose
manifest pins another pnpm and whose workspace file sets `modulesDir`,
installed by `installInto` in the Docker sandbox. Copied as written, pnpm
refuses the manifest; with the workspace file as written, the member is
linked under `mods`. The scripted nightly assertion now also requires the
audit's environment and its filtered workspace file.

## codex-6 and gemini-6: deadlines, cleanup, readiness, exactness

All hold, all fixed in `packages/conformance/src/registry/pnpm-install.ts`:
each probe's container has a name, a 240-second deadline, and is removed
whatever happened; the failing registry is polled until it answers, for at
most ten seconds; the kept keys and the stripped manifest keys are asserted
as exact lists; a `devEngines` pin is probed beside `packageManager`; the
repository's manifests are read from `HEAD`, not the working tree.

Rejected: decoupling the documents assertion from this repository's
lockfile. It reads that lockfile on purpose and says so when the lockfile
stops having two documents.

## codex-2, gemini-1: the benchmark workflow

Rode in the range (D-A-CI-09, #343). Holds in part. The job runs the pull
request's code with the key, and the cap is a variable that code reads.
What does not hold: the job is limited to pull requests from this
repository's own branches, and the workflow has a concurrency group
(gemini said it had neither guard against repeats). Already recorded as
#353 from R83's review; nothing is added here.

## What neither review covered

gemini left items 2 and 4 of the prompt empty. codex found no
language-level escape. Neither reviewer could run anything, and both said
so; the two bypasses above were predictions until run.

## Commits

The fixes share files, so they are three commits and not one per finding:
the lockfile and workspace-file reading (codex-1, gemini-5, codex-7,
gemini-4); the audit (gemini-2, codex-3, codex-4, gemini-3); the conformance
assertions (codex-5, codex-6, gemini-6).
