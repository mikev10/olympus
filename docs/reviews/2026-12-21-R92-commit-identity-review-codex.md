# External review of R92, codex, 2026-12-21

R92 lets the host name the identity the runtime's commits carry, and names the Workflows permission when GitHub refuses a workflow file. The bundle also held the release-code fixes of #486 (R46b), which merged after the last reviewed tag. The triage of both reviews is `2026-12-21-R92-commit-identity-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`. This is the third run against the bundle. The first two `FAILED` on 2026-12-21 (`-codex.attempt-1.run.json`, exit 1 after a shell command the sandbox blocked; `-codex.attempt-2.run.json`, exit 1 with no token count). The maintainer approved the third, which ran on 2026-12-22.
- **Cross-family agreement:** codex-1 was raised by gemini too (gemini-4, in part), codex-2 by gemini (gemini-2), and codex-3 by gemini (gemini-5, in part). codex raised none alone.
- **Date:** 2026-12-22
- **Bundle:** `2026-12-21-R92-commit-identity-review-bundle.txt`, SHA-256 `8f4442ec60e12060998dd30eca77261a78df362463b85d484f93617ec0718214` (the manifest's `bundleSha256`), base `56618dc5` (`reviewed/R126`), head `3ac003df` (R92's tip before review). It held every changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`: new files in full, the rest as function-context diffs. Prompt: `2026-12-21-R92-commit-identity-review-prompt.txt`.
- **Prior context and lookups:** the reviewer stated no prior project context and no external lookups, and that a local git check it tried was blocked. This is a self-report and is not independently verifiable.
- **Coverage, and any gap:** items 1, 2 and 5 answered through the numbered findings; items 3 and 4 answered together ("no demonstrated cast, declaration-merging, generic-erasure or exception-to-success bypass"); item 6 answered (six mechanisms judged sound); item 7 answered (the framing fits configuration and regression testing, and the release needs a trust boundary of its own).
- **Citations:** line numbers are positions on the new side of the bundle's diffs, not located repository lines; each was resolved against the named construct during triage.

---

BASE: 56618dc5  
HEAD: 3ac003df  
scripts/test/release-tree.test.ts  
f7271f20852fb358bd10d89f7990fb19

I had no prior project context and performed no external lookups. I reviewed the supplied bundle. Tests were not run; an attempted local Git normalization check was blocked.

1. **scripts/release-pack.ts:345 — factually wrong — medium — The expected workspace set comes from the assembly being checked.**  
   `released: carried.map(...)` cannot detect a package omitted from both assembly and `carried`. For example, accidentally exclude a released workspace leaf with no third-party dependencies from the carrying loop. Its missing dependency map becomes `{}` in `assertRootsAgree`, and the final membership check receives an expected set that already excludes it.

   This is a concrete regression the packing assertion would miss, not evidence that the current loop omits a package. The installed-tree check independently uses `workspace(root)`, but the workflow runs that after publication.

   **Resolution:** derive the expected names from the original `packages` inventory, excluding the published CLI, and test an omission through `packRelease`. Confidence: high.

2. **packages/api/test/host-config.test.ts:243; packages/api/test/integrate.test.ts:489 — factually wrong — medium — The new tests do not establish host-to-integrator wiring.**  
   The configuration test checks `settings.git.identity`; the integration helper separately supplies `identity` directly to the constructor. A composition change that reconstructs the integrator options with only repository, branch and token would leave every new test passing while configured hosts silently use the default identity.

   The composition code is not shown, so this is a coverage finding, not a claim that the present wiring is broken.

   **Resolution:** compose through the production host path using a configured environment and inspect both commit requests. Confidence: high.

3. **packages/api/test/integrate.test.ts:477 — a tradeoff I would have made differently — low — Request interception depends on the spelling of the fetch call.**  
   A harmless refactor from `fetch(url, init)` to `fetch(new Request(url, init))` makes the collector capture nothing: it requires `init.method` and a string `init.body`. The requests still reach GitHub correctly, but the identity tests fail.

   **Resolution:** inspect received HTTP bodies at the fake server, or normalize both fetch forms and read a cloned request. Confidence: high.

The following mechanisms appear sound within the supplied boundary:

- The constructor validates the selected identity, copies its two strings, and freezes that copy. Both commits use that same copy for author and committer. Subsequent mutation of the caller’s ordinary object cannot change it.
- Neither supplied identity field enters the commit messages or returned integration record. The tests genuinely exercise both commits and would catch straightforward removal or half-application of the identity on that exercised path.
- The workflow diagnostic catches only the change-tree request’s structured 403 error and requires an added or modified workflow path. It suggests checking permission rather than asserting that permission was conclusively the cause. It retains the original error message, including the existing 300-character response limit.
- Given an independently supplied expected set, `assertCarriedTree` checks both extra and missing workspace names. The installed check supplies such a set.
- The workflow checks the downloaded npm tarball’s integrity before installing that file. I found no demonstrated substitution path in the shown sequence.
- Registry retries do not themselves yield a pass: success requires npm exit zero, followed by version, provenance, signature and installed-tree checks. E404/ETARGET can concern a dependency rather than the requested release, making the retry explanation imprecise, but that does not establish a false pass.

I found no demonstrated cast, declaration-merging, generic-erasure or exception-to-success bypass under the stated trust model. Getter tricks and prototype replacement would require control inside the trusted runtime process.

Two conclusions remain unproven by this bundle. First, request-body equality does not establish that GitHub preserves every accepted name exactly; I cannot responsibly name a confirmed normalization counterexample without checking that boundary. Second, `baseEnv` is not shown, so I cannot establish whether inherited npm configuration survives the supposedly isolated configuration.

The framing is appropriate for configuration admission and regression testing. It needs a separate trust boundary for releases: repository build and packing scripts execute on the publisher. These assertions can catch accidental assembly errors; they cannot establish safety against an adversary allowed to replace the release program itself.