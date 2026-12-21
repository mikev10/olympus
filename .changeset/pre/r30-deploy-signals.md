---
"@olympus-ai/core": minor
"@olympus-ai/triggers": minor
"@olympus-ai/vault": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": minor
---

A deploy's result is an observation (R30). `deploy-status` is a new trigger kind read from GitHub's `deployment_status` event: five typed fields, a closed set of final states, and an environment a subscription must list. It takes `observe-signal` and no other template, so it records a `deploy` signal against the change whose commit it names and never a candidate. An observation plan may name an environment, refused at admission where no enabled subscription lists it and judged at the window's close from recorded signals alone. The outcomes count failed deploy signals apart, in no rate.
