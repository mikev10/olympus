# Security checks

Every run is scanned by two security checks the manifest must pin, each with
the scanner image the runtime declares for it:

- `secret-scan` runs gitleaks
  (`zricethezav/gitleaks@sha256:0e99e8821643ea5b235718642b93bb32486af9c8162c8b8731f7cbdc951a7f46`).
  `config` may be `null`, for gitleaks' default rules, or a gitleaks TOML
  config as a string. It also reads the names of the files a task changed,
  which gitleaks does not on its own: a name its rules match fails the
  task's gate, and every record holds the name with the secret's
  fingerprint in its place.
- `static-analysis` runs Semgrep
  (`semgrep/semgrep@sha256:30e6afa99ebd8e7b4115d4904898108eb4bf77025819e9263f09cf14e6f6e549`)
  on a repository whose stack has a static-analysis scanner: today one with
  a `package.json`, a `pyproject.toml`, or a requirements file. `config` is required, a string holding Semgrep rules
  YAML. On a repository without one, delete this check from the example's
  `verify.json`; pinning it there is refused.

A `config` string must hold at least one rule, or the run is refused at
admission: a gitleaks config needs `[extend] useDefault = true`, with any
`[[rules]]` of its own beside it, and Semgrep rules need a non-empty `rules`
list. A scan that runs no rule finds nothing whatever the tree holds. A
gitleaks rule under the id of a default rule replaces that rule, so it is
refused too, as is `[extend] disabledRules`; give a rule of your own an id
of its own.

Beside whatever rules a gitleaks config holds, the runtime runs one of its
own: `generic-api-key-any-name`. It is a copy of gitleaks'
`generic-api-key`, with the same regex, entropy, keywords and stopwords
(all but two, so it skips slightly less), and without the allowlist that
reads the rule's whole match. That
allowlist reads the name written before a value, so under gitleaks alone
`public_key = "…"` or `author_token = "…"` hid a value that
`service_token = "…"` showed. Now a value is reported whatever its key is
named. Where both rules report it, it is one finding, under
`generic-api-key`. A gitleaks rule under the id `generic-api-key-any-name`
is refused, like one under a default rule's id.

The copy also reports some lines that hold no secret: one that names an
environment variable, such as `KEY_VARIABLE = 'ANTHROPIC_API_KEY'`, or a
test's placeholder, such as `credential: 'not-a-real-one'`. Such a line
fails a run only when the change adds it. To dismiss it, use an allowlist
that reads the value alone: `regexes`, with no `regexTarget`.

A scan that could find nothing is refused too, when it runs. Before it
scans a tree the runtime runs gitleaks over a second tree of its own, which
holds a secret the default rules report at the path of every file in the
first. A config that does not report it at one of them is refused, naming
the file: one that allowlists every match, and one whose path allowlist
hides a file the tree holds, whether by directory, by extension or by name.
An allowlist of a path the tree holds nothing at is not refused, and
neither is an allowlist of a value. An allowlist with
`regexTarget = "line"` or `regexTarget = "match"` is refused at admission:
the first reads the whole line and the second the rule's whole match, which
for a rule like `generic-api-key` holds the key's name, so text written
beside a secret could hide it. An allowlist with no target, or with
`regexTarget = "secret"`, reads the secret alone and is admitted; any other
target is refused. A finding the base already had does not
fail a run, so a fixture's fake secret needs no path allowlist.

gitleaks' default rules skip some paths of their own accord: `go.sum`,
lockfiles, `.svg` and `.pdf` files, anything under `node_modules/`, and any
path that ends in `bin`, among others. The runtime finds which of the
tree's files they skip, scans each under another name, and reports what it
finds at the file's own path. The secret the second tree holds sits after
a copy of each file's own bytes, so it also shows gitleaks reads each file
to its end; only the secret found there counts, so a file that already
holds the seeded secret does not stand in for it. gitleaks reads a file 10,000 bytes at a time and stops at a read
that starts with an archive's, a PDF's or a font's bytes, wherever in the
file that read is; the runtime lays pieces gitleaks reads beside such a
file, scans the file and its pieces, and reports each finding once at the
file's own path and line; a piece gitleaks
still does not read, such as one whose bytes hold a tar header where
gitleaks looks for one, is refused naming the file. gitleaks matches each
read on its own, so a secret across the end of one read is whole in
neither. For each such boundary, of a file's own reads or of the pieces
laid beside it, the runtime lays one more piece of one read across it, the
4,999 bytes before the boundary and the 5,000 after, proves and scans it as
any other, and reports what it finds once at the file's own path and line.
A match of up to 5,000 bytes, its rule's context included, is whole in one
read or the other.
Each finding holds the column it starts at, in bytes from the start of its
line in the file, so one secret twice on one line is two findings whichever
read held each. A scan whose report does not settle which bytes a finding
is at is refused naming the file and the line. It also scans the
target text of every link, which git stores as the link's content and
gitleaks does not read, and reports what it finds at the link's path. A
tree whose root holds `runtime-scan-proof`,
`runtime-scan-proof.txt` or `runtime-scan-set-aside` is refused before the
scan.

So is a static-analysis scan that read part of the tree. Semgrep reads
every directory of the copy, `test/`, `dist/` and `build/` included, and
files of any size, and its report says which files it scanned. The runtime
runs the rules that parse a language and the rules that read any file as
text (`regex`, `generic`) as two scans. Every source file must have been
read by a language rule, so a `regex` rule that reads every file does not
cover for a TypeScript rule that skips one. The pinned Semgrep parses no
`.mts` or `.cts` file, no extension in upper or mixed case, and no script
named by its first line unless it is executable, and one naming `deno`,
`bun` or `tsx` never. So for the language rules' scan the runtime gives
each such file, in its copy, its name with the extension appended that
Semgrep parses (`mod.mts` as `mod.mts.ts`, `bin/cli` with a `node` line as
`bin/cli.js`), and reports what they find at the file's own path. The text
rules read every file under its own name. A language rule's `paths` are
matched against the name given, so one scoped to `*.mts` reads none, and a
file no other language rule reads is refused. So is a source file whose
first line names an interpreter of another language than its extension
(`tool.js` starting `#!/usr/bin/env python3`), or interpreters of two
languages (`env -S -u node python3`): run directly, it runs as its first
line says, and which language that is is not worked out. A tree that already holds the
name a file would be given, in any case, is refused. A refusal names a file
that was not read.

Source is every `.ts`, `.js`, `.py` and `.go` file and their variants, wherever it
is, whatever the extension's case, and whatever manifest the repository
has. Any other file is source when its first line is `#!` naming `node`,
`python`, `deno`, `bun`, `ts-node`, `tsx` or `pypy`, directly or through
`env` (its `-S` in any spelling), whether it has no extension or one such
as `.dat`. So a
Node.js repository with a helper `.py` script needs rules that read Python,
and the rules `init` writes read all four languages. A link named as
source counts as source, and Semgrep follows no link, so a tree that holds
one is refused.

What these checks do not show:

- Whether a rule is any good. A rule that reads a file and matches nothing
  passes, and so does an allowlist of a value that is a real secret, or
  of every value but the one the runtime seeds.
- A file in a language the runtime does not know, such as `.rb` or `.sh`,
  is not source, and neither is a file run by naming it to an interpreter
  that has neither a source extension nor a `#!` line.
- A match longer than 5,000 bytes across one of gitleaks' 10,000-byte
  reads, or across two of the pieces the runtime lays beside a file gitleaks
  stops reading. It is whole in no read, so it is not reported under its
  own rule.

A finding the change adds fails the run; one the base already had does not.
