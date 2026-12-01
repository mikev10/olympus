---
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/adapters": minor
"@olympus-ai/integrity": patch
"@olympus-ai/conformance": patch
---

The enforcement record keeps its order, is read whole, and holds no credential a file was named for (R41).

- Status, a retry, and outcomes take the latest decision from the order the Vault recorded, not from the time each carries, so a host clock that steps backward no longer shows an older failure (#164). A decision stored before the Vault kept that order is listed by its time, then its hash.
- The Vault gains `readEvidence`, `readAdmission`, and `readViolations`, each finding a record whether or not run state references it. Outcomes counts a bundle written and never committed as an attempt with no verdict, reported as `safety.unjudgedAttempts` and left out of every rate, and names the stack of a run that was admitted and stopped before its first state (#59).
- A resume gives a violation stored before a stop the decision it lacked, and adopts a bundle a stopped verify wrote instead of running the checks again, so one attempt is one bundle (#24).
- A sandbox with an egress proxy is recorded when it starts (`egress-opened`) and when its verdicts are written (`egress-closed`, with the proxy's count). Outcomes reports a sandbox opened and never closed under `safety.egressNeverClosed` (#24). A sandbox whose provider returns no proxy log is not closed. An approval's wait is paired with its grant by the order recorded.
- Where a run declares a secret scan, the names of the files a task changed go through it before any record names one. A name its rules match fails the task's gate as a new finding, and every record written holds the name with the secret's fingerprint in its place (#44). `SecurityScanner` gains an optional `secrets`; a secret scanner without it cannot scan names, and its task's attempt is spent rather than recorded.
