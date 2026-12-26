---
'@olympus-ai/conformance': patch
---

An invariant's registry entries can run from more than one file. `ENTRY_PARTS` names the invariants split and into how many parts, and an entry's part is computed from its id alone, so the registry, not a report, still says which file runs it. I5's entries now run from four files, which CI gives to different shares. An entry reported from another part's file is refused as `entry-outside-shard`, and an entry two reports carry is refused as `id-ran-twice` before either file check. A part count that is not a whole number of two or more throws by name.
