---
"@olympus-ai/api": minor
"@olympus-ai/vault": minor
---

R63: a run writes nothing into the working copy it was admitted from, and the
acceptance tests it drafted ship with its change.

- An approved draft is written into the run's base under the workspace store
  and locked there. Before, it was also written into the working copy, where
  the files stayed after the run and the project's own test command picked
  them up (#201).
- The host's Vault resolves a run's locked paths in that run's base.
  `LocalVault` and `StubVault` take the artifact root as a path or as a
  function of the run id; `artifactRoots(workspaces)` is the function a host
  passes. An admitted artifact edited in the working copy after admission is
  no longer read and is no tamper; the same change in the base is one.
- `runStanding`, `runReport`, and `loadLine` take the workspace store after
  the Vault, and `approveStation`, `rejectDraft`, and `cancelRun` take it as
  `workspaces` in their request, since each re-reads admitted artifacts from
  the base.
- `integrate` pushes the drafted, locked acceptance tests as a commit of
  their own on the base commit, with the accepted diff as the commit over it,
  and the pull request's description names that commit and each file's locked
  hash (#198). A test whose bytes in the verified tree are not the locked
  ones, or that the accepted diff changes, stops the push before anything is
  written. `OpenRequest` gains `lockedTests`.
