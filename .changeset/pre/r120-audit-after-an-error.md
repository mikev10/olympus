---
"@olympus-ai/conformance": patch
---

The registry holds every nightly auditor to what it asks after a failure. Each audit runs for real through the nightly job with its advisory host answering with a server error, a rate limit, a redirect to another path, or a redirect to a host that is not granted. What the tool asks then is held by method, path and body, and the audit is refused or read whole, never recorded as clean.
