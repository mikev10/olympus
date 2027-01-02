# External review of R101, codex, 2027-01-02

The review of R101, the policy names the family that reviews: the
`reviewFamilies` policy field, its admission, resume, line and nightly checks,
and their conformance assertions. The triage is
`2027-01-02-R101-review-families-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run under a
  read-only sandbox, with recorded approval policy `never`, in an empty
  scratch working directory and a scratch config home holding only
  `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing
  of both is the manifest's `cleanRoom`. Outcome `counted`: 64,119 input
  tokens against a floor of 39,779, and all four bundle markers echoed.
- **Cross-family agreement:** codex-2 was raised by Gemini too (gemini-1 for
  its L3 half, gemini-2 for its half on matched message text). codex-1 was
  raised by Codex alone.
- **Date:** 2027-01-02
- **Bundle:** `2027-01-02-R101-review-families-review-bundle.txt`, SHA-256
  `2a232886be8754cb61cb77040ad3302c91ff4d52acdc8bd712a9059cee2ae30c`, base
  `aea4a619` (`reviewed/R135`), head `a1d9e7cc` (the unit's built tip). It
  held every changed file of the three unit commits, new files whole and
  modified files as function-context diffs. `docs/decisions/R101.md`,
  `docs/decisions/README.md` and `docs/plan/STATUS.md` were left out and named.
  Prompt: `2027-01-02-R101-review-families-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had none, that a read of
  the local bundle file was blocked by its tool, and that it reviewed the
  bundle in the prompt and made no project or external lookups. This is its
  own report and cannot be checked independently.
- **Coverage, and any gap:** items 1 and 2 were answered with findings. Items
  3, 4 and 6 were answered in one closing paragraph: no fail-open path found,
  the casts in the assertions noted, and the validation, admission, resume and
  seat checks called sound for the declared family. Item 5 got no answer.
  Item 7 got one sentence calling the question appropriate.
- **Citations:** line numbers are positions in the bundle's new side, not in
  the repository, and were treated as hints. Each finding was located by the
  construct it names.

---

BASE: reviewed/R135  
HEAD: a1d9e7cc  
packages/core/test/review-families.test.ts  
0ad70358f193cffd0003fb988c8e4c9a

Prior context: none. Lookups: I attempted to read the local bundle, but the tool was blocked. I reviewed the complete bundle in the prompt; I made no project or external lookups.

- `packages/api/src/nightly-review.ts:353` and `packages/api/src/line.ts:2430` — **unclear — high** — Both paths check the driver’s resolved family before the call, then trust the result’s reported family afterward. The nightly call passes a *tier*, not the checked model (`nightly-review.ts:396`). If a trusted driver’s tier routing changes between resolution and invocation, it can call an excluded family; the model can report an allowed family, so both checks pass and the review is counted. The run path has the same apparent gap at `line.ts:2461`. **Resolve:** bind the checked model to the invocation or obtain its actual identity from a trusted driver channel. Confidence: moderate; the driver invocation contract, absent from this bundle, would establish whether it already guarantees that binding.

- `packages/conformance/src/registry/review-families.ts:240` — **factually wrong — medium** — The L3 assertion calls `seatReviewer` directly. It would still pass if the line began treating an allowed `reviewFamilies` entry as an exemption from L3’s same-family refusal. An integrated L3 run assertion would catch that mutation. The admission assertions also depend on exact message fragments through `policyRefused` (`review-families.ts:83`): harmless refusal wording changes can fail them. Check structured refusal fields for behavior and test the L3 path through the line.

The validation, admission, resume, and seat checks appear sound for the **family the driver declares at each check**. With the field absent, the new guards return without refusing. I found no tautological check beyond the L3 integration claim above, and no shown error or missing-result path that turns a refusal into a pass. The casts in the assertions do not bypass runtime validation. The adversarial question is appropriate, but whether the timing construction is reachable depends on the driver contract.