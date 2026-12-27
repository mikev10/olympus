---
"olympus-ai": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
"@olympus-ai/driver-claude-code": patch
"@olympus-ai/driver-codex": patch
---

Claude Code and Codex can drive the CLI from a person's own session (R133).
`olympus-ai skills install` writes the skills the package ships to
`~/.claude/skills` and `~/.agents/skills`, and to no repository; it refuses a
skill directory it did not write or one edited since, and writes nothing
then, and a second run at the same version writes nothing. `olympus-ai init`
and `olympus-ai host` start the install's own `factory-host` with the
arguments given and return its exit code; `init --skills` also installs the
skills. A command that finds skills of another version says so on stderr and
runs. `olympus-ai waiting` lists the runs stopped at a person's gate, over
`GET /runs?standing=awaiting-approval`; `create --json` and `draft --json`
print the host's answer as JSON; and with `--env-file` given, a host that does
not answer is said with the command that starts it. `init` now names
`olympus-ai host` first, and the skills command, among its next commands.
