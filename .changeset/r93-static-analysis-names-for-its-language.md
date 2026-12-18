---
"@olympus-ai/adapters": patch
"@olympus-ai/api": patch
"@olympus-ai/conformance": patch
---

Static analysis reads each source file under a name its language rule parses (R93, #374). For the language rules' scan, a `.mts` or `.cts` file, an extension in upper or mixed case, and a script named by its first line are given, in the runtime's copy, their name with the extension Semgrep parses appended, and what the rules find is reported at the file's own path. A source file no language rule read is refused, whatever a text rule read, and a tree that already holds a name the runtime would give is refused. So is a source file whose first line names an interpreter of another language than its extension, or of two languages; `env`'s `--split-string=` and `-S` joined to other short options are now read. The scanner declaration's `coverage.every` is replaced by `coverage.parsedAs`, and `init` no longer writes a `regex` rule for `.mts` and `.cts`.
