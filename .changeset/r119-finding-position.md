---
"@olympus-ai/adapters": minor
"@olympus-ai/api": patch
"@olympus-ai/conformance": patch
"@olympus-ai/integrity": minor
"@olympus-ai/vault": patch
---

R119 (A-R119-01): a finding says where on its line it starts.
`Finding.location` gains `column`, counted in bytes from 1 at the start of
the line in the file, and null for a finding in a path. gitleaks counts a
column inside one of its 10,000-byte reads, so the runtime finds each match in
the bytes that were read and works the column out. Two findings of one secret
are one where they start at the same place and two where they do not, so a
secret twice on one long line is two findings whichever reading found each
(#451). A report that does not settle which bytes a finding is at refuses the
scan naming the file and the line. The Vault refuses to write a finding with no column at a line of a file,
and reads a base record written before this with every finding it lists. New
registry entries: `I5.secret-scan-tells-two-occurrences-on-one-line-apart`,
`I5.secret-scan-report-it-cannot-place-is-refused` and
`I5.base-record-without-positions-loses-no-finding`.
