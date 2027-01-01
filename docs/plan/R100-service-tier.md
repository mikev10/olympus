# R100 — A driver asks for a cheaper service tier or a second route, and every attempt is recorded

**Unit:** R100 (M2, after the publish, maintainer)
**Depends on:** P13 Cost control: budget at the relay, cost in evidence; R6 Driver: any OpenAI-compatible endpoint
**Blocks:** nothing by the dependency table.

Some services bill less for a request that may be answered later or
refused when busy. No driver can ask for that, and the relay refuses a
request that does, because it has one rate for each model and could not
price the answer
([#389](https://github.com/mikev10/olympus/issues/389), first part).

This spec is written for the first of the entry's two halves. An operator
names one cheaper service tier in the file that declares an
OpenAI-compatible endpoint, with what each model costs at it. The driver
asks for that tier on each model call. Where the endpoint refuses the tier
for want of capacity, the driver sends the request it sends today, once,
and refuses the task if that is refused too. The relay lets the named tier
through and no other, and prices each answer at the tier the answer says
served it. Every request the relay forwarded is kept in the call's usage
record: the tier asked for, the tier reported, the endpoint's status, and
what was charged.

Written by the amendment A-R100-01 (`docs/decisions/R100.md`), drafted by
the nightly agent and checked against the code on `v2` at edf144fd. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
also asks for an ordered list of routes to one model. That half needs the
relay to hold a second upstream and a second credential. It is not
specified here, and "Where the unit stops for the maintainer" says what it
waits on. Six choices are the maintainer's, each with a recommendation
("Decisions the maintainer confirms"); the deliverables and the done-when
are written for the recommended answers.

---

## What the code holds, verified against it

Paths are under `packages/` unless they start with `.github/` or `docs/`.

| Input | Where it is | What it means here |
|---|---|---|
| The relay reads a metered request's model and its answer's usage, and forwards both bodies unchanged | `sandbox/src/local/relay.ts:25-29` | the relay never writes a tier into a request. Whoever writes the request names it |
| Under both OpenAI dialects a request naming a service tier other than `default` is refused unsent, as a cost the meter cannot count | `sandbox/src/local/relay.ts:592-596`, `:600-602`, `:710-713` | no driver can ask for a cheaper tier today, whatever it is configured with |
| An answer that reports a tier other than `default` is charged as read and then stops the relay | `sandbox/src/local/relay.ts:359-361`, `:471`, `:489` | the relay already reads the tier an answer reports, from the body and from a stream (`:409`, `:413`, `:449`) |
| An answer that names no tier is read at the table's rate | `sandbox/src/local/relay.ts:360`; the header at `:115-119` | right for a request that asked for none. After a request that asked for a tier, it is a rate nobody reported |
| The `anthropic-messages` dialect reads no tier from a request or an answer | `sandbox/src/local/relay.ts:339-358` | nothing here changes that dialect |
| A meter is a dialect and one price for each model | `sandbox/src/types.ts:167-171`, `:129-144` | a second rate for a model is a new field, on a protected path |
| A relay has one upstream and one credential, and a sandbox has one relay | `sandbox/src/types.ts:51-58`, `:238`; `sandbox/src/local/relay.ts:174`, `:180` | a second route is not a setting. It is a change to what a relay is |
| The relay's start and the host's check each refuse a meter they cannot charge from, and a server-tool grant outside the one dialect that forwards any | `sandbox/src/local/relay.ts:224-241`, `:1142` | a tier's prices are checked in both places, and refused outside `openai-chat` |
| Every metered answer writes a `call` line: the model, how it was charged and the counts. An answer that is not a success is a call charged nothing | `sandbox/src/local/relay.ts:455-460`, `:483`, `:492-495`, `:731` | a refused attempt is already in the relay's log, with no status and no tier on its line |
| One budget for a driver call, counted across every metered request, and nothing forwarded once it is spent | `sandbox/src/local/relay.ts:489-491`, `:670`; `api/src/line.ts:1244` | "the budget counts every attempt" holds already, since every attempt goes through the one relay |
| The reading that leaves the sandbox is the sum of the lines, and the lines are dropped | `sandbox/src/local/relay.ts:1464-1505`; `sandbox/src/types.ts:182-195` | the evidence holds how many calls, and nothing about any one |
| A usage record holds that reading, one record for each driver call, and the Vault checks its counts before it writes one | `vault/src/types.ts:191-227`, `:251`; `vault/src/local/vault.ts:453`, `:507-524`; `api/src/line.ts:1300-1301` | where an attempt's record goes, and the check that has to learn it |
| A record stored before a field existed is read with that field as `not-recorded` | `api/src/cost.ts:216-220` | how a reading stored before this unit is read |
| The line cuts a driver's price table to the one model it resolved, and returns a meter of the dialect and that one price | `api/src/line.ts:1241-1244`, `:1326-1332`; also `api/src/nightly-review.ts:378`, `benchmark/src/alone.ts:87` | a new field of the meter is dropped there unless `boundTo` carries it |
| The worst case shown at admission is each call's budget times the most calls | `api/src/cost.ts:258-285` | unchanged. A cheaper tier lowers what is spent, never the bound |
| The OpenAI-compatible driver writes each request itself, in the runtime's process, and posts it from the relay's own container | `drivers/openai-compatible/src/driver.ts:365-373`, `:427-433`; `sandbox/src/types.ts:552` | the one driver that can name a tier in a request and send the request again |
| Any answer that is not a success refuses the task, and a 402 is read as the relay's budget | `drivers/openai-compatible/src/driver.ts:439-442` | no attempt is made twice today |
| An upstream's answer goes back with its status and its body, whatever the status | `sandbox/src/local/relay.ts:529`, `:1275` | the driver sees a tier's refusal as the endpoint sent it |
| A relay call returns a status and a body, and no header | `sandbox/src/types.ts:446-449` | the driver cannot read `retry-after` or `x-should-retry`, so it does not wait and ask the same tier again |
| The driver refuses an answer that names another model than the one asked for | `drivers/openai-compatible/src/driver.ts:375-381` | the model is never changed to reach an answer, and that check stands |
| The driver keeps every request body it sent | `drivers/openai-compatible/src/driver.ts:372`, `:281-283` | a test reads what each attempt asked for |
| `maxTurns` is the most model calls one task may make | `drivers/openai-compatible/src/config.ts:50-51`; `drivers/openai-compatible/src/driver.ts:361` | a second attempt is a model call, and counts |
| The endpoint's configuration is a closed set of fields, each required, and a field the driver does not read is refused | `drivers/openai-compatible/src/config.ts:61-64`, `:136-139` | the tier is a new optional field, absent by default |
| The host reads that configuration from the file `FACTORY_ENDPOINT_CONFIG` names, through the driver's own check | `api/src/host/config.ts:55`; `api/src/host/compose.ts:121-141` | the operator grants the tier where they declare the endpoint |
| The Codex and Claude Code drivers run a command-line agent inside the sandbox, which writes its own requests | `drivers/codex/src/driver.ts:508`; `drivers/claude-code/src/driver.ts:91`, `:122` | neither driver holds a request to add a tier to or to send again |
| The relay's registry entry for `openai-chat` asserts that a `flex` and an `auto` request are refused unsent | `conformance/src/registry/local-relay.ts:576-578`, `:609-610` | it stays true where no tier is granted, and is not loosened |
| The registry's stand-in endpoint can already answer with a tier | `conformance/src/registry/local-relay.ts:75`, `:92` | the assertions below need no new kind of fixture |
| #258, an `openai-responses` answer that names no tier, is R72's, and its entry asks that the relay record the tier it read | `docs/plan/DECOMPOSITION.md:4868-4872` | the record this unit adds holds the tier each answer reported, under every dialect that reports one |
| The sandbox's types, the Vault's types and the registry are protected paths | `.github/protected-paths.txt:32-33` | the gate paths the unit declares |

## Read for this spec

Five published pages, read on 2026-12-30 as copies fetched between
2026-11-03 and 2026-12-21, and one record of this repository's own.
Nothing was sent to any of these services for this spec, and no request of
the product's was run against them.

1. **OpenAI, "Flex processing".** A request asks with `service_tier` set
   to `flex`, on Chat Completions and Responses. "When Flex lacks
   capacity, the API returns HTTP 429 with the code `flex_unavailable`",
   and that attempt is not billed. "To use Standard pricing, get the
   caller's approval, honor the same delay, and set `service_tier` to
   `default`." The page also says: "You can continue using Flex processing
   on supported models as we wind down the beta", "Flex is unavailable on
   GPT-6.2 Astra and GPT-6.2 Sol, and we won't be adding it to future
   models", and that a retirement date will follow.
2. **OpenAI, Codex's sample configuration.** It holds a `service_tier`
   setting whose example is `fast`, and a provider's `request_max_retries`,
   default 4.
3. **Anthropic, "Service tiers".** The page is marked legacy. A Messages
   request takes `service_tier` as `auto` or `standard_only`, the answer
   reports `usage.service_tier`, and the three tiers are Priority, which
   is no longer sold, Standard, and Batch, which is asynchronous. No tier
   is cheaper than Standard for a request that waits for its answer.
4. **Google, "Flex inference".** In preview. A request to
   `/v1beta/interactions` asks with `service_tier` set to `flex`, at half
   the standard rate. When there is no capacity the answer is a 503 or a
   429, with no fallback on the server. The page names no field of the
   answer that reports the tier.
5. **OpenRouter, "Service tiers".** A Chat Completions request takes
   `service_tier` at the top level. "The response's `service_tier` field
   reports which tier was actually used", at the top level, and "Billing
   always follows the endpoint actually used." A `flex` request that finds
   no capacity gets the provider's own capacity error.
6. **This repository's review runner** (`docs/decisions/tooling.md`,
   D-TOOLING-34), which is where #389 was found. On 2026-12-07, with the
   runner's own key, Google's `generateContent` took `serviceTier: "flex"`
   and answered 200 with `usageMetadata.serviceTier: "flex"`, answered 400
   to a tier it did not know, and refused one request with a 503. The
   runner asks for the tier, and after a 503 or a 429 sends the request
   it sent before, with no tier. It lists every request in its manifest
   with the tier, the status and the cost at the tier reported.

So the saving #389 was filed for is real, and it was seen on an API the
runtime has no dialect for: a driver for a Google model is R102's. On the
API this unit's driver speaks, one vendor is withdrawing its cheaper tier
and has left it off its newest models, and one service that routes to
several providers takes the same field and reports the tier that served
each answer. Whether Google's own OpenAI-compatible endpoint takes the
field was not read. That is the third decision.

## Where the entry and the code differ

- **"A driver's configuration" exists for one driver.** The OpenAI-compatible
  driver takes a configuration an operator writes. The Codex and Claude
  Code drivers take their models and prices from constants in their own
  source (`drivers/codex/src/driver.ts:88-94`, `:125-129`), and what each
  sends is written by a command-line agent. The entry leaves "which
  drivers gain it first" to the start. That is the second decision.
- **The relay refuses what the entry asks a driver to send.** A driver
  that named a tier would have every call refused unsent
  (`sandbox/src/local/relay.ts:600-602`). So the unit changes the relay's
  meter, which is a type on a protected path. The entry says a contract
  change it does not name stops the unit. This spec names it, and the
  sixth decision is the gate paths.
- **"Every attempt is in the evidence" needs a second contract change.**
  The relay writes a line for each attempt, and the reading keeps the sum
  (`sandbox/src/local/relay.ts:1482-1493`). The reading is a sandbox type
  that the usage record holds.
- **"Priced at the tier the provider reported" has a case the entry does
  not name.** An endpoint may answer a request that asked for a tier
  without saying which tier served it. That is the fifth decision.
- **"Sent again by the next" needs to know a refusal of the tier from any
  other refusal.** The driver sees a status and a body. That is the fourth
  decision.
- **A route is not a configuration.** One relay, one upstream, one
  credential (`sandbox/src/types.ts:51-58`), and the relay's source reads
  one of each from its environment (`sandbox/src/local/relay.ts:174`,
  `:180`). A second route needs the relay's spec, its start checks, the
  credentials a provider is given, a second key in the host's environment
  and the start-up check of that key to each hold two. Nothing in this
  spec builds any of it.

## Decisions the maintainer confirms

Merging the amendment takes each recommendation. To choose otherwise,
change the line here before merging.

1. **The second route.** **Recommended: a unit of its own, given a spec by
   an amendment, with this unit narrowed to the tier by the same
   amendment.** The two halves share the record of attempts, which this
   spec builds, and the rule that a spent budget stops the next attempt,
   which holds already. They share nothing else: the route changes what a
   relay is, and the tier changes what a meter prices. The other answer
   keeps one unit and adds the route's spec here before the unit starts.
   Until one of the two is done the unit is not finished by this spec, and
   its last done-when line says so.
2. **Which driver.** **Recommended: the OpenAI-compatible driver, and no
   other in this unit.** It is the one driver that writes its requests and
   the one whose configuration an operator writes. Claude Code has no
   cheaper tier to ask for (reading 3). Codex could be told a tier by a
   `-c` setting (reading 2), but the tier its vendor sells cheaper is
   being withdrawn and is absent from its newest models (reading 1), the
   agent sends its own retries, and the `openai-responses` dialect would
   need the same change with #258 still open under it.
3. **Whether the tier is built now, on this driver.** **Recommended:
   yes, as the entry has it, as a tier the operator names.** Nothing in
   the design names a vendor: the operator writes the tier's name, its
   prices and the statuses that mean it has no capacity. Reading 5 is a
   service that takes the field today and reports the tier served. A
   meter that holds a second rate is also what a Google driver's dialect
   would need, and R102's entry leaves service tiers to this unit. The
   record of attempts is owed whatever is decided, and it is what R72
   needs for #258. Against, and this is the closest of the six: the
   saving was seen on Google's own API (reading 6), which no driver
   reaches until R102, and the vendor whose API this dialect copies is
   withdrawing the tier (reading 1). So the tier may reach few operators
   until R102 is built. To hold the tier for R102 and keep the record,
   strike "The grant" and "The driver" from the deliverables, all of "The
   relay" but the point on the `call` line, and the entries that test
   what was struck.
4. **What counts as the tier's refusal.** **Recommended: the statuses the
   operator lists, each 429 or from 500 to 599.** One vendor answers 429
   and another 503 (readings 1 and 4), and the review runner reads a 503
   or a 429 as the tier's refusal and nothing else (reading 6). Any other
   status refuses the task as today. A request refused for an ordinary
   rate limit is sent once more and refused again, which costs one
   unbilled request. The range leaves out 402, which is the relay's own
   answer for a spent budget
   (`drivers/openai-compatible/src/driver.ts:439`). The other answer
   reads an error code from the body, and bodies differ from one service
   to the next.
5. **An answer that does not say which tier served it,** after a request
   that asked for one. **Recommended: charged at the dearer of the two
   rates, and the relay stops forwarding, as it does today for an answer
   at a tier it has no rate for** (`sandbox/src/local/relay.ts:471`,
   `:489`). The rate a call was billed at is read from what the endpoint
   reported, or it is not known (I5, and #389's own constraint). An
   endpoint that reports no tier cannot use the grant. The other answer
   charges the dearer rate and goes on, as the review runner's cost line
   does (reading 6). It keeps such an endpoint usable and records a rate
   nobody reported. The runner states a cost with that rate. The relay
   holds a budget to it.
6. **Gate paths.** **Recommended: `packages/sandbox/src/types.ts` (the
   meter's tiers and the reading's attempts), `packages/vault/src/types.ts`
   (how a reading stored before the unit is read) and
   `packages/conformance/`.**

## Deliverables

### The grant

`EndpointConfig.serviceTier`, optional, in
`packages/drivers/openai-compatible/src/config.ts`. Absent, the driver
sends what it sends today and the relay is provisioned as today (I4).
Present, it holds exactly:

- `name`: what is sent as `service_tier`. Lower-case letters, digits, `_`
  and `-`. Not `default` and not `auto`.
- `prices`: a price for every model in `models`, at this tier, with the
  fields a price has today.
- `unavailable`: one or more HTTP statuses that mean the tier has no
  capacity, each 429 or from 500 to 599, none twice.

`checkConfig` refuses, naming the field: an unknown key; a name that is
not one; a model in `models` with no price at the tier; a price that is
not a price; an empty list; a status outside the range.

### The relay

- `RelayMeter.tiers`, optional: the service tiers a request may name
  beside the default, each with a price for every model in `prices`. The
  host's check and the relay's own start each refuse a tier named
  `default` or `auto`, a tier that leaves a priced model without a price,
  and any tier under a dialect other than `openai-chat`.
- A request naming a granted tier is forwarded. One naming any other tier
  is refused unsent, as today.
- An answer to a request that named a granted tier is priced by what it
  reports: at the tier's price where it reports that tier, and at the
  table's price where it reports `default`. Where it reports nothing or
  any other tier, it is charged at the larger of the two prices, field by
  field, its line says `off-tier`, and the relay forwards nothing more.
- An answer to a request that named no tier, or `default`, is read as it
  is today.
- Each `call` line also holds the tier the request asked for, the tier
  the answer reported, each null where there was none, and the upstream's
  status. Under `anthropic-messages` both tiers are null, since the relay
  reads none there.
- `boundTo` (`packages/api/src/line.ts:1326`) cuts each tier's prices to
  the resolved model as it cuts the table, and refuses a tier with no
  price for it.

### The driver

- `relayRequest` gives the meter the configured tier and its prices.
- Each model turn is sent first with `service_tier` set to the tier's
  name. Where the answer's status is one `unavailable` lists, the turn is
  sent once more as the request the driver sends today, with no
  `service_tier`. No turn is sent a third time, and the driver does not
  wait between the two.
- Where the second answer is not a success, the task is refused, and the
  reason names both statuses. Any other status on the first request
  refuses the task as today, with one request sent.
- Where the answer to the first request reports no tier, or a tier that
  is neither the one asked for nor `default`, the task is refused. The
  relay has stopped by then, and the reason says the endpoint did not say
  what served the call.
- `maxTurns` counts every request sent, so the bound the operator wrote
  holds.
- The driver's own figure in `TaskResult.usage` is priced at the tier each
  answer reported. It stays a claim: the record's figure is the relay's
  (I2).
- The model named in a second request is the model named in the first.

### The record

- `MeterReading`'s metered kind gains `attempts`: one entry for each
  `call` line, in the relay's order, holding the model, the tier asked
  for, the tier reported, the upstream's status, how it was charged, the
  four token counts and the cost. `meterReadingFrom` refuses a `call` line
  that lacks any of them, and still holds the lines to the relay's totals.
- A usage record holds the list through its reading, under every dialect
  and for every driver. The Vault refuses to write a metered reading with
  no list, or with an entry it cannot read.
- A reading stored before this unit has no list. It is read as
  `not-recorded`, as a record's timing and image are
  (`packages/api/src/cost.ts:216-220`), and never as an empty list, which
  would say no request was sent.

### The documents

- `docs/guide/configuration.md` says what the endpoint file's
  `serviceTier` holds, beside `FACTORY_ENDPOINT_CONFIG` (`:33`) and the
  sentence on the endpoint file's models (`:191-192`), and what it costs:
  a call the tier refuses is sent again at the endpoint's own rate, and an
  endpoint that does not report the tier it served cannot use it.
- The header of `packages/sandbox/src/local/relay.ts` (`:111-119`) and
  the comment on `RelayMeter` (`packages/sandbox/src/types.ts:146-166`)
  are corrected where this unit makes them false.

## What this does not reach

- **A second attempt at the cheaper tier.** A vendor may ask a client to
  wait and ask again (reading 1), and the review runner waits 30 seconds
  and asks the tier up to three times, for the one request a review is
  (reading 6). A task is many requests, each asked at the tier first, and
  a relay call returns no header to read a wait from. So the driver goes
  to the endpoint's own rate at once.
- **A saving nobody is told of.** Nothing new is printed. What a call cost
  is in its record, and the list says at which tier.
- **A tier the endpoint serves without being asked.** A request that
  names no tier and is answered at another still stops the relay, as
  today.

## Where the unit stops for the maintainer

- **Before a contract file is edited.** The contract amendments, with the
  exact types, are written into `docs/decisions/R100.md` first and
  confirmed.
- **The second route.** The unit builds none of it. Its pull request is
  not made ready until an amendment has moved the route to a unit of its
  own or added its spec here (the first decision).
- **Where meeting a criterion would have the relay write a request's
  body,** or price an answer at a rate the answer did not report.
- **Where an endpoint the unit is tried against answers otherwise than
  readings 1 and 5 say.** The assertions use a stand-in endpoint. If a
  real one is used and differs, the unit says what happened.
- **A gate path the spec does not declare.** `packages/core/src/driver/contract.ts`,
  a manifest, the lockfile, a `vitest.config.*` or a workflow.

## Out of scope

- A second route, by the first decision.
- Falling back to a different model or family, a ceiling for a whole run
  and an estimate from past runs, paying through a consumer subscription,
  the policy field for the reviewer's family (R101) and a new driver
  (R102), by the entry.
- The Codex and Claude Code drivers, and the `openai-responses` and
  `anthropic-messages` dialects, beyond the record of attempts.
- Whether `openai-responses` refuses an answer that names no tier (#258,
  R72).
- A tier that costs more than the default. The grant can name one, and
  nothing here is written for it.
- A wait before the second request, and more than two requests for a
  turn.
- What the telemetry export, the learning loop or any report shows of an
  attempt.
- A tier granted in the policy. The endpoint is declared in the host's
  file, and so is this.

## Conformance

Each registry entry runs on the real path with a daemon and a stand-in
endpoint, is shown failing first, and fails when its check is deleted
(I8).

- **I4, a tier is forwarded only where it is granted.** With no `tiers`,
  a `flex` request is refused unsent, as
  `I5.model-relay-fails-closed-on-unmetered-usage-openai-chat` asserts
  today, and that entry passes unloosened. With `flex` granted, a `flex`
  request is forwarded and a `priority` request is refused unsent.
- **I5, a tier the relay cannot price is refused before it starts.** A
  meter whose tier is named `default`, or leaves a priced model without a
  price, or sits under `openai-responses` or `anthropic-messages`, is
  refused at provisioning.
- **I2, an answer is priced at the tier it reports.** After a `flex`
  request, an answer reporting `flex` is charged at the tier's price and
  one reporting `default` at the table's, each the exact figure its price
  gives for the counts the answer held.
- **I5, a tier nobody reported stops the relay.** After a `flex` request,
  an answer naming no tier, and one naming a third, are each charged the
  larger price, marked `off-tier`, and the next request is answered 402.
- **I4, the driver asks for a tier only where one is configured.** With no
  `serviceTier`, no request of a task holds `service_tier`. With one,
  each turn's first request holds its name.
- **I5, a refused tier is sent again once, and then the task is refused.**
  A listed status on the first request is followed by one request with no
  `service_tier` and the same model. Where that succeeds the task goes
  on. Where it does not, the task is refused naming both statuses, and no
  third request was sent. A status that is not listed refuses the task
  with one request sent.
- **I4, the budget counts every attempt.** A request the tier refused
  adds a call and no cost to the reading. With the budget spent, the next
  request the driver sends, a turn's first or its second, is answered 402
  by the relay and not forwarded, and the task is refused as over budget.
  A 402 is never read as the tier's refusal.
- **I2, every attempt is in the record.** Through the line, a call whose
  first request was refused by the tier and whose second succeeded leaves
  a usage record with both, in order, each with its asked and reported
  tier, its status and its charge. The Vault refuses a metered reading
  with no list.

Package tests, with no daemon: `checkConfig`'s refusals, one each;
`boundTo` over a meter with tiers; `meterReadingFrom` over lines with and
without the new fields; a stored reading with no list read as
`not-recorded`.

## Done when

- every entry above is in the registry and passes, and
  `pnpm --filter @olympus-ai/sandbox test`,
  `pnpm --filter @olympus-ai/driver-openai-compatible test`,
  `pnpm --filter @olympus-ai/vault test` and
  `pnpm --filter @olympus-ai/api test` pass
- each entry was seen failing first, and `docs/decisions/R100.md` says
  what failed and how
- with no `serviceTier` in the endpoint file, the requests of a task are
  byte for byte the requests the driver sends on `v2` at edf144fd, shown
  by a test over `requestsFor`
- `git grep -n "serviceTier" -- docs/guide` prints the configuration
  guide's lines
- the contract amendments are in `docs/decisions/R100.md` with the
  maintainer's confirmation
- the pull request carries `gate-change`, and the squash body carries
  `Gate-Change: acknowledged`
- `sandbox`, `vault`, `api` and the OpenAI-compatible driver each have a
  changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass,
  and `node scripts/local-check.ts full` once
- the entry's second route has an owner by an amendment: a unit of its
  own, with R100's entry narrowed to the tier and
  [#389](https://github.com/mikev10/olympus/issues/389)'s first part
  marked delivered there, or its spec added here and built

**Gate paths:** `packages/sandbox/src/types.ts`,
`packages/vault/src/types.ts` and `packages/conformance/` are protected, so
the pull request carries the `gate-change` label and the squash body
carries `Gate-Change: acknowledged`. A change under `packages/sandbox`
moves the key of every paid suite's report, so the merge needs a
`run-driver` run.

**Invariants.** I2: the rate a call was charged at is the one its answer
reported, the record is the relay's, and the driver's figure stays a
claim. I4: no tier is asked for or forwarded unless the operator's file
names it, and a granted tier is one name with one set of prices. I5: a
tier the relay cannot price, an answer that does not say what served it,
and a refusal after the last attempt are each a refusal, and none is a
quiet change of tier or of model. I6: the model and the family are the
ones declared, on every attempt. I7: an endpoint's error body is quoted
in a refusal as today and reaches no prompt. I8: each claim above has an
assertion that fails when it is deleted. I10: the field, the list and
the entries are plain names.

**Known limits, stated now.** The relay prices an answer by the tier the
endpoint reports, so an endpoint that reports a cheaper tier than it
bills is believed, as an endpoint's token counts are. The prices at a
tier are the operator's statement, as the table's are. A request the tier
refused costs nothing at the endpoints read for this spec, and one that
bills a refused request is charged nothing by the relay, as any answer
that is not a success is today. Two requests for a turn take up to twice
the time, inside the task's wall clock.
