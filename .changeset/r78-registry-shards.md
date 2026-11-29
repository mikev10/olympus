---
"@olympus-ai/conformance": minor
---

R78: the registry's own entries run as several files, `test/registry/*.test.ts`,
under `vitest.config.entries.ts`, so several runners can share them. A run of
them writes a shard report under `.conformance/registry/`, named by
`CONFORMANCE_SHARD` or `local`. `test/registry.test.ts` runs no entry: it
evaluates the registry once and counts a local entry only when exactly one
shard report says it ran under the registry's title, passed, and did so
against the workspace as it is now (`localReconciler`, `workspaceTreeHash`),
which is every package, the files at the repository root, and the root
directories entries read.
An entry no report carries, or two do, is refused by name. The package's
`test` and `registry` scripts run the entry files first.
