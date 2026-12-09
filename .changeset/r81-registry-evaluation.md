---
"@olympus-ai/conformance": minor
"@olympus-ai/sandbox": patch
---

R81: the registry is evaluated under `vitest.config.registry.ts`, which names
no setup file and no alias, so the evaluation loads no application code and a
value import of a sibling package in its load path fails to resolve. The two
registry modules that imported `@olympus-ai/vault` as a value at load now load
it inside the assertion that uses it, and the new entry
`I8.registry-evaluation-loads-no-application-code` holds the configuration,
the evaluation's import closure, and the CI job that runs it to that.
`packageTreeHash` now hashes `pnpm-lock.yaml` as a root input, so a run report
does not outlive a dependency change.
The sandbox's sweep-wiring test exempts that one configuration, which starts
no container and names no setup.
