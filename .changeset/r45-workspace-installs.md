---
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/vault": minor
"@olympus-ai/conformance": minor
---

npm and pnpm workspaces install from their root lockfile (R45, #138). A link is admitted only to a workspace member the lockfile declares, never under a name a package installed from the registry depends on, and never where the base's lockfile holds no such link, so a change cannot add a workspace package. Every manifest an install reads is a copy with its `scripts` removed, since npm runs a linked package's `prepare` despite `--ignore-scripts`; pnpm installs with `--config.hoist-workspace-packages=false`; a test runner that resolves out of the install is refused. `LockedPackage` gains `link`, `DependencyInstaller` gains `stripped`, and `InstallRecord` gains `links`.
