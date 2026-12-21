---
"@olympus-ai/driver-claude-code": patch
"@olympus-ai/conformance": patch
---

A new assertion, `I3.workspace-instructions-not-loaded-during-tool-use`, covers instruction files the Claude Code CLI loads while a tool runs (#206). The recording endpoint answers a turn with a `Read` of a file under a nested directory. Every request the session sends, before and after the read, is compared across a workspace with and without a nested `CLAUDE.md`, a `CLAUDE.local.md`, a nested rules file, and a root rule scoped to the file's path. A control without `--setting-sources ''` shows all four arriving with the read's result. The driver's behaviour is unchanged.
