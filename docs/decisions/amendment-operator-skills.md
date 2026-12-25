# Decisions: operator-skills (amendment)

## Amendment: skills a person's own assistant session drives the CLI with

### D-A-BL-39: R133 ships four skills, the commands that install them, and one command a person types, and is built next

Asked for by the maintainer on 2026-12-24, who answered each choice below.
Merging this amendment is the confirmation of the unit's entry, and nothing
is built from it before then. `v2` at f53e3da0 holds unit ids up to R132
and decision ids up to D-A-BL-37. D-A-BL-38 is taken on an unmerged
`amend/*` branch, read across every remote branch. No branch holds R133.
So this one is 39, and its unit is R133.

- **Problem:** the published package is used through `factory-host` and
  `olympus-ai`. A person who works in a coding assistant keeps a terminal
  for each beside it. The maintainer works in Claude Code and wants to
  stay there, with the commands kept as they are.
- **Verified, on `v2` at f53e3da0:** (1) The CLI's commands are one table,
  `COMMANDS` in `packages/cli/src/cli.ts:50`: `create`, `status`, `draft`,
  `approve`, `reject`, `cancel`, `events`, `report`, `outcomes`,
  `findings`, `dismiss-finding`, `telemetry` and `readiness`. (2) Only
  `readiness` has a `--json` flag (`:114`). (3) No command lists runs: the
  one use of the `runs` path is `create`'s `POST` (`:352`), and a search
  of `packages/api/src` for a route that lists them found none. (4) The
  CLI package publishes `dist` alone (`packages/cli/package.json:9-11`),
  so skill files need a place in what is packed. (5) R20, R23, R26, R35,
  R46a and R128 are `done` in `docs/plan/STATUS.md`. (6) The package
  installs two programs: `factory-host`, which is the host and has
  `init` (`packages/api/package.json:19-21`), and `olympus-ai`, the
  client (`packages/cli/package.json:16-18`). (7) The CLI imports types
  from the API and no code (`packages/cli/src/cli.ts:6`, `:13`), and
  starts no process today, by a search of `packages/cli/src` for one.
  (8) 51 files spell `factory-host`, by a search of the `.md` and `.ts`
  files.
- **Chosen by the maintainer, each over the alternatives named:**
  - *The first set is four skills:* set up, start a run, what waits on me,
    and why it stopped. Over one skill for every command, most of which
    would add nothing to typing it, and over a single skill that starts a
    run, which leaves approvals and failures in the terminal.
  - *At a gate the skill shows, asks, then sends.* Over showing only and
    leaving the person to type the approval, which brings back the second
    terminal; and over approving by rule, which has an assistant approve
    an assistant's work.
  - *The person starts the host and the skills check it.* Over a skill
    starting it, which puts the model key and the git token in the
    assistant's session and ends the host with the session; and over
    installing it as a service, which is more to build on three systems.
  - *The skills install to the home directory by a CLI command.* Over
    writing them into each repository, where a run that touches them is
    held for a person (R128) and each repository carries a copy; and over
    a Claude Code plugin, which does not reach Codex and is versioned
    apart from the package.
  - *Subagents read only.* Over none, which fills the main session with a
    long run's output, and over handing whole skills to a subagent, which
    puts an approval or a spend one step from the person.
  - *Claude Code and Codex are both tested.* Over testing Claude Code
    alone, which would leave "works in Codex" a claim with no assertion
    under it; and over every assistant that reads the format.
  - *Built next, as its own M2 unit.*
  - *`init --skills` installs them with setup.* Over a second command
    alone, which is one step more for every new person; over `init`
    installing them unasked, which changes a person's assistant in every
    repository without their word; and over an npm install script, which
    writes to the home directory at install time and is widely blocked.
    The command of its own stays, to refresh the skills after an upgrade.
  - *`olympus-ai init` and `olympus-ai host` start `factory-host`.* The
    two names were never chosen for a person to learn: the host is a
    program of its own so that it runs with no terminal, and it is named
    without the product's name because that name stays out of code. Over
    leaving the two names, which the skills would then be written
    against; and over a unit of its own, built first, for the same change.
- **What does not change:** every command, and the guides' order, which
  documents the commands first. What a run loads: no skill and no
  instruction file from the repository. Who approves: a person, at every
  gate the policy holds for one. `factory-host`, which stays and does
  what it did. The runtime is a service and the CLI a client of it: the
  two new commands start the host and hold none of it.
- **Not verified:** where Codex reads a person's own skills from; whether
  the record can tell an approval an assistant's session sent from one a
  person typed; what listing runs asks of the API; and how the CLI finds
  the host program of its own install on native Windows. The unit checks
  each before it builds, and the second is a question for the maintainer
  if the record cannot tell.
- **Rejected:** placing this under R16 or R127. Those are templates and
  roles a run uses; this is outside every run.
- **Reverse:** delete R133's row, its entry and the sentence that names it
  in `docs/plan/DECOMPOSITION.md`, regenerate `docs/plan/STATUS.md`, and
  delete this file and its row in the index.
