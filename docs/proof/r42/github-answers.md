# R42 proof: what GitHub answers a token with Contents and Pull requests

Two questions the token text rested on were measured against GitHub on
2026-12-09 (UTC), with `github-probe.mjs.txt` in this directory. The run is
evidence beside the unit's assertions, never in place of them.

| | |
|---|---|
| Repository | a private scratch repository, default branch `main`, on a plan that enforces rulesets |
| Token | fine-grained, restricted to that repository: Contents read and write, Pull requests read and write, Metadata read. No Workflows |
| Ruleset on `main` | restricts creation, update, and deletion of the default branch |
| Ruleset on `blocked/**` | restricts creation |
| Calls | the ones `integrate` makes: `POST /git/blobs`, `/git/trees`, `/git/commits`, `/git/refs` |

Each attempt builds one commit over `main`'s head and creates a branch at it.

| Attempt | Where it stopped | GitHub's answer |
|---|---|---|
| An ordinary file, branch `factory/probe-…` (no rule matches the name) | nowhere | `201` at every call |
| An ordinary file, branch `blocked/probe-…` (the creation rule matches) | `POST /git/refs` | `422 Reference update failed` |
| Add `.github/workflows/olympus-probe.yml` | `POST /git/trees` | `403 Resource not accessible by personal access token` |
| Edit `.github/workflows/existing.yml` | `POST /git/trees` | `403 Resource not accessible by personal access token` |
| Remove `.github/workflows/existing.yml` | nowhere | `201` at every call |
| Add `.github/olympus-probe.txt` | nowhere | `201` at every call |

What follows from it:

- A workflow file added or edited needs the Workflows permission through the
  Git Data API, as it does on a push. GitHub refuses when the tree is
  created, before any branch exists. Removing one does not need it, and
  neither does another file under `.github/`.
- The rule on the base branch does not govern creating the run branch. Only
  a rule whose pattern matches the new branch's name does.

Not measured:

- a classic branch protection rule in place of a ruleset, a ruleset bypass
  list, and a repository owned by an organization;
- opening the pull request, and merging it under a rule on the base branch:
  the probe stops once the branch exists;
- a write to the default branch. The probe never makes one. That the token
  can is GitHub's own model, in which a fine-grained token's permissions are
  granted for a repository and none is granted for a branch;
- that a token which also holds Workflows is accepted. The refusal without
  it was measured; `POST /git/refs` names `contents=write,workflows=write`
  in its `x-accepted-github-permissions` header, and GitHub's permissions
  page lists the calls under Workflows;
- editing or removing a file under `.github/` outside `workflows/`. Adding
  one was measured.

To run it again, set `PROBE_TOKEN` and `PROBE_REPO` (`owner/name`) and pipe
the script to node as a module:
`node --input-type=module < docs/proof/r42/github-probe.mjs.txt`, or in
PowerShell `Get-Content docs/proof/r42/github-probe.mjs.txt | node --input-type=module`.
The edit and remove attempts need a file at `.github/workflows/existing.yml`
on the default branch. It deletes every branch it creates and never writes
to the default branch. The script is kept as text because it is a record of
what was run, not code the workspace builds or lints.
