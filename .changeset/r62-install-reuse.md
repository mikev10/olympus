---
"@olympus-ai/api": minor
"@olympus-ai/vault": minor
"@olympus-ai/conformance": minor
---

R62: an install is reused by later runs. A run publishes each install it
makes to a store beside the run directories, under the key it was made
under: the installer's stack, image, steps and settings, the hash of
every file it reads, and the registries policy grants. A later run with the same key takes a copy instead of
installing, and keeps it only when the copy's trees hash to the digest the
install was published with; anything else installs afresh and replaces the
stored one. No sandbox mounts the store. `InstallRecord` gains `madeInRun`,
the run whose sandbox made the install, which the Vault requires.
