# R75 — A spec for a UI change carries a mockup

**Unit:** R75 (M3, maintainer; opens with a contract amendment)
**Depends on:** R3 Behavioral breadth (browser), R19 Drafting at `spec` and `test-design`, R55 An operator can read a draft, and the host refuses a rejected key
**Blocks:** nothing by the dependency table.

The spec gate is the last point where a person shapes what gets built. For
a change to what a product looks like, the person approves it from text: a
drafted spec is `spec.md` and three JSON parts, and nothing shows where a
new control sits
([#191](https://github.com/mikev10/olympus/issues/191)).

This unit lets a person ask for a mockup when they start a run that drafts
its spec. The spec drafter then owes one more file, a description of the
layout as data. The runtime holds it to a closed shape, records it under
the draft's hash, and draws the picture itself, so nothing a model wrote is
ever opened as markup. The person reads the picture before approving, and
what they approve is locked with the spec. The mockup is an illustration.
No check reads it and no build is judged by it.

Written by the amendment A-R75-01 (`docs/decisions/R75.md`), drafted by the
nightly agent and checked against the code on `v2` at 958a5e2 on
2026-12-23. The `DECOMPOSITION.md` entry is binding where this spec is
silent. Five choices this spec makes are the maintainer's to confirm, and
the unit does not start before they are ("Decisions the maintainer
confirms"). The first of them decides what a mockup is made of, and the
other answer to it replaces two sections of this spec.

---

## What the code holds, verified against it

Paths are under `packages/` unless they start with `.github/` or `docs/`.
Line numbers are as on `v2` at 958a5e2.

| Input | Where it is | What it means here |
|---|---|---|
| A spec draft is four named files, and six for a bug fix | `api/src/drafting.ts:138-146`, `:173-178` | the list of files a spec draft holds is in one function, and a fifth is one more entry there |
| Each of them is owed: one the drafter did not write is a problem, `missing` | `api/src/drafting.ts:595-598` | a file the run owes and the drafter left out is already refused, by path and code |
| Anything else the drafter wrote is recorded as discarded and never read | `api/src/drafting.ts:583-585`, `:630`; run 1 below | a mockup a drafter writes today reaches no record, no seat and no person |
| A draft with a problem goes back while an attempt is left, reaches the gate with `shape` failed on the last, and is never locked | `api/src/drafting.ts:255-262`, `:321`, `:1186` | a mockup that is owed and wrong cannot be approved |
| The spec drafter writes under `.drafts/**` and nowhere else, and its policy grant is held as well | `core/src/station/contracts.ts:232`; `api/src/drafting.ts:534-536` | a fifth file beside the four is inside the write boundary the seat has |
| The runtime's own line tells a drafter which files to write, and which fields of a part it owes | `api/src/drafting.ts:155-159`; `api/src/stack-facts.ts:80-89` | where the request names the mockup's file and says its shape, in runtime text, with no role file involved |
| Each part is parsed from the bytes read, and a key it does not declare is refused | `api/src/spec-parts.ts:46-48`, `:63-90` | the rule a mockup part is held to |
| A draft file is read whole, with no bound of its own | `api/src/drafting.ts:573-580` | the mockup part brings its own bound, checked before it is parsed |
| A draft record is a list of files, each a path, a hash and its bytes | `vault/src/types.ts:753-757`, `:765-780` | a fifth file changes no field of the record |
| The critic is given every file of the draft as text, and has each in its tree | `api/src/drafting.ts:924-926`, `:1084`, `:1104` | a mockup that is a file of the draft is read by the spec critic with the rest |
| An approval names the draft's hash, and a grant clears the exit for that draft and attempt alone | `core/src/station/machine.ts:155-160`; `cli/src/cli.ts:74-82` | a person who approves has approved the mockup's bytes with the spec's |
| A lock writes every file of the approved record into the run's base and locks each at `spec` | `api/src/drafting.ts:1196-1234` | a mockup that is a file of the draft is locked with the spec by the code as it stands |
| What a `locked-spec` grant reads is a fixed list: the spec's file and its five parts | `api/src/line.ts:1424-1427` | being locked does not hand a file to a later seat. A mockup reaches one only where this unit says so |
| A builder's diff that writes a locked path is a tamper only for a path among the line's admitted artifacts | `api/src/line.ts:1401-1407`, `:1869-1874` | the locked mockup has to be one of them |
| The builder's tree is the base and what was accepted, so it holds the locked spec files; the drafted graph's file is taken out of it | `api/src/line.ts:1697-1698`, `:1703-1708`; run 1 | a locked mockup would be in a builder's tree by default, and the precedent for leaving a locked file out of a tree |
| A test drafter's tree holds the spec's artifacts alone, and a review view holds what its contract grants | `api/src/drafting.ts:508`; `api/src/line.ts:2256-2266` | neither would hold a mockup that is not a spec artifact |
| A planner's tree, and the plan critic's, is a copy of the base | `api/src/drafting.ts:509`, `:1102` | both would hold a locked mockup unless it is left out |
| `test-design` may be granted the locked spec and nothing else, and the function that builds a context throws otherwise | `core/src/station/machine.ts:324-326`; run 4 | a mockup that was a spec part would reach the test drafter. Under a grant of its own it cannot |
| A context holds a part only where the contract allows the grant and the line offered it | `core/src/station/machine.ts:319-333`; `core/src/station/contracts.ts:238` | a grant added to `build` changes no context of a run that has no mockup |
| A drafted exit is `auto` at L2 where the policy's cell is `auto` and every condition held, and any reason given raises it to a person | `core/src/station/machine.ts:139-152`; run 3 | a run can pass its `spec` exit with nobody looking, and the function that would hold it for a person exists |
| The line gives reasons to the `integrate` exit alone | `api/src/line.ts:327-328` | a reason at the `spec` exit is new |
| A person reads a draft through one API route, and the command prints every file as text, each character that is not a visible one escaped | `api/src/http/server.ts:589-596`; `api/src/draft-view.ts:28-38`; `cli/src/draft.ts:25-40`, `:104-130`; run 2 | an SVG among a draft's files is printed as its source. Nothing in the repository shows a picture |
| The view carries the questions part as the runtime read it: `none`, `unreadable`, or `read` | `api/src/draft-view.ts:22-25`, `:49-61` | the shape the mockup's view takes |
| A view is returned only where the stored bytes hash to the hash the approval names | `api/src/draft-view.ts:89-92` | a picture drawn from those bytes is a picture of what the hash covers |
| A run says what it drafts in its request's artifacts, the HTTP body refuses a key it does not know, and the command line refuses a flag that contradicts another | `api/src/run.ts:164-195`; `api/src/http/server.ts:204`, `:229-230`; `cli/src/cli.ts:58-70`, `:321-324` | where a run asks for a mockup. The library's own validation ignores an unknown key (run 5), so the field is read there too |
| What a run was admitted to draft is in its admission record, which a resume reads | `vault/src/types.ts:862-891`, `:646-649` | whether a mockup is owed is recorded there, as an explicit state |
| No package declares a parser of HTML or XML | every `package.json` under `packages/` and the root's: the third-party dependencies are `@lezer/common`, `@lezer/python`, `picomatch`, `smol-toml`, `tinyglobby`, `typescript`, `yaml` and `eslint`, and the development ones are the type packages, `vitest`, the linter and the changeset tool | holding a drafter's own markup to an allow-list needs a new dependency or a parser written here |
| The browser R3 added drives a served product and takes no screenshot | `sandbox/src/local/browse.ts:1-22`, `:33`; `sandbox/src/types.ts:496`; `docs/plan/R3-browser.md:82` | drawing a drafter's markup in it is a contract amendment to the sandbox, and a container at the `spec` exit |
| The interface over the records is the hosted product's, and no page or dashboard ships here | `docs/decisions/amendment-tiers-and-paid-boundary.md:55-62` | this unit ships a derived file and the command that writes it, and no page, viewer or route that serves one |
| The shipped spec drafter's role says to write "exactly these four files". It ships in three places, and `init` copies one of them, and the rubrics, into an installation once, never over a file that is there | `compiler/roles/spec-drafter.md:12-16`, `:56`, the same bytes in `api/setup/roles/` and `examples/roles/`; `api/src/init.ts:28-29`, `:273-274` | an installation's role file is the person's and is not updated, so the request's own line has to be enough |
| The benchmark's critic arm reads the shipped roles and the shipped rubrics | `benchmark/src/critic.ts:224`, `:228` | a change to either changes what a measured rate was measured under (decision 5) |
| The getting-started guide says how a draft is read | `docs/guide/getting-started.md:250-258` | the passage that gains the mockup |
| The Vault's types, the station types and the conformance package are gate paths | `.github/protected-paths.txt:32-33` | the unit's pull request carries the `gate-change` label |
| The keys of the paid suites' reports are hashes over a package and what it depends on | `.github/workflows/ci.yml:233`, `:389`, `:544`; `scripts/driver-report-key.ts:1-11` | a change under `core` or `api` moves them, so the merge needs the maintainer's paid run |

## Run for this spec

In scratch tests under `packages/conformance/test/`, `packages/cli/test/`,
`packages/core/test/` and `packages/api/test/`, removed afterwards and not
committed, on `v2` at 958a5e2.

| Run | What was run | Result |
|---|---|---|
| 1 | the registry's drafting rig (real admission and line, the filesystem Vault, the stub sandbox, stub drivers), with a spec drafter that writes its four files and `.drafts/<run>/mockup.svg` holding a `<script>` | the draft recorded the four files and no problem, and `mockup.svg` as discarded. The file was not in the critic's tree or context, not locked, not in the base after the approval, and not in the builder's tree. The builder's tree did hold `.drafts/<run>/spec.md` |
| 2 | `draftLines` on a view whose one file is an SVG with an `onload`, a `<script>` and an escape character | every line of the file printed behind the `\| ` margin as source, the escape character as `\u{1b}` |
| 3 | `effectiveApproval` for the `spec` contract under a policy whose `spec:2` cell is `auto`, with a drafted floor in which nothing failed | `auto` at L2 with no reason, `human-required` at L2 with one, `human-required` at L1 |
| 4 | `grantedContext` for a `test-design` contract allowed the locked spec and one more grant | threw: "test-design may be granted the locked spec alone" |
| 5 | `requestProblems` on a request that drafts its spec, with `artifacts.mockup: 'draft'`, and with a top-level `mockup: true` | no problem in either: the library's validation ignores a key it does not know |

Nothing else was run. No test of this unit exists yet, no model was called,
and the composed line's own suites need a Docker daemon, which the
container this was drafted in does not have.

## Where the entry and the code differ

- **The entry says a mockup "with no scripts and no network access", and
  the issue proposes an SVG or one HTML file.** Nothing in the repository
  reads markup, and the one surface a person reads a draft on prints an SVG
  as its source (run 2). Holding a model's markup to "no scripts" means
  parsing it here and trusting that a viewer parses it the same way. This
  spec has the drafter write data and the runtime draw it, so the picture
  holds no script and asks no host for anything because the runtime never
  writes either (decision 1).
- **"For an intent that touches the UI" has no reader.** An intent is a
  person's text or a bug fix's three parts (`api/src/run.ts:203-219`), and
  nothing in the runtime could say what it touches without asking a model.
  The person says so when they start the run (decision 2).
- **The row depends on R3, and nothing of R3's is used.** The entry places
  the unit with R3 "which gives the line a browser to judge a UI by". That
  browser observes a product a scenario serves and takes no screenshot.
  The row keeps R3, which is done and which the other answer to decision 1
  needs, and gains R55, whose draft view and `draft` command this unit
  extends. No order changes.
- **The issue asks that the mockup be "hashed and locked with the spec
  like the other spec files".** Every file of an approved draft record is
  written into the base and locked, so that follows from the mockup being
  a file of the draft. It does not make it part of what a `locked-spec`
  grant reads, which is a fixed list.
- **The entry calls it "an illustration for the person at the gate".**
  This spec also gives the approved mockup to the builder, under a grant of
  its own, since the builder can misread a written layout as easily as the
  person could (decision 3). The other answer is the entry's words taken
  alone: no seat reads it.

## Deliverables

### Asking for one

- A request that drafts its spec may carry `artifacts.mockup: 'draft'`. On
  the command line that is `--draft-mockup` on `create`. Named without a
  drafted spec it is refused, as `not-applicable` at admission and as a
  usage error on the command line: a person who supplies their own spec
  has no draft to illustrate. The library's validation, the HTTP body and
  the command line each read the field.
- Admission records it (A-R75-02): `AdmissionRecord.artifacts.mockup` is
  `{ source: 'drafted' }` or `{ source: 'none' }`. A record written before
  the unit has no such member and is read as `none`. A resume reads it
  from the record and never from a caller.
- Nothing in policy grants it. The file is inside the write boundary the
  spec seat already has, the seat gains no tool and no host, and the
  figure a person approves does not change: it is the spec drafter's one
  call under its role's budget either way.

### The part (decision 1 as recommended)

A run that asked owes `.drafts/<run>/mockup.json` beside the four files.
The request's own line names it and states its shape, in runtime text, as
it states the fields of the run-requirements part today.

```json
{
  "screens": [
    {
      "name": "Recipe page",
      "width": 800,
      "height": 480,
      "elements": [
        { "kind": "region", "x": 0, "y": 0, "width": 800, "height": 56, "text": "Header", "change": "existing" },
        { "kind": "button", "x": 24, "y": 120, "width": 56, "height": 32, "text": "x2", "change": "existing" },
        { "kind": "input", "x": 176, "y": 120, "width": 120, "height": 32, "text": "Servings", "change": "new" }
      ]
    }
  ]
}
```

- A **screen** is one view of the product: a `name`, a `width` and a
  `height` in units the picture is drawn to, and its `elements`.
- An **element** is one thing a person would see: a `kind`, where it is
  (`x`, `y`, `width`, `height`, whole numbers, inside its screen), the
  `text` it shows or is known by, and its `change`.
- `kind` is one of `region` (a section, a panel, a list), `text`,
  `button`, `input`, `choice` (a checkbox, a radio, a select) and `image`.
  The set is closed. A kind it lacks is an amendment, never a value the
  parser lets through.
- `change` is one of `existing`, `new`, `changed` and `removed`: what the
  run would do to the element. At least one element of the part is not
  `existing`, since a mockup that shows no change shows the person
  nothing about this run.
- Bounds, each one constant: the file is at most 65,536 bytes, checked
  before it is parsed; one to four screens; a screen is 64 to 2,048 wide
  and 64 to 4,096 high, with 1 to 120 elements; a `name` is at most 80
  characters and a `text` at most 200.
- A key the shape does not declare, at any level, is refused with the key
  named. So is a number that is not a whole number, an element that
  leaves its screen, an empty `text`, and a value outside either closed
  set.

Every refusal is a problem of the draft, by path and code, with the
validator's message where the validator read the part alone, as the other
parts' are. The draft goes back while an attempt is left, and is never
approved or locked with one.

A run that did not ask owes nothing, and a `mockup.json` its drafter
writes is discarded unread, as run 1 shows of any stray file today.

### The picture

One pure function, exported so it is assertable without a run, from the
bytes of a part that parses to the text of one SVG document.

- **It is the runtime's.** The document holds only `svg`, `g`, `rect`,
  `line` and `text` elements and a closed list of attributes, none of
  which names a script, a style sheet, an event, or anything outside the
  document. It has no doctype, no processing instruction, no comment and
  no entity but the five XML defines. Fonts are named by generic family.
  Opening it runs nothing and asks no host for anything.
- **Every string of the part is in it, in full.** Each element is drawn
  at its place with a number. Under each screen a legend lists each
  number with the element's kind, its change, and its whole text. A
  character that is not a visible one is written as the escape `draft`
  prints for it (`cli/src/draft.ts:25-40`), so no string of the part is
  on the page and unseen.
- **A change is told apart without colour.** `new`, `changed` and
  `removed` each have a mark of their own that a greyscale print keeps,
  and the legend says the word.
- **It says what it is.** A caption the runtime writes names the run, the
  attempt and the hash of the part's bytes, and says that this is a
  drafted illustration and not a screenshot, and that nothing checks the
  build against it.
- **Same bytes, same picture.** The function reads no clock, no locale
  and no file.

### What a person reads

- The draft view gains `mockup`, as it carries `questions`: `none` where
  the draft holds no mockup file, `unreadable` where it holds one that
  does not parse, and `read` with the part's hash, its counts of screens
  and elements, and the picture's text. It is derived when the view is
  read, from bytes already checked against the hash an approval names.
- `draft <run> spec` prints the part behind the margin with the other
  files, as it prints any file, and one line saying which of the three
  the mockup is. `--mockup <file>` writes the picture to the path the
  person names, and refuses to write over a file that exists. The
  command prints the path and the hash the picture's caption carries.
  The picture comes from the API, never from the store (I9).
- No page, no viewer and no route that serves the picture to a browser
  ships here. Approving stays `approve <run> spec:<level> --draft <hash>`.

### Recorded, judged and locked as a file of the draft

- The part is a file of the draft record, so the draft's hash covers it,
  the spec critic reads it with the rest, and an approval of the hash is
  an approval of it.
- The lock writes it into the base and locks it at `spec`. It is one of
  the line's admitted artifacts, so a change to it in the base, or a
  builder's diff that writes its path, is a tamper as for any locked
  file.
- It is not part of what a `locked-spec` grant reads. The security part,
  the run requirements, the questions and a bug fix's two parts are
  unchanged, and so is every refusal of a spec part.

### Who is given it afterwards (decision 3 as recommended)

- **The builder, under a grant of its own.** `ContextGrant` gains
  `mockup` (A-R75-03) and the `build` contract allows it. The line offers
  the locked part's text under it, read as the locked spec is, so the
  bytes handed over are the bytes hashed. A run with no mockup offers
  nothing, and its builders' contexts are what they are today.
- **No other seat.** The test drafter and its critic, the planner and its
  critic, and every review seat have it neither in their context nor in
  their tree: the file is left out of each tree a seat without the grant
  is handed, as the drafted graph's file is left out of a builder's.
  `test-design` stays held to the locked spec alone.
- What the builder is judged by does not change: the locked acceptance
  tests, the manifests and the review. A build that departs from the
  mockup fails nothing.

### The gate (decision 4 as recommended)

The `spec` exit of a run that asked for a mockup needs a person. Where the
policy's cell and the drafted floor would give `auto`, the line raises it
through `effectiveApproval` with the mockup named as the reason, and the
refusal a person reads says so. A grant by a person clears it as it clears
any drafted exit. A run that did not ask is decided as today.

### The shipped texts (decision 5 as recommended)

- The shipped spec drafter's role, in each of the three places it ships
  (`packages/compiler/roles/`, `packages/api/setup/roles/` and
  `examples/roles/`), says to write the files its request names: the
  four, and a fifth where the request names a mockup. It stops saying
  "exactly these four".
- The shipped spec rubric, in `packages/api/rubrics/` and
  `examples/rubrics/`, gains one point: where the draft holds a mockup,
  everything it shows is stated in the spec, and it marks as new, changed
  or removed nothing the spec does not ask for.
- The shipped builder's role, in the same three places, says what the
  mockup is: the layout a person saw, and never what the build is judged
  by.
- An installation's own copies are the person's and are not touched. The
  request's line is enough for a drafter whose role still says four.

### The documents

`docs/guide/getting-started.md` gains the flag where it shows `create`, and
the picture where it says how a draft is read, with the sentence that the
mockup is an illustration nothing checks. The command's own help names the
flag and the option. `docs/plan/STATUS.md` is written by
`node scripts/unit-status.ts write --done R75`.

## Contract amendments, landed in this unit's pull request

| Id | File | Change |
|---|---|---|
| A-R75-02 | `packages/vault/src/types.ts` | `AdmissionRecord.artifacts.mockup?`, `{ source: 'drafted' }` or `{ source: 'none' }`, absent on a record written before the unit and read as `none` |
| A-R75-03 | `packages/core/src/station/types.ts` | only if decision 3 is confirmed as recommended: `ContextGrant` gains `'mockup'`. `packages/core/src/station/contracts.ts` then allows it at `build` and nowhere else |
| A-R75-04 | `packages/core/src/station/types.ts` | only if decision 4 is confirmed as recommended: the comment on the `approval-required` refusal's `escalations` (`:271-276`) names this reason beside protected paths and tamper findings. No type changes |

`TaskResult` gains nothing (I2). `SpecPart`, `DraftCondition`, `DraftRecord`
and `DraftFile` are unchanged. No station is added and no exit's floor is
lowered.

## Decisions the maintainer confirms

Merging the amendment that added this spec confirms each as recommended.
To choose otherwise, change the line here before merging. The first two
shape the unit. The last three are one clause each.

1. **What a mockup is made of.** *Recommended:* data the drafter writes in
   a closed shape, drawn by the runtime, as "The part" and "The picture"
   say. No markup a model wrote is ever parsed here or opened by a person,
   the picture can be recomputed from the record by anyone, and the whole
   unit is proved without a container. It shows where things are and what
   they say. It does not show colour, type or a real component, so it is a
   wireframe and the documents call it one. *Otherwise:* an SVG the
   drafter writes, which the runtime draws to an image inside R3's browser
   container with no network and scripts off, and the person reads the
   image. That shows more. It needs a call on the sandbox contract that
   takes a file and returns an image (`packages/sandbox/src/types.ts`), a
   Docker daemon and the browser image at every `spec` exit that owes a
   mockup, and a bound on the image. Under that answer "The part" and "The
   picture" are replaced by an amendment before the unit starts, and the
   rest of this spec stands. *Not offered:* a drafter's SVG or HTML held
   to an allow-list and opened by the person. It needs a parser this
   repository does not have, and it is safe only while that parser and the
   person's viewer agree on every byte.
2. **Who says a run owes a mockup.** *Recommended:* the person, with
   `--draft-mockup`, recorded at admission. A run that asked never reaches
   an approval without one. *Otherwise:* the drafter may always write one
   and none is ever owed. That needs no admission field (A-R75-02 is
   dropped), and a change to what the product looks like can arrive at the
   gate with no mockup, which is the report in #191.
3. **Which seat is given the approved mockup.** *Recommended:* the
   builder, under a grant of its own (A-R75-03). *Otherwise:* no seat, as
   the entry's words alone say. The file is then left out of the builder's
   tree too, and the builder has the layout from the spec's text.
4. **Whether asking holds the `spec` exit for a person.** *Recommended:*
   yes. A mockup nobody looked at showed nothing to anyone. *Otherwise:*
   the exit is decided as today, and at L2 under an `auto` cell the mockup
   is recorded, readable with `draft` afterwards, and seen by no one
   before the build.
5. **Whether the shipped role and rubric change.** *Recommended:* yes, as
   "The shipped texts" says, in the unit's pull request, which names both
   files. The benchmark's critic arm reads them
   (`packages/benchmark/src/critic.ts:224`, `:228`), so a rate measured
   after the change is measured under other text than one before it.
   R70's own spec stops for the maintainer before it changes either
   (`docs/plan/R70-benchmark-critics.md:200-202`).
   *Otherwise:* both files stay as they are, the request's line alone
   tells the drafter, and no critic is asked to hold a mockup to its spec.

## Where the unit stops for the maintainer

- A decision above turns out not to work against the code: the `spec`
  exit cannot be raised without a change to a station's contract, or the
  admission record cannot gain the member without a reader of it
  breaking.
- The picture cannot be held to its closed set by a test without a parser
  this repository does not have.
- A real drafter cannot write a part the validator accepts within its
  attempts. The unit then reports what was refused, and does not loosen
  the shape to let it through.
- R70's paid runs are in progress or being compared when the shipped
  role or rubric would change.
- Anything that would have a check, a manifest, the test drafter or a
  review seat read the mockup.
- A need for a protected path beyond the two type files and
  `packages/conformance/`.

## Out of scope

- A mockup as an acceptance criterion, and any comparison of a build with
  one: a visual diff, a check, a review finding the runtime derives.
- A screenshot of the built product, and a browser the runtime drives for
  the person (R3 left screenshots out, R32 lets a person view a running
  sandbox, R76 runs scenarios, and R114 reads a preview deploy).
- Markup, images, fonts or styles a model wrote, in any file of a draft.
- A mockup for a supplied spec, at `test-design` or `plan`, or for a
  goal's decomposition (R5b). A child run asks for its own as any run
  does.
- The runtime, or a model, deciding that an intent touches the UI.
- States, transitions, hover, focus and anything that moves. A second
  state of a view is a second screen.
- The mockup in a pull request's description or among the files a change
  ships. Like the spec's own files, it stays in the Vault and the run's
  base.
- A page, a viewer, a board or an approval from a browser. Those are the
  hosted product's (D-A-BR-05, D-A-BR-09), and the part and its picture
  stay readable here without it.
- An edit of a mockup by a person. A person who wants another layout
  rejects the draft with notes, as for any spec draft.
- Chat as a surface for it (R33).

## Conformance

Each entry fails when what it names is deleted. Ids are proposed and may
change where the registry's lists need it.

| Entry | What it shows |
|---|---|
| `I7.mockup-picture-is-the-runtimes` | for generated parts whose strings hold markup, entity text, quotes, control characters and direction marks, the picture holds only the elements and attributes of the closed set and no reference outside itself, and every string of the part is in it in full; bytes that are not the part's shape give no picture |
| `I5.mockup-asked-for-is-owed` | in a run that asked, a draft with no part, a part over its bound, an undeclared key, an element outside its screen, and a part that shows no change each record a problem by path and code and go back; the last attempt reaches the gate with `shape` failed and its approval is refused; nothing is locked |
| `I4.mockup-not-asked-for-is-discarded` | in a run that did not ask, a `mockup.json` the drafter wrote is recorded as discarded and is in no file of the draft, no tree, no context and no lock, and the run's records are those of a run before the unit |
| `I3.approved-mockup-is-locked-with-the-spec` | the draft's hash covers the part, the approval names that hash, the part is locked at `spec` against the approved bytes, a change to it in the base refuses the next station, and a builder's diff that writes its path is recorded as a tamper |
| `I4.mockup-reaches-the-builder-alone` | the builder's context holds the locked part under its own grant; the test drafter, the test critic, the planner, the plan critic and each review seat hold neither the file nor its text; and a `test-design` contract allowed the grant still throws |
| `I5.mockup-holds-the-spec-exit-for-a-person` | on the transition the line's exit calls, over the conditions the line recorded for a clean draft: at L2 under an `auto` cell a run that asked is `approval-required` with the mockup named, and one that did not ask advances |

Unit tests beside the code hold the parser on each refusal by field, the
picture's bytes for one committed part, that two calls give the same
bytes, the view's three kinds, and the command: the bytes it writes are
the API's, a file that exists is not written over, and nothing of the
picture reaches the terminal.

## Done when

- `create --draft-spec --draft-mockup` is admitted and recorded as
  "Asking for one" says, the flag without a drafted spec is refused at
  each of the three layers, and a record written before the unit reads as
  `none`.
- The part's validator and the picture's function are exported, with the
  unit tests above, and every entry in "Conformance" passes and is seen
  failing first with what it names removed.
- On the composed line with stub drivers, a run that asked reaches its
  `spec` gate with the part in its draft, `draft <run> spec --mockup
  <file>` writes a picture whose caption names that part's hash, the
  approval locks the part with the spec, and the builder's request holds
  it while no other seat's does. Asserted from the Vault's records and
  the seats' requests.
- A run that does not ask gives the same records, the same contexts and
  the same exit as before the unit, asserted by
  `I4.mockup-not-asked-for-is-discarded`.
- `git grep -n "exactly these four" -- packages examples` prints
  nothing, and the shipped rubric and builder role carry their sentences
  (decision 5 as recommended).
- `docs/guide/getting-started.md` shows the flag and how the picture is
  read, and no sentence in it, in `README.md`, in `CONTRIBUTING.md` or
  under `docs/plan/` is left false.
- `node scripts/unit-status.ts write --done R75` has been run, every
  package change has a changeset, and `pnpm typecheck`, `pnpm lint`,
  `pnpm test` and `pnpm conformance` pass. The paid suites are the
  maintainer's at the merge.
