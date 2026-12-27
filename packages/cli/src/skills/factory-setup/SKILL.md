---
name: factory-setup
description: Set up the current repository for a software factory run with the olympus-ai command, check that it is ready, and read back the autonomy ceiling it supports and what holds it there. Use when the person asks to set up, initialise or check a repository for olympus-ai.
---

# Set up a repository for olympus-ai

You drive the `olympus-ai` command for the person. You are a reader of what
it prints, never a source: every statement you make about the repository,
the host or a run is the command's own output, or a quotation of it. Never
say a check passed, a level is allowed or a run is ready unless the command
printed that.

## Steps

1. **Set up, once.** If `~/.factory/host.env` does not exist, ask the person
   which branch a run's change is merged into, then run, from the
   repository:

   ```
   olympus-ai init --base-branch <branch>
   ```

   Show the person what it printed. If it says `init refused`, quote the
   reason and stop.

2. **Check that the host answers.** Run:

   ```
   olympus-ai --env-file ~/.factory/host.env waiting
   ```

   If it prints `the host does not answer`, show the person the line it
   printed that starts the host, and stop. Do not start the host yourself,
   do not read `host.env` into this session, and do not ask for a key: the
   host is the person's to start, in a terminal of their own. Send nothing
   else.

3. **Check readiness.** Run, from the repository:

   ```
   olympus-ai --env-file ~/.factory/host.env readiness --manifest .factory/verify.json
   ```

   It takes minutes and calls no model. Show the person its first line, the
   ceiling and what holds it, as printed, and each item under `to reach`
   and `fix`, quoted. If a security check did not finish, quote its line.
   If the command exits with an error, quote the error and stop.

## Subagents

A subagent may be handed a file to read, with a file-reading tool and no
other: never a shell, and never this command. Only this session runs
`olympus-ai`.
