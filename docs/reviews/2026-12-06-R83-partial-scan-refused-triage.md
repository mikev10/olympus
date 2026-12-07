# Triage of R83's external reviews, 2026-12-06

Two reviews, both counted on the first run; no rerun. Replies:
`2026-12-06-R83-partial-scan-refused-review-codex.md` (gpt-6-astra) and
`2026-12-06-R83-partial-scan-refused-review-gemini.md` (gemini-4-neon).

**Counts.** codex: 5 findings (4 numbered, 1 unnumbered): 4 hold, 1 is a
tradeoff rejected, 0 do not hold. gemini: 10 findings: 5 hold, 4 hold in part,
1 is a tradeoff rejected; inside the 4, three sub-claims do not hold (4.2,
6.1, 6.3). Both families raised four of the same things. Fixed on the branch:
3 (one behaviour, two in tests). Held with an issue: 5.

Each finding was checked by a fresh reader given the claim and the files, and
the scanner claims were run against the pinned images.

| Finding | Claim | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1, gemini-1, gemini-2, gemini-7 | The benchmark workflow runs a pull request's code with the key and trusts it to hold the cap | both | holds; gemini-2 in part | other work, #353 |
| gemini-3 | A rule that reads every file hides a language rule that skips one | gemini | holds, reproduced | held, #350; README says so |
| codex-2, gemini-5 | The seeded secrets sample paths | both | holds, reproduced | held, #351; README says so |
| codex-3, gemini-6 | The tests take their expectations from the code under test, and leave paths untested | both | holds; gemini-6 in part | fixed, 805309b and e0c2a60 |
| codex-4, gemini-4.1 | A file in a language no manifest names is required of no scan | both | holds as described; it is the decided boundary | held, #352; README says so |
| gemini-4.2 | A `setup.py` repository is read as clean with nothing scanned | gemini | does not hold | none |
| gemini-4.3 | A link named as source is not counted; nor is a script with no extension | gemini | holds | link fixed, e0c2a60; script in #352 |
| gemini-8 | A `requirements.txt` under `docs/` names Python | gemini | holds; it refuses, never admits | #352 |
| gemini-9 | The merge token text understates what the token reaches | gemini | holds in part | other work, #354 |
| gemini-10 | The name scan removes the seed by fingerprint, not path | gemini | holds as described | rejected |
| codex, unnumbered | A repository may hold `runtime-scan-proof` | codex | tradeoff | rejected, D-R83-01 |

## codex-1, gemini-1, gemini-2, gemini-7: the benchmark workflow

Checked `.github/workflows/benchmark-model.yml`. `model-part` checks out the
pull request, installs it and runs its vitest configuration with
`ANTHROPIC_API_KEY`; the cap is read by `packages/benchmark/src/comparison.ts`,
which the pull request controls. The `grep` guard is a substring match. No
step pins a commit. `model-part` sets no tier and no call price, where
`model-tier` sets both. The older `model-tier` job has the same shape, so the
exposure predates the job that rode in. gemini-2 holds in part: a push changes
what runs only if it lands before the label is added.

Not R83's: the job came from D-A-CI-09 and rode in the range. A workflow change
is a CI amendment. Recorded as #353.

## gemini-3: Semgrep's list is the union over rules

Run against the pinned image: a `typescript` rule with
`paths.exclude: ['src/b.ts']` beside a `regex` rule with no `paths`. The report
lists `src/a.ts` and `src/b.ts` as scanned and finds `eval` in `src/a.ts`
alone. So `unableToFind` admits it. `--time` was tried as a way to tell which
rule read which file: an excluded file and a file with no match both read 0.0.

It holds, and no review fix closes it. A-R83-01 decided that a `regex` rule
counts as reading a file (that is how `.mts` and `.cts` are covered), and
holding each language's files to that language's rules changes that decision.
Recorded as #350 with two options. The README now says the list is of files any
rule read.

## codex-2, gemini-5: the seeds sample paths

Run against the pinned gitleaks with a token in four files. Each of
`\.(TS|PY)$`, `^[^/]+\.py$`, `^[^/]+/[^/]+/` and `\.json$` reported all five
seeds present in that tree and hid one real file. gemini-5.3 holds as well:
one rule's secret is seeded.

It holds. Adding a seed per construction closes that construction and no
other. The stronger design, a proof beside what the tree holds for each
directory and extension, replaces what A-R83-01 decided and is recorded as
#351. The README now says the seeds sample paths.

## codex-3, gemini-6: what the tests could not catch

Confirmed: `stack-source.test.ts` and the conformance assertion built their
expected extensions from `NODE_SOURCE` and `PYTHON_SOURCE`. Deleting `.jsx`
failed nothing. Fixed in 805309b: both hold the list written out, and with
`.jsx` deleted two tests fail.

gemini-6 by part:

1. Does not hold. `scan.test.ts` ("codex-2: the source a scan must have read is
   named by the stack tree") scans a tree with no manifest against a base that
   holds one and expects a refusal; the conformance line case does the same.
2. Holds. No scan passed a directory the install made that holds a manifest.
   Test added (e0c2a60); it fails with the skip dropped.
3. Does not hold for the unit tests: `stack-source.test.ts` names
   `requirements-dev.txt` and writes every manifest as text that does not
   parse.
4. Holds. No test held `scanNames` to a seed under the directory. Test added
   (e0c2a60); it fails with the name scan's seeding reverted to one file.
5. Holds. `src/mod.mts` joins the conformance fixture (805309b).

## codex-4, gemini-4.1, gemini-8: source is what a manifest names

As described: `stackSource` names a stack by its manifests, so a `.py` file in
a repository with only a `package.json` is source of nothing. That is what
A-R83-01 decided. gemini-8 is the other face: a requirements file anywhere
names Python, which refuses and never admits. Recorded together as #352 with
the option of counting every known extension. The README now says it.

## gemini-4.2: a `setup.py` repository

Does not hold. Such a repository has no manifest the adapter set knows, so it
gets no static-analysis scanner (`buildAdapterSet`), and a pinned
`static-analysis` check is refused at admission as unbound (`securityProblems`).
No scan runs to be read as clean.

## gemini-4.3: a link named as source

Holds. `copyScanned` keeps a link as a link and `filesWith` counted regular
files. Run in the pinned Semgrep image: with `src/app.js -> payload.txt`, the
scanned list holds `src/payload.txt` and not `src/app.js`. Fixed in e0c2a60: a
link with a source extension is source, so the tree is refused naming the
link. The test failed first ("expected ok: true to match ok: false"). Resolving
the link and requiring its target was rejected (D-R83-09). A script with no
extension is in #352.

## gemini-9: the merge token text

Holds in part. The README and `.env.example` do not say a fine-grained token
with those permissions reaches every unprotected branch. The claim about which
rule governs creating the run branch is about GitHub's behaviour and was not
checked. Not R83's: it rode in from #329. Recorded as #354.

## gemini-10: the name scan filters by fingerprint

As described, and nothing changes. `ScannedSecret` carries a rule, a secret and
a fingerprint, and no path, so there is nothing else to filter by. The value
it would withhold is the runtime's own proof token, which is no credential.

## codex, unnumbered: the reserved directory name

A tradeoff, decided in D-R83-01: the seeds have to be inside the scanned tree
to prove the scan reads it, and a tree that holds the name is refused before
the scan with a reason that names it.

## After the fixes

`node scripts/local-check.ts full` on f135d0e: nothing failed. The three R83
entries pass through the pinned images. 28 entries need the paid suites and
were not run here; the merge step runs them.

The bundle is tracked beside this file and its SHA-256 matches the one in the
prompt.
