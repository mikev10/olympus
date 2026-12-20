---
"@olympus-ai/adapters": patch
"@olympus-ai/api": patch
"@olympus-ai/conformance": patch
---

The nightly audit's sandbox asks the advisory host and nothing else (R87, #355). A report counts only where the sandbox's proxy recorded the advisory host reached, and the pnpm audit fetched pnpm from that same host before it asked anything. It now runs the pnpm that pnpm's own image holds, pinned by digest (`PNPM_AUDIT_IMAGE`), so its one connection is the advisory request; an assertion holds that image to the version and the binary the install's hashed package fetches. npm's audit no longer checks for a newer npm, which was a second request to the same host. Every auditor is run in Docker with its advisory host refused, and the connections it attempts are held to those its advisory request makes.
