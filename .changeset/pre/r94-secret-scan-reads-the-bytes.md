---
"@olympus-ai/adapters": patch
"@olympus-ai/api": patch
---

R94: the secret scan reads the bytes of every path it proved (#375). The
proof gitleaks runs over before a tree is scanned now holds each file's own
bytes with the seeded secret after them, so a file gitleaks stops reading
for its bytes no longer passes. gitleaks 8.21.2 reads a file 10,000 bytes at
a time and stops at any read that starts with an archive's, a PDF's or a
font's bytes; such a file is cut, in the runtime's copy, into windows of one
read each, and a finding in one is reported at the file's own path and
line. A link's target text is scanned and its finding reported at the
link's path. A gitleaks configuration with an allowlist whose `regexTarget`
is `line` is refused where rules are admitted. `SecurityScanner.proof`
gains `read`, the bytes the scanner reads at a time.
