# External review of R73, codex, 2026-12-26

The Codex family's review of R73, review depth by risk class, over the unit's bundle. The triage of this review and of the Gemini family's is `2026-12-24-R73-review-depth-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run asking for `gpt-6-sol` by name, under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`. Three earlier runs FAILED with exit code 1 and no reply, and are kept as `.attempt-1` to `.attempt-3`.
- **Cross-family agreement:** codex-5 (gemini-2) and codex-6 (gemini-6) were raised by Gemini too. codex-1, codex-2, codex-3 and codex-4 were raised by Codex alone. The reply does not number its findings; the numbers are their order.
- **Date:** 2026-12-26
- **Bundle:** `2026-12-24-R73-review-depth-review-bundle.txt`, SHA-256 `58576ceee7372f742be7240a4342439240c27a084f3c395d85f81c0aef1bc5b1`, base `f53e3da0` (`reviewed/R51`), head `26f05f60` (the unit branch as shipped). Every new file in full and every modified file as a diff showing each changed function whole; `docs/decisions/` and `docs/plan/` are named in its change list and their contents left out. Two changes merged before the unit ride in the range: `CLAUDE.md` rule 8 and the early-release notices. Prompt: `2026-12-24-R73-review-depth-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it used no prior context, that one attempted local listing was blocked, and that it performed no project or external lookup. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1, 3 and 5 are answered by the findings, item 2 by codex-3 and codex-4, item 4 in the closing paragraph (the optional gate input is the one escape found), item 6 names the tier floor, the validation of seats and approval and the family checks as sound, and item 7 calls the framing right for the paths a diff records and says it cannot show that a policy's paths cover the risky work. No finding is made on case, separators or paths outside the tree, which the question named.
- **Citations:** line numbers are positions in the bundle's files, hints and not locations in the repository.

---

BASE: reviewed/R51  
HEAD: 26f05f60  
packages/vault/src/types.ts  
536afc50691ef7ba1c048106b38d059c

Prior context used: none. Lookups: one attempted local listing for the bundle was blocked; no project or external lookup was performed. I reviewed the complete bundle in the prompt.

- [packages/api/src/line.ts:1615](packages/api/src/line.ts:1615) — **factually wrong — high** — When a later accepted diff calls for more seats, `classifyAtReview` restores only seats marked `not-called-for`; it leaves a `passed` seat passed. [The review exit also accepts an existing panel record without checking its diff or seat count](packages/api/src/line.ts:2496). A rebuild after a one-seat review can therefore leave seat one’s judgment, or an earlier panel record, attached to the newer change. **Confidence: medium** because the bundle does not show every rebuild path or the unchanged task-reset logic. Resolve by binding each seat result and panel record to the accepted diff hash and required seat count, then invalidating or rerunning them when either changes. Check the rebuild state transitions to confirm reachability.

- [packages/api/src/line.ts:1576](packages/api/src/line.ts:1576) — **factually wrong — medium** — `reviewDepthOf` treats “no passed evidence bundle” as an empty diff and returns default depth. At review, missing accepted evidence should be an error, not a classification that can require fewer seats, a lower tier, and no class approval. The bundle does not establish whether another check always stops such a state before exit. Resolve by refusing when review has no accepted bundle; test a passed build state with no usable evidence reference.

- [packages/conformance/src/registry/review-depth.ts:99](packages/conformance/src/registry/review-depth.ts:99) — **factually wrong — medium** — The hash assertion reads `EvidenceBundle.diffSha256` and compares it with a decision populated from that same field. It never hashes the diff or checks the tree the seats received. If bundle creation starts storing a stale or constant `diffSha256`, this R73 assertion can pass while the decision names a different change. Resolve with an independently computed diff digest and a check against the review view. This is the tautological check in the new registry.

- [packages/conformance/src/registry/review-depth.ts:145](packages/conformance/src/registry/review-depth.ts:145) — **factually wrong — medium** — The “untouched class passes review” controls reject only a refusal *at review*. A run that fails earlier or never crosses the review exit satisfies that condition. Likewise, the path tests hand `classifyReview` two strings for a rename; they do not test whether the real diff producer supplies both paths. A producer change that drops a rename’s removed path can leave these checks passing while a rename out of a class receives default review. Resolve with an end-to-end rename and deletion fixture and require the expected exit state in control runs.

- [packages/core/src/station/machine.ts:190](packages/core/src/station/machine.ts:190) — **unclear — medium** — `riskClasses` is optional on `TransitionInput`, and its absence means no class approval. The current line caller supplies it, but a new or changed caller can omit the check while compiling successfully and allow a class-protected review exit. Resolve by making the review depth input mandatory for review exits, or by deriving it inside the gate rather than defaulting an omitted value to empty.

- [CLAUDE.md:58](CLAUDE.md:58) — **unclear — low** — The publishing rule names `npm publish` and related direct commands but leaves wrappers such as `pnpm publish`, release tooling, and workflow dispatch that publishes to npm. Resolve by prohibiting a session from *causing publication* through any command or workflow, with the named commands as examples.

The tier floor’s `max` calculation, validation of seat bounds and approval value, and both pre-call and post-call family checks are sound for the inputs shown. The early-release notices make appropriately qualified claims, although “passes its own checks” cannot be verified from source alone.

The adversarial framing is right for enforcing a policy against the **paths recorded in an accepted diff**. It cannot establish that a path policy covers semantically risky work: an author can put equivalent behavior in an unclassified file and receive the documented default review. That coverage question belongs to the policy writer. I found no author-controlled TypeScript cast, `any`, declaration merging, or type predicate that bypasses the running runtime here; the relevant type escape is the optional gate input above.