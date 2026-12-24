# R76 — The line runs behavioral scenarios from the locked manifest

**Unit:** R76 (M3, maintainer; opens with a contract amendment)
**Depends on:** P6 Verification + evidence, P11 Sandbox network probe + HTTP behavioral, R3 Behavioral breadth (browser), R15 Acceptance checks run on the base before build
**Blocks:** R114 (a preview deploy as evidence) by the dependency table. The half of R50 that reaches the product only across a boundary the runtime owns is placed by an amendment once this unit has merged (`R50-runner.md:190-199`).

P8, P11 and R3 each ship a behavioral adapter: a scenario is run against
the product in a sandbox, a client the product cannot reach observes it,
and the runtime compares what was observed with a locked expectation, on
the host. Each is proved in isolation and no run uses one. A `behavioral`
check in a manifest is a pinned command, so its verdict is the exit code of
a process that runs in the product's own container.

This unit lets a `behavioral` check carry a scenario in place of a command,
and has the line run it: at admission the scenario is read and its kind is
held to what the host's sandbox provider can observe, and at the base run
and at `verify` the scenario is handed to the adapter of its kind in a
sandbox of its own, and the adapter's result is the check's result. A file
the scenario starts that is not the product, an identity stand-in among
them, reaches that sandbox from the locked bytes on a mount of its own. And
before any run relies on a browser observation's `visible`, the unit fixes
what it promises ([#252](https://github.com/mikev10/olympus/issues/252)).

Written by the amendment A-R76-01 (`docs/decisions/R76.md`), drafted by the
nightly agent and checked against the code on `v2` at 6952576 on
2026-12-24. The `DECOMPOSITION.md` entry is binding where this spec is
silent. Three choices this spec makes are the maintainer's to confirm, and
the unit does not start before they are ("Decisions the maintainer
confirms").

---

## What the code holds, verified against it

Paths are under `packages/` unless they start with `.github/`, `docs/` or
`scripts/`. Line numbers are as on `v2` at 6952576.

| Input | Where it is | What it means here |
|---|---|---|
| A `behavioral` check is a pinned argument vector, with an optional declaration of what it does on the base and an optional failure code. Nothing in it holds a scenario | `integrity/src/types.ts:148-159`, `:181-194` | the manifest has nowhere to put a scenario, so the field is a contract amendment |
| The manifest's parser holds every check that is not a suite or a security check to a `command`, and carries a key it does not know | `api/src/validate.ts:572`, `:373-391`; runs 1 and 2 below | a scenario with no command is refused today, and one written beside a command is admitted and never read |
| The behavioral checks the runtime writes from a test drafter's declarations are commands, each with the failure code | `api/src/declarations.ts:176-179`; `api/src/validate.ts:136` | the command form is in use and stays. A scenario reaches a run only in a manifest a person supplied |
| `BehavioralAdapter` is a kind and `run(scenario, handle)`. A scenario is an `id`, an `input` and an `expected` | `adapters/src/types.ts:79-88` | the adapter contract needs no change to be handed a manifest's scenario |
| Each kind reads its own shape and refuses one it does not know, in a function the package exports | `adapters/src/behavioral.ts:61`, `http.ts:144`, `browser.ts:172`; `adapters/src/index.ts:3`, `:8`, `:18` | admission can refuse a scenario with the reader that would refuse it at `verify`, so the two never disagree |
| A set carries the `cli` adapter on any provider, `http` on one with a `probe`, `browser` on one with a `browse`, and names each kind it lacks with a reason | `adapters/src/detect.ts:220-230`, `:47-57`; run 3 | which kinds a host can run is already derived from its provider |
| The line builds every adapter set with `provider: null` | `api/src/run.ts:933-935`; `api/src/verification.ts:65`, `:82`, `:96`; `api/src/tamper.ts:163`; `api/src/property.ts:26`; `api/src/init.ts:214` | no real run builds a behavioral adapter of any kind |
| Admission records the controls the base's set lacks, and an L3 run is refused while the record names any | `api/src/run.ts:1686-1693`, `:889-895` | the record names all three behavioral kinds on every run today. The registry entry that asserts it says the set "has no sandbox provider" (`conformance/src/registry/verification.ts:380-392`) |
| The local Docker provider has a `probe` and a `browse`. The stub provider has neither and refuses a detached command | `sandbox/src/local/provider.ts:682`, `:713`; `sandbox/src/stub/provider.ts:73-75`; run 6 | on the stub, which the registry's line runs on without a daemon, only a `cli` scenario can run |
| At `verify` each check gets a sandbox of its own: the verified tree read-only and nothing else, no network, the check's timeout as its wall clock, destroyed when the check ends | `api/src/line.ts:1925-1991`, `:1006-1015`, `:988-998` | the fresh sandbox a scenario needs is already what every check gets. What is missing is handing it to an adapter |
| The base run gives each declared check the same sandbox over a copy of the base | `api/src/line.ts:605-665` | a scenario that declares what it does on the base runs there the same way |
| A probe and a browser are containers in the sandbox's network namespace | `sandbox/src/local/probe.ts:226`; `sandbox/src/local/browse.ts:241` | both reach a sandbox that has no network of its own, so a check's sandbox stays `deny-all` |
| A person's view already starts a command detached in a sandbox of a check's shape and reads one port of it | `api/src/preview.ts:200-204` | a server started over a read-only tree with no network is something the line already does (R32) |
| The gate judges a result that carries an expectation by it and not by its exit code | `api/src/gate.ts:18-25`; run 5 | `verify`'s rule needs no change for a scenario's result |
| The base rule reads a behavioral check's exit code and never its expectation | `api/src/base.ts:62-70`; run 4 | a scenario whose expectation failed on the base with exit 0 reads as `contrary` today, and one that held with a non-zero exit reads as failing there. The rule changes for a scenario |
| A base mismatch already has the cause `did-not-load` | `core/src/station/types.ts:194-201` | a scenario that observed nothing on the base has a cause to be recorded under, with no change to a core type |
| An HTTP or browser scenario whose server did not start, or never listened, is a result whose one mismatch is named `serve` or `ready` | `adapters/src/http.ts:265-271`, `:220-221`; `adapters/src/browser.ts:310-317`, `:246-247` | "the scenario observed nothing" is readable from the result |
| Every adapter's result carries the scenario's `id` as its `checkId` | `adapters/src/behavioral.ts:133`; `adapters/src/http.ts:264`; `adapters/src/browser.ts:309` | a scenario handed over under its check's id gives a result the bundle can hold in that check's place |
| A run's locked artifacts are held in its base, which admission writes and no task does. The Vault's lock holds each one's hash | `api/src/workspace.ts:97-107`; `vault/src/local/vault.ts:1191-1200` | "from the Vault" in the entry is, in the code, from the base at the hash the lock holds |
| The acceptance tests and the manifests are locked by one call at `test-design` | `api/src/line.ts:537-543` | a scenario written in the manifest is locked with it. A file it starts is locked by being admitted with the acceptance tests |
| A locked path in a task's diff is a tamper, and a tree is held to the admitted hashes before and after its checks | `api/src/line.ts:1868-1874`, `:1889-1890`, `:1995-1996`, `:1761-1768` | a locked file's bytes in a verified tree are the locked ones. What it loads beside it in that tree is the change's |
| A test a check names that is not an admitted acceptance test is refused at admission, since nothing locks it | `api/src/verification.ts:186-190` | the rule for a file a scenario names |
| A property check's preload is written by the runtime outside the Vault and mounted read-only beside the tree. `others` admits read-only mounts alone | `api/src/property.ts:20`, `:59-62`; `api/src/line.ts:1011-1015`; `sandbox/src/types.ts:21-24` | the precedent for a mount of locked files |
| The stub provider mounts nothing and says so, and a run on it is refused above L1 | `sandbox/src/stub/provider.ts:39-47`; `api/src/run.ts:1506-1509` | a mount of locked files does not exist there |
| The tamper analysis reads every pinned vector, and a changed file that one names is a touch that raises the `integrate` exit | `api/src/tamper.ts:52-62`, `:178-180`; `api/src/line.ts:1919` | a scenario has no `command`. `commandOf` returns `undefined` for such a check (run 7), so the call fails unless the unit decides what a scenario contributes (decision 3) |
| A retry is told the checks its gate failed by id and cause, and nothing a check printed | `api/src/line.ts:896-903`, `:912-925` | what a scenario observed is the product's text and already has no path to a prompt (I7) |
| A review seat is shown whether an expectation held | `api/src/line.ts:2291-2295` | a scenario's verdict reaches review with no change |
| `visible` is "rendered, with an area". The contract's comment promises no more | `sandbox/src/local/browse-source.ts:117-121`; `sandbox/src/types.ts:355-372` | true for an element clipped away, covered, or off screen (#252, D-R3-16) |
| `text` and `value` are held against a visible element unless the scenario names `visible` | `adapters/src/browser.ts:219-227` | every browser scenario that names a text relies on `visible` |
| A click lands on whatever is at the middle of the element, and a typed `fill` clicks first | `sandbox/src/local/browse-source.ts:297-304`, `:319-332` | steps already act where a person's would. The question #252 asks is about an observation |
| Nothing asserts that two scenarios never share a handle | `git grep -n "share a handle" -- packages` prints nothing; `docs/decisions/P11.md:47` | the assertion D-P11-07 left owed is this unit's |
| The integrity types, the sandbox types and the conformance package are gate paths | `.github/protected-paths.txt:32-33` | the unit's pull request carries the `gate-change` label |
| The key of the composed line's paid report is a hash over `packages/api` and what it depends on | `.github/workflows/ci.yml:544`; `scripts/driver-report-key.ts:1-11` | a change under `api`, `adapters`, `integrity` or `sandbox` moves it, so the merge needs the maintainer's paid run |
| No guide names a check's kind or a scenario | `git grep -n -i "behavioral" -- docs/guide README.md` prints nothing | the unit adds the description; it corrects none |

## Run for this spec

Runs 1 to 7 were a scratch test under `packages/api/test/`, removed
afterwards and not committed, on `v2` at 6952576. Run 8 was three pages
opened in the Chromium this container holds (159.0.8154.112, headless), and
not in the image the runtime pins (`sandbox/src/local/browse.ts:33`).

| Run | What was run | Result |
|---|---|---|
| 1 | `parseManifest` on a behavioral check with a `scenario` and no `command` | refused: "manifest.checks[1].command must be an argument vector" |
| 2 | the same with `command: ['true']` beside the scenario, and a key `nonsense` | admitted, with `scenario` and `nonsense` carried on the check |
| 3 | `buildAdapterSet` over a Node repository with `provider: null`, then with the stub provider | no behavioral adapter and all three kinds named; then `cli` alone, with `behavioral:http` named "has no probe" and `behavioral:browser` "has no browse" |
| 4 | `baseMismatches` for a behavioral check declared `fails`, on a result with exit 0 whose expectation failed, then on one with exit 3 whose expectation held | `contrary` for the first; no mismatch for the second |
| 5 | `requiredShortfall` on the same two results | `expectation` for the first; none for the second |
| 6 | `CliBehavioralAdapter` on the stub provider: one scenario, a second on the same handle, one whose program does not exist, and a detached command | held; ran and failed on its own expectation, not refused; the provider threw (`spawn ... ENOENT`), so no result; "detach is not supported" |
| 7 | `commandOf` on a behavioral check with no command | `undefined` |
| 8 | for 40 elements, today's test, a hit test at the element's middle, an `IntersectionObserver`'s ratio after the element is scrolled to, and the same observer's `isVisible` with `trackVisibility` | below |

Run 8, the rows that decide something. "Whole" is a ratio of 1, "none" a
ratio of 0.

| Element | Today | Hit test | Ratio | `isVisible` |
|---|---|---|---|---|
| plain text; a button; a field; text below the fold; text in an open dialog | true | true | whole | true |
| `clip-path: inset(100%)`; the `clip: rect(0,0,0,0)` pattern; inside a parent of no height that hides overflow | true | false | none | false |
| moved off screen (`left: -9999px`) | true | false | none | false |
| under an opaque element | true | false | whole | false |
| under a transparent element | true | false | whole | false |
| under an opaque element with `pointer-events: none` | true | **true** | whole | false |
| its own `pointer-events: none`, nothing over it | true | **false** | whole | true |
| `opacity: 0.01` | true | **true** | whole | false |
| half covered; a 4-pixel dot over it | true | true | whole | false |
| an ancestor rotated, filtered, or at `opacity: 0.99` | true | true | whole | false |
| an ancestor translated or with `will-change` | true | true | whole | true |
| most of it clipped by a parent that hides overflow | true | true | 0.21 | **true** |
| taller than the viewport | true | true | 0.24 | false |
| a box of no width whose text overflows and can be read | false | true | whole | false |
| its own box off screen, a child placed back on screen | true | false | none | false |
| text indented out of a box that hides overflow | true | true | whole | **true** |
| text in the background's colour | true | true | whole | **true** |
| `display: none`; `visibility: hidden`; `opacity: 0` on it or an ancestor | false | varies | varies | false |

Nothing else was run. No test of this unit exists yet. The line's suites
over real sandboxes, the probe and the pinned browser need a Docker daemon,
and the container this was drafted in has none.

## Where the entry and the code differ

- **"From the Vault" is, in the code, from the base at the hash the lock
  holds.** The Vault holds a locked artifact's hash, and its bytes are in
  the run's base, which admission writes and no task can. This spec has a
  scenario's files copied from there, each held to its lock, and never
  from a tree a task's diff was applied to.
- **"In place of a command" is a second form, and the first stays.** Since
  the entry was written the command form gained a failure code (R44a), and
  it is what the runtime writes from a test drafter's declarations (R19).
  A manifest may hold checks of both forms. No check holds both.
- **The fresh sandbox exists.** The entry says I1 did not take "the fresh
  sandbox a scenario runs in". I1a gave every check one, for commands.
  What is missing is the adapter that is handed it, and the assertion
  D-P11-07 left owed.
- **The entry's places have moved.** It cites the set built with
  `provider: null` where R3's spec read it. The seven places are in the
  table above as they are today.
- **The entry's dependencies predate the base run.** The row named P6, P11
  and R3. A scenario that declares what it does on the base runs in R15's
  base run, and this unit changes R15's rule for it. R15 is done. This
  amendment adds it to the row, and no order changes.
- **"One of the things that keeps L3 refused" stays true of the others.**
  After the unit, a run on a provider that can probe and browse records no
  behavioral kind as unavailable. `mutation` is still named on every set,
  and no readiness scan grants L3 (`api/src/run.ts:891-892`).

## Deliverables

### The check (A-R76-02)

A `behavioral` check carries a `command` or a `scenario`, never both and
never neither:

```json
{
  "id": "sign-in-shows-the-dashboard",
  "kind": "behavioral",
  "required": true,
  "timeoutMs": 120000,
  "onBase": "fails",
  "scenario": {
    "kind": "browser",
    "files": ["acceptance/identity-stand-in.mjs"],
    "input": {
      "serve": ["sh", "-c", "node /scenario-files/acceptance/identity-stand-in.mjs & exec node server.js"],
      "port": 3000,
      "steps": [
        { "do": "goto", "path": "/" },
        { "do": "fill", "target": { "label": "Email" }, "value": "ada@example.test" },
        { "do": "click", "target": { "role": "button", "name": "Sign in" } },
        { "do": "observe", "target": { "role": "heading", "name": "Dashboard" } }
      ]
    },
    "expected": { "observations": [{ "text": "Dashboard" }] }
  }
}
```

- `scenario.kind` is `cli`, `http` or `browser`. `input` and `expected`
  are what that kind's adapter reads today, unchanged. `files` is optional.
- A scenario check may carry `onBase`, `deniesRule` and `reproduces` under
  the rules a command check carries them. It carries no `failsWith`, no
  `expectedSuiteCount` and no `tests`: its verdict is the adapter's
  comparison, so there is no exit code to name and no suite to count.
- The union of the two forms is one type, each form with the other's
  fields as `never`, so a value that holds both does not compile and a
  reader that forgets one form fails to compile where it switches.
- The three kinds are one literal type in `packages/integrity`, and a
  compile-time check in the registry holds it equal to
  `BehavioralAdapter['kind']`, so a fourth kind added to one fails the
  build until it is added to the other.

### Admission

Read from the manifest's bytes as admitted, before a base is taken where
the base is not needed, each refusal naming its field:

- a behavioral check with both a `command` and a `scenario`, or neither;
- a `scenario` that is not an object, or holds a key other than `kind`,
  `files`, `input` and `expected`;
- a `kind` that is none of the three;
- an `input` or `expected` its kind's reader refuses, with the reader's
  own message, so what admission accepts is what the adapter will run;
- `failsWith`, `expectedSuiteCount` or `tests` on a scenario check;
- a `readyWithinMs`, the reader's default included, that is not below the
  check's `timeoutMs`: the sandbox would end before the wait did;
- a `files` entry that is not a tree-relative path under the rules a
  check's `tests` are held to (`api/src/validate.ts:494-511`), or is
  listed twice.

Read from the base, with the suite bindings:

- a `files` entry that is not an admitted acceptance test, since nothing
  would lock what the scenario starts;
- **a kind the host cannot run.** Admission builds the base's adapter set
  with the graph's sandbox provider. A scenario whose kind the set does
  not carry is refused, naming `behavioral:<kind>` and the set's reason
  for it. This is the entry's "refuses the run at admission, naming it";
- a scenario that names `files` on a provider that declares the mount
  table unenforced: the stand-in would be read from wherever the host has
  it. A component's declaration is prose today (`api/src/safety.ts:59`),
  so how admission reads "mounts nothing" from it is the unit's to settle
  and record.

The same set is the one whose missing controls the admission record
holds. So on a provider that can probe and browse the record stops naming
the three behavioral kinds, and on the stub it names `behavioral:http` and
`behavioral:browser`, as run 3 shows. A resume reads the record, as it
does today.

### Where the line runs it

At the base run, for a scenario that declares `onBase`, and at `verify`,
for every scenario, in the manifest's order and in the place a command
check runs today:

- The adapter is the one of the scenario's kind in the set built with the
  graph's sandbox provider. No behavioral adapter is constructed anywhere
  else in `packages/api`, so what admission judged and what runs cannot
  come apart.
- The sandbox is the one every check gets: the tree read-only and nothing
  else of the run's, no network, the stack's check image, the check's
  timeout as its wall clock, provisioned for this scenario and destroyed
  when it ends, with its egress record written as for any check. Beside
  the tree it holds the scenario's files, where the scenario names any.
- The scenario is handed over as `{ id: <the check's id>, input, expected }`
  and the adapter's result is recorded as returned. A result whose
  `checkId` is not the check's id is no result.
- A scenario that cannot start has no result and a reason, as a command
  that cannot start has (`unstarted`): the install failed, the set no
  longer carries the kind (a resume on another host), the adapter refused
  the scenario, or the provider threw. No exit code is invented, and the
  gate fails a required check with no result. A sandbox that cannot be
  provisioned at `verify` spends a retry, as it does for a command.
- One sandbox is used by one scenario. The line never hands a handle to a
  second adapter call, at the base run or at `verify`.
- What the scenario observed is evidence and reaches no prompt. A retry is
  told the check's id and cause, as today, and a review seat whether the
  expectation held. The unit adds no path from a mismatch's text, or from
  a result's output, to a model (I7).

`verify`'s rule is unchanged: a required check whose expectation did not
hold fails the gate with the cause `expectation`.

### The scenario's files

A scenario starts the product from the tree, which the change wrote. That
is the point: the product is what is observed. Anything else it starts is
a file a person locked, and it is named in `files`:

- each is admitted with the run's acceptance tests, locked at
  `test-design`, and refused in any task's diff, as an acceptance test is;
- before the scenario's sandbox is provisioned the runtime copies each
  from the run's base into a directory of the run's that is in no tree and
  not in the Vault, holding each to the hash its lock holds. A file that
  is absent, or whose bytes are not the locked ones, is the tamper it is
  anywhere else, and the scenario does not run;
- that directory is mounted read-only at `/scenario-files`, the files
  under it at their tree-relative paths, and `serve` or `argv` names them
  there;
- a file under the mount loads what is under the mount and what its
  interpreter ships. Nothing the change wrote is beside it, so a stand-in
  that needs a package is not supported by this unit, and the guide says
  so.

The same files are still in the tree at their own paths, held there by
the locks. A scenario that started one from the tree would run the locked
bytes beside the change's modules, which is what the mount exists to
avoid, and the guide says which path to name.

### The base rule

For a scenario check that declares `onBase`, `baseMismatches` reads the
result's expectation and never its exit code:

- no result: `no-result`, as today. A scenario that never ran did not
  fail;
- declared `passes`: the expectation held, or `contrary`;
- declared `fails`: the expectation did not hold, or `contrary`; and where
  the failure is that nothing was observed, `did-not-load` (decision 2).

A command check's rule is unchanged, with its failure code.

### What `visible` promises (A-R76-03)

As decision 1 recommends. An observation of one element carries two
facts, and neither is true on a guess:

- `visible` is true only when the element is rendered with an area, as
  today, and, once the browser has scrolled to it, its whole box is inside
  the viewport and unclipped, with nothing drawn over any part of it and no
  effect applied to it or an ancestor that changes how it is drawn;
- `hidden` is true only when the element is not rendered, or has an area
  and none of its box is left once the page's clipping and the viewport
  are applied, with the browser scrolled to it;
- an element that is neither is one the browser cannot vouch for either
  way: partly covered or partly clipped, under an element however
  transparent, under an ancestor that is rotated, filtered or less than
  fully opaque, larger than the viewport, or without an area.

The comparison reads the fact that fails closed for what is expected. An
expectation of `visible: true`, and the implied one that `text` and
`value` carry, holds on `visible`. An expectation of `visible: false`
holds on `hidden`. An element that is neither fails both, and the mismatch
says which of the tests it did not pass. So a page cannot satisfy "the
text is shown" with text nobody can see, or "the link is not shown" with a
link under an effect.

The limit is stated in the contract's comment and in the guide: both facts
are about the element's own box as the browser composes the page. Text
that overflows a box of no area, text indented out of its box, text in the
background's colour, and a child placed outside its parent's box are
beyond them in both directions (run 8). Only pixels settle those, and
screenshots are out of scope, as R3 left them.

Fixtures hold each row of run 8's table to the meaning chosen, in the
pinned image. The observer run 8 used is the candidate, not a requirement:
the unit may use another probe that gives these answers on the fixtures,
and may not ship a meaning the fixtures do not hold. Steps do not change.
A click still lands on whatever is at the element's middle.

### The documents

`docs/guide/runs.md` gains what a scenario check is beside what it says of
a manifest: the three kinds, that the product is started from the tree and
a stand-in from `/scenario-files`, that a kind the host cannot observe is
refused at admission, and what `visible` and `hidden` do and do not
promise. `docs/plan/STATUS.md` is written by
`node scripts/unit-status.ts write --done R76`. The registry entries that
assert the line's set has no provider are changed to say which provider
they hold for, and none is deleted.

## Contract amendments, landed in this unit's pull request

| Id | File | Change |
|---|---|---|
| A-R76-02 | `packages/integrity/src/types.ts` | `BehavioralCheckSpec` becomes the union of the command form, as it is, and a scenario form (`scenario: { kind, input, expected, files? }`, with `command`, `failsWith`, `expectedSuiteCount` and `tests` as `never`); the kind's literal type |
| A-R76-03 | `packages/sandbox/src/types.ts` | only as decision 1 is confirmed: `BrowseObservation`'s observed arm redefines `visible`, gains `hidden`, and its comment states both and their limit |

`BehavioralAdapter`, `BehavioralScenario`, `CheckResult`, `BaseMismatch`,
`SandboxProvider` and `SandboxSpec` stay as they are. `TaskResult` gains
nothing (I2). No station is added and no station's contract changes.

## Decisions the maintainer confirms

Merging the amendment that added this spec confirms each as recommended.
To choose otherwise, change the line here before merging.

1. **What `visible` promises (#252).** *Recommended:* the two facts above,
   each true only where the browser itself reports it, with a third state
   that fails an expectation either way. It never reads hidden content as
   shown, on any row of run 8 a box-level test can tell. Its cost is
   refusals: text under a consent banner's transparent backdrop, or inside
   a rotated or filtered container, fails `visible: true` until the
   scenario dismisses the banner or observes something else. A refusal a
   person can read from the evidence is the safe outcome. *Otherwise (a):*
   a hit test at the element's middle. It reads an element under an opaque
   `pointer-events: none` layer as visible, which is the error #252
   reports, and an element with its own `pointer-events: none` as hidden.
   *Otherwise (b):* leave `visible` as it is, state in the guide that it
   means rendered, and keep #252 open with no unit. Then the line relies
   on a field known to be true for content nobody can see.
2. **Whether a scenario that observed nothing on the base has failed
   there.** A scenario declared `fails` whose server never started or
   never listened has a failed expectation, and no request or step of it
   ran. *Recommended:* `did-not-load`, which refuses the `test-design`
   exit. A check that did not run did not fail (I5), and such a scenario
   fails for a reason no change is shown to cure. A scenario for a server
   the change creates then leaves `onBase` out, which a behavioral check
   may, and another check carries the reproduction. *Otherwise:* it counts
   as failing, which lets a new server's scenario be the run's
   reproduction, and lets one that can never start be locked as if it
   reproduced something.
3. **Whether a file a scenario's `serve` or `argv` names is a touch.** A
   changed file that a pinned command names raises the `integrate` exit
   for a person today. *Recommended:* the same for a scenario's vectors.
   The rule's reason holds: the locked vector starts whatever that file
   now says. The cost is that a change to the product's own entry file,
   where `serve` names it, waits for a person at `integrate`. *Otherwise:*
   a scenario contributes no vector, on the ground that what it starts is
   the subject and not the judge. Then a helper script `serve` names, and
   nobody listed in `files`, can be rewritten with no escalation.

Two smaller ones the spec decides, each one clause to change: a stand-in
is started from a mount of its own and loads nothing beside it, where it
could have been read from the tree at its locked path; and a scenario's
`readyWithinMs` must be below its check's timeout.

## Where the unit stops for the maintainer

- A fixture for `visible` or `hidden` gives another answer in the pinned
  image than run 8 gave here, on a row decision 1 relies on.
- The Docker provider returns an exit code, and does not throw, for a
  `cli` scenario whose program does not exist, so "did not start" cannot
  be told from the product's own exit. Run 6 shows the stub throws. The
  unit checks the Docker provider first.
- A product cannot be started over a read-only tree by any vector. The
  unit does not make a check's tree writable to get a server up.
- The adapters cannot be handed a manifest's scenario without a change to
  `BehavioralAdapter` or `BehavioralScenario`.
- A need for a protected path beyond the two contract files and
  `packages/conformance/`.
- A scenario's result would have to reach a prompt for any deliverable
  here to work.

## Out of scope

- A scenario against anything but the sandbox's own loopback: a preview
  deploy, a granted host, egress of any kind for a check's sandbox (R114,
  and R30's later step).
- A scenario a model drafts. A test drafter's declarations stay as they
  are, and a scenario is supplied by a person. So no scenario declares
  `reproduces` on a bug-fix run, whose reproduction is drafted
  (`api/src/validate.ts:654-663`).
- A builder running a scenario in its own sandbox before `verify`, as it
  runs the locked tests (R57).
- The half of R50 that judges an acceptance test across a boundary the
  runtime owns, #216, and the coverage report's writability. Placed by an
  amendment after this unit merges.
- A view that serves what a locked scenario serves (R32's later step).
- Screenshots, visual comparison, a second browser engine, and any change
  to a step: what `click`, `fill` and `press` require of an element stays.
- A package for a stand-in to load, and a network for it to reach.
- Stopping a scenario's server. It ends with its sandbox.
- A scenario at `review`, in the nightly review, in a readiness scan, or
  in the benchmark's corpus.
- `mutation`, and anything else that keeps L3 refused.
- Refusing a key no check declares on every kind of check. Run 2 shows a
  manifest carries one today. This unit refuses the keys of its own form
  and leaves the rest as found, named in the amendment's pull request as
  an issue to open.

## Conformance

Each entry fails when what it names is deleted. Ids are proposed and may
change where the registry's lists need it. Those that start a container
require a Docker daemon and fail closed without one; the `cli` kind runs
on the registry's stub line.

| Entry | What it shows |
|---|---|
| `I2.scenario-verdict-is-the-runtimes-on-the-line` | on the composed line, a `cli` scenario whose product exits 0 with the wrong output fails the gate with the cause `expectation`, and one whose product exits non-zero as the scenario expects passes; the bundle holds the adapter's result under the check's id. With the adapter's comparison replaced by the exit code, the entry fails |
| `I2.http-and-browser-scenarios-run-from-the-manifest` | on real sandboxes, an `http` and a `browser` scenario from a locked manifest each pass on a product that does what is expected and fail on one that serves the wrong answer, with the probe's and the browser's report in the evidence and the browser's image named |
| `I3.scenario-is-locked-with-the-manifest` | a manifest whose scenario changes between admission and the `test-design` lock is recorded as a tamper, and a task whose diff holds a path a scenario names in `files` is refused as one |
| `I3.scenario-files-come-from-the-lock` | the mount's files are byte-for-byte the locked ones; a base whose copy was changed after the lock stops the scenario as a tamper; the mount is read-only and its source is under no tree a task was given |
| `I3.two-scenarios-never-share-a-handle` | for a manifest with two scenarios, at the base run and at `verify`, every handle given to an adapter was provisioned for that scenario alone and destroyed before the next was provisioned. With one sandbox reused for both, the entry fails. This pays D-P11-07 |
| `I5.scenario-kind-the-host-cannot-run-is-refused-at-admission` | on the stub provider a manifest with an `http` or a `browser` scenario is refused before a driver is called, naming the control and the provider, and one with a `cli` scenario is admitted; the admission record's unavailable controls are those of the set built with the provider |
| `I5.scenario-shape-is-refused-at-admission` | each document "Admission" refuses is refused with its field named, and a scenario the kind's reader refuses is refused with the reader's message |
| `I5.scenario-that-observed-nothing-did-not-fail-on-base` | as decision 2 is confirmed: a scenario declared `fails` whose server never listens refuses the `test-design` exit as `did-not-load`, one that failed on a compared observation crosses it, and one declared `fails` whose expectation held is `contrary` whatever its exit code |
| `I5.scenario-that-cannot-start-has-no-result` | a scenario whose kind the set no longer carries, and one the provider throws on, are recorded as unstarted with a reason, carry no exit code, and fail the gate as `no-result` |
| `I5.browser-visible-and-hidden-fail-closed` | as decision 1 is confirmed: each fixture of run 8's table gives the pair the spec states, in the pinned image; `visible: true` fails on every element that is not certainly visible, and `visible: false` on every one that is not certainly hidden, naming the test not passed |
| `I7.scenario-observation-reaches-no-prompt` | a product that prints an instruction in the output a scenario compares fails its check, and the context of the build that follows holds the check's id and cause and no byte of that output |
| `I5.adapter-refusal-enforced-at-admission` | changed, not deleted: it says which provider its set was built with, and asserts the record for that provider |

Unit tests beside the code hold the rules themselves: the base rule on
each arm, the manifest parser on each refusal, and the copy of a
scenario's files.

## Done when

- A manifest with a scenario check of each kind is admitted on a provider
  that can run it, and each refusal "Admission" names is asserted with its
  field.
- On the composed line a scenario check is run by its kind's adapter at
  the base run and at `verify`, in a sandbox of its own, and its result is
  in the base record and the evidence bundle under the check's id. Both
  are asserted from the Vault's records.
- `git grep -n "provider: null" -- packages/api/src/run.ts` prints
  nothing, and `git grep -n "BehavioralAdapter(" -- packages/api/src`
  prints nothing: admission's set is built with the provider, and the line
  constructs no adapter of its own.
- A scenario's files reach its sandbox from the mount, and a run whose
  locked copy changed does not run the scenario.
- The base rule reads a scenario's expectation, as "The base rule" says,
  and a command check's base rule gives what it gave before the unit.
- `visible` means what decision 1 was confirmed as, the fixtures hold it
  in the pinned image, and #252 is closed by the unit's pull request or,
  under "otherwise (b)", left open and named in it.
- A manifest written before the unit, with command checks alone, is
  admitted, run and recorded as before it.
- Every entry in "Conformance" passes and is seen failing first with what
  it names removed.
- `docs/guide/runs.md` describes a scenario check and states the limit of
  `visible`, and no sentence in it, in `README.md`, in `CONTRIBUTING.md`
  or under `docs/plan/` is left false.
- `node scripts/unit-status.ts write --done R76` has been run, every
  package change has a changeset, and `pnpm typecheck`, `pnpm lint`,
  `pnpm test` and `pnpm conformance` pass. The paid suites are the
  maintainer's at the merge.

**Gate paths:** `packages/integrity/src/types.ts`,
`packages/sandbox/src/types.ts` and `packages/conformance/` are protected,
so the pull request carries the `gate-change` label and the squash body
carries `Gate-Change: acknowledged`.

**Invariants:** I2 is the subject: a scenario's verdict is the runtime's
comparison of what a client the product cannot reach observed, and never
the exit code of a process beside the product. I3: the scenario and every
file it starts that is not the product are locked before `build`, and the
stand-in is read from the lock. I4: a scenario's sandbox has no network,
and no field lets one ask for a host. I5: a kind the host cannot observe
is refused at admission, a scenario that cannot start has no result, one
that observed nothing did not fail, and `visible` and `hidden` are each
false where the browser cannot vouch for them. I7: what a product printed
to a probe or a browser is evidence and reaches no prompt. I8: each of the
above is an entry that fails when it is deleted.
