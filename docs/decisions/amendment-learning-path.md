# Amendment: the path to a line that learns

### D-A-BL-34: R11 starts beside the publish, and the model-drafted half is R127

Recorded on 2026-12-21, at the maintainer's request.

- **Problem.** The maintainer asked how Olympus improves with no `learn`
  yet, and asked that learning come next. R11 was ready (its six
  dependencies done, its spec merged as A-R11-01, #449) but M3, and
  outside "The order to daily use". A-R11-01's merge answered that the
  model-drafted half of the loop is a unit of its own, placed by an
  amendment; none had placed it, and #232 sat under R11 though R11's spec
  says it does not close it.
- **Decided.**
  1. R11 is named as started beside the publish's last units. No
     dependency, milestone or group changes: it touches the `learning`
     package and one scheduled job, and no file R118 or R46b changes.
  2. The model-drafted half is R127, M3, depending on R11 and R70. It
     carries what R11's spec gave "the unit above": rates by role version
     (D-A-RC-04), the shrink refusal (D-A-LC-05), proposals from a
     nightly reviewer's review (D-A-NR-05), seat choice by track record
     (R31's out-of-scope list), R28's double count, and #232.
  3. #232 moves from R11 to R127. R31's out-of-scope line and its spec
     name R127 instead of R11.
- **Rejected.**
  - *Moving R70 before the publish.* Recommended in conversation, then
    withdrawn on reading R70's entry: it is the benchmark, maintainer
    tooling on no operator's path, and its arm runs under a paid cap the
    maintainer sets. Before the publish it would hold `5.0.0` back for
    nothing a user runs. The list after the publish orders and does not
    hold back, so R70 can start whenever its cap is set.
  - *Folding R127 into R70.* R70 measures; R127 proposes and accepts.
    One unit would join a benchmark change and a seat that drafts text,
    which two reviews judge better apart.
  - *A run entering `learn`.* Answered no by A-R11-01's merge; not
    reopened.
- **Not verified.** R127's entry is a claim about code R11 and R70 have
  not built. Its spec is written at start, against the code as it then
  stands, and corrects the entry where they differ. That each task
  attempt records its role hash was read from D-A-RC-04, not from the
  code.
- **Reverse.** Delete R127's row, its section and the backlog section
  above it, the R11 paragraphs naming D-A-BL-34, and this file; restore
  "R11" in R31's out-of-scope line and its spec and "the unit above" in
  R11's spec; remove the index row; run `node scripts/unit-status.ts write`.
