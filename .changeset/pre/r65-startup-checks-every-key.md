---
"@olympus-ai/api": minor
---

R65 (#239): `factory-host` checks the Codex key and the endpoint's key before
it listens. Where the Codex seats are set, start-up sends one request that
names no model to the Codex relay's provider with `FACTORY_CODEX_KEY`, and
refuses to start on a key the provider rejects or one it could not check. The
endpoint file takes an optional `keyCheckPath`, a plain path on the endpoint's
own origin; start-up sends a `GET` of it with no credential, which the
endpoint must refuse, then one carrying `FACTORY_ENDPOINT_KEY`, and refuses
to start unless that answer is a 2xx. A file that names none is
accepted, and the host prints that the key is unchecked. `keyCheckPath`
beside scheme `none` or a local upstream is refused.
