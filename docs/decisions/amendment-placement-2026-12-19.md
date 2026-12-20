# Decisions: placement-2026-12-19 (amendment)

## Amendment: two open bugs placed after the first publish

### D-A-BL-33: #424 and #218 come after the publish

Confirmed by the maintainer in session on 2026-12-19, at R46b's start,
before it was written. `v2` at bd0ce53 holds decision ids up to
D-A-BL-31; pull request #478, open, takes D-A-BL-32. So this one is 33.
It adds no unit.

- **Problem:** `docs/plan/WORKFLOW.md` ("Issues: what stays open", rule 2)
  allows no open `bug` at a publish except one whose unit "The order to
  daily use" places after it, and R46b's entry checks that when each tag
  is asked for. On 2026-12-19 fourteen `bug` issues were open. Twelve
  belong to units after the publish or in M3. Two belong to no unit and so
  were placed nowhere in the order: #424, which the decomposition gives to
  a tooling pull request of its own, and #218, which it gives to an
  amendment that lands before the next unit that changes
  `packages/api/src/nightly-review.ts`.
- **What each is, read against the code:**
  - #424: the weekly cap on paid CI runs is held by the `/merge-unit`
    skill's text alone. It is this repository's maintainer tooling and
    nothing of it is in the published package.
  - #218: the record a nightly review job writes does not name the image
    its reviewer ran in. The published package holds the job: the host's
    server seats the reviewer with an image (`packages/api/src/http/server.ts:465-472`)
    and intake starts the job (`packages/api/src/intake.ts:196`). Nothing a
    run does changes; one field of a record is missing.
- **The change:** a sentence at the end of the "After the publish"
  paragraph of "The order to daily use" places both after the publish,
  and says each publish's release notes name them, as rule 2 asks. Their
  owners do not change. Both take the `After the publish` milestone when
  this merges.
- **Rejected:**
  - *Fix both before the first tag.* #218 is a change to a Vault type,
    which is an amendment of its own with a contract change, and neither
    affects what an operator's first run does.
  - *Read rule 2 as not reaching a prerelease.* R46b's entry checks the
    rule at each tag, the rehearsal's included.
- **Reverse:** delete the sentence; the two issues lose their milestone.
