---
"@olympus-ai/adapters": minor
"@olympus-ai/readiness": minor
"@olympus-ai/api": patch
---

R43: a readiness scan installs as a run does. Every dependency tree the
commit holds is removed, and the installer runs over a copy of the manifests
and the lockfile with no lifecycle script, reaching only the hosts the
policy's `installRegistries` names. `ScanOptions` takes one `registries` list
and the `installers` to choose from; `pythonRegistries` is gone. An executed
probe's evidence gains `refusedHosts`, the hosts its sandbox's proxy refused.
The part of the install that needs no run moves from `api` to `adapters`
(`planInstall`, `runInstall`, `installInput`, `lockedPackages`), and `api`
still exports the names it exported before.
