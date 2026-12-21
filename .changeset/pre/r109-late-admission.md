---
'@olympus-ai/api': patch
---

A Vault write that throws between taking a run's base and writing its admission record discards the run before the error leaves admission, and a removal that fails no longer replaces the outcome: a refusal carries `leftBehind` naming the directory, a throw comes back as `RunNotDiscarded` leading with admission's own error, and the service removes what a discard left when it starts (R109, #431).
