---
"@olympus-ai/api": patch
---

R67: admission refuses a base that holds a directory or link named as a
dependency tree (`node_modules`, `.venv`, `site-packages`, `__pycache__`), at
any depth and in any case, as `dependency-tree` at `baseCommit`, naming each
path (#203). Before, a run's install deleted such a directory and went on, so
what the commit held there was never tested, scanned, or reviewed.
