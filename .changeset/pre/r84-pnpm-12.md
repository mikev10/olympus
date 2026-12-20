---
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/vault": minor
"@olympus-ai/conformance": minor
---

R84: the pnpm install and the nightly pnpm audit run pnpm 12.3.4, pinned by
the hash of its package, and the line installs this repository.

- `PNPM_INSTALLER` reads a lockfile of one document or two. The first of two
  must be pnpm's record of itself and nothing else; a config dependency, a
  package that is not pnpm, or a third document is refused.
- pnpm 12 ignores `--config.hoist-workspace-packages` and
  `--config.fetch-retries` as arguments, so both are set in the install's
  environment, with `NODE_USE_ENV_PROXY=1` so pnpm's own fetch goes through
  the sandbox's proxy.
- Manifests are copied without `scripts`, `packageManager`, and `devEngines`.
  `pnpm-workspace.yaml` is copied as the keys the installer keeps
  (`DependencyInstaller.kept`, new), and refused where it is not one YAML
  mapping.
- Contract changes: `DependencyInstaller.format` gains `'yaml-documents'` and
  the interface gains `kept`; `DependencyAuditor.parse` is given standard
  error, where pnpm 12 prints a failed request; `InstallRecord` gains `env`.
- `@olympus-ai/api` exports `installInto`, `lockedPackages`, and
  `InstallContext`.
- After the external review: a pnpm lockfile or workspace file that uses a
  YAML anchor, alias, merge key, or explicit tag is refused, and a lockfile's
  documents are split where pnpm splits them; a config dependency in the
  project document is refused; the nightly audit gives pnpm the workspace
  file as the installer's kept keys, refuses a pnpm report that counts a
  vulnerability and lists no advisory, and reads "unreachable" only from
  pnpm's audit error with a request that was not sent.
