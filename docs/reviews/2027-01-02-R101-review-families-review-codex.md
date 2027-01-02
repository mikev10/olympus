BASE: reviewed/R135  
HEAD: a1d9e7cc  
packages/core/test/review-families.test.ts  
0ad70358f193cffd0003fb988c8e4c9a

Prior context: none. Lookups: I attempted to read the local bundle, but the tool was blocked. I reviewed the complete bundle in the prompt; I made no project or external lookups.

- `packages/api/src/nightly-review.ts:353` and `packages/api/src/line.ts:2430` — **unclear — high** — Both paths check the driver’s resolved family before the call, then trust the result’s reported family afterward. The nightly call passes a *tier*, not the checked model (`nightly-review.ts:396`). If a trusted driver’s tier routing changes between resolution and invocation, it can call an excluded family; the model can report an allowed family, so both checks pass and the review is counted. The run path has the same apparent gap at `line.ts:2461`. **Resolve:** bind the checked model to the invocation or obtain its actual identity from a trusted driver channel. Confidence: moderate; the driver invocation contract, absent from this bundle, would establish whether it already guarantees that binding.

- `packages/conformance/src/registry/review-families.ts:240` — **factually wrong — medium** — The L3 assertion calls `seatReviewer` directly. It would still pass if the line began treating an allowed `reviewFamilies` entry as an exemption from L3’s same-family refusal. An integrated L3 run assertion would catch that mutation. The admission assertions also depend on exact message fragments through `policyRefused` (`review-families.ts:83`): harmless refusal wording changes can fail them. Check structured refusal fields for behavior and test the L3 path through the line.

The validation, admission, resume, and seat checks appear sound for the **family the driver declares at each check**. With the field absent, the new guards return without refusing. I found no tautological check beyond the L3 integration claim above, and no shown error or missing-result path that turns a refusal into a pass. The casts in the assertions do not bypass runtime validation. The adversarial question is appropriate, but whether the timing construction is reachable depends on the driver contract.