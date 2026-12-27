# Configuration

[Getting started](getting-started.md) sets a host up with `factory-host init`. This page is the reference for what that writes: every variable the host reads, the GitHub token it needs, and the policy a run is admitted under.

## Configure the host

`factory-host` reads these variables and no others, from its environment and
from the file `--env-file <path>` names; `factory-host init` writes that file
(see [Getting started](getting-started.md#first-run)). [.env.example](../../.env.example) lists them with comments. A
missing or invalid one stops the host before it listens, and the host prints
every problem in one list.

| Variable | Required | Secret | Purpose |
|---|---|---|---|
| `FACTORY_API_TOKEN` | yes | yes | The local token every request must bear, at least 32 characters. |
| `FACTORY_LISTEN_PORT` | yes | no | The port the API listens on. |
| `FACTORY_LISTEN_HOST` | no | no | The address the API listens on. Default `127.0.0.1`. |
| `FACTORY_POLICY_FILE` | yes | no | The `policy.yaml` every run is admitted under. |
| `FACTORY_ROLES_DIR` | yes | no | The roles directory seats are compiled from, outside the repository and the trees. |
| `FACTORY_RUBRICS_DIR` | no | no | The rubrics a drafting run's critics are given. Unset, a run that drafts is refused at admission. |
| `FACTORY_VAULT_STORE` | yes | no | The directory the Vault owns. |
| `FACTORY_REPOSITORY` | yes | no | The git working copy runs are admitted from. `create --workspace` names this path. A run reads it at admission and never writes to it. |
| `FACTORY_TREES` | yes | no | Where each run's trees are kept. It must allow symbolic links. |
| `ANTHROPIC_API_KEY` | yes | yes | The model key, held by the host's relays and given to no sandbox. |
| `FACTORY_PRINCIPAL` | no | no | Who a request bearing the token is, as approvals record it. Default `local`. |
| `FACTORY_GIT_REPOSITORY` | yes | no | The GitHub repository a passed run merges into, as `owner/name`. |
| `FACTORY_GIT_BASE_BRANCH` | yes | no | The pushed GitHub branch a passed run's pull request targets. Check that branch out before taking the run's `--base-commit` SHA, and keep its head unchanged while the run is in flight. For a first experiment, use a disposable branch such as `olympus-trial` rather than `main`. |
| `FACTORY_GIT_TOKEN` | yes | yes | The token that creates the run branch and pull request and merges it, held by the host and given to no sandbox. Use the fine-grained permissions described below. |
| `FACTORY_COMMIT_NAME` | no | no | The name the runtime's commits are authored and committed as. With `FACTORY_COMMIT_EMAIL`, both or neither. Unset, `Factory runtime`. See [Hosted previews](previews.md#hosted-previews). |
| `FACTORY_COMMIT_EMAIL` | no | no | The address those commits carry. With `FACTORY_COMMIT_NAME`, both or neither. Unset, `runtime@factory.invalid`. A blank or padded name, a name holding `<`, `>` or a control character, a name that begins or ends with punctuation git strips (a comma, colon, semicolon, quote or backslash), and an address that is not `name@domain.tld` stop the host before it listens. |
| `FACTORY_CONTAINER_UID` | no | no | The uid sandboxes run as. Both or neither with the gid. Required on a host with no uids, such as native Windows, where the host refuses to start without it; any non-root uid works there, and `init` writes `1000`. |
| `FACTORY_CONTAINER_GID` | no | no | The gid sandboxes run as. |
| `FACTORY_ENDPOINT_CONFIG` | no | no | A JSON file naming an OpenAI-compatible endpoint, the seats it fills, and optionally `keyCheckPath`, a path start-up may `GET` to check the key. |
| `FACTORY_ENDPOINT_KEY` | no | yes | That endpoint's credential. Not set for an endpoint declaring scheme `none`. |
| `FACTORY_CODEX_SEATS` | no | no | The seats the Codex driver fills, comma-separated. Both or neither with its key. |
| `FACTORY_CODEX_KEY` | no | yes | The OpenAI key the Codex relay is given. It needs permission to write responses and no other. |
| `FACTORY_CHECKS_TOKEN` | no | yes | Reads check runs, for runs with an observation window. Unset, such a run is refused when its window closes, and a run that drafts its observation plan is refused at admission: a drafted plan may name only checks reported on the run's base commit. |
| `FACTORY_WEBHOOK_*` | no | yes | Each webhook subscription's secret, by the full name the policy gives it. Unset, that subscription verifies no delivery. |
| `FACTORY_CHAT_TOKEN_*` | no | yes | Each chat subscription's bot token, by the full name its grant's `post` gives it, used only to post into a candidate's thread. Unset, a granted post is recorded as failed (`no-token`) and nothing is sent. See [Chat as a trigger source](#chat-as-a-trigger-source). |

For GitHub, use a fine-grained token restricted to `FACTORY_GIT_REPOSITORY` with
**Contents: Read and write** and **Pull requests: Read and write**. The runtime
does not push commits directly to the base branch. It creates a `factory/<run-id>`
branch through the Git Data API, opens a pull request against
`FACTORY_GIT_BASE_BRANCH`, and merges that pull request after the required human
approval. The base branch must already exist on GitHub, and its protection rules
must allow the token to merge the pull request. Creating the run branch is governed
by the rulesets whose pattern matches `factory/<run-id>`: a ruleset on the base
branch alone does not stop it, and one that restricts creating `factory/**`
branches does. The
repository must allow merge commits, and the base branch must not require linear
history, because integration uses a two-parent merge commit.

That token reaches the whole repository, not one branch: GitHub grants a
fine-grained token its permissions for a repository and has none for a single
branch. It created and deleted branches no rule matched, and nothing but a rule
keeps it from `main`, whichever branch the runtime is pointed at. For a first trial, create a throwaway `olympus-trial` branch, push it to
GitHub, and use it as the base instead of an important `main` branch. That keeps
the runtime's merges off `main`; it does not keep the token off it, so protect
`main` with a rule first, or run the trial in a scratch repository. Check out the
base branch before taking the `--base-commit` SHA, and do not push to it while a
run is in flight: integration checks that its GitHub head is still the commit the
run started from, both when opening and when merging the pull request.

A run whose accepted change adds or edits a file under `.github/workflows/` needs
**Workflows: Read and write** on the token as well. Without it GitHub refuses the
change when `integrate` writes it, with `403 Resource not accessible by personal
access token`, and by then every gate has passed and the run's models are paid
for. Removing a workflow file, and adding a file elsewhere under `.github/`, were
accepted with Contents alone. Grant Workflows only where runs are meant to change
workflow files: a token that holds it can rewrite the repository's CI.

These answers were measured against GitHub with repository rulesets, on a
repository owned by a user account; `docs/proof/r42/github-answers.md` holds
each one and lists what was not measured.

The command line needs only the API's address and token: `--url` and
`--token`, `FACTORY_API_URL` and `FACTORY_API_TOKEN`, or `--env-file`
naming the host's file, from which it reads both. One command reads two
more: `telemetry` takes its collector from `--endpoint` and `--header`, or
from `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS`.

## Configure policy

Policy decides what a run may do; anything it does not grant is unavailable.
[examples/](../../examples) holds a working set, and a test admits runs under it,
so it stays current:

- [examples/policy.yaml](../../examples/policy.yaml): a commented policy for a
  supervised (L1) run. It caps every run at L1; a person approves the spec,
  the acceptance tests, and the merge; the stations between run on their
  evidence. It declares the build and review roles, the four drafting
  roles a run that drafts its spec or tests needs, and the planner and its
  critic for a run that drafts its task graph, which it bounds at one build
  task. Its `installRegistries`
  lets the runtime install a repository's dependencies: before any check
  runs, it installs the lockfile (`package-lock.json` or `pnpm-lock.yaml`,
  every package pinned by hash) in a sandbox of its own with no lifecycle
  scripts, and the checks run over that install with no network. An install
  is made once: a later run whose lockfile, manifests, installer image,
  install steps and granted registries are all the same takes a copy of it, checked against the
  hash it was recorded with, and its evidence names the run that made it.
  The installs are kept in `.installs` under `FACTORY_TREES`
  and are not pruned; deleting that directory is safe, and the next run
  installs again. A
  repository that declares dependencies under a policy granting no registry,
  or with a lockfile that is missing or unhashed, is refused. An npm or pnpm
  workspace installs from its root lockfile, each member linked where the
  lockfile says, and no member's script runs. What is refused is a link that
  would put code the change can write where a package installed from the
  registry loads its own dependencies: a link under a name a registry
  package depends on (read from the packages as installed, not from the
  lockfile's word for it), a link to a directory the lockfile does not declare as
  a member, a link the base's lockfile does not already hold (so a change
  cannot add a workspace package), pnpm's `file:` directories, and pnpm's
  patches. The pnpm install runs pnpm 12, pinned by the hash of its package,
  whatever pnpm the repository pins: it reads the lockfile pnpm 9 and 10
  write and the two-document lockfile pnpm 11 and 12 write. Of
  `pnpm-workspace.yaml` it reads the member list and the settings a lockfile
  records (catalogs, overrides, package extensions, ignored optional
  dependencies, and the two peer settings); every other setting written
  there is left out. A lockfile with a config dependency is refused, and so
  is a pnpm lockfile or workspace file that uses a YAML anchor, alias, merge
  key, or tag, which pnpm and the runtime could read differently. The
  nightly audit gives pnpm the same reduced workspace file.
  The nightly audit sends its advisory host the names and versions of the
  packages the lockfile holds. npm sends more when that request fails: it
  then asks an older endpoint on the same host, and sends the project's name
  and version, the dependencies its root `package.json` declares, as written
  there, and the Node version, npm version, platform and architecture. With a
  lockfile of version 1 or 2 it also sends the whole dependency tree, each
  package with the URL it was resolved from and its hash, so a private
  registry's address is in it. pnpm and the Python audit send nothing more
  after a failure.
  Its `protectedPaths` are paths a change may touch only with a person's
  approval, and they are not the whole of what escalates. A change to a
  file a coding agent or an editor runs or obeys escalates too, whatever the
  policy lists and whatever the stack: anything under `.claude/`,
  `.gemini/`, `.cursor/`, `.codex/`, `.agents/`, `.vscode/` or
  `.devcontainer/`; `.mcp.json`, `.devcontainer.json` and
  `*.code-workspace`; `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`,
  `AGENTS.override.md`, `GEMINI.md` and `.cursorrules`; and Copilot's
  `.github/copilot-instructions.md`, its two workflow files
  (`copilot-setup-steps.yml`, `copilot-code-review.yml`) and anything under
  `instructions/`, `prompts/`, `agents/`, `skills/`, `hooks/` or
  `copilot/` in `.github/`. It holds at any depth and in any letter case.
  The exit the change reaches waits for a person, and the approval names
  each such path as `protected path touched: <path>`. Nothing is refused:
  the person may want the change. A file already in the base is not judged,
  and neither is a file one of these names: if your `CLAUDE.md` imports
  another document, or a hook runs a script, add that path to
  `protectedPaths`.
- [examples/roles/](../../examples/roles): the instructions for each seat. A role
  named in the policy must have a file here. Point `FACTORY_ROLES_DIR` at a
  copy you own, outside the repository.
- [examples/rubrics/](../../examples/rubrics): what the critics of a drafting run
  check a draft against. Point `FACTORY_RUBRICS_DIR` at a copy.
- [examples/run/](../../examples/run): the files `create` reads for one small
  change: a spec, the acceptance tests, the verification manifest
  (`verify.json`, the checks the runtime runs, one of which must fail on the
  base commit), the spec's security part, and the task graph.

A role's `tools` are the driver's own names, case and all. The Claude Code
driver, which fills every seat not given to another driver, declares `Read`, `Write`, `Edit`, `Bash`, and
the rest of its CLI's built-in tools; `create` refuses a run that grants a
seat a tool its driver does not declare, naming the role and the tool. Each
role's `budget` is per task, and `maxTokens` counts the tokens a model reads
from its cache: a model reading the repository spends most of its tokens
there. The example gives the builder, the reviewer, each drafter, and the
planner 1000000, and each critic 200000.

A role's `tier` asks for a size of model, and the driver that fills the seat
decides which model that is:

| Tier | Claude Code driver | Codex driver |
|---|---|---|
| `fast` | `claude-haiku-4-5` | `gpt-5.6-luna` |
| `standard` | `claude-sonnet-5` | `gpt-5.6-terra` |
| `deep` | `claude-opus-5-5` | `gpt-5.6-sol` |

In the example the reviewer asks for `deep` and every other role for
`standard`. A role whose `escalation` is not `none` starts on its tier and
moves up after the failed gates the grant names, no higher than the grant's
ceiling. An OpenAI-compatible endpoint's file names the model each tier
sends.

A run can draft its task graph too: `create --draft-plan` in place of
`--graph`. A planner then reads the locked spec and the repository at `plan`
and proposes the build tasks and their order; the runtime adds the review
itself, a critic checks the proposal against `rubrics/plan.md`, and the gate
at `plan` passes it, a person at L1, before any task is built.

The example policy grants this, and so does the one `init` writes, with the
smallest bound: a `planning` key that allows a drafted graph one build task,
under the role `builder` and no other, and a scope at `plan` for the roles
`planner` and `plan-critic`, with no egress. Their role files, `planner.md`
and `plan-critic.md`, are in the example's roles directory and in the one
`init` writes.

```yaml
planning: { maxBuildTasks: 1, roles: [builder] }
```

A planner choosing a task's role is choosing its tools, network, and
budget, so it chooses only from the roles listed. To let a planner split a
change into more tasks, raise `maxBuildTasks`; to let it seat another role,
add the role, which must have a scope at `build`. The cost `create` prints
for such a run is the bound's worst case: that many build tasks under the
costliest role listed, plus the planner, its critic, and the review, so
each task added raises the figure you approve. A drafted graph past the
bound, or naming another role, is sent back and never run. A policy with no
`planning` key refuses `--draft-plan`.

A review can be held by a panel. A `reviewPanel` key names one model family
for each seat at `review`, two or three of them, seat one first:

```yaml
reviewPanel: { families: [claude, openai] }
```

Seat one is the `reviewer` seat. The host names the driver of each later
seat as it names every other, `reviewer2` and `reviewer3` in
`FACTORY_CODEX_SEATS` or the endpoint file's `seats`, and Claude Code fills
any it does not name. `create` refuses a run whose panel the host cannot
fill as written: a seat whose driver is of another family than the one
named, or two seats that are one driver at one model. `resume` refuses the
same, and a seat named for the reviewer that already filled another seat
before the stop. Each seat reviews
alone, in a tree of its own, and is graded against every author as the
reviewer is; a seat whose answer reports another family than its seat's
stops the run. When every seat called for has passed, and that is two
seats or more, the runtime writes one panel record for the review task: an entry for each category, file, and line a
seat named, linked to every seat that named it, with each finding it
refused listed and its cause. `review` does not exit without that record.
The findings do not decide whether the review passes; the person who
approves the merge reads them. The cost `create` prints counts every seat,
and the security reviewer stays one seat. Neither the example policy nor the
one `init` writes names a panel.

A change can be reviewed more deeply where it touches paths you mark as
risky. `reviewPanel.seats` says how many of the panel's seats, seat one
first, review a change that touches no class; left out, every seat does.
A `riskClasses` key names classes of paths, and each class sets one or more
of three things for a change that touches it:

```yaml
reviewPanel: { families: [claude, openai], seats: 1 }
riskClasses:
  payments:
    paths: ["src/billing/**", "migrations/**"]
    reviewTier: deep           # the lowest tier its review seats run at
    reviewSeats: 2             # how many of the panel's seats review it
    approval: human-required   # a person approves the review exit
```

The runtime decides which classes a change touches from the paths of the
accepted change, a removed path included, matched as protected paths are,
and from nothing else: no model rates its own change. It records that
decision before the first review seat runs. Where several classes are
touched, the strictest of each of the three applies. A seat that is not
called for is not run and ends `not-called-for`, and with one seat called
for no panel record is written: that seat's findings stand as one
reviewer's do. `reviewTier` raises every review task, the security seat
included, and never lowers one; `reviewSeats` must be at least
`reviewPanel.seats` and at most the panel's families, and needs a panel;
`approval` takes only `human-required`. A class that sets none of the
three, asks for fewer seats than the default, or names another approval is
refused when the policy loads. A `reviewTier` at or below a role's own tier
loads and leaves that role's tier as it is. So a class can add review and
never remove any. `create` refuses a run whose
class raises a seat to a tier its driver cannot fill as the panel names
it, naming the class.

Paths are matched with case counted: `src/billing/**` does not match
`src/Billing/pay.ts`. A glob that starts with `!` takes nothing out of a
class: each glob is matched on its own, so it adds every path its pattern
does not name. List the paths a class covers instead.

A class is a floor for the paths it names, not a judgement of what a
change does. A change that alters what a class guards from a file outside
its globs is reviewed at the default. The default is never less than a
policy without classes gives, a builder writes only inside the paths its
role is granted, and widening a class is an edit to the policy.

A person deciding a gate can be let see the change running. A `preview` key
names the command that serves it, with each argument written out, and the
one port it listens on:

```yaml
preview: { serve: [node, server.mjs], port: 8080, readyWithinMs: 30000, maxOpenMs: 600000 }
```

The command runs as it is written here, without a shell, over the accepted
change and whatever the runtime installed for it. `readyWithinMs` is how
long it has to accept a connection, at most five minutes, and must be less
than `maxOpenMs`, how long a view can stay open, at most one hour. A run is
held to the grant in the policy it was admitted with, so adding the key does
not open a run already created. Without the key no view opens. Neither the
example policy nor the one `init` writes sets it. [Viewing a change at a
gate](previews.md#viewing-a-change-at-a-gate) says how to open one.

Every run is also scanned by two security checks its manifest must pin.
[Security checks](security-checks.md) says what they run, how their rules
are written, and what they do not show.

### Chat as a trigger source

A mention of your Slack app in a channel you grant becomes an intake
candidate that names the thread it was posted in. Nothing runs from it: a
person reads the candidate (`GET /intake/<id>`), reads the thread in Slack,
and may admit a run from it with `POST /runs`, writing the intent
themselves. No message's text reaches a prompt, chooses a template, or
supplies a parameter, and no model reads it.

The policy enables the `chat` kind with its whole route, routes it to
`intake-candidate` (the only template it takes), and names a subscription
whose source is `slack`:

```yaml
triggers:
  subscriptions:
    - id: slack-mentions
      kind: chat
      source: slack
      transport: signed-webhook
      secret: FACTORY_WEBHOOK_SLACK      # the app's signing secret
      trustCeiling: collaborator
      labels: []
      chat:
        workspace: T0123ABCD             # the only workspace it records
        channels: [C0123ABCD]            # where a mention is read; elsewhere it is ignored
        authors:                         # who is trusted, by Slack user id; anyone else is anonymous
          - { user: U0123ABCD, trust: collaborator }
        post: null                       # or FACTORY_CHAT_TOKEN_SLACK to post back
```

Slack delivers to `POST /events/slack-mentions`. Reaching the service from
Slack, the app's settings and its install are yours to set up. The route
checks Slack's signature over its timestamp and the exact body, refuses a
delivery more than five minutes from the runtime's clock (or the policy's
`maxDeliveryAgeMs`, if lower), answers Slack's URL handshake with its
challenge, and refuses a delivery from any other workspace as `workspace`.
An edited mention, another app's message, and a mention in a channel the
grant does not list are recorded as ignored. Every refusal tells Slack not
to retry.

With `post` naming a host variable, the runtime posts into the candidate's
thread at most three times: when the candidate is recorded, when a run is
admitted from it, and when that run ends as `merged`, `passed`, `parked`,
`refused`, `cancelled` or `halted`. Each post is one fixed sentence
holding only the candidate's id, the run's id and the ending. It never
carries the message, the intent, a spec, a finding, or anything a model
wrote, and it carries no link. Each post is recorded before it is sent and
never retried; a failed post leaves the thread silent, and the run's own
records are the same whether a post was sent or not.

The bodies these checks were built against are written from Slack's
documentation and have not yet been captured from Slack itself.
