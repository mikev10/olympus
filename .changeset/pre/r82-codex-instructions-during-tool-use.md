---
"@olympus-ai/driver-codex": patch
---

The Codex driver's tests gain a control for instruction files loaded during tool use (R82). The driver's relay forwards to a recording endpoint that scripts a command in a nested directory, a patch of a file there, and an image view there, and calls no model. With the driver's instruction settings removed, the pinned CLI (0.166.0) sends the root `AGENTS.md` from the start and no instruction file planted in the nested directory, before or after the tools run. So no assertion is registered: one would pass with the settings deleted. The test fails if a later CLI starts loading one. The driver's behaviour is unchanged.
