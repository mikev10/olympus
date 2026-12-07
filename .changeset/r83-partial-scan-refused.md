---
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A security scan that read part of the tree is refused, at the base, at `verify` and in the nightly sweep (R83, #321).

- A static-analysis scan is refused when any source file the tree holds is missing from Semgrep's report of what it scanned, naming a file that was not read. Until now one scanned source file was enough. Rules for `typescript` on a repository that also holds `.js` files, rules for one language where the tree declares two, and a rule whose `paths` exclude a file are refused.
- The pinned Semgrep reads `.mts`, `.cts` and an extension in another case under no language rule, so a repository that holds one needs a rule that reads it. The rules `init` writes for Node.js gain a `regex` rule for `eval` in `.mts` and `.cts` files. A manifest written by an earlier `init` does not have it.
- Source is named by manifests at any depth, in the base and in the tree being scanned: `stackSource` takes the trees and the directories the install made, and knows a manifest by its file's name. A `package.json` that does not parse now names Node.js source, and an extension is matched whatever its case.
- A secret scan's proof is seeded at the root and once for every source extension under `runtime-scan-proof/`, and each must be reported: `SecurityScanner.proof` holds `files` in place of `file`. A gitleaks path allowlist that spares the root, or that names a source extension, is refused whatever the repository's stack. A tree whose root holds `runtime-scan-proof` is refused before the scan.
- `NODE_SOURCE`, `PYTHON_SOURCE`, `SCAN_PROOF_DIR` and `SCAN_PROOF_FILES` are exported from `@olympus-ai/adapters`.
- A link with a source extension counts as source. The pinned Semgrep follows no link, so a tree that holds one is refused, naming the link.
