---
"@olympus-ai/api": patch
"@olympus-ai/conformance": patch
---

Admission reads a run's artifacts only from inside the workspace (R97, #369). Each file a request names is resolved through the file system and refused when it is a link, or lies under one, that leads out of the workspace, when it is not a regular file, and when it is over 1 MiB; a path relative to a drive's own directory (`C:name`) is refused as absolute. The security pre-check reads its manifest through the same function, which no longer waits on a named pipe. A link that stays inside the workspace is still read.
