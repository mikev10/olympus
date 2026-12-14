# R33 — Chat as a trigger source

**Unit:** R33 (M3, maintainer)
**Depends on:** R22 Trigger framework
**Blocks:** nothing named yet.

Much work starts in a chat thread, and someone retypes the thread into an
issue before the line can see it
([#110](https://github.com/mikev10/olympus/issues/110)). R22 ships one
trigger source, GitHub, over signed webhooks.

This unit adds a second source. A person mentions the factory's app in a
thread, the chat platform delivers a signed event, and the runtime records
an intake candidate that names the thread. A person reads the candidate and
may admit a run from it, writing the intent themselves, as for every
candidate. Where the policy grants it, the runtime posts into the thread
what it recorded and what it derived, and nothing else. No message's text
reaches a prompt, selects a template, or supplies a parameter.

Written by the amendment A-R33-01 (`docs/decisions/R33.md`), drafted by the
nightly agent and checked against the code on `v2` at fbb09d7. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
names no platform and two kinds of event. This spec is written for one
platform, Slack, and one event, a mention of the app, and both choices are
questions in "Where the unit stops for the maintainer". Five things the
entry says need more than the code holds, and the platform needs one thing
the entry does not name. All six are set out under "Where the entry and
the code differ".

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| `TriggerKind` is a closed set of seven: `human`, `ci-failure`, `review-feedback`, `post-merge`, `scheduled`, `issue`, `deploy-status` | `core/src/run/types.ts:41`; `core/src/policy/constants.ts:47-49` | a chat event is none of them; a new kind is a contract amendment |
| A subscription's `source` is the literal `'github'` and its `transport` the literal `'signed-webhook'`, and the validator reads each as that one value | `core/src/policy/types.ts:160-174`; `core/src/policy/validation.ts:676-677` | the signed-webhook path admits one sender today; a second is a contract amendment |
| A subscription's keys are a closed record, and a kind that no source sends cannot be subscribed | `validation.ts:119-121`, `:672`, `:689-692` | a chat subscription's grant is a new key, refused on every other kind |
| The transport is GitHub's scheme: HMAC-SHA256 of the body alone, in `X-Hub-Signature-256`, with no timestamp and no delivery id | `triggers/src/webhook.ts:6`, `:15`, `:23-30` | a platform that signs another way needs a verifier of its own |
| The route reads that one header, after the subscription is named and the body is read within its cap | `api/src/http/server.ts:686-706`, `:701`; `triggers/src/webhook.ts:13` | where the verifier is chosen by the subscription's source |
| A delivery is refused at the first check it fails, in a fixed order: signature, replay by the body's digest, kind enabled, the body's own time and its fields, budget | `api/src/intake.ts:93-152` | the order a chat delivery keeps |
| A delivery's answer is 202 for what was recorded and a 4xx for each refusal, and nothing a delivery is answered with is the body's text | `server.ts:387-400`; `intake.ts:50-56` | Slack's handshake asks for a value from the body back; see below |
| One file reads `UntrustedPayload.raw`, through the one cast the cast scan allows | `triggers/src/github.ts:3-4`, `:122`; `conformance/src/registry/i7.ts:42` | a second extractor is a second allowed file, and the scan's list is a gate path |
| Each kind's fields are a closed set, every value held to a byte cap and a character class, and no class admits whitespace | `core/src/trigger/schemas.ts:128-159`, `:183-212`, `:284-317` | where a chat event's fields and their classes go |
| Author trust comes from GitHub's `author_association`, capped by the subscription's ceiling; anything else is `anonymous` | `triggers/src/github.ts:81-91`, `:181` | a chat event carries a user's id and no association |
| A non-human kind is enabled only with its whole route, and every registered template enters at `intake` | `validation.ts:730-748` | a chat kind needs a schema in code before a policy can enable it |
| `bug-fix` is valid only on `issue`, a job template only on `scheduled`, `observe-signal` only on the three kinds that name a commit | `schemas.ts:48`, `:58`; `validation.ts:773-789` | `intake-candidate` is the one template left for a chat kind |
| A candidate holds its kind's checked fields, its author's trust, and the exact body beside its hash; the principal reads the body through the API and no driver does | `vault/src/types.ts:917-937`; `intake.ts:137-151`; `server.ts:713-718`; `conformance/src/registry/triggers.ts:267` | a thread's reference is the candidate's fields; the message's text stays in the stored body |
| A run admitted from a candidate takes the candidate's kind, trust and lineage as its trigger, and its admission record names the candidate and its decision | `api/src/run.ts:1490-1492`, `:1638-1640`; `vault/src/types.ts:863` | "run records keep a reference to the originating thread" needs no new record |
| Admission holds the kind to `enabled`, its autonomy cap, its trust floor, the depth limit and each seated role's `triggerKinds`, and narrows below `narrowBelow` | `core/src/trigger/admission.ts:48-50`, `:66-76`, `:80-88`, `:150-153` | a run from a chat candidate is bound by all of them with no change |
| A delivery's refusal causes are a closed union of ten, four of them counted and never written one by one | `vault/src/types.ts:892-894`, `:902`, `:949-967` | "an unknown workspace is refused" has no cause today |
| A subscription's secret is a host variable with the prefix `FACTORY_WEBHOOK_`, resolved on the host, and no other variable can be named as one | `validation.ts:133-134`; `api/src/host/config.ts:173`; `api/src/host/compose.ts:224-226`; `README.md:258` | a chat platform's signing secret is named the same way; a token that posts is a second secret with a prefix of its own |
| The host makes one authenticated write to another service today, the integrator's to the git remote, with a token the host holds | `api/src/integrate.ts:351-361` | posting to a thread is the second, and the first to a chat platform |
| A run's ending is derived from its records: `refused`, `merged`, `passed`, `cancelled`, `halted`, `parked`, `unfinished` | `api/src/outcomes.ts:28` | what a post about a run may say |
| A run's id is held to `[A-Za-z0-9][A-Za-z0-9._-]*`, and a candidate's id is 64 hex characters | `api/src/validate.ts:209`; `server.ts:714` | the only values a post's sentence has holes for |
| The API listens on `127.0.0.1` unless the host says otherwise | `api/src/host/config.ts:159` | reaching it from a chat platform is the operator's tunnel, as R22 left it |

## What Slack's documentation says, read on 2026-12-13 and not captured

Nothing below was run against Slack. The unit's first step replaces each
row with a captured delivery, and corrects this spec where one differs.

| Statement | Page |
|---|---|
| Each request carries `X-Slack-Signature: v0=<hex>`, the HMAC-SHA256 under the app's signing secret of `v0:<timestamp>:<raw body>`, and `X-Slack-Request-Timestamp`; a timestamp more than five minutes from local time is to be refused | "Verifying requests from Slack" |
| Before it sends any event, Slack posts `{ "token", "challenge", "type": "url_verification" }` to the request URL and expects the `challenge` value back in a 200, as `text/plain`, form-encoded, or JSON | "Using HTTP Request URLs" |
| An event is a JSON POST with `type: "event_callback"`, `team_id`, `api_app_id`, `event`, `event_id` and `event_time`; the `token` field is deprecated | "The Events API" |
| An answer is owed within three seconds with a 2xx; a failure is retried up to three times, with `x-slack-retry-num` and `x-slack-retry-reason`; `x-slack-no-retry: 1` on the answer stops the retries; an app above 1,000 events an hour whose deliveries fail more than 95% of the time over 60 minutes has its events turned off | "The Events API" |
| `app_mention` carries `type`, `user`, `text`, `ts`, `channel` and `event_ts`; the SDK's type also lists optional `thread_ts`, `subtype`, `edited` and `bot_id`; it is not sent for a direct message | "app_mention event"; `AppMentionEvent` in the Node SDK reference |
| A slash command a developer creates cannot be invoked in a message thread, its payload is form-encoded, and it carries no thread | "Implementing slash commands" |
| `chat.postMessage` is a POST to `https://slack.com/api/chat.postMessage` with a bot token of scope `chat:write`, a `channel`, a `text` and an optional `thread_ts` that should be the thread's parent; the answer's `ok` field says whether it posted; `mrkdwn`, `unfurl_links` and `unfurl_media` can each be set false | "chat.postMessage method" |

---

## Where the entry and the code differ

- **"A signed chat event ... as every R22 trigger does."** R22's path
  verifies GitHub's signature and no other. Slack signs a timestamp with
  the body and names both in headers of its own. So the unit adds a
  verifier, chosen by the subscription's source and never by a header, and
  `source` gains a second value. Slack's signed timestamp also lets a
  stale delivery be refused before its body is parsed, where GitHub's
  could only be refused after.
- **"A message in a subscribed channel, or an explicit command."** These
  are two events. Every message in a channel would make every message a
  candidate, bounded only by the budget. A slash command cannot be used
  in a thread, which is where the issue says the work starts. A mention
  of the app is explicit, works in a thread, and carries the thread. This
  spec builds the mention and nothing else.
- **"Selecting a pre-declared template."** One template is valid on the
  kind, `intake-candidate`, and the policy names it. The message chooses
  nothing, and its text is not read for a command word or a parameter.
- **"An unknown workspace ... is refused."** A signing secret belongs to
  an app, and an app can be installed in more than one workspace, so a
  delivery can verify and still come from a workspace nobody granted. The
  ten causes hold none for that. The unit adds one.
- **"Results posted back are runtime-derived status only."** R22 put
  writing back out of scope. The host holds no credential for a chat
  platform and no record of a post. Posting needs a grant, a token held
  as the webhook secret is held, a record, and a sentence built in code.
  It is Part 2.
- **Not in the entry: the handshake.** Slack sends no event until the
  route has answered a challenge with a value taken from the body. Today
  no answer carries any of a body's text. The unit answers the handshake
  and holds it to the narrowest form: only after the signature verifies,
  only a value within a class and a cap, to the sender alone, and into no
  record and no log.

---

## Deliverables

### Part 1: a mention becomes a candidate

- **A kind for it.** `chat` joins `TriggerKind` and has a field schema of
  five: `workspace`, `channel`, `thread` (the time of the thread's first
  message: the event's `thread_ts`, or its own `ts` where it has none),
  `message` (the mention's own `ts`), and `authorTrust`. The three ids are
  held to a class of upper-case letters and digits within a byte cap, and
  the two times to digits, a dot, and digits. No field holds the
  message's text, the author's name or id, or a channel's name.
- **A source for it.** A subscription's `source` is `github` or `slack`.
  A `chat` subscription's source is `slack`, a `slack` subscription's
  kind is `chat`, and the validator refuses any other pairing. `transport`
  stays `signed-webhook`, and the secret is still a host variable named
  with the `FACTORY_WEBHOOK_` prefix.
- **A grant inside the subscription.** A `chat` subscription carries
  `chat`: one `workspace`; `channels`, at least one, none twice;
  `authors`, a list that may be empty of a user's id with the trust that
  user is given; and `post`, null or the name of a host variable (Part 2).
  Every id is held to the schema's class. The key is refused on a
  subscription of any other kind and required on this one. Absent from a
  policy file on another kind, it is null.
- **Slack's signature, checked as R22 checks GitHub's.** On a `slack`
  subscription the route reads `X-Slack-Signature` and
  `X-Slack-Request-Timestamp` and no other header. The timestamp is
  digits within a cap or the delivery is `unverified`. The HMAC is
  computed over `v0:`, the timestamp, `:`, and the exact bytes, and
  compared in constant time before anything parses the body. An empty
  secret verifies nothing. `X-Hub-Signature-256` on a `slack`
  subscription verifies nothing, and Slack's headers on a `github` one
  verify nothing.
- **Stale before the parse.** A delivery whose signed timestamp is
  further from the runtime's clock than the lower of five minutes and the
  policy's `maxDeliveryAgeMs` is refused as `stale`, after its signature
  verifies and its digest is found new, and before its body is parsed.
  The five minutes are a constant in code. The candidate's `signedAt` is
  that timestamp. No time inside the body is read.
- **Replay is still the body's digest.** A body the Vault holds a
  decision for is `replayed`, whatever timestamp it is signed with, so a
  retry of a recorded delivery records nothing.
- **The extractor.** A second file in `triggers`, the only other reader
  of `raw`, reads a verified body in this order:
  - a body that is not JSON, or not an object, is refused as a schema
    defect;
  - a `url_verification` body is the handshake, below;
  - anything but an `event_callback` whose event is an `app_mention` is
    `ignored`;
  - a `team_id` that is not the grant's `workspace` is refused with the
    new cause `workspace`, and nothing more of the body is read;
  - a `channel` the grant does not list is `ignored`;
  - a mention that carries a `subtype`, an `edited`, or a `bot_id` is
    `ignored`: an edit and another app's message are not a person asking;
  - the author's trust is the trust the grant gives the event's `user`,
    capped by `trustCeiling`. A user the grant does not list, and an
    event with no user, is `anonymous`. No name, profile, or team of the
    user is read.
  The five fields then go through `checkFields`, and a value outside its
  class refuses the delivery, naming the field and never the value.
- **It records a candidate and starts nothing.** `intake-candidate` is
  the one template valid on `chat`, and the validator refuses any other.
  The candidate counts against `budgetPerWindow` as every candidate does,
  its lineage is depth 0, and its stored body is the exact bytes. A run is
  admitted from it only by a person through `POST /runs`, who writes the
  intent. No model reads the body, and none is seated to sort or
  summarise it (D-A-DD-04).
- **A run names its thread.** From a run's admission record alone, the
  candidate, and from the candidate its `workspace`, `channel` and
  `thread`, are read with no other lookup. `GET /intake/<id>` returns
  them with the other fields, as it does for every kind.
- **The handshake.** A verified, fresh, new `url_verification` body on a
  `slack` subscription whose kind is enabled is answered 200 with its
  `challenge` as `text/plain`, where the challenge is within a class of
  letters, digits, `-` and `_` and a byte cap. It is recorded as
  `ignored`. A challenge outside the class is refused as a schema defect
  and nothing is echoed. The challenge is written to no record and no
  log, and no other answer the route gives carries any of a body's text.
  A `github` subscription never answers one.
- **A refusal stops Slack's retries.** Every refusal on a `slack`
  subscription is answered with its cause's status, as now, and
  `x-slack-no-retry: 1`: a recorded outcome is final for its body, so a
  retry could only be counted as `replayed`.
- **Real deliveries first.** The extractor's and the verifier's fixtures
  are captured deliveries, kept under `docs/proof/r33/` with their
  signing secret replaced by a test secret and re-signed: a handshake, a
  mention at the top of a channel, a mention inside a thread, an edited
  mention, a mention in a channel the grant does not list, and a retry.
  Capturing them needs a Slack app in a scratch workspace and a route to
  the host, which are the maintainer's to set up. See "Where the unit
  stops for the maintainer", point 1.

### Part 2: the runtime posts what it derived

Built after Part 1, and only where a subscription's `post` names a token.
With `post` null, nothing in this part does anything, and no request
leaves the host.

- **The token.** `post` names a host variable with the prefix
  `FACTORY_CHAT_TOKEN_`. The host resolves it as it resolves a webhook
  secret, only a name with that prefix is ever read, and no sandbox spec
  and no driver request can name it or carry it. The prefix differs from
  the webhook's so that neither secret can be named as the other.
- **Three posts, and no more.** Each goes to the candidate's `channel`
  and `thread`, and each is made at most once:
  - when a candidate is recorded;
  - when a run is admitted from it;
  - each time a run admitted from it is first derived to have ended as
    `merged`, `passed`, `parked`, `refused`, `cancelled` or `halted`. An
    `unfinished` run posts nothing.
  A delivery that was refused or ignored posts nothing.
- **What a post says.** One of three sentences fixed in code. The only
  holes are the candidate's id, the run's id, and the ending's name from
  the closed set above. No byte of any payload, intent, spec, claim,
  finding, or model output is in a post, and no link. The request sets
  `mrkdwn`, `unfurl_links` and `unfurl_media` false.
- **Where it goes.** One fixed address in code,
  `https://slack.com/api/chat.postMessage`, with a bounded timeout and no
  redirect followed. Nothing in a payload or a policy names the address.
  The runtime calls no other method of the platform: it reads no thread,
  no user, and no channel.
- **Recorded before it is sent.** A post record is written to the Vault,
  beside the trigger decisions, before the request is made: the
  candidate, the run if there is one, which of the three it is, and the
  ending. The result is added after: `sent`, or `failed` with a cause
  from a closed set (`no-token`, `timeout`, `transport`, `http`,
  `refused`). A post whose record cannot be written is not sent. A failed
  post is not retried and not queued.
- **A post is not a control and not evidence.** A run's records, its
  ending, its report and its cost are the same whether a post was sent,
  failed, or was never granted. A post is made after the fact it reports
  is recorded, and outside the delivery's own turn, so a slow platform
  holds up no delivery and no run.

---

## Contract amendments, landed in this unit's pull request

- **A-R33-02:** `TriggerKind` gains `'chat'`
  (`packages/core/src/run/types.ts`), with its entry in the kind set
  (`packages/core/src/policy/constants.ts`).
- **A-R33-03:** `FIELD_SCHEMAS` gains `chat` with the five fields above,
  and `CHAR_CLASSES` gains a class for a chat platform's id and one for
  its message time (`packages/core/src/trigger/schemas.ts`).
- **A-R33-04:** `TriggerSubscription.source` becomes `'github' | 'slack'`,
  and the subscription gains
  `chat: { workspace: string; channels: string[]; authors: { user: string; trust: AuthorTrust }[]; post: string | null } | null`
  (`packages/core/src/policy/types.ts`).
- **A-R33-05:** `TriggerRefusalCause` gains `'workspace'`, a recorded
  cause and never a counted one, and `TriggerDecision`'s refusal carries
  it (`packages/vault/src/types.ts`).
- **A-R33-06:** the Vault gains the post record and the operations that
  write and read it (`packages/vault/src/types.ts`). Part 2 only.

`transport` stays the literal it is. `UntrustedText`, `UntrustedPayload`
and `CandidateRecord` do not change. Nothing in the sandbox contract or a
driver's contract changes.

---

## Where the unit stops for the maintainer

Each is a question in the amendment's pull request, with a
recommendation. The unit builds Part 1 against fixtures written from the
documentation, each marked as not captured, without waiting for point 1,
and is not done until the captures replace them.

1. **The captured deliveries.** A Slack app, a scratch workspace and a
   route to the host are a person's to create. Until `docs/proof/r33/`
   holds the six deliveries, every statement in "What Slack's
   documentation says" is a claim. Three of them decide a deliverable:
   whether the handshake is signed, what alphabet a challenge has, and
   whether a mention in a thread carries `thread_ts`. Where a capture
   differs from this spec, the unit stops and says so before changing
   either.
2. **Which platform is first.** The issue names Slack and Microsoft
   Teams. This spec is written for Slack. For another platform the kind,
   the schema, the grant's shape, the order of checks and all of Part 2's
   rules stand, and the verifier, the extractor and the post's address
   are written again.
3. **Which event is read.** A mention, as above. The alternatives are
   every message in a granted channel, and a slash command.
4. **Where an author's trust comes from.** A list in the grant, by user
   id, default `anonymous`. The alternative is that everyone who can post
   in a granted channel is given the subscription's ceiling.
5. **What is posted, and whether it is this unit's.** Three posts, as
   above. The alternatives are the ending alone, and Part 2 as a unit of
   its own after this one.

---

## Out of scope

- Conversational steering of a running run, and approvals from a thread.
  Approvals stay on the API's approve path.
- Reading a thread: the messages before the mention, a user's name or
  profile, a channel's name or members, and any call to the platform but
  the one that posts.
- Any model reading a payload, to sort it, summarise it, or draft from
  it (D-A-DD-04), and an intent taken from a message.
- A command word or a parameter read from a message's text.
- `bug-fix` on the `chat` kind, and any template but `intake-candidate`.
- Every message in a channel, slash commands, shortcuts, direct messages,
  buttons and modals.
- Microsoft Teams, and any platform but the one named.
- Socket Mode, and any transport but a signed webhook.
- Exposing the service to the internet: the tunnel, TLS, and the app's
  settings are the operator's, as R22 left them.
- Installing the app, its manifest, OAuth, and rotating its secret or its
  token.
- Editing or deleting a post, reactions, files, and a post anywhere but
  the candidate's thread.
- Retrying or queueing a failed post.
- The `issue`, `post-merge`, `ci-failure` and `deploy-status` schemas and
  GitHub's extractor and verifier, which do not change.

---

## Conformance

Each is a registry assertion that fails when the capability it covers is
deleted (I8). None needs a model, a container, or a request to Slack: a
post is asserted against a local listener standing where the address is.

- `I5.chat-signature-is-verified-and-fresh`: a captured delivery
  re-signed under the test secret verifies; one byte changed in the body,
  the timestamp, or the signature does not; a signature of the body alone
  does not; a timestamp past the tolerance is `stale` before the body is
  parsed; GitHub's header on a `slack` subscription and Slack's on a
  `github` one are `unverified`.
- `I7.chat-extracts-its-fields-only`: a mention yields exactly the five
  fields. A marker placed in the message's text, the user's id and every
  other string of the body is in no decision, no candidate field, no log
  line and no answer. A field outside its class refuses the delivery.
- `I4.chat-needs-its-grant`: a delivery for an id with no subscription
  is refused before its body is read; with the kind not enabled it is
  `not-enabled`; from another workspace it is refused `workspace`; in a
  channel the grant does not list it is `ignored` with nothing extracted.
  A policy whose `chat` subscription has no grant, no channel, or a
  `github` source, or whose other subscription carries a grant, does not
  validate.
- `I4.chat-trust-is-the-grants`: a listed user has the listed trust
  capped by the ceiling; an unlisted user and an event with no user are
  `anonymous`; a run from an `anonymous` candidate is refused under a
  floor above it.
- `I7.chat-starts-nothing`: a mention records one candidate, counts
  against the budget, starts no run and seats no model. A policy that
  routes `chat` to any template but `intake-candidate` does not validate.
- `I7.chat-handshake-answers-the-sender-alone`: a verified handshake is
  answered with its challenge and recorded as `ignored`; an unverified,
  stale or replayed one, one on a `github` subscription, and one whose
  challenge is outside its class are answered with no byte of the body;
  the challenge is in no record and no log line.
- `I2.chat-run-names-its-thread`: from the admission record of a run
  admitted from a chat candidate, the workspace, the channel and the
  thread are read, and they are the delivery's.
- `I7.no-cast-outside-extractor` allows the second extractor's file and
  no other, and is not loosened otherwise.
- `I4.chat-post-needs-its-grant` (Part 2): with `post` null, or the
  token's variable unset, the listener receives nothing. A token is never
  in a sandbox spec, a driver request, a record, or a log line.
- `I2.chat-post-says-derived-status-only` (Part 2): each of the three
  posts matches its sentence byte for byte around its holes. A marker
  placed in the payload, the intent, a claim and a model's output is in
  no post. The ending posted is the one `outcomes` derives for the run.
- `I5.chat-post-changes-nothing` (Part 2): a run's records, ending and
  report are byte for byte the same with a post sent, failed, and not
  granted; a failed post is recorded with its cause and not sent again;
  a post whose record cannot be written is not sent.

---

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- `docs/proof/r33/` holds the six captured deliveries, and no fixture of
  the extractor or the verifier is marked as not captured:
  `git grep -n "not captured" -- packages/triggers packages/conformance`
  prints nothing
- `git grep -n "'chat'" -- packages/core/src/run/types.ts packages/core/src/trigger/schemas.ts`
  prints the kind and its schema
- a policy file with a `chat` subscription validates, and one with
  `source: slack` on any other kind does not
- a policy with no `chat` subscription produces the same records, the
  same answers on `POST /events/<subscription>` and the same refusals as
  on `v2` before the unit: the existing trigger and deploy-signal entries
  pass unchanged
- `git grep -n "chat" -- examples/` shows the example policy enables no
  chat kind and names no chat subscription
- `README.md` names `FACTORY_CHAT_TOKEN_*` in its table of host
  variables, and says how a chat subscription is granted and what is and
  is not posted; `docs/plan/R22-triggers.md` names the second source, the
  kind, and the eleventh cause where it names the others; the pull
  request names each document it changed (`CLAUDE.md`, working rule 7)
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/run/types.ts`,
`packages/core/src/policy/types.ts`, `packages/vault/src/types.ts` and
`packages/conformance/` are protected, so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.

**Invariants.** I1: a post and a candidate are written by the runtime,
and no agent holds the token or the store. I2: what is posted is an
ending the runtime derived from its records, and no model's word. I4: a
delivery reaches a record only through a subscription that names its
workspace and its channel; trust is the grant's; a post needs a token the
policy names. I5: a signature that does not verify, a timestamp out of
tolerance, an unknown workspace and a field out of class are refused,
never read as something else; a failed post is recorded as failed. I7:
five typed fields cross from the body, its text reaches no prompt, no
template and no post, and no model reads it. I8: each claim above has an
assertion that fails when it is deleted. I9: the surface is the API's
route, and nothing here reads a terminal. I10: the kind, the source, the
fields and the causes are plain names.

**Known limits, stated now.** A candidate names a thread and holds the
mention alone: the person who admits a run reads the thread in the chat
platform, and what they write as the intent is theirs. The stored body
holds the mention's text, its author's id, and the platform's deprecated
verification token, readable by the principal as every candidate's body
is. Anyone who can post in a granted channel can make a candidate, up to
the budget, and with Part 2 can make the app answer in that thread. A
delivery answered after three seconds is retried by the platform and
counted as `replayed`. An app whose deliveries are mostly refused may
have its events turned off by the platform. A retry whose bytes differ
from the first delivery's would record a second candidate; the captures
say whether that happens. The platform's word for who wrote a message is
believed. A post can fail and leave a thread saying nothing, or saying a
run was admitted and never how it ended; the records hold the truth, and
a post is a courtesy.
