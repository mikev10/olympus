---
"@olympus-ai/sandbox": patch
---

The browse tests count their own browser containers, by a label only their provider sets, rather than every `browse-` container on the Docker host, so another suite or checkout running sandboxes at the same time no longer fails them. Test only.
