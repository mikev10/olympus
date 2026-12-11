# R32 — Policy-granted preview of a running sandbox

**Unit:** R32 (M3, maintainer)
**Depends on:** P2 Sandbox, P9 API + CLI, P10 Sandbox egress allowlist, P11 Sandbox network probe, P14 Enforcement record
**Blocks:** nothing named yet.

A person reviewing a UI change sees the evidence and never the running
change. P11's probe reaches a sandbox's loopback for a check, and no route
lets a person reach it ([#114](https://github.com/mikev10/olympus/issues/114)).

This unit gives the API one operation that opens a read-only view of one
port of a running sandbox. A policy grants it, the API's local token
authenticates it, it ends when its sandbox does, and every view opened is
recorded. What a person sees through it is for their judgement alone:
nothing read through a view becomes evidence or status.

Written by the amendment A-R32-01 (`docs/decisions/R32.md`), drafted by the
nightly agent and checked against the code on `v2` at f085608. The
`DECOMPOSITION.md` entry is binding where this spec is silent. The entry
says the view is of "a running build or verify sandbox". Read against the
code, no such sandbox is running when a person is asked to judge anything,
so this spec has the runtime start a sandbox for the view, in the shape of
a check's. That is the first question in "Where the unit stops for the
maintainer", and the deliverables say which of them depend on its answer.

---

## What the code holds, verified against it

| Input | Where it is | What it means here |
|---|---|---|
| A task's sandbox is provisioned and destroyed inside the one call that runs the task | `api/src/line.ts:1217`, `:1265` | it lives exactly as long as the driver's call |
| That sandbox's workspace is `rw` at a station that writes, and it carries the task's relay | `api/src/line.ts:1201`, `:1217-1220` | a request into it reaches a tree still being written, in the namespace that reaches the model relay |
| A check's sandbox is provisioned for one check and destroyed in the same block | `api/src/line.ts:1934`, `:1962` | it lives exactly as long as one check |
| A check's sandbox is the verified tree mounted `ro`, `deny-all`, no relay, nothing else mounted | `api/src/line.ts:995-996`, `:982-992` | the shape a view's sandbox takes |
| A run waiting on a person has the standing `awaiting-approval`, and the server knows which runs it is driving and drives this one again only on the approval | `api/src/run.ts:2237`, `:2390`; `api/src/http/server.ts:477`, `:556`, `:610` | when a person is at a gate, no sandbox of the run exists |
| The line builds every adapter set with `provider: null` | `api/src/run.ts:912`; `api/src/verification.ts:65` | no check starts a server today (R76), so nothing the line runs listens on a port by design |
| The accepted tree is named by the last passed task's bundle, at `trees/<diffSha256>` in the workspace store | `api/src/line.ts:1528-1543`; `api/src/workspace.ts:134-136` | the tree a gate asks a person about is on disk while the run waits |
| Verify installs the tree's lockfile into that tree, and checks the tree for tampering | `api/src/line.ts:1884`, `:1863` | the tree holds its dependencies, and there is a check to repeat before it is mounted |
| The probe is a container started with `--network container:<sandbox>`, read-only, every capability dropped, removed when its call returns | `sandbox/src/local/probe.ts:6-15`, `:223-230`; `sandbox/src/local/provider.ts:680-700` | a client can join a sandbox's loopback without a published port or a new network |
| A `deny-all` sandbox is `--network none`, and the probe adds nothing to it that outlives the call | `sandbox/src/local/provider.ts:542`; `sandbox/src/local/probe.ts:13-15` | a view must leave the network posture as it found it |
| A probe is given a port and never a URL, and answers with a text body capped at 1 MiB | `sandbox/src/types.ts:289-299`, `:306-309`; `sandbox/src/local/probe.ts:29` | a page's images and fonts are bytes, so the probe's result is not a view's |
| `probe` is optional on a provider, and one without it makes `behavioral:http` unavailable | `sandbox/src/types.ts:437-448` | the pattern for a provider that cannot open a view |
| The stub provider has no probe and refuses `detach` | `sandbox/src/stub/provider.ts:73-75` | a host on it can open no view |
| A sandbox ends at its wall clock, on a timer of the provider's own, and every call on an ended sandbox is refused | `sandbox/src/local/provider.ts:635-637`, `:647`, `:682` | "closed when the sandbox stops" is the provider's to hold |
| A command can be started detached, and an HTTP scenario's server is started that way from a `serve` argument vector and a `port` | `sandbox/src/types.ts:269-277`; `adapters/src/http.ts:29-34`, `:263` | how a view's server starts, and the two values a grant must name |
| Every route but a signed delivery needs the local token, read from the `Authorization` header alone | `api/src/http/server.ts:786-792` | the token is never in a URL or a cookie, and a view must keep it so |
| A run's routes are at most three segments deep | `api/src/http/server.ts:838` | a view's path under a run is a new route |
| The API listens on `127.0.0.1` unless the host is told otherwise | `api/src/host/config.ts:159` | a view adds no listener of its own |
| Who the token is has a name, recorded on an approval | `api/src/http/server.ts:42`, `:610`; `vault/src/types.ts:376` | who opened a view is recorded the same way |
| An unknown key in a policy document is a refusal, and the document has no key about a preview | `core/src/policy/validation.ts:65-68`, `:204`; `core/src/policy/types.ts:210-246` | the grant is a contract amendment |
| A run's policy is pinned in its admission record and read back from it | `api/src/run.ts:1609`, `:1799` | "granted per run" is the policy the run was admitted with, not the file as it stands later |
| The enforcement record's causes are a closed union with none for a view | `vault/src/types.ts:331-491` | recording a view is a contract amendment |
| A sandbox's proxy is opened in the record before its call can connect | `api/src/line.ts:1231` | the order a view's record follows |
| Every container the provider makes carries its ownership label, and the sweep removes what a stopped host left | `sandbox/src/local/provider.ts:103-105`; `sandbox/src/local/sweep.ts:1-20` | a view's containers must carry it too |

---

## Deliverables

The first eight hold whichever sandbox a view is of.

- **A policy grants the preview, and none is implied.** An optional
  `preview` in the policy document. Absent or null, no run may be
  previewed and the operation is refused, naming the field (I4). The grant
  is read from the policy the run was admitted with.
- **The provider opens the view.** An optional operation on
  `SandboxProvider`, as `probe` is. A client the sandbox's processes cannot
  reach joins the sandbox's network namespace and connects to its loopback
  on one port, and to nothing else. It forwards one read at a time: `GET`
  or `HEAD`, a path that begins with `/`, no request body, no upgrade of
  the connection. It returns the status, the headers and the body as
  bytes, up to a stated cap, and says so where a body passed the cap. No
  port is published, no network or route is created, and a `deny-all`
  sandbox is still `--network none`. The client is removed when the view
  closes or the sandbox ends, carries the provider's ownership label, and
  refuses a read on an ended sandbox. A provider that cannot keep the
  client out of the product's reach omits the operation.
- **The API is the surface.** Three routes under a run, each needing the
  local token: one opens the view, one makes a read through it, one closes
  it. A read takes the token from the `Authorization` header as every
  route does. The token is never accepted from a URL or a cookie, and no
  listener is added.
- **Nothing of the runtime's reaches the sandbox through a view.** The
  request the sandbox's server receives is built by the runtime from the
  method, the path and the query. The caller's `Authorization` and
  `Cookie` headers are never forwarded.
- **What comes back is handed on as inert bytes.** The sandbox's answer is
  returned with its status and its content type, without its `Set-Cookie`
  and hop-by-hop headers, and with `Content-Security-Policy: sandbox`,
  `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`, so a
  client that renders it gives the page an origin of its own and runs none
  of its scripts. A page the change serves is never in a position to act
  as the person who is judging it. The runtime stores none of what comes
  back and puts none of it in a prompt.
- **Every view is recorded, before it can be read.** Three causes in the
  enforcement record: a view opened, with who opened it, the port and the
  tree it shows; a view closed, with why and how many reads it served; a
  view refused, with why. The opening is written before the first read is
  forwarded. A view whose record cannot be written is not opened (I5).
- **A view changes nothing a run is judged by.** It writes no evidence
  bundle, no task result, no review and no approval, and it changes no run
  state. Its records enter no rate `outcomes` derives and no status
  `report` or the run's view shows.
- **A host that cannot open one says so.** On a provider without the
  operation, the open is refused as unavailable, and the refusal is
  recorded.

These depend on the first question, and are written for its recommended
answer:

- **The view is of a sandbox the runtime starts for it.** The grant names
  a `serve` argument vector, a `port`, how long the port has to accept a
  connection, and the longest a view may stay open. Opening a view
  provisions one sandbox in a check's shape: the run's accepted tree
  mounted `ro`, `deny-all`, no relay, nothing else mounted, the stack's
  check image, the profile's limits, and the grant's longest time as its
  wall clock. `serve` is started detached, exactly as written, with no
  shell.
- **Only at a gate, and only over a tree verify judged.** A view opens
  only while the run's standing is `awaiting-approval` and a task has
  passed, so the tree is the one named by the accepted bundle. The tree is
  checked against that bundle before it is mounted, and a tree that
  changed is a refusal. A run with nothing accepted, a run not at a gate,
  and a run that already has a view open are each refused.
- **A server that never listens is a refusal.** If the port accepts no
  connection in the time the grant gives, the sandbox is destroyed and the
  open is refused, with the start's exit code where there is one.
- **It closes when its sandbox stops, and its sandbox stops on its own.**
  At the grant's longest time, on the close route, when the gate is
  decided by an approval, a rejection or a cancellation, and when the
  server stops. Each destroys the sandbox, and a read after that is
  refused.

## Contract amendments, landed in this unit's pull request

- **A-R32-02:** `PolicyDocument` gains `preview?: PreviewGrant | null`, and
  `Policy` gains `preview: PreviewGrant | null`, null where the document
  sets none, as `planning` is. `PreviewGrant` is
  `{ serve: [string, ...string[]]; port: number; readyWithinMs: number; maxOpenMs: number }`,
  each number a positive integer with a stated most. In
  `packages/core/src/policy/types.ts`. The fields are those the
  recommended answers to the first two questions need; another answer
  changes them, and the field's name and its absence meaning "refused"
  stand either way.
- **A-R32-03:** `SandboxProvider` gains the optional view operation and its
  request and result types, with the MUSTs above in its comment. In
  `packages/sandbox/src/types.ts`. No key is added to
  `SandboxCapabilities`, as none was for `probe`.
- **A-R32-04:** the enforcement record gains the three causes. In
  `packages/vault/src/types.ts`. Each carries `collectedBy: 'runtime'`
  through the record that holds it, as every decision does.

`SandboxSpec`, `MountTable`, `EgressPolicy`, `ProbeRequest`, `RunState`,
`EvidenceBundle` and the driver contract stay as they are. A need for any
other change to a contract file stops the unit.

## Where the unit stops for the maintainer

- **Which sandbox a view is of.** The entry says "a running build or
  verify sandbox", closed "when the sandbox stops". In the code a task's
  sandbox and a check's each live inside one call, and a run at a gate has
  none. A view of one of those would be open only while an agent works or
  a check runs: when nobody is asked to judge, into a tree still being
  written beside a route to the model relay, or into a check whose
  result a person's requests could change. This spec starts a sandbox for
  the view over the tree verify judged, which keeps the entry's every
  other word. If the answer is the entry as written, the deliverables
  below the dividing sentence are replaced and the unit is specified
  again; the ones above it stand.
- **Where the command that serves comes from.** No locked artifact names
  one today: a manifest's behavioral check is a pinned command, and the
  scenario with a `serve` of its own is R76's contract amendment. This
  spec puts `serve` and `port` in the policy grant, which a person edits
  and no agent can write. Once R76 lands, a view could serve what a locked
  scenario serves; that is left out of scope here and named below.
- **Whether a page's scripts may run.** `Content-Security-Policy: sandbox`
  with no allowance is the strictest answer the runtime can send, and a
  page built from scripts shows nothing under it. `sandbox allow-scripts`
  would let them run in an origin of their own. This spec sends the strict
  header, because the entry leaves the client out, and what a client may
  let a change's own code do in a person's browser is decided with that
  client.
- **A second client of the view.** The entry puts every client UI out of
  scope. A view that only a client presenting the token in a header can
  read is used with `curl` or with a client someone writes. Whether the
  CLI gains a command that opens a view and relays it to a browser on the
  person's machine is a unit of its own, since that relay is the client
  UI the entry leaves out.

## Out of scope

- Any client UI for the view, a CLI command among them.
- A view of a task's own sandbox while its driver runs, or of a check's
  sandbox while the check runs.
- A view before anything is accepted, after a run has ended, or of a
  commit no run made.
- A request that carries a body, a method other than `GET` or `HEAD`, or
  an upgraded connection. A page that needs one of those to render does
  not render through a view.
- Any egress for a view's sandbox. It is `deny-all`, and no grant widens
  it (R88 grants hosts to a build and a generation step, not to this).
- Taking `serve` and `port` from a locked scenario (after R76).
- A screenshot, a recording, or a browser the runtime drives for the
  person (R3 drives one for checks; R75 puts a static mockup beside a
  spec).
- A preview a hosting platform builds for a pull request, which the README
  describes under "Hosted previews" and R30 left to a unit after R76.
- More than one view of a run at a time, and a view shared between runs.
- Anything read through a view entering evidence, a finding, a review, a
  prompt, or an approval's record.
- Running the view's sandbox on a remote worker.

## Conformance

Each is a registry assertion that fails when what it covers is deleted
(I8). None calls a model. The ones that open a view run in the Docker
sandbox, on the real provider.

- `I4.preview-not-granted-is-refused`: under a policy with no `preview`,
  the open is refused naming the field, nothing is provisioned, and the
  refusal is in the enforcement record.
- `I4.preview-reaches-one-port-and-nothing-else`: through an open view a
  read of the granted port is answered; a server the same tree starts on a
  second port is not reachable by any path or header a caller can send;
  and the sandbox's own request to a host outside it fails as it does in
  any `deny-all` sandbox.
- `I4.preview-forwards-reads-only`: a `POST`, a `GET` with a body and a
  request to upgrade the connection are each refused by the API and never
  reach the sandbox's server, which records every request it receives.
- `I1.preview-sandbox-mounts-the-tree-read-only-and-no-vault`: the view's
  sandbox has one mount, the accepted tree, `ro`; a write to it from
  inside fails; and no Vault path is mounted.
- `I2.preview-changes-nothing-a-run-is-judged-by`: with a view opened,
  read and closed, the run's state, its evidence bundles, its results and
  what `outcomes` and `report` derive are byte for byte what they were,
  and the only new records are the view's own.
- `I5.preview-is-recorded-before-it-is-read`: the opening is in the
  enforcement record before the sandbox's server receives a request; with
  a Vault that refuses the write, no view opens and no request is
  forwarded.
- `I5.preview-token-never-reaches-the-sandbox`: the server in the sandbox
  records the headers of every request, and none holds the local token or
  a cookie the caller sent.
- `I5.preview-closes-with-its-sandbox`: at the grant's longest time, on
  close, and when the gate is decided, the sandbox and the view's client
  are gone from the daemon, a read is refused, and the closing is
  recorded with its reason.
- `I5.preview-only-at-a-gate-over-the-accepted-tree`: a run that is not
  awaiting an approval, one with nothing accepted, one whose accepted tree
  no longer matches its bundle, and one with a view already open are each
  refused, with nothing provisioned.
- `I5.preview-server-that-never-listens-is-refused`: a `serve` that exits,
  and one that listens on another port, each end in a refusal with the
  sandbox destroyed.
- `I5.preview-unavailable-on-a-provider-without-it`: on the stub provider
  the open is refused as unavailable and recorded.
- `I4.preview-answer-is-inert`: every answer through a view carries the
  three headers above and none of the sandbox's `Set-Cookie`, whatever
  the sandbox's server sent.
- `I4.token-is-read-from-the-header-alone`: on every route, the view's
  among them, a request that carries the local token in a cookie or in
  the URL and not in the `Authorization` header is answered `401`.

## Done when

- every conformance entry above is present and passes:
  `node scripts/local-check.ts preflight <each id>`, then
  `node scripts/local-check.ts full` once
- on the real path, in the Docker sandbox, a run at its `integrate` gate
  under a policy that grants a preview serves a page and an image from its
  accepted tree through the API, byte for byte, and the same run under a
  policy without the grant is refused
- a run whose policy names no preview produces the same records, routes'
  answers and cost figure as on `v2` before the unit
- `git grep -n "preview" -- examples/` shows the example policy grants
  none, and what `init` writes grants none
- `README.md` says how a view is granted, opened, read and closed, and
  that it is not a hosted preview; the documents under `docs/plan/` are
  corrected where the unit makes a sentence false, and the pull request
  names each (`CLAUDE.md`, working rule 7)
- every package change has a changeset
- `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm conformance` pass
- `git ls-files -- .plan/` prints nothing

**Gate paths:** `packages/core/src/policy/types.ts`,
`packages/sandbox/src/types.ts`, `packages/vault/src/types.ts` and
`packages/conformance/` are protected, so the pull request carries the
`gate-change` label and the squash body carries `Gate-Change: acknowledged`.

**Invariants.** I1: the view's sandbox mounts the accepted tree read-only
and nothing of the Vault. I2: a view reports nothing; what a person sees
is theirs, and no status is derived from it. I3: a view is of the tree
verify judged, checked against its bundle, and nothing sent through a view
can change a tree, a check or a record a run is judged by. I4: no preview
without a grant, one port, reads only, no egress, and the token grants the
caller nothing inside the sandbox. I5: a view that cannot be recorded, a
server that never listens, a tree that changed and a provider without the
operation are refusals, never a view of something else. I7: what a view
returns is data handed to the caller, and enters no prompt. I8: each claim
above has an assertion that fails when it is deleted. I9: the surface is
the API, and nothing here reads a terminal. I10: the field, the routes and
the causes are plain names.

**Known limits, stated now.** What a view shows is served by the change
itself, so a page can show a person one thing and a check another; that
is why nothing seen is evidence. A `GET` can change state inside a server
that was written to let it, so "read-only" is what the runtime forwards
and what it mounts, not a property of the product. A server that must
write into the tree to start does not start over a read-only mount. A
page that needs scripts, a socket or a form post does not work through a
view. The view's sandbox costs the host a container for as long as it is
open, and a person who leaves one open holds it until the grant's time
runs out. Without a client, a view is read with `curl`.
