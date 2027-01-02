---
"@olympus-ai/benchmark": patch
---

A run of the deterministic tier that stops at `intake`, `spec`, `test-design` or `plan` is a harness failure, thrown and never counted (R131). Every item of an arm shares its base and the item's change is made at `build`, so such a stop says nothing about the item. The error names the station, the refusal's reason and, for a `base-mismatch`, each check the refusal names with what it declared, its exit code and its cause, beside the reason the base record gives for a check that did not start or the end of what a started check printed.
