# @olympus-ai/driver-openai-compatible

## 5.1.0

### Patch Changes

- @olympus-ai/core@5.1.0
  - @olympus-ai/sandbox@5.1.0

## 5.0.1

### Patch Changes

- @olympus-ai/core@5.0.1
  - @olympus-ai/sandbox@5.0.1

## 5.0.0

### Minor Changes

- 89d8200: The OpenAI-compatible driver and the host take a local endpoint on the Docker
  host (R21, A-R21-04).
  
  - `EndpointConfig.upstream` takes `{ "local": "docker-host", "port": <port> }`,
    and `scheme` takes `"none"`, for a local upstream only.
  - An endpoint file declaring `"scheme": "none"` comes without
    `FACTORY_ENDPOINT_KEY`, and one given with it stops the host. A local
    upstream's port is the one Docker host port the sandbox provider is given.
  
  On a Linux engine the host gateway is the bridge's address, so a model server
  bound to `127.0.0.1` alone is not reachable; bind it to an address the bridge
  reaches.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- ed19c31: R6: a driver for any OpenAI-compatible endpoint (D-R6-01 to D-R6-07,
  A-R6-01 to A-R6-05).
  
  - driver-openai-compatible (new): `OpenAICompatibleDriver` runs the agent loop
    on the host, every tool call inside the sandbox through `provider.exec`,
    and every model call through `provider.relayCall`; a provider without it
    is refused. The operator's configuration — origin, path, header,
    scheme, provider, family, version, a model per tier, prices, the output
    ceiling, parallelism, and the turn bound — is required in full and checked
    by `checkConfig`. Tools are `Bash`, `Edit`, `Read`, `Write`. A response
    naming another model, or none, or reporting no usage, refuses the task.
    Every feature capability is false; `parallelism` is configured.
  - sandbox: `RelaySpec.scheme` (`'raw' | 'bearer'`) is required, and the relay
    reads a second meter dialect, `'openai-chat'`. `SandboxProvider` gains an
    optional `relayCall`, which `LocalDockerProvider` implements from inside
    the relay's read-only container.
  - driver-claude-code: its relay declares `scheme: 'raw'`.
  - api: `buildGraph` attests an `OpenAICompatibleDriver` in every driver seat.
    `factory-host` reads `FACTORY_ENDPOINT_CONFIG` and `FACTORY_ENDPOINT_KEY`
    to seat it; `parseEndpointFile` and `seatedDrivers` are new.
  - conformance: a second assertion under each `driver.*` claim, four external
    invariant assertions in the new package, and the relay's budget and
    fail-closed assertions under `openai-chat`. A claim assertion id may carry
    an implementation suffix, `driver.<key>.<name>`.

### Patch Changes

- 074f916: R23: workspace skills and instruction discovery. The Claude Code driver's `I3.workspace-instructions-not-loaded` now also plants a skill under `.claude/skills` and `.agents/skills`. It runs once with no tools and once with `Skill` granted, and requires neither skill in the reply or in the session's own skill list. A control reruns the driver's `Skill` invocation without `--setting-sources ''` and must see the `.claude/skills` plant. `SessionInit` gains `skills`, read from the CLI's `init` line. The OpenAI-compatible driver gains `I3.openai-compatible-workspace-instructions-not-loaded`: a workspace holding every planted file leaves the requests it sends byte-identical. The registry names one workspace-instruction assertion per driver, and `I3.every-driver-has-a-workspace-instruction-assertion` refuses a driver package without one.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [22079d2]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [4fa60e3]
- Updated dependencies [b92b5a6]
- Updated dependencies [88ce19c]
- Updated dependencies [a00afa5]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [c49adf3]
- Updated dependencies [a45452b]
- Updated dependencies [a45452b]
- Updated dependencies [5536bdc]
- Updated dependencies [5536bdc]
- Updated dependencies [9930590]
- Updated dependencies [7fcb611]
- Updated dependencies [ddc317c]
- Updated dependencies [6dd2688]
- Updated dependencies [43f38de]
- Updated dependencies [ec0af13]
- Updated dependencies [296e28d]
- Updated dependencies [6d32e07]
- Updated dependencies [6d32e07]
- Updated dependencies [22079d2]
- Updated dependencies [329c049]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [bc2ada7]
- Updated dependencies [89d8200]
- Updated dependencies [178d62a]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [4dee3f1]
- Updated dependencies [999f431]
- Updated dependencies [832e0e7]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [96924ab]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [a206c51]
- Updated dependencies [3fde9eb]
- Updated dependencies [27b164d]
- Updated dependencies [7f3fe7a]
- Updated dependencies [e03455d]
- Updated dependencies [1f4734f]
- Updated dependencies [03518f9]
- Updated dependencies [ef868ca]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [ed19c31]
- Updated dependencies [d160cc7]
- Updated dependencies [473324b]
- Updated dependencies [d46c282]
- Updated dependencies [c45c2a7]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
- Updated dependencies [48d1f19]
- Updated dependencies [60b83a0]
  - @olympus-ai/core@5.0.0
  - @olympus-ai/sandbox@5.0.0

