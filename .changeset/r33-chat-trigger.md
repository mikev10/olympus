---
"olympus-ai": minor
"@olympus-ai/core": minor
"@olympus-ai/vault": minor
"@olympus-ai/triggers": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

Chat as a trigger source (R33). A subscription with `source: slack` and kind `chat` turns a mention of the app in a granted channel into an intake candidate. The delivery is verified under Slack's signature scheme, and refused when its signed timestamp is more than five minutes old or older than the policy's age, before the body is parsed. The grant (`chat`) names the workspace, the channels, and the authors and their trust; a delivery from another workspace is refused as `workspace`, an unlisted channel or an edited, bot or subtyped message is ignored, and an author the grant does not list is anonymous. Slack's URL handshake is answered with its challenge and starts nothing, and every refusal tells Slack not to retry. Where the grant names a token (`post`, a `FACTORY_CHAT_TOKEN_*` variable on the host), the runtime answers in the candidate's thread at most three times, when the candidate is recorded, when a run is admitted from it, and when that run ends, with fixed sentences that carry only what the runtime derived. Each post is recorded in the Vault before it is sent, and a post that fails changes nothing.
