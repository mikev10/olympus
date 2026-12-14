---
"@olympus-ai/adapters": patch
---

R113: an allowlist cannot be satisfied by text a change writes beside a
secret (#441). A gitleaks configuration with an allowlist whose
`regexTarget` is `match`, in any case, is now refused where rules are
admitted, as `line` is since R94: with a match target the allowlist reads
the rule's whole match, which for a rule like `generic-api-key` holds the
key's name. An allowlist with no target, `secret` or `""` reads the secret
alone and is admitted; any other target, of any type, is refused.
