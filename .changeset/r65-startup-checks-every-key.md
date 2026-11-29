---
"@olympus-ai/api": minor
---

R65 (#239): `factory-host` checks the endpoint's key before it listens. The
endpoint file takes an optional `keyCheckPath`, a plain path on the endpoint's
own origin; start-up sends one `GET` of it carrying `FACTORY_ENDPOINT_KEY`
and refuses to start unless the answer is a 2xx. A file that names none is
accepted, and the host prints that the key is unchecked. `keyCheckPath`
beside scheme `none` or a local upstream is refused.
