---
"olympus-ai": minor
"@olympus-ai/api": minor
"@olympus-ai/readiness": minor
"@olympus-ai/conformance": patch
---

`olympus-ai readiness` prints a summary in place of the raw report: the ceiling, the probe that holds it, every probe the ceiling reads that is not supported with the reason recorded, what to fix to reach each level above, and what admission does with the ceiling. Terminal control sequences in a probe's detail, which holds output of the scanned repository's own tools, are removed before it is printed. `--json` prints the report as before; a script that read the default output must add it (#142).

The host sends the summary as a `summary` event before `report` on the readiness stream, derived by `summarize` in `@olympus-ai/readiness`. A host that sends none has its report printed in full, and the CLI says so.

A `create` refused for its unapproved cost names, on each task's line, the model its first call runs on (`worstCase.tasks[].startingModel` in the refusal), and says how to lower the ceiling. The line printed when past runs are too few for a typical cost now says what is missing: "no typical cost yet", how many finished tasks it takes, and how many there are (#144).

The CLI words a summary only when it is of the report that follows it: the same commit, ceiling, and holder, every gap a result the report holds as not supported, and every such result listed. Any other, or one that is not JSON, and the report is printed in full with a line on stderr. Text from the scanned repository, a task graph's ids and roles, and a security check's reason are printed without control sequences, control characters, Unicode format characters, or line separators.
