---
"olympus-ai": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/cli": minor
"@olympus-ai/conformance": patch
---

A run can start from a spec a person already approved (R74). `olympus-ai create --spec-from <run id>` (on the wire, `artifacts.spec: { from: <run id> }`) admits a run with the spec, security part, run requirements and questions that an earlier run drafted and a person approved, read from the Vault and held to that run's lock record, instead of naming or drafting a spec. Admission refuses, naming the earlier run and the reason, a run this Vault does not hold, the run itself, a supplied or itself-carried spec, a bug-fix run, a run with no `spec` lock, a lock the policy approved, a store that does not hold the bytes the lock names, a draft that is not a spec's four files, and a base whose derived test framework, command or directory has moved since the approval. No spec drafter or critic is called, the `spec` exit is the policy's cell as for a supplied spec, and nothing else of the earlier run is carried. The admission record holds the spec as a new `carried` source (A-R74-02): the earlier run, the hash of its lock record, the draft and the files.
