---
"@olympus-ai/core": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/benchmark": patch
"@olympus-ai/conformance": patch
---

A review panel (R31, #112). A policy's optional `reviewPanel` names one model family for each seat at `review`, two or three, seat one first; absent or null, `review` seats one reviewer as before. The host names the driver of each later seat as it names every seat, `reviewer2` and `reviewer3`, and admission refuses, before a base is taken, a seat with no driver, a driver whose family is not the seat's, and two seats that are one reviewer. `parseGraph` derives each later seat beside its review task as `<review>.panel-<n>`, from the seat count every `GraphBinding` now carries (`reviewSeatsOf(policy)`), so the worst case prices every seat. Each seat is graded against every author and recorded as one seat is; a seat whose driver resolves, or whose result reports, a family other than its seat's is refused as `panel-seat-family`. At the exit from `review` the runtime writes one panel record per review task from the seats' findings records, which the Vault holds to its sources (`recordReviewPanel`, `readReviewPanel`), and `review` does not exit without it (`panel-missing`). `requiresPanel` is now valid at `review`. No finding changes a task's status.
