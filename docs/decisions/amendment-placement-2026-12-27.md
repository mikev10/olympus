# Decisions: placement-2026-12-27 (amendment)

## Amendment: five issues whose owner was wrong or missing

### D-A-BL-42: #216 and #413 become R136, #218 becomes R137, and #51 and #110 are settled

Drafted on 2026-12-27 at the maintainer's request, on `v2` at 6a1a666c. The
recommendations are not yet confirmed: merging this amendment is the
confirmation, and nothing is built from it before then.

- **Problem.** Five open issues were named in the plan and no open unit would
  have finished them. #534 had no owner and is answered in
  `amendment-publish-approval.md` (D-A-PB-04).

**Verified before deciding:**

| Issue | What the plan said | What is true |
|---|---|---|
| #51 | "input to R33's spec" | R33's spec is written (A-R33-01) and R22 shipped the webhook. The note on GitHub Event Streams is in no document under `docs/`. |
| #110 | R33 | R33's spec puts Microsoft Teams out of scope, so its merge would close #110 with Teams in no plan. |
| #216 | joins R50 | R50's spec leaves it out and says an amendment places it once R76 has merged. R76 is open. |
| #218 | an amendment, before the next unit that changes `packages/api/src/nightly-review.ts` | R5a (4a5de1fc), R41 (fce6b5dc), R32 (96924abc) and R73 (ac90ba36) changed that file since, and `NightlyReview` still has no such field (`packages/vault/src/types.ts:1780`). |
| #413 | R108, which has merged | R108 closed one of its two gaps (D-R108-05). Its record gives the other to R50, whose spec puts this repository's CI out of scope. |

**Decided, each as the recommendation:**

- **#51: close it.** The one unused note becomes a watch item with the
  condition that starts it. *Rejected:* a unit now, for a transport the issue
  records as a preview; and keeping the issue open as a list of evidence,
  which rule 6 of "Issues: what stays open" does not allow.
- **#110: stays R33's and closes with it.** Teams becomes a watch item.
  *Rejected:* a Teams unit now, since nobody has asked for it and R33's Slack
  deliveries are not captured yet; and leaving #110 open for Teams after R33.
- **#216: a unit, R136, after R50 and R76.** R50's spec would have had it
  placed after R76 merged. Naming it now changes nothing about when it starts
  and gives the issue an owner until then. It gets its spec by an amendment
  after both have merged. *Rejected:* widening R50, whose own runs found no
  route inside the frameworks; and closing #216 as an accepted limit, because
  L3 waits on it.
- **#413: R136 too, as a question the unit must answer.** It is the same gap
  in this repository's own CI. The unit applies its route to the registry's
  jobs or records why it cannot, and #413 closes on either. *Rejected:* R50,
  which excludes it; a unit of its own, since no route is known that R136
  would not find first; and closing it now as a limit, which is the honest
  second choice: no forged report turns a red job green, and the change that
  does it is one the maintainer reads.
- **#218: a unit, R137, after the publish.** As an amendment nothing in the
  order carried it, and four merges passed it by. *Rejected:* building it in
  this amendment, which would put code nobody has confirmed, a Vault type and
  a paid run into a change to the plan; and folding it into R100, whose
  contract change is not decided yet and which is about routes and tiers.

**Not verified:**

- Whether GitHub Event Streams is still a preview. The date in the watch item
  is the issue's.
- Whether R76's boundary can carry a unit check or a registry entry. R136's
  spec has to find out, which is why #413 may close as a limit.

**Changed so the documents stay true:** in `docs/plan/DECOMPOSITION.md`, two
rows, two sections, a backlog section, R108's row and section, R33's and R50's
entries, the older bullets for #51, #216 and #218, and two paragraphs of "The
order to daily use", one of which still called #424 open;
`docs/plan/R50-runner.md`, `docs/plan/R51-adapter-sets.md` and
`docs/plan/R76-line-scenarios.md`, where each said who owns #216.

**After the merge:** close #51 with a link here; say on #110 that it closes
with R33 and that Teams is a watch item; name R136 on #216 and #413 and R137
on #218; give #413 the `M3` milestone; close #534. #216 and #218 already carry
the milestones their units have.

**Reverse:** delete the backlog section, both units' sections and rows, and
this file with its line in `docs/decisions/README.md`; restore the sentences
named above; and run `node scripts/unit-status.ts write`.

**The ids:** D-A-BL-42, D-A-PB-04, R136 and R137. The diffs of the open unit
pull requests (#463, #525, #527, #530, #535) take none of them.
