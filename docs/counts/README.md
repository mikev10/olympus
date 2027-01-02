# Counts of the decisions made while units are built

Three counts the committed history can give, kept since R124
(`docs/plan/DECOMPOSITION.md`, R124). R125 reads them. R122 and R123 measure the
merge decision itself, and R99 measures what a second review family adds.

- [merged-units.md](merged-units.md) holds the counts, the samples and every
  record left out. It is generated, so do not edit it.
- [judgments.json](judgments.json) holds what a rule cannot decide: a rejected
  finding read again, a comment classed, a reversal classed, and a person's
  check of an escape.

## Running it again

```
node scripts/merged-unit-counts.ts write --ref origin/v2
```

It reads every file at `--ref` (default `HEAD`) from git's objects, the
judgments among them, so the counts say which commit they are of and a
judgment counts only once it is committed. It reads issues, runs and comments
from GitHub as they stand. A rerun on a
later `v2` adds the units merged since. No earlier row changes unless GitHub
changed under it, for example when an issue was opened or closed. A sample's
earlier picks never move. A record a rerun adds to a sample shows as "not
checked" or "not yet" until someone judges it. A judgment whose key names no
record is listed under "Judgments that name no record" and counts toward
nothing.

## Method

**Merged units.** Each `reviewed/<id>` tag whose id `docs/plan/STATUS.md`
lists, and whose commit is reachable from `--ref`. A unit's merge time is the
committer date of the squash commit the tag points at.

**What escaped.** An escape is an issue that meets three tests. It is labelled
`bug`. It was opened after the unit's squash commit. It names the unit by its
id, or cites a line that `git blame` gives to that commit. The id must stand
alone, so `R5` is not read in `R5a` or `R50`. A cited line is a
`dir/file.ext:N` or a GitHub link with `#LN`. A bare path, and a link that
names a branch, is blamed at the last first-parent commit before the issue was
opened; a link that names a commit, a short commit or a `reviewed/` tag is
blamed there. A line that cannot be blamed, because the link does not resolve
or the path or line is not there, is listed. An issue opened before the merge, as the triage's own
follow-ups are, is not an escape. An issue with no type label (`bug`,
`enhancement`, `documentation`, `question`) cannot be classed by the rule, so
it is listed apart and counted nowhere. The rule finds candidates and clears
nothing: every issue labelled `bug`, opened after the first merge, that it
ties to no unit is listed for a person to attribute. An issue that names two
units is an escape of each, and the figure gives how many issues that is.
Each escape shows what closed it, in
this order of preference: the commit or pull request GitHub's closed event
names; else what the newest of its last five comments to name one names,
when a session closed it by hand
("Delivered by R44a", `reviewed/R89`, a `#` number); else "closed, naming no
fix". The runs of `v2` on the squash commit are GitHub Actions runs of the
push to `v2`. Any failed, timed-out or start-up-failed run makes the class
`failed`. A cancelled or unfinished run is `unfinished`, never `passed`.
`passed` needs the `CI` workflow itself to succeed; runs that all finished
with no CI success among them, CI skipped or absent, are `no-ci`. A
commit with no run is `none`. A revert is a first-parent commit after the
squash commit, by position in the log and not by clock, that carries
`git revert`'s own line for it (in full or by a prefix of seven or more),
quotes its subject with or without the `(#N)`, or carries GitHub's
`Reverts owner/repo#N` for the unit's pull request. A commit whose subject
starts `Revert` and that reverts no unit read is listed for a person.

**The person's sample of escapes.** One attribution in four is picked. A
person checks each pick and records `caused` or `not-caused`.

**What triage rejected.** The finding table of every `*-triage.md` under
`docs/reviews/` is read: every table with a `Verdict` and an `Outcome`
column. A row whose outcome starts with "reject", "declined", "dismissed" or
"won't fix" is rejected whole; one that says so anywhere else is rejected in
part, and "not rejected" is not a rejection. A row whose verdict says the
finding does not hold, and whose outcome is "none", "no change" or "noted",
is rejected too. A row with the wrong number of cells, a header with no rule
row under it, a second row of the same name, and a record with no such table
are listed and not read. So is every merged unit with no triage record or no
decision record, every file that says "triage" in its name and is not read as
one, and every `reviewed/*` tag `STATUS.md` lists as no unit. One rejected
finding in eight is picked.
Each pick is read again against the unit's squash commit by a reader that
did not make the first call. The reader is told the finding's id, the reply
it is in and the commit, and is told not to read the triage, the decision
record or these counts. It answers `holds`, `holds-in-part` or
`does-not-hold`. A re-read records the commit it was read against, and one
that names any commit but the unit's squash commit is listed and counts
toward nothing. A finding "holds when read again" if the answer is `holds`
or `holds-in-part`.

