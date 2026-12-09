---
"@olympus-ai/adapters": patch
"@olympus-ai/api": patch
"@olympus-ai/readiness": patch
---

R89: the install's plan refuses a tree it would install into when the tree
holds a regular file (anything but a directory or a link) under a name its
installer writes a dependency tree under (`node_modules` for npm and pnpm;
`.venv`, `site-packages`, `__pycache__` for Python), at any depth and in any
case, naming the first five paths and counting the rest (#365). A run is refused at
admission as `not-installable`, and a readiness scan reports `build.install`
as absent with the same reason, before any install runs. Before, the run was
admitted and its install threw placing a tree over the file.
