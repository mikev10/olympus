# @olympus-ai/driver-codex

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

- 4dee3f1: A second vendor harness: `@olympus-ai/driver-codex` runs the Codex CLI (0.166.0) inside the Olympus sandbox, through the relay's Responses meter, with the family `openai` stated rather than derived (R26). Before every task it reads the request the session would send from an endpoint on the sandbox's loopback, and refuses a session whose tools differ from the grant, whose model differs from the one resolved, or whose credential is not the placeholder. Every workspace instruction source is off. The registry names its invariant, claim, and workspace-instruction assertions, and CI runs its paid suite under `run-driver` with `OPENAI_API_KEY`.
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- 0bfec26: A Python build runs its tests in its own sandbox (R69, #241). Each driver image now copies the Python interpreter from the image every Python check runs in, pinned by digest (`PYTHON_INTERPRETER_IMAGE`). So the virtualenv the runtime installs also runs in the builder's container. `build` now hands a Python builder that install, as R57 does for Node. The driver images keep Python's bytecode and pytest's cache outside the working copy. Running the tests therefore records no dependency-tree write and carries no cache into the change. init's builder role names `.venv/bin/python -m pytest`. Two conformance entries hold these changes.

### Patch Changes

- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 473324b: The relay meters what it forwards, and starts on Windows (R66).
  
  - A price table naming a model that searches on every call (`PER_CALL_MODEL`: an id ending `-search-preview` or `-search-api`, dated or not) is refused at provisioning and by the relay's own start. A search is billed outside the token counts the meter reads (#205).
  - The `openai-responses` dialect reads the tier an answer reports, from the body and from `response.completed`, and stops forwarding after one served at any tier but `default`, as `openai-chat` does (#208).
  - The relay's source is written to its container's standard input and is in no argument, so it no longer counts toward the Windows command-line limit. `AppliedRelay.runArgs` is now the `docker create` argv. `relayCreateArgs`, `windowsCommandLineLength`, and `WINDOWS_COMMAND_LINE_LIMIT` are exported, and each driver that ships a meter tests its own table against the limit (#207).
  - New conformance entry `I5.model-relay-source-is-in-no-argument`; the openai-chat and openai-responses fail-closed entries gain the cases above.
- ef191b1: The Codex driver's tests gain a control for instruction files loaded during tool use (R82). The driver's relay forwards to a recording endpoint that scripts a command in a nested directory, a patch of a file there, and an image view there, and calls no model. With the driver's instruction settings removed, the pinned CLI (0.166.0) sends the root `AGENTS.md` from the start and no instruction file planted in the nested directory, before or after the tools run. So no assertion is registered: one would pass with the settings deleted. The test fails if a later CLI starts loading one. The driver's behaviour is unchanged.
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

- 4dee3f1: A second vendor harness: `@olympus-ai/driver-codex` runs the Codex CLI (0.166.0) inside the Olympus sandbox, through the relay's Responses meter, with the family `openai` stated rather than derived (R26). Before every task it reads the request the session would send from an endpoint on the sandbox's loopback, and refuses a session whose tools differ from the grant, whose model differs from the one resolved, or whose credential is not the placeholder. Every workspace instruction source is off. The registry names its invariant, claim, and workspace-instruction assertions, and CI runs its paid suite under `run-driver` with `OPENAI_API_KEY`.
- 03518f9: The agent CLI is installed by content, and the evidence names the image every driver call ran in (R53, #169).
  
  Each driver's image now installs its CLI from `image/cli-lock.json` (an npm lockfile, named so that a packed package carries it), which pins the CLI and every platform package by `sha512`, using `npm ci`. It never installs by name. npm skips an optional platform package whose tarball fails its hash, so `image/check-install.js` then fails the build unless every package pinned for the image's platform is installed as locked. `ensureImage` refuses a lockfile with an entry that has no `sha512` integrity, or that resolves outside the npm registry, or a lockfile whose CLI is not `CLI_VERSION`. It now returns the image's content ID instead of its tag. It refuses, and never rebuilds over, a tag the daemon holds as an image this host did not record building. The record is kept under `~/.factory/images/`, and `EnsureImageOptions.records` overrides that location.
  
  `@olympus-ai/vault` adds `HarnessImage` and `harnessImage` on `UsageRecord` and `EvidenceBundle` (A-R53-01). Both Vaults refuse `not-recorded` and any ID that is not a content ID. `@olympus-ai/sandbox` adds `imageId()`, which pulls only when asked and only for a digest-pinned reference, `harnessLockProblems()`, and `recordedImage()`. In `@olympus-ai/api`, the line records the image it provisioned each call from, and a bundle copies the image from its build call's usage record. `buildGraph` refuses a profile whose `buildImage` or `driverImages` value is not a content ID. `readUsage` reads a record written before R53 as `not-recorded`.
  
  New assertions: `I2.harness-image-recorded-by-the-runtime`, `I5.harness-image-unnamed-is-refused`, `I5.claude-code-image-installs-the-cli-by-content`, `I5.claude-code-image-replaced-is-refused`, `I5.codex-image-installs-the-cli-by-content`, and `I5.codex-image-replaced-is-refused`.
- ef868ca: The model relay forwards only the server tools a task was granted (A-R56-01, #189). `RelaySpec` gains a required `serverTools` list of `{ type, perUseUsd }`, and `Driver.relayRequest` takes the call's granted tools. Under the Messages dialect the relay refuses unsent a request that offers a typed tool its grant does not name, names `mcp_servers` or a `container`, or offers a granted tool with no positive `max_uses`. It charges each web search the response reports, or `max_uses` when a success reports none. The Claude Code driver grants `web_search_20250305` only to a task granted `WebSearch`; Codex and openai-compatible grant none. The relay's shipped source drops whole-line comments and indentation to stay inside Windows' command-line limit.
- 0bfec26: A Python build runs its tests in its own sandbox (R69, #241). Each driver image now copies the Python interpreter from the image every Python check runs in, pinned by digest (`PYTHON_INTERPRETER_IMAGE`). So the virtualenv the runtime installs also runs in the builder's container. `build` now hands a Python builder that install, as R57 does for Node. The driver images keep Python's bytecode and pytest's cache outside the working copy. Running the tests therefore records no dependency-tree write and carries no cache into the change. init's builder role names `.venv/bin/python -m pytest`. Two conformance entries hold these changes.

### Patch Changes

- 15fddaf: R35: a build step emits each package to `dist/`, and the packed `main`,
  `types`, and `bin` point at it (#55).
- 473324b: The relay meters what it forwards, and starts on Windows (R66).
  
  - A price table naming a model that searches on every call (`PER_CALL_MODEL`: an id ending `-search-preview` or `-search-api`, dated or not) is refused at provisioning and by the relay's own start. A search is billed outside the token counts the meter reads (#205).
  - The `openai-responses` dialect reads the tier an answer reports, from the body and from `response.completed`, and stops forwarding after one served at any tier but `default`, as `openai-chat` does (#208).
  - The relay's source is written to its container's standard input and is in no argument, so it no longer counts toward the Windows command-line limit. `AppliedRelay.runArgs` is now the `docker create` argv. `relayCreateArgs`, `windowsCommandLineLength`, and `WINDOWS_COMMAND_LINE_LIMIT` are exported, and each driver that ships a meter tests its own table against the limit (#207).
  - New conformance entry `I5.model-relay-source-is-in-no-argument`; the openai-chat and openai-responses fail-closed entries gain the cases above.
- ef191b1: The Codex driver's tests gain a control for instruction files loaded during tool use (R82). The driver's relay forwards to a recording endpoint that scripts a command in a nested directory, a patch of a file there, and an image view there, and calls no model. With the driver's instruction settings removed, the pinned CLI (0.166.0) sends the root `AGENTS.md` from the start and no instruction file planted in the nested directory, before or after the tools run. So no assertion is registered: one would pass with the settings deleted. The test fails if a later CLI starts loading one. The driver's behaviour is unchanged.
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
