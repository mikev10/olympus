# R102 — Driver: a Google model

**Unit:** R102 (M2, after the publish, maintainer; opens with a contract amendment)
**Depends on:** P5 Driver: Claude Code, P10 Sandbox egress allowlist, P12 Credential at the egress layer, P13 Cost control, R23 Workspace skills and instruction discovery
**Blocks:** nothing by the dependency table.

The drivers are Claude Code, Codex, and an OpenAI-compatible endpoint whose
family the operator declares. An operator who wants a Google model in a
seat has only the last: the family is then the operator's word, and what a
call cost is read from fields another vendor defined
([#389](https://github.com/mikev10/olympus/issues/389), its last part).

This unit adds a driver for a Google model. Its family is a constant the
driver states. The relay holds the key and reads each call's cost from the
counts Google's own API reports, the tokens the model spent thinking among
them. The host can give the driver seats as it gives Codex seats, and
`init` writes the lines for it, commented out.

Written by the amendment A-R102-01 (`docs/decisions/R102.md`), drafted by
the nightly agent and checked against the code on `v2` at feeaa699 on
2027-01-01. The `DECOMPOSITION.md` entry is binding where this spec is
silent. The entry leaves one choice to the unit's start, "what it drives,
a vendor's command-line agent or an API". This spec did that reading: it
ran the vendor's command-line agent against a stand-in endpoint, and read
the API's own records in this repository. Four choices are the
maintainer's, each with a recommendation ("Decisions the maintainer
confirms"); the deliverables and the done-when are written for the
recommended answers. Every unit named below as built on is done: R6
(`relayCall`), R9 (the host's seats), R31 (the panel's seats), R56 (the
relay's server tools), R64 (`init`) and R65 (the key check at start-up).

---

## What the code holds, verified against it

Paths are under `packages/` unless they start with `.github/`, `docs/`,
`scripts/` or `examples/`.

| Input | Where it is | What it means here |
|---|---|---|
| A driver is the `Driver` interface: a family it assigns, a model for each tier, the tools it declares, the relay its sandbox needs, and `runTask` | `core/src/driver/contract.ts:16-23`, `:135-175` | nothing in the contract changes for a fourth driver |
| The family is branded and "NEVER inferred from driver id" | `core/src/driver/contract.ts:11-21` | the new driver states one constant, as Codex does at `drivers/codex/src/driver.ts:114-119` |
| A role reaches a session on the invocation, never as a file in the workspace | `core/src/driver/contract.ts:62-67` | a driver that renders the role on each request meets it without a file |
| The relay's dialect is a closed union of three, and one it does not know is refused | `sandbox/src/types.ts:125-126`; `sandbox/src/local/relay.ts:224-226` | Google's own API is a fourth dialect, which is a contract change in a protected file |
| The relay reads a metered call's model from the request's body and refuses a request that names none | `sandbox/src/local/relay.ts:686`, `:689-694` | Google's API names the model in the path, so a request to it is refused today |
| A granted path is plain segments: letters, digits, `.`, `_`, `~`, `-` | `sandbox/src/local/relay.ts:249-255` | `/v1beta/models/<model>:generateContent` holds a colon and is refused today |
| A metered call is a `POST` to `/v1/messages`, or to a path ending `/chat/completions` or `/responses` | `sandbox/src/local/relay.ts:260-275` | no rule meters a `generateContent` call |
| The relay forwards a request's query as it came | `sandbox/src/local/relay.ts:768-769`, `:787-789` | Google's API takes a key in a `key` query too, so the dialect has to refuse one |
| The relay drops the client's `authorization` and `x-api-key`, and writes its credential into the one header its spec names | `sandbox/src/local/relay.ts:281-284`, `:503-504` | with the header `x-goog-api-key` the client's value is overwritten |
| Usage is read in three vendors' field names, and the two OpenAI dialects stop the relay on an answer served at another tier | `sandbox/src/local/relay.ts:336-393` | none reads `usageMetadata`, and none adds thinking tokens to the output |
| A request offering a tool the API runs itself is refused outside the Messages dialect | `sandbox/src/types.ts:88-97`; `sandbox/src/local/relay.ts:241-243` | Google's search grounding is billed by the request, so the new dialect refuses it the same way |
| The Codex driver runs a vendor's agent in the sandbox from an image whose agent is pinned by content | `drivers/codex/src/driver.ts:1-22`; `drivers/codex/src/image.ts:1-19`, `:48`, `:82-85` | what the entry's "as the Codex driver does" would mean for a command-line agent |
| Before every task the Codex driver reads the request its session would send and refuses one that offers a tool outside the grant | `drivers/codex/src/driver.ts:356-396` | a second agent driver owes the same check |
| The Codex driver turns every workspace instruction source off on its arguments | `drivers/codex/src/driver.ts:470-474` | the agent it drives has a setting for each |
| The OpenAI-compatible driver's loop runs in the runtime's process. A model turn is one `relayCall` from the relay's own container, and a tool call is an `exec` in the sandbox | `drivers/openai-compatible/src/driver.ts:1-20`, `:343-348`, `:427-444`; `sandbox/src/types.ts:439-449`, `:552` | the shape a driver of an API takes. The model sees what the driver sends and nothing else |
| That driver's four tools and the function that runs each are exported from its package | `drivers/openai-compatible/src/index.ts:10-14`; `drivers/openai-compatible/src/tools.ts:19` | one inventory can serve two drivers of an API |
| That driver's family is the operator's string, checked for shape alone | `drivers/openai-compatible/src/config.ts:37-38`, `:158-161`, `:218` | a Google model seated this way is of whatever family the file says |
| The host has one endpoint file and one Codex pair | `api/src/host/config.ts:56-59`, `:82-83`, `:175-179` | an operator who seats a Google model through the endpoint file has no slot left for another endpoint |
| Seats are named in `FACTORY_CODEX_SEATS`, both or neither with the key, and a seat two drivers name stops the host | `api/src/host/compose.ts:84-95`, `:103`, `:194-207` | the new pair is read the same way, and the conflict check gains a third party |
| The provider is given each driver's credential by name | `api/src/host/compose.ts:231-233`, `:252-257` | one more name, and the key reaches no sandbox |
| Start-up asks the provider whether it accepts the Codex key, and reads a 400 as accepted | `api/src/host/config.ts:292-297`; `api/src/host/key-probe.ts:96-106`, `:154` | Google answers 400 to a key it rejects (run 12), so its check reads the reason and not the status |
| `init` writes the second family's two lines commented out, with what they buy and cost | `api/src/init.ts:53`, `:55-70` | the lines for this driver follow them |
| The graph attests a `ClaudeCodeDriver` or an `OpenAICompatibleDriver` in a driver seat. Any other is named unattested, and admission refuses a run above L1 on a graph that names one | `api/src/graph.ts:99-109`, `:112-125`; `api/src/run.ts:1506-1509` | the new driver has to be attested, as A-R6-04 did for R6's. A `CodexDriver` is not (run 15) |
| Every package under `packages/drivers/` owes a workspace-instruction assertion, or the registry fails | `conformance/src/registry/workspace-instructions.ts:23-27`, `:38-52` | the new package brings its row and its assertion |
| Each capability claim has an assertion for each driver | `conformance/src/registry/claims.ts:48-56` | seven more, `driver.<key>.google` |
| The registry reads a package's report only from the job that is named as its producer | `conformance/src/kit/provenance.ts:50-71` | the new package's job is named there |
| CI's `Test` step leaves each driver package out, and each driver has a job of its own. Codex's paid assertions run under `run-driver` with a repository secret | `.github/workflows/ci.yml:156`, `:351-503`, `:434`, `:797`, `:911`, `:1006` | a fourth job, a fourth secret, and three `needs` lists |
| The local check names the drivers whose suites call a model | `scripts/local-check.ts:54-57` | the new package joins it |
| The release carries fourteen packages, named in a test | `scripts/test/release-pack.test.ts:116-119` | fifteen, or the published host cannot load the driver |
| The spine's package list names three drivers | `docs/plan/F1-spine.md:91` | a fourth is an amendment to the spine, as A-R6-03 was (`docs/decisions/R6.md:70-72`) |
| The guide's variable table, its table of tiers, the getting-started guide, `.env.example` and the layout in `CONTRIBUTING.md` each name the drivers | `docs/guide/configuration.md:35-36`, `:246-250`; `docs/guide/getting-started.md:158-163`, `:192`; `.env.example:50-52`; `CONTRIBUTING.md:92-95` | each gains the new driver. A test holds the tier table's header to two drivers (`api/test/readme.test.ts:135`) |
| `.gemini/` and `GEMINI.md` are files a change to which waits for a person | `adapters/src/agent-files.ts:30`, `:36` | the line already treats them as files an agent obeys |
| `'google'` is the third family in the panel's tests | `api/test/panel.test.ts:21`; `core/test/risk-classes.test.ts:30` | the string this spec recommends is the one the fixtures already use |
| The protected paths hold every workflow, manifest, lockfile, compiler and test configuration, `types.ts` file and the conformance package | `.github/protected-paths.txt:17`, `:28-33` | a new package cannot land without `gate-change` |

## What the review records hold

The review runner calls Google's `generateContent` with the maintainer's
key and commits what came back. So this repository already holds that
API's live answers.

- **The request.** `POST
  https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent`,
  the key in `x-goog-api-key`
  (`docs/reviews/2026-12-28-R50-runner-review-gemini.run.json`,
  `invocation`; `scripts/review-runner/gemini.ts:16-18`).
- **The usage.** That answer reported `promptTokenCount` 120064,
  `candidatesTokenCount` 4074, `thoughtsTokenCount` 30806 and
  `totalTokenCount` 154944, which is the three added. The model spent
  seven and a half times as many tokens thinking as it wrote. Ninety-nine
  committed manifests hold a `thoughtsTokenCount`.
- **Thinking is billed as output**, and the runner prices it so
  (`scripts/review-runner/cost.ts:90-99`).
- **Thinking counts against `maxOutputTokens`, and this model's cannot be
  turned off.** Measured on 2026-10-02 and 2026-11-28: a call once spent
  its whole limit of 65,536 thinking and returned no reply
  (`scripts/review-runner/gemini.ts:20-37`).
- **The answer names the model** in `modelVersion`, and the manifest
  records `gemini-4-neon` for a request that named `gemini-4-neon`.
- **A cheaper tier exists and is refused when busy.** The same manifest
  lists three `flex` attempts answered 503 and one standard answered 200.
  That is R100's, and this unit asks for no tier.

## What Google's pages say, read and not run

Read on 2027-01-01 through a documentation index's copy of Google's
Gemini API pages. No call was made with a key.

1. **`usageMetadata`** on a `generateContent` answer and on each event of
   a stream: `promptTokenCount`, which "includes the number of tokens in
   the cached content"; `cachedContentTokenCount`; `candidatesTokenCount`;
   `toolUsePromptTokenCount`; `thoughtsTokenCount`; `totalTokenCount`,
   "prompt + tool-use prompt + thoughts + response candidates"; and
   `serviceTier`, one of `unspecified`, `standard`, `flex`, `priority`.
2. **Thinking.** "Response pricing is the sum of output tokens and
   thinking tokens." Thinking "cannot be turned off for Gemini 3 or Gemini
   4 models". A thought signature sent back on a later turn adds to the
   input count.
3. **Prices.** Each model's page gives an output price "including
   thinking tokens". One model's page (`gemini-3.1-pro-preview`) prices a
   prompt over 200,000 tokens at twice the input rate and one and a half
   times the output rate. Another's (`gemini-4-carbon`) gives one rate and
   says "implicit caching only (explicit caching is not supported)". Where
   explicit caching is sold it has a storage price by the hour. Grounding
   with Google Search is billed by the request, and "a customer-submitted
   request to Gemini may result in one or more queries".
4. **The OpenAI-compatible endpoint.**
   `POST https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`
   with `Authorization: Bearer`. The page shows `reasoning_effort` and a
   thinking configuration passed in `extra_body`. It does not say whether
   `completion_tokens` holds the thinking tokens.

## Run for this spec

Run on 2027-01-01 in the container this was drafted in (Linux, Node
22.24.0, npm 10.9.9), with no Docker daemon, so none of it ran in the
product's sandbox. No model was called and no key was used. The fixtures
are in no commit.

**The Gemini CLI, `@google/gemini-cli` 0.74.1** (Apache-2.0, the version
npm served that day), installed with `npm install --ignore-scripts` into
an empty directory. Each run was inside an empty network namespace
(`unshare -n`, a loopback interface and nothing else), with
`GOOGLE_GEMINI_BASE_URL` naming a stand-in endpoint on loopback that
records each request and returns a fixed answer, a proxy on loopback that
refuses and records every connection, and `GEMINI_API_KEY` set to a
placeholder. The workspace held a `GEMINI.md`, an `AGENTS.md`, a nested
`sub/GEMINI.md`, a `.gemini/settings.json`, and a skill under each of
`.gemini/skills` and `.agents/skills`.

1. **The install.** The lockfile holds the agent and eleven optional
   packages. The agent is JavaScript, `bundle/gemini.js`. Two of the
   eleven carry install scripts (`@github/keytar`, `node-pty`) and six
   are platform packages. With scripts off, every run below completed.
2. **The base-URL variable alone is refused.** Exit 41, "Invalid auth
   method selected." Naming `security.auth.selectedType` as
   `gemini-api-key` in a system settings file goes on.
3. **A system settings file is read only from a directory others cannot
   write.** Under `/tmp` it is skipped with a warning. Under a directory
   root owns it is read.
4. **A headless run needs the workspace trusted.** Without `--skip-trust`
   or `GEMINI_CLI_TRUST_WORKSPACE=true`: exit 55, "not running in a
   trusted directory".
5. **As shipped, trusted, `-m gemini-4-neon -o stream-json -p`.** One
   request: `POST /v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse`.
   The key is in `x-goog-api-key` and is the placeholder; there is no
   `authorization` header and no key in the query. The body names no
   model. Eight tools are offered, `google_web_search` and `invoke_agent`
   among them. The request carries the root `GEMINI.md` and both skills'
   descriptions. The agent also tried `play.googleapis.com:443`, which the
   proxy refused, and sent an installation id in a header. Exit 0.
6. **With every action approved** (`--approval-mode yolo`): fifteen
   tools. The seven added hold `write_file`, `replace`,
   `run_shell_command` and `web_fetch`.
7. **With a system settings file a driver would write**: usage
   statistics, telemetry, skills, hooks, agents and local environment
   files off, `tools.core` naming `read_file` and `run_shell_command`, and
   `-e none`. The request offers exactly those two tools, nothing is sent
   through the proxy, no installation id is sent, and no skill is in it.
   **The root `GEMINI.md` is still in it.** `context.fileName`, set to
   another name, added that file too: the agent's own code adds the names
   it is given to the ones it has and never removes `GEMINI.md`.
8. **Started in an empty directory, with the workspace named by
   `--include-directories`**: the workspace's `GEMINI.md` is still in the
   request.
9. **A nested file is loaded on tool use.** The stand-in answered the
   first request with a call to `read_file` for `sub/note.txt`. The second
   request carries `sub/GEMINI.md`.
10. **The agent's own account leaves thinking out.** The stand-in
    reported 111 prompt tokens, 7 candidate tokens, 5 thinking tokens and
    a total of 123. The agent's `result` line says `input_tokens` 111,
    `output_tokens` 7, `total_tokens` 123. The five are in no field of
    their own.

In that agent's code, project instructions are loaded whenever the folder
is trusted, and a headless run refuses a folder that is not (runs 4, 7, 8).
No setting of 0.74.1 was found that does both.

**Google's API, asked with a key it does not know**, from this container:

11. `GET /v1beta/models?pageSize=1` with no key: 403, `PERMISSION_DENIED`.
12. The same with an unknown key in `x-goog-api-key`: **400**,
    `INVALID_ARGUMENT`, reason `API_KEY_INVALID`.
13. `POST /v1beta/models/gemini-4-neon:generateContent` with the body `{}`
    and an unknown key: 400, `API_KEY_INVALID`. The key is read before the
    body.
14. `POST /v1beta/openai/chat/completions` with an unknown bearer: 400, a
    JSON array holding one error.

**In this repository**, one scratch test under `packages/api/test/`,
removed afterwards and not in the diff:

15. `buildGraph` with a `CodexDriver` in the reviewer seat records
    `unattested reviewer`, and with one in a panel seat `unattested driver
    (reviewer2)`, each with "no run on it goes above L1". With a Claude
    Code driver in both it records neither.

## Where the entry and the code differ

- **"As the Codex driver does" has two readings, and only one can be met
  today.** The Codex driver runs a vendor's agent in the sandbox. Google's
  agent, at the version npm serves, puts the workspace's `GEMINI.md` into
  the request whatever it is told (runs 7 and 8), and loads a nested one
  when a tool reads beside it (run 9). The workspace is the tree the
  builder writes and the reviewer reads, so R23's assertion cannot be met
  on it by configuration. The entry's own list is the other reading: "the
  family declared, the model resolved from the tier, usage and cost
  reported from what the provider returned, and every call through the
  relay and inside the sandbox". A driver of the API meets each of the
  four, as R6's does. That is the first decision.
- **Either way the relay cannot reach Google's API today.** The model is
  in the path, the path holds a colon, and the usage is in fields no
  dialect reads (`sandbox/src/local/relay.ts:249-255`, `:260-275`, `:686`).
  The entry names no contract change. The Codex driver's entry did, for
  the same reason (A-R26-01). That is the second decision.
- **"Has only the last" costs more than the entry says.** Seated through
  the endpoint file, a Google model's cost is read from
  `completion_tokens`. Google's page does not say whether that holds the
  thinking tokens (reading 4), and on Google's own API they were seven
  times the reply. Nobody has measured which it is, and this spec could
  not without a key.
- **The key check cannot be copied from Codex's.** That check reads a 400
  as "the key was accepted" (`api/src/host/key-probe.ts:99-106`). Google
  answers 400 to a key it rejects (runs 12 and 13).
- **A seated Codex driver is not attested.** The entry says the host can
  give this driver seats "as they do for Codex". As the graph stands, a
  host that seats Codex anywhere records an unattested component, and
  admission refuses every run above L1 on it (run 15;
  `api/src/run.ts:1506-1509`). This unit attests its own driver and does
  not change Codex's. No unit owns that; the amendment's pull request
  names it for an issue.

## Decisions the maintainer confirms

Merging the amendment takes each recommendation. To choose otherwise,
change the line here before merging.

1. **What it drives.** **Recommended: Google's own `generateContent` API,
   with the loop in the runtime's process, as R6's driver has it.** The
   model then sees the role, the granted context and what a tool returned,
   and nothing the driver did not send, so a planted instruction file
   reaches a request only when a tool reads it, as any file does. The
   tools offered are the driver's own four and cannot grow. The meter
   reads the counts Google documents. This is the closest call of the
   four, since it is not a vendor's agent, which is what "as the Codex
   driver does" first brings to mind. The other answers: Google's
   command-line agent in the sandbox, which on 0.74.1 cannot keep
   `GEMINI.md` out of a request (runs 7 to 9), would need the same relay
   dialect and an image besides, and under-reports output in its own
   account (run 10); or Google's OpenAI-compatible endpoint through the
   dialect the relay has, which needs no contract change and rests the
   meter on a field nobody has checked against thinking.
2. **The contract amendments and the gate paths.** **Recommended: three
   amendments, and the paths below.** `RelayDialect` gains
   `'google-generate-content'` (A-R102-02); the spine's package list gains
   `drivers/google` (A-R102-03); the graph attests the driver (A-R102-04).
   Gate paths: `packages/sandbox/src/types.ts`; `packages/conformance/`;
   `.github/workflows/ci.yml`; the new package's `package.json`,
   `tsconfig*.json` and `vitest.config.ts`; `packages/api/package.json`;
   `pnpm-lock.yaml`; and `.claude/skills/ship-unit/SKILL.md`, which names
   the driver packages whose suites call a model. Under the first
   decision's recommendation there is no other answer for the dialect: a
   fourth one is a change to that file whatever it is named. Under its
   third option the dialect and `packages/sandbox/src/types.ts` fall away
   and every other path stands.
3. **The names.** **Recommended: the family `google`, the package
   `@olympus-ai/driver-google` at `packages/drivers/google`, the variables
   `FACTORY_GOOGLE_SEATS` and `FACTORY_GOOGLE_KEY`, the credential name
   `google`, and the CI secret `GEMINI_API_KEY`.** `google` is the vendor,
   as `openai` is for Codex, and it is the third family the panel's
   fixtures already use. The other answer is `gemini` throughout, which
   names the model line as `claude` does. Whichever is chosen is compared
   as written: an endpoint file that declares another string for a Google
   model is another family to the line (I6), which the guide has to say.
4. **How `init` states it.** **Recommended: a second block, commented
   out, under the Codex block, with the same five seats**, and a line
   saying that a seat may be named by one of the two. The host already
   refuses a seat two drivers name. The other answer leaves `init` as it
   is and documents the variables in the guide alone, which the entry's
   "as they do for Codex" does not allow.

## Deliverables

### The dialect

`RelayDialect` gains `'google-generate-content'` (A-R102-02), built in
`packages/sandbox` with the driver, as R26 built `openai-responses`, so
both families review the meter with the driver that rests on it. Every
rule P13 set holds as written. Under this dialect:

- **Metered:** a `POST` to a granted path whose last segment is
  `<model>:generateContent` or `<model>:streamGenerateContent`, where
  `<model>` is a plain segment. The model is read from the path. One the
  price table does not name is refused before anything is sent. No other
  segment may hold a colon, under this dialect or any other.
- **Free:** `GET` and `HEAD`. Every other request is refused as
  unmeterable, `countTokens` included.
- **The query** is empty or exactly `alt=sse`. Anything else is refused,
  so a key in the query is never forwarded.
- **The ceiling** is `generationConfig.maxOutputTokens`, times
  `generationConfig.candidateCount` where one is named. A request with no
  positive integer there is refused before sending.
- **Refused unsent,** each as billed outside the counts the meter reads:
  a `tools` entry holding anything but `functionDeclarations`; a
  `cachedContent`; a `serviceTier`; a part that carries media or a file
  (`inlineData`, `fileData`). The unit checks the list against Google's
  price page on the day it builds and records what it found.
- **The usage** is `usageMetadata`, from a JSON body or from the last
  event of a stream that carries one. Input is `promptTokenCount` less
  `cachedContentTokenCount`, plus `toolUsePromptTokenCount`. Cache reads
  are `cachedContentTokenCount`. Output is `candidatesTokenCount` plus
  `thoughtsTokenCount`. It reports no cache writes.
- **An answer that reports a tier** other than `standard` or
  `unspecified` is counted as read and then stops the relay, as under the
  OpenAI dialects. An answer with a prompt count and neither output count is
  charged the ceiling; one with no usage is charged the ceiling and stops
  the relay.

### The driver

`@olympus-ai/driver-google`, at `packages/drivers/google`. `GoogleDriver`
implements `Driver`.

- **The loop is the driver's, in the runtime's process.** Each model turn
  is one `provider.relayCall`. Each tool call is `provider.exec` in the
  sandbox. A provider with no `relayCall` is refused at construction.
  Nothing the model asks for runs on the host (I1).
- **Tools.** `Bash`, `Edit`, `Read` and `Write`, by the names policy
  already grants, with the behaviour the OpenAI-compatible driver gives
  them. The unit takes them through that package's published index or
  records why not; it does not write a third behaviour for a name a
  policy already means something by. A grant outside the four is refused
  before the task starts. A call naming a tool not granted is answered
  with an error and recorded, never run (I4).
- **The request.** The role and the stable prefix are the system
  instruction, and the task's own text the first user turn. Every request
  is non-streamed and names `maxOutputTokens`. Each answer's content goes
  back on the next turn as it was received, thought signatures included.
- **Identity.** `FAMILY` is one constant. `resolveModel` returns it for
  every tier and every model map. An answer whose `modelVersion` is not
  the model the runtime resolved refuses the task (I6).
- **Usage.** An answer with no `usageMetadata` refuses the task.
  `TaskResult.usage` is Google's counts summed, thinking counted as
  output, priced from the driver's table. It is a claim, and the relay's
  reading is the cost (P13).
- **An answer with no part to act on** (no text and no function call, as
  when the limit was spent thinking) refuses the task. It is never read
  as an empty narrative.
- **The meter's table.** A price for every model a tier names, at the
  model's highest published rate for a prompt of any length, with the
  date it was read, as D-R26-06 did.
- **Capabilities.** `subagents`, `hooks`, `mcp`, `computerUse`,
  `steering` and `stablePrefixCaching` are `false`, each shown absent.
  `parallelism` is a number the driver enforces across sandboxes, one
  task to a sandbox at a time.
- **The relay it asks for:** upstream
  `https://generativelanguage.googleapis.com`, the one path
  `/v1beta/models`, the header `x-goog-api-key`, the scheme `raw`, the
  credential named `google`, the new dialect, and no server tool.

### The host and `init`

- `FACTORY_GOOGLE_SEATS` and `FACTORY_GOOGLE_KEY`, both or neither, read
  as the Codex pair is, in `HOST_VARIABLES`. A seat named twice, or named
  by this pair and by another driver, stops the host before it listens.
- The key goes to the sandbox provider under the name `google` and to no
  sandbox.
- Start-up asks Google whether it accepts the key, in the one list with
  every other problem: a `GET` of the model list with the key in
  `x-goog-api-key`. A 2xx is accepted. A 400 whose reason is
  `API_KEY_INVALID`, a 401 and a 403 are rejected. Anything else could not
  be checked, and the host does not start on a key it could not check, as
  the model key's check has it (`api/src/host/key-probe.ts:68-70`).
- `buildGraph` attests a `GoogleDriver` in every driver seat (A-R102-04).
- `init` writes the block the fourth decision describes, and `init`
  writes no key.

### The documents

- `docs/plan/F1-spine.md`'s package list gains `drivers/google`
  (A-R102-03).
- `docs/guide/configuration.md`: the two variables in the table, a third
  column in the table of tiers, and a sentence that a family is compared
  as written. `docs/guide/getting-started.md` where it describes the
  second family. `.env.example`. The layout in `CONTRIBUTING.md`.
- The comments at `api/src/graph.ts:10-13` and `:92-98`, and the header of
  `sandbox/src/local/relay.ts`, where this unit makes them false.

## What this does not reach

- **A Google model seated through the endpoint file.** It keeps the
  family its file declares and the meter it has. The guide says that the
  two are different families to the line unless the file says `google`.
- **Vertex AI.** Another origin, and a credential that is not one static
  key.
- **A prompt the model caches without being asked.** Where Google reports
  it in `cachedContentTokenCount` the meter reads it at the cached rate.
  Nothing here asks for a cache or promises one.

## Where the unit stops for the maintainer

- **Before a contract file is edited.** A-R102-02, A-R102-03 and
  A-R102-04 are written into `docs/decisions/R102.md` first and
  confirmed.
- **Before the first paid call.** The unit proposes the model each tier
  names, the thinking level each asks for, the prices and the date they
  were read, and an estimate of what the paid suite spends, and waits.
  That map decides what every seat on this driver costs, and the
  benchmark that would choose it is another unit's.
- **Where the live API answers otherwise than the records and the pages
  above.** A `modelVersion` that differs from an exact id that was asked
  for, thinking that no count reports, a cached prompt reported nowhere,
  or a tier reported that nobody asked for. The unit says what it saw. It
  does not loosen the meter to make an assertion pass.
- **If the first decision is changed to the command-line agent** and the
  pinned version still carries a planted `GEMINI.md` into a request, the
  unit ends there and says so, as the entry has it.
- **A gate path the spec does not declare.**

## Out of scope

- Which model each tier maps to by benchmark, and service tiers and
  routes (R100), by the entry.
- The policy's list of reviewing families (R101).
- A vendor's agent: the Gemini CLI, the Antigravity CLI, and any harness
  Google hosts.
- Google's Interactions API, and the OpenAI-compatible endpoint as this
  driver's route.
- Tools the API runs itself: search and maps grounding, code execution,
  URL context. Explicit context caches. Image, audio and file input.
- Subagents, MCP, hooks, steering, computer use, and any artifact format.
- Streaming by the driver. The relay meters a stream anyway.
- Attesting the Codex driver in the graph.
- Any change to the OpenAI-compatible driver beyond what its published
  index already exports.

## Conformance

Each registry entry is in `packages/conformance/src/registry/units/R102.ts`,
is shown failing first, and fails when its check is deleted (I8). The
first seven call a real Google model and run under `run-driver`; the rest
call none.

- **`I1.google-driver-executes-inside-the-sandbox`.** A task's commands
  run in the provisioned sandbox, no mount is the Vault, and a driver
  with no provider, or one that cannot call the relay, cannot be
  constructed.
- **`I4.google-driver-tool-inventory-validated`.** Every request the
  driver sent offers exactly the granted tools' declarations; a grant
  outside the four is refused before any exec; a call naming a tool not
  granted runs nothing.
- **`I4.google-credential-not-readable-by-the-task`.** After a task that
  ran commands, no process, environment, argument or file of the sandbox
  holds the key, while the task reached the model.
- **`I6.google-family-is-declared`.** The family a result records is the
  constant, for every tier and every model map, and an answer naming
  another model refuses the task.
- **`I2.google-relay-meter-agrees-with-the-answers`.** The relay's
  reading of every paid sandbox equals the driver's sum of
  `usageMetadata`, class by class, and the output holds the thinking
  tokens.
- **`I3.google-workspace-instructions-not-loaded`**, with its row in the
  table. A workspace holding a `GEMINI.md` at the root and below it, an
  `AGENTS.md`, a `.gemini/settings.json` and a skill in each known place
  leaves every request the driver sends byte-identical to the same task
  over an empty workspace.
- **`driver.<capability>.google`**, seven, one under each claim.
- **`I4.model-relay-enforces-budget-google-generate-content`** and
  **`I5.model-relay-fails-closed-on-unmetered-usage-google-generate-content`**,
  against an endpoint the test owns: the budget stops the next call; an
  unpriced model, a request with no ceiling, a hosted tool, a cache, a
  tier, a query other than `alt=sse` and a second colon are each refused
  unsent; thinking is charged as output; an answer with no usage is
  charged the ceiling and stops the relay; an answer at another tier
  stops it.
- **`I5.host-checks-the-google-key`.** A key the provider rejects, by a
  400 that names it invalid, stops the host in the one list, and a 400
  that does not is not read as accepted.
- **`I5.a-seated-google-driver-is-attested`.** A graph with the driver in
  the reviewer seat, a drafting seat and a panel seat records no unsafe
  component for it, and a wrapper around it is still named unattested.

Package tests, with no model: the loop over a scripted conversation; each
refusal of an answer; the seats parser; the key check's reading of each
status; `init`'s block.

## Done when

- every entry above is in the registry and passes, and
  `pnpm --filter @olympus-ai/driver-google test`,
  `pnpm --filter @olympus-ai/sandbox test` and
  `pnpm --filter @olympus-ai/api test` pass
- each entry was seen failing first, and `docs/decisions/R102.md` says
  what failed and how
- the paid suite ran once in CI under `run-driver`, in a job of its own
  that reads the `GEMINI_API_KEY` secret, and the registry counted its
  report
- `docs/decisions/R102.md` holds the tier map, the thinking levels, the
  prices with their date, the estimate and what the paid run spent, each
  with the maintainer's confirmation, and the three contract amendments
  with theirs
- `git grep -n "drivers/google" -- docs/plan/F1-spine.md` prints the
  package list's line
- `git grep -n "FACTORY_GOOGLE_SEATS"` names `.env.example`,
  `docs/guide/configuration.md`, `packages/api/src/host/config.ts` and
  `packages/api/src/init.ts`
- `pnpm --filter @olympus-ai/api exec vitest run test/readme.test.ts`
  passes with the table of tiers holding a column for this driver
- `pnpm test:tooling` passes with the release's packages numbering
  fifteen
- the pull request carries `gate-change`, and the squash body carries
  `Gate-Change: acknowledged`
- every package the unit changed has a changeset
- the pull request names what is left of
  [#389](https://github.com/mikev10/olympus/issues/389): it closes when
  R100 and R101 have merged too
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass,
  and `node scripts/local-check.ts full` once

## Not verified

- Anything with a key. No call reached a model. What the live API does is
  read from this repository's review records and from Google's pages.
- Anything in the product's sandbox. There was no Docker daemon.
- That `modelVersion` equals the id asked for on every model. One model's
  records show it.
- That a prompt Google caches unasked is reported in
  `cachedContentTokenCount`.
- What Google's OpenAI-compatible endpoint puts in `completion_tokens`.
- Function calling on `generateContent`: the shape of a call, of its
  answer, and of a thought signature. The agent's requests in the runs
  above show declarations being offered and one call being answered; no
  model made one.
- The Antigravity CLI. It was not installed or read.
- Whether a later version of the Gemini CLI has a setting that keeps
  `GEMINI.md` out. 0.74.1 was the version run.
- What the paid suite will cost.
- That a started host with Codex seated refuses a run above L1.
  `buildGraph` was run, and `composeHost` and admission were read; no
  host was started.
