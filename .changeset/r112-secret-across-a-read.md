---
"@olympus-ai/api": patch
"@olympus-ai/conformance": patch
---

R112: a secret across one of the secret scanner's reads is reported. gitleaks
matches each 10,000-byte read on its own, so the runtime lays a second
reading: for each boundary of a file's reads, or of the windows it cuts a
file gitleaks stops reading into, a piece of one read across it, proved and
scanned as any file is. A match of up to 5,000 bytes is whole in one reading
or the other, and a finding seen in both is reported once at the file's own
path and line. A piece gitleaks does not read refuses the scan naming the
file. New registry entry: `I5.secret-scan-reads-a-secret-across-a-read-boundary`.
