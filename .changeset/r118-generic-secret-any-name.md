---
"olympus-ai": patch
"@olympus-ai/adapters": patch
"@olympus-ai/api": patch
"@olympus-ai/conformance": patch
---

The secret scan reports a generic secret whatever name a change gives its key. gitleaks' default `generic-api-key` rule has an allowlist that reads its whole match, the key's name included, so `author_token = "…"` and `public_key = "…"` hid a value that `service_token = "…"` showed. The runtime now writes a copy of that rule, without that allowlist and under the id `generic-api-key-any-name`, into the configuration of every secret scan. A value both rules report is one finding, under `generic-api-key`. A rule set that holds a rule under the copy's id is refused where rules are admitted, and a conformance assertion holds the copy to the rule in the pinned image.
