---
"@olympus-ai/core": minor
"@olympus-ai/triggers": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": patch
"@olympus-ai/conformance": patch
---

A deploy status names who posted it, and a subscription lists the producers it lets through (R111, #436). The `deploy-status` schema gains a sixth field, `producer`, which the GitHub extractor derives from the status's creator in the signed body: `app:<slug>` for a GitHub App's bot (type `Bot`, login `<slug>[bot]`), `user:<login>` for a person. A creator of any other type, a bot login of any other form, or a value outside the class is refused as a schema defect. A `deploy-status` subscription must list `producers`, at least one, and a status from any other producer is ignored with nothing extracted; producers compare without regard to case, as GitHub compares logins. The key is refused on every other kind. `app:github-actions`, which every workflow posts as, cannot be listed in any case, and a status from it is ignored whatever a subscription lists, since a change can add a workflow. The `deploy` observation records its producer, and the store refuses a `deploy` record without one. A policy with a `deploy-status` subscription must add `producers` to validate.
