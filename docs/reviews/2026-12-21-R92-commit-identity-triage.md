# Triage of R92's external reviews, 2026-12-22

Both families counted:

| Family | Model | Ingestion (floor 32,873) | Outcome |
|---|---|---|---|
| codex | gpt-6-astra | 57,268 | counted, on the third run |
| gemini | gemini-4-neon-medium | 49,657 | counted |

Codex `FAILED` twice on 2026-12-21, and both attempts are kept beside the counted run. The rule allows one rerun; the maintainer approved the third run on 2026-12-22.

**Counts.**

| Family | Findings | Hold | Hold in part | Do not hold |
|---|---|---|---|---|
| Codex | 3 | 3 | 0 | 0 |
| Gemini | 7 | 3 | 4 | 0 |

- **Raised by both:** the untested wiring from the host's settings to the integrator (codex-2, gemini-2); the released set checked against itself (codex-1, gemini-4 in part); the identity tests' dependence on how `fetch` is called (codex-3, gemini-5 in part).
- **How the findings were checked:** by the session that triaged, which did not write the unit's code, against the cited constructs, and by running whatever could be run. No subagent was used.
- **Owned elsewhere:** codex-1, gemini-3, gemini-4 and gemini-7 are about the release code of #486. R46b owns it and is open.

| Finding | What it says | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 / gemini-4 (first point) | `packRelease` checks the carried packages against its own list | both | holds | recorded, owner R46b (D-R92-10) |
| codex-2 / gemini-2 | no test holds the host's setting to the integrator it composes | both | holds | fixed, 83eadc81 |
| codex-3 / gemini-5 (second point) | the tests read `fetch` calls of one form | both | holds | not changed, reason below |
| gemini-1 | names and addresses git would change are accepted | gemini | holds in part | fixed, 018da875 |
| gemini-3 | the published-install drive names no registry; `baseEnv` may forward npm settings | gemini | holds in part | recorded, owner R46b (D-R92-10) |
| gemini-4 (second point) | the released set is every package with a `build` script | gemini | holds in part | recorded, owner R46b (D-R92-10) |
| gemini-5 (first point) | a leak into the pull request passes every test | gemini | holds | fixed, 96c11017 |
| gemini-6 | every 403 on a workflow change is worded as the permission first | gemini | holds in part | not changed, reason below |
| gemini-7 | the pinned npm installs without `--offline` | gemini | holds | recorded, owner R46b (D-R92-10) |

## The findings

### codex-2 and gemini-2: the setting could be dropped at composition

**Checked.** The code is right today: `main.ts` hands `config.git` whole to `composeHost`, which builds `new GitHubIntegrator(config.git)`. The gap is real. With that line changed to pass the repository, branch and token alone, every existing test passed.

**Changed.** `packages/api/test/host-compose.test.ts` reads an environment with `readHostConfig`, composes the host with `composeHost`, and reads the author and committer from the request the composed integrator sends. The sandbox provider and the image are replaced, since both need a daemon. With the line changed as above, the test fails with `Factory runtime` in place of the configured name. `main.ts` itself is not run: it starts a server.

### gemini-1: names and addresses git would change

**Checked.** Run on git 2.49 with `git commit-tree`:

| Configured | On the commit |
|---|---|
| `"Quoted"`, `a,`, `semi;`, `:c`, `'x`, `back\` | the punctuation at the ends is gone |
| `,,,` | git refuses it |
| `Member.`, `Smith Jr.`, `.` | as written |
| a zero-width space alone | as written, and nothing can be seen |
| `A`, U+2028, `B` | as written |
| `'a@example.com` | `a@example.com` |

So the finding holds for `, : ; " ' \` and for a name with nothing visible in it. It does not hold for a full stop, or for line and paragraph separators, which git carries as written.

**Not verified:** what GitHub's API does with such a name. Finding out means writing a commit object to a real repository, which was not done. The fix does not depend on it, since no such name reaches GitHub.

**Changed.** The one check start-up and the integrator share refuses a name that begins or ends with that punctuation, an address that begins with `'`, and a name of only spaces and invisible format characters. A joiner inside a name is taken, because some scripts need it. Rejected: refusing every format character, which would refuse those names.

### gemini-5, first point: the pull request

**Checked.** The tests read `POST /git/commits` alone. The name put into the pull request's title passed all of them.

**Changed.** The record test also reads `POST /pulls`, and holds the body to be the same with and without an identity but for the commit id. It fails with the name in the title.

### codex-3 and gemini-5, second point: the form of the `fetch` call

**Checked.** It holds: a refactor to `fetch(new Request(…))` would leave the collected list empty.

**Not changed.** Each test asserts how many requests it collected, so that refactor fails the tests loudly and can never pass them wrongly. Reading the commits at the fake server instead means exposing them from `packages/conformance/`, a gate path this unit does not declare.

### gemini-6: the wording of a 403

**Checked.** The message says the permission is what to "check first", and keeps GitHub's own answer. A rate limit or an archived repository would be worded the same way, with GitHub's text after it. The reviewer calls it acceptable.

**Not changed.** Telling the causes apart means matching GitHub's prose, which can change without notice.

### The release code: codex-1, gemini-3, gemini-4, gemini-7

**Checked.**
- **codex-1, gemini-4 first point:** `packRelease` passes `carried.map((p) => p.name)`, the list it staged itself. A package its loop left out is missing from both sides. `checkInstalledTree` uses `workspace(root)` and would name it, but that runs after publication.
- **gemini-4 second point:** the set is every package under `packages/` with a `build` script. Today that is every package but `benchmark` and `conformance`, which have none. All the internal packages are `private: true`, so the suggested filter on `private` would empty the release.
- **gemini-3:** `assertPublishedInstallRuns` names no registry, so npm's default is used. `baseEnv` is an allowlist and forwards no `npm_config_*` variable, so the second half does not hold.
- **gemini-7:** the command has no `--offline`. The tarball's own bytes are checked against the pinned integrity before it.

**Outcome.** Recorded for R46b in D-R92-10. R92 does not touch the release.

### Said by codex outside its numbered findings

- That request bodies do not prove what GitHub stores: true, and recorded above as not verified.
- That `baseEnv` was not shown: answered under gemini-3.

## After the fixes

- Each fix has a test that was seen failing without it.
- `local-check preflight` and `full` are run once, after the last fix and the merge of `v2`.
- The bundle stays committed, and its SHA-256 matches the review prompt.
