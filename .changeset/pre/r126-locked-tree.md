---
"olympus-ai": patch
"@olympus-ai/conformance": patch
---

The published package carries every third-party package it runs, at the version and with the bytes the lockfile holds, and names no dependency, so an install holds the tree CI ran by any package manager and from any source. The release refuses a tarball whose carried packages are not the lockfile's, and the conformance registry installs the packed tarball by name from a registry stand-in and checks the same (`I5.release-carries-the-locked-tree`).
