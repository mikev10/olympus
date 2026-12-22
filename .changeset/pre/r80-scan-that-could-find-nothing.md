---
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A security scan that could find nothing is refused, at the base, at `verify` and in the nightly sweep (R80, #294, #297).

- A static-analysis scan is refused when the tree holds source of its stack and Semgrep's report lists none of it as scanned: rules for another language, or rules that read a `package.json` and no code. `SecurityScanner` declares `scanned`, and `stackSource` names a tree's source extensions.
- Semgrep now reads every directory of the copy it scans. With the tree's `.semgrepignore` set aside and none in its place it skipped `test/`, `tests/`, `dist/`, `build/`, `vendor/` and `node_modules/`; the runtime writes an empty one of its own (`SecurityScanner.ownInTree`). A repository scanned before this may see findings from those directories at its next base scan, and a run whose base was scanned before the upgrade may see them as new at `verify`.
- A secret scan is proved able to find. `SecurityScanner` declares `proof`, a secret its default rules report, which the runtime seeds into the copy it scans; a report without it is refused, and every finding at its file is removed before a result is built. A tree that already holds `runtime-scan-proof.txt` is refused before the scan.
- A gitleaks configuration must say `[extend] useDefault = true`. One of its own `[[rules]]` alone, admitted until now, is refused at admission, at a policy file's load, and before the sweep scans.
- Semgrep runs with `--max-target-bytes 0`, so a source file over 1 MB is scanned. A scanner's in-tree files and the seeded file's name are matched whatever their case. `ScanOptions` gains `stack`, the tree whose manifests name the stack: the run's base for the line.
