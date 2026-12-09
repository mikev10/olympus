---
"@olympus-ai/adapters": patch
"@olympus-ai/api": patch
"@olympus-ai/readiness": patch
---

R89: the install's plan refuses a tree it would install into when the tree
holds a regular file (anything but a directory or a link) named as a
dependency tree (`node_modules`, `.venv`, `site-packages`, `__pycache__`), at
any depth and in any case, naming each path (#365). A run is refused at
admission as `not-installable`, and a readiness scan reports `build.install`
as absent with the same reason, before any install runs. Before, the run was
admitted and its install threw placing a tree over the file.
