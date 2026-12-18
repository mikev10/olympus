---
"@olympus-ai/core": minor
"@olympus-ai/sandbox": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A person deciding a gate can look at the change running, where the policy grants it (R32, #114). A new optional policy key, `preview`, names the command that serves the change, its one port, how long it has to listen, and how long a view can stay open; absent or null, no view opens. `POST /runs/:id/preview` starts a sandbox over the accepted tree, mounted read-only and with no network, after checking the tree against its evidence; `GET` and `HEAD` under `/runs/:id/preview/` read from it; `DELETE` closes it. It also closes when the gate is decided, the run is cancelled, its time is up, its sandbox stops, or the service stops. No header, body, or token of the caller's reaches the sandbox, and every answer carries only the content type and encoding the server sent, under a `Content-Security-Policy` that runs no script and fetches from the view's own path alone, `nosniff`, and `no-store`. `SandboxProvider` gains an optional `openView`, which the local provider has, and the local provider's `destroy` can be called again after one that did not remove everything. The enforcement record gains `preview-opened`, `preview-closed`, and `preview-refused`; no report, rate, or trace reads them.
