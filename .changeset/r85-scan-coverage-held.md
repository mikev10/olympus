---
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/conformance": patch
---

A security scan's coverage is held to what the tree holds, rule by rule and path by path, at the base, at `verify` and in the nightly sweep (R85, #345, #350, #351, #352).

- A static-analysis scan runs the rules that parse a language and the rules that read any file as text (`regex`, `generic`, `none`) as two scans, and joins their findings. Every source file must be in the first one's account of what it scanned. A file only a text rule read is refused when a language rule could have read it, which the runtime asks of the scanner with a rule set of its own. A file no language rule can read, such as `.mts`, is held to any rule that read it. `SecurityScanner` gains `coverage`, and `semgrepParts` is exported.
- Source is named by the file and no longer by a manifest: every file with one of the nine source extensions, in any case, and every other file whose first line is `#!` naming an interpreter the runtime knows, directly or through `env` with any of its options, whatever extension the file has. `stackSource` and `ScanOptions.stack` are removed; `SOURCE_EXTENSIONS` and `namesSourceInterpreter` are exported. A Node.js repository with a helper `.py` script is refused until its rules read Python.
- `stackManifest` takes no argument: `init` writes the same rules on either stack, `no-eval` for `[javascript, typescript]`, a new `no-eval-python` for `[python]`, and the `.mts`/`.cts` rule, and `examples/run/verify.json` does the same. One rule for all three languages reads a `.py` file and matches nothing in it under the pinned Semgrep. A manifest written by an earlier `init` reads one stack's languages.
- A secret scan is proved at the path of every file. The scanner first runs over a tree of the runtime's own that holds the proof secret at each path of the copy, beside the files R80 and R83 seed. A path that does not report it is refused, naming the scanner and a file of the tree. The copy that is scanned holds no seed. A path allowlist that hides any file the tree holds is now refused.
- A file the default rules' own path allowlist hides, such as `go.sum`, a lockfile, or anything under `node_modules/`, is moved in the copy to `runtime-scan-set-aside/<number>`, scanned, and its finding reported at the file's own path. A tree whose root holds `runtime-scan-set-aside` is refused before the scan. `SCAN_SET_ASIDE_DIR` is exported.
- A gitleaks rule under the id of a default rule is refused where rules are admitted, as is `[extend] disabledRules`, each read with its keys in any case, as gitleaks reads them; a configuration with two keys that differ only in case is refused. `SECRET_SCAN_DEFAULT_RULES` holds the 195 ids of the pinned image.
- A scan is now two or three sandboxes where it was one, each bounded by the check's `timeoutMs`, and `ScanOutcome.egress` joins their logs. `unableToFind` takes the scanner and the findings.