## 5.0.0-rc.1

### Patch Changes

- Updated dependencies [96924ab]
  - @olympus-ai/core@5.0.0-rc.1
  - @olympus-ai/sandbox@5.0.0-rc.1

## 5.0.0-rc.0

### Minor Changes

- 89d8200: The OpenAI-compatible driver and the host take a local endpoint on the Docker
  host (R21, A-R21-04).
  
  - `EndpointConfig.upstream` takes `{ "local": "docker-host", "port": <port> }`,
    and `scheme` takes `"none"`, for a local upstream only.
  - An endpoint file declaring `"scheme": "none"` comes without
    `FACTORY_ENDPOINT_KEY`, and one given with it stops the host. A local
    upstream's port is the one Docker host port the sandbox provider is given.
  
  On a Linux engine the host gateway is the bridge's address, so a model server
  bound to `127.0.0.1` alone is not reachable; bind it to an address the bridge
  reaches.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- ed19c31: R6: a driver for any OpenAI-compatible endpoint (D-R6-01 to D-R6-07,
  A-R6-01 to A-R6-05).
  
  - driver-openai-compatible (new): `OpenAICompatibleDriver` runs the agent loop
    on the host, every tool call inside the sandbox through `provider.exec`,
    and every model call through `provider.relayCall`; a provider without it
    is refused. The operator's configuration — origin, path, header,
    scheme, provider, family, version, a model per tier, prices, the output
    ceiling, parallelism, and the turn bound — is required in full and checked
    by `checkConfig`. Tools are `Bash`, `Edit`, `Read`, `Write`. A response
    naming another model, or none, or reporting no usage, refuses the task.
    Every feature capability is false; `parallelism` is configured.
  - sandbox: `RelaySpec.scheme` (`'raw' | 'bearer'`) is required, and the relay
    reads a second meter dialect, `'openai-chat'`. `SandboxProvider` gains an
    optional `relayCall`, which `LocalDockerProvider` implements from inside
    the relay's read-only container.
  - driver-claude-code: its relay declares `scheme: 'raw'`.
  - api: `buildGraph` attests an `OpenAICompatibleDriver` in every driver seat.
    `factory-host` reads `FACTORY_ENDPOINT_CONFIG` and `FACTORY_ENDPOINT_KEY`
    to seat it; `parseEndpointFile` and `seatedDrivers` are new.
  - conformance: a second assertion under each `driver.*` claim, four external
    invariant assertions in the new package, and the relay's budget and
    fail-closed assertions under `openai-chat`. A claim assertion id may carry
    an implementation suffix, `driver.<key>.<name>`.

### Patch Changes

