---
"@olympus-ai/api": patch
"@olympus-ai/conformance": patch
---

Admission bounds a request as a whole (R103, #395). A run's artifacts may name at most 256 files (`ARTIFACTS_MAX_COUNT`) and hold at most 16 MiB together (`ARTIFACTS_MAX_BYTES`); a request over either is refused before its base is taken, as `too-many` or `too-large`, naming the bound. A file named twice is found by the file itself, not its spelling: `a.md` beside `./a.md`, a link or a hard link to a named file, and a file reached through a linked directory and directly are refused as `duplicate`, and a file whose file system gives it no file id is refused as `unreadable`. The workspace reader returns the identity of the file it read. A path named `draft` is read as a file except where the task graph or the observation plan is drafted, spec parts are read only as the request's own fields, and a hole in an artifact list is refused at its index. Admission reads the files four at a time and keeps only the bytes it parses, and the overlay writes each file into the base as it reads it.
