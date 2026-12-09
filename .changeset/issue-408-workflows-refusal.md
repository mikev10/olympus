---
"@olympus-ai/api": patch
---

`integrate` says which permission to check when GitHub refuses a workflow
file (#408). When GitHub answers 403 to the change's tree and the accepted
change adds or edits a file under `.github/workflows/`, the refusal now
names "Workflows: Read and write" and each such file, and still carries
GitHub's own answer. Before, it was GitHub's 403 alone, which names neither.
A 403 for a change that writes no workflow file, and every other failure,
read as they did.