**What was asked.** Every comment on an issue or a pull request that starts
`Overnight`. The unit's entry names the phrase `Overnight unit run stopped`,
but only three comments use it. The lanes write the same stops as
`Overnight:` and `Overnight (lane 1, ...)`, so the prefix is the shorter one
(D-R124-01, choice 2). Markdown before the word (`**Overnight:**`,
`> Overnight`, a heading) and its case do not hide a comment. Each comment is classed by hand. A `question` stops on
a choice and carries a recommendation. A `status` asks for no choice. Each
question then gets the answer the record shows: `as-recommended`,
`otherwise`, or `no-answer-recorded`. Decision entries are the `## D-<id>-NN`
and `### D-<id>-NN` headings in a merged unit's own record. The ones that
count are those of units merged after 2026-10-26, when units began to record
their choices and go on without asking (D-TOOLING-09). A reversal candidate is
a paragraph in `docs/decisions/` or a triage record: a run of lines between
blank lines, headings and list items, with each heading and each table row a
paragraph of its own. It is a candidate when it names an entry id, a unit's
(`D-R20-14`) or an amendment's (`A-HS-03`), beside a
word that says an entry was reversed ("reverses", "supersedes", "overruled",
"withdrawn", "replaced by", "overrides" and the like), or when it sits under
an entry's heading and says so in one of the stronger words ("reversed",
"superseded", "changed at the merge gate"). The `Reverse:` line every entry
carries is skipped. Each candidate is classed by hand by who reversed the
entry and when: the maintainer at the merge gate, the maintainer elsewhere, a
session, or not a reversal. A paragraph that records a reversal another one
records names it with `sameAs` and counts once. A reversal at the gate in a
record that names no unit, such as an amendment's, is listed apart.

**Samples.** A record is picked when the first 32 bits of
`sha256("merged-unit-counts/1:<kind>:<squash commit>:<key>")` fall under the
rate (`scripts/merged-unit-counts/sample.ts`). The squash commit is the
unit's merge, which does not exist while its triage is written or its issues
are closed, so nobody writing those can tell which records will be picked. A
rejected finding in a record that names no merged unit is listed and never
drawn. Adding a record never moves an earlier pick. Changing the salt or a
rate draws every sample again. A pick not yet read again counts in no rate,
and the figure gives the bounds over all picks.

**Intervals.** A rate is given as k of n with its 95% Wilson interval.

## Limits

- **Which unit caused a defect is a judgment.** The rule's attributions are
  only as good as the person's sample says. An issue that names a unit for
  another reason is counted when it is labelled `bug`; one that describes the
  defect without naming the unit or citing its lines is missed. Older issues
  were filed before every issue carried a type label, so they are listed as
  not classed.
- **A cited line is blamed at a later commit than the one the defect was
  written in.** `git blame` gives the last commit that touched the line, so a
  line a later unit rewrote is given to that unit.
- **"What closed it" is what GitHub and the closing comment name.** That is
  not proof that the named change fixed the defect. It says where to look.
- **Runs of `v2`.** A merge that the next merge superseded is often
  `unfinished`, because CI cancels the older run. So a defect that CI would
  have caught there may not show as `failed`.
- **A finding that holds is not always a triage that was wrong.** The reader
  judges whether the claim is true of the merged code. Triage also rejects a
  true claim when it is a documented limit, a deliberate choice, or out of
  the unit's scope, and several re-reads say so in their reason. So the
  figure is an upper bound on rejections that were mistakes. Reading each
  reason beside the triage's is what would separate them.
- **Re-reads are one family's.** The readers are fresh Claude sessions, the
  family the triage was written in. They run on the maintainer's
  subscription, so no re-read was billed. What a second family would add is
  R99's question. A reader told not to open a file could still open it;
  nothing enforces that. One reader reads a finding once, so the spread
  between two readers is not measured.
- **The record cannot show what was said in a session.** The maintainer
  usually answers a stop in a live session, and all comments are posted from
  the maintainer's account. So an answer counts only where a later entry, a
  pull request, an amendment or a commit records it. A decision the
  maintainer reversed by a word at the merge gate that no record holds is
  invisible here, and "the maintainer reversed none" can mean "the record
  holds none".
- **Every judgment is written by a session, and nothing here can prove who
  made it.** The re-reads, the comment classes and the reversal classes in
  `judgments.json` were made by fresh sessions reading the record, and each
  carries its evidence so a person can check it. But they are committed from
  the maintainer's account like everything else, so the file cannot show that
  the session that built a unit did not write or change them. The rule at
  stake: a unit must not be judged by a record its own author can write,
  because an author grading itself can pass anything. What is allowed is a
  record held where that session cannot reach it. Where that can be is what
  R122 checks before it builds (D-R124-03). Until then these figures are
  evidence to read, not a gate.
- **Issues are read as they stand, and only their title and body.** An
  issue edited after it was filed is read as edited, and a unit named only in
  a comment is not read. Both show only where the person's sample checks the
  issue.
- **The type label is trusted.** A defect filed as `enhancement` is not an
  escape, and one with no type label is listed apart.
- **A reversal on a `Reverse:` line is skipped.** Every entry carries such a
  line saying how it would be reversed, so a real reversal written on one
  would be missed.
- **The triage tables are read by their columns.** A table written
  differently, with no `Verdict` or `Outcome` column, is listed as not read.
