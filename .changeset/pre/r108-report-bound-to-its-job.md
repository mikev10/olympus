---
"@olympus-ai/conformance": minor
---

R108: a registry report is evidence the change it judges did not write, as
far as GitHub's own runners allow (#413). In CI each report is counted only
on GitHub's records of the job that handed it over and the job that ran the
step writing it: every producing job writes an annotation naming its
report's SHA-256, the registry job reads those records and each job's step
results with a new step (`src/kit/job-records.ts`, Node's own modules only),
and the evaluation refuses an artifact whose bytes the named job did not
record, a kept report whose producing job did not run its suite, and a shard
report that carries an entry from a file the workflow gave another shard.
The reporters record the CI run that wrote each report (`producedBy`), and
the summary says what each counted entry rests on. A job's own report stays
its word: the change runs on its runner with root (D-R108-05).
