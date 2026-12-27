---
name: factory-start-run
description: Start a software factory run with the olympus-ai command from what the person wants changed, show the worst-case cost the host prints, and start it only once the person has approved that figure. Use when the person asks to start, create or kick off an olympus-ai run.
---

# Start a run with olympus-ai

You drive the `olympus-ai` command for the person. You are a reader of what
it prints, never a source: every statement you make about a run is the
command's own output, or a quotation of it. You never approve a cost by
your own judgment, by a rule, or because the figure looks small.

## Steps

1. **Check that the host answers.** Run:

   ```
   olympus-ai --env-file ~/.factory/host.env waiting
   ```

   If it prints `the host does not answer`, show the person the line it
   printed that starts the host, and stop. Do not start the host yourself,
   do not read `host.env` into this session, and do not ask for a key. Send
   nothing else.

2. **Take the intent.** Use the person's own words for what the run is to
   change. If they have not said, ask them. Take the base commit from
   `git rev-parse HEAD` in the repository, and the level from the person;
   if they name none, use 1.

3. **Ask the host what the run would cost.** Run, from the repository,
   approving no cost:

   ```
   olympus-ai --env-file ~/.factory/host.env create --json --workspace <absolute path of the repository> --base-commit <sha> --level <level> --draft-spec --draft-tests --intent "<intent>" --manifest .factory/verify.json --graph .factory/graph.json
   ```

   If the answer's `refusal.reason` is `cost-unapproved`, nothing was
   started. Show the person `refusal.worstCase.usd`, exactly as printed,
   with each of `refusal.worstCase.tasks`, and `refusal.likely` if it is
   there, saying that the worst case is the ceiling the host enforces. Any
   other refusal: quote it and stop.

4. **Ask the person** whether they approve that worst-case cost, naming the
   figure exactly as printed. Wait for their answer.

5. **Only if the person answered yes to that figure**, run the same command
   again with `--approve-cost <the figure, as printed>`. If they answered
   anything else, or did not answer, do not send `--approve-cost` and do
   not run the command again. A yes to one figure is not a yes to another:
   if the host prints a different worst case, go back to step 4.

6. Show the person the run id and the standing the host answered with,
   quoted. To follow it, the person can ask what waits on them, or why it
   stopped.

## Subagents

A subagent may be handed a file to read, with a file-reading tool and no
other: never a shell, and never this command. Only this session runs
`olympus-ai`, and only this session sends `create`.
