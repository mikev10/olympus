---
"olympus-ai": minor
"@olympus-ai/core": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A policy can name the model families that may review (R101, #389). The optional `reviewFamilies` key is a list of one or more families. It binds every seat at `review` (the reviewer, each later seat of a panel, and the security reviewer) and the two nightly reviewers. It only refuses. `create` refuses a run whose reviewer would be of a family outside the list, at its starting tier or at a tier a risk class raises it to, before a base is taken, and `resume` refuses the same (`reviewFamiliesRefusal`). Where a seat runs, a seat whose driver resolves, or whose result reports, a family outside the list is refused as `review-family-not-allowed`, decided by the line, and is not counted. A nightly seat outside the list is refused as `seat-refused`. Validation refuses an empty list, a family twice, a family outside the alphabet, and a panel seat whose family the list does not hold. Absent or null, a policy does what it did before. The list never selects a driver and changes no grade or anything L3 refuses. The shipped policy and the one `init` writes carry the key commented out, and `init` names it beside the second family.