- 074f916: R23: workspace skills and instruction discovery. The Claude Code driver's `I3.workspace-instructions-not-loaded` now also plants a skill under `.claude/skills` and `.agents/skills`. It runs once with no tools and once with `Skill` granted, and requires neither skill in the reply or in the session's own skill list. A control reruns the driver's `Skill` invocation without `--setting-sources ''` and must see the `.claude/skills` plant. `SessionInit` gains `skills`, read from the CLI's `init` line. The OpenAI-compatible driver gains `I3.openai-compatible-workspace-instructions-not-loaded`: a workspace holding every planted file leaves the requests it sends byte-identical. The registry names one workspace-instruction assertion per driver, and `I3.every-driver-has-a-workspace-instruction-assertion` refuses a driver package without one.
- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- Updated dependencies [421d633]
- Updated dependencies [296e28d]
- Updated dependencies [d7cbc9a]
- Updated dependencies [22079d2]
- Updated dependencies [90779a3]
- Updated dependencies [90779a3]
- Updated dependencies [3528016]
- Updated dependencies [3528016]
- Updated dependencies [0023602]
- Updated dependencies [4fa60e3]
- Updated dependencies [b92b5a6]
- Updated dependencies [88ce19c]
- Updated dependencies [a00afa5]
- Updated dependencies [7c760a5]
- Updated dependencies [8110a86]
- Updated dependencies [e37aab6]
- Updated dependencies [4bf9487]
- Updated dependencies [4bf9487]
- Updated dependencies [2eef652]
- Updated dependencies [c49adf3]
- Updated dependencies [a45452b]
- Updated dependencies [a45452b]
- Updated dependencies [5536bdc]
- Updated dependencies [5536bdc]
- Updated dependencies [9930590]
- Updated dependencies [7fcb611]
- Updated dependencies [ddc317c]
- Updated dependencies [6dd2688]
- Updated dependencies [43f38de]
- Updated dependencies [ec0af13]
- Updated dependencies [296e28d]
- Updated dependencies [6d32e07]
- Updated dependencies [6d32e07]
- Updated dependencies [22079d2]
- Updated dependencies [329c049]
- Updated dependencies [141f4b2]
- Updated dependencies [0cc8f46]
- Updated dependencies [c69f4dd]
- Updated dependencies [f99ea35]
- Updated dependencies [adf5c9e]
- Updated dependencies [e752669]
- Updated dependencies [0023602]
- Updated dependencies [6f1da42]
- Updated dependencies [49ae3fe]
- Updated dependencies [be3540f]
- Updated dependencies [d039910]
- Updated dependencies [d039910]
- Updated dependencies [bc2ada7]
- Updated dependencies [89d8200]
- Updated dependencies [178d62a]
- Updated dependencies [6118b1e]
- Updated dependencies [809dac5]
- Updated dependencies [4dee3f1]
- Updated dependencies [999f431]
- Updated dependencies [832e0e7]
- Updated dependencies [958afa7]
- Updated dependencies [f2247ff]
- Updated dependencies [eab6a44]
- Updated dependencies [15fddaf]
- Updated dependencies [a206c51]
- Updated dependencies [3fde9eb]
- Updated dependencies [27b164d]
- Updated dependencies [7f3fe7a]
- Updated dependencies [e03455d]
- Updated dependencies [1f4734f]
- Updated dependencies [03518f9]
- Updated dependencies [ef868ca]
- Updated dependencies [e3e851c]
- Updated dependencies [4a5de1f]
- Updated dependencies [ed19c31]
- Updated dependencies [d160cc7]
- Updated dependencies [473324b]
- Updated dependencies [d46c282]
- Updated dependencies [c45c2a7]
- Updated dependencies [bd03b6f]
- Updated dependencies [eb15d11]
- Updated dependencies [9c63882]
- Updated dependencies [6b4fbcb]
- Updated dependencies [48d1f19]
- Updated dependencies [60b83a0]
  - @olympus-ai/core@5.0.0-rc.0
  - @olympus-ai/sandbox@5.0.0-rc.0
