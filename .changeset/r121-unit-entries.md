---
'@olympus-ai/conformance': patch
---

A unit's registry entries can live in a file of its own, `src/registry/units/<unit id>.ts`, which exports `ENTRIES`: its assertions by invariant. Every invariant's file gathers every such file, so no unit names itself in a shared file and two units open at once merge in either order. A file named for no unit, one that exports anything else, an empty list, or an entry listed under an invariant its id does not name is refused when the registry loads. The registry evaluation's isolation check now expands `import.meta.glob` and follows every file it matches, and refuses a glob whose pattern it cannot expand.
