---
"@olympus-ai/api": minor
"@olympus-ai/conformance": minor
"@olympus-ai/driver-claude-code": minor
"@olympus-ai/driver-codex": minor
---

A Python build runs its tests in its own sandbox (R69, #241). Each driver image now copies the Python interpreter from the image every Python check runs in, pinned by digest (`PYTHON_INTERPRETER_IMAGE`). So the virtualenv the runtime installs also runs in the builder's container. `build` now hands a Python builder that install, as R57 does for Node. The driver images keep Python's bytecode and pytest's cache outside the working copy. Running the tests therefore records no dependency-tree write and carries no cache into the change. init's builder role names `.venv/bin/python -m pytest`. Two conformance entries hold these changes.
