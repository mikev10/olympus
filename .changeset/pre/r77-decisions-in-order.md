---
'@olympus-ai/vault': minor
---

`readDecisions` lists a run's decisions in the order they were recorded. Of two decisions carrying the same `decidedAt`, the later in the list was written last, so a reader taking the latest no longer depends on content hashes. The local Vault keeps the order beside the records; a record stored before this is listed first.
