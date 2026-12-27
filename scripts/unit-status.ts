/**
 * Which units are done and which can start (D-TOOLING-21):
 *
 *     node scripts/unit-status.ts                      # print progress and the units ready to start
 *     node scripts/unit-status.ts write [--done <id>]  # regenerate docs/plan/STATUS.md
 *     node scripts/unit-status.ts check [--tags]       # fail when STATUS.md is not what `write` produces
 *
 * `docs/plan/DECOMPOSITION.md` names every unit and what it depends on.
 * `docs/plan/STATUS.md` records which of them are done, one row per unit. A
 * unit's own pull request marks it done with `write --done <id>`, so the
 * merge is what makes the row true on `v2`, and it changes that row alone.
 * The counts, and whether an open unit is ready (every dependency done) or
 * waiting, are printed by the bare command and never committed: a line that
 * counts units would be changed by every unit, and open branches would meet
 * on it.
 *
 * `check` regenerates the file from the two documents and compares bytes, so
 * a unit added to the decomposition, or a row edited by hand, fails until the
 * file is written again. `--tags` also reads the `reviewed/<id>` tags and
 * fails when a tagged unit is not marked done. It is one direction only: a
 * unit marked done with no tag is the unit whose pull request is open, or one
 * that shipped before the tags existed (F1, F2).
 *
 * The same two commands keep `docs/decisions/README.md`, the index of every
 * record in `docs/decisions/` (R121): `write` puts each line in its place and
 * gives each unit its comment, and `check` fails when a file has no line or
 * the index is not what `write` makes of it. Both files are laid out so that
 * each unit's line has an unchanged line on either side, and two units open
 * at once merge in either order.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DECOMPOSITION = join(ROOT, 'docs', 'plan', 'DECOMPOSITION.md');
const STATUS = join(ROOT, 'docs', 'plan', 'STATUS.md');
const DECISIONS = join(ROOT, 'docs', 'decisions');
const INDEX = join(DECISIONS, 'README.md');

export interface Unit {
  readonly id: string;
  readonly title: string;
  /** `M1` for a unit of the first table, whose column is a phase; otherwise the milestone the row names. */
  readonly milestone: string;
  /** The ids the row's "Depends on" cell names, as written: a range is expanded, a split unit's parent is kept. */
  readonly dependsOn: readonly string[];
}

export interface Parsed {
  readonly units: readonly Unit[];
  readonly problems: readonly string[];
}

const UNIT_ID = /^[A-Z]\d+[ab]?$/u;

function cells(line: string): string[] {
  return line.split('|').slice(1, -1).map((cell) => cell.trim());
}

/** The title without what the decomposition adds for its own readers: the issues a unit closes, and the amendment note. */
export function plainTitle(title: string): string {
  return title
    .replace(/\s*\(opens with a contract amendment\)/u, '')
    .replace(/\s*\(\[#\d+\]\(.*\)\)$/u, '')
    .trim();
}

/** The ids one "Depends on" cell names. `P1–P14` is every P from 1 to 14. */
export function dependencyIds(cell: string): string[] {
  const expanded = cell.replace(/([A-Z])(\d+)\s*[–-]\s*\1(\d+)/gu, (_match, letter: string, from: string, to: string) => {
    const ids: string[] = [];
    for (let n = Number(from); n <= Number(to); n += 1) ids.push(`${letter}${String(n)}`);
    return ids.join(', ');
  });
  return [...expanded.matchAll(/\b[A-Z]\d+[ab]?\b/gu)].map((match) => match[0]);
}

/**
 * Every row of every unit table in the decomposition. A unit table is one
 * whose header starts `| ID | Unit |`; its other columns are found by name,
 * since the M1 table and the one after it differ.
 */
export function parseUnits(markdown: string): Parsed {
  const units: Unit[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  let header: string[] | null = null;
  for (const line of markdown.split(/\r?\n/u)) {
    if (!line.startsWith('|')) {
      header = null;
      continue;
    }
    const row = cells(line);
    if (row[0] === 'ID' && row[1] === 'Unit') {
      header = row;
      continue;
    }
    if (header === null || row.every((cell) => /^-+$/u.test(cell))) continue;
    const id = row[0] ?? '';
    if (!UNIT_ID.test(id)) {
      problems.push(`a unit table row names no unit id: ${line}`);
      continue;
    }
    if (seen.has(id)) {
      problems.push(`${id} has two rows`);
      continue;
    }
    seen.add(id);
    const stage = header.indexOf('Milestone');
    const depends = header.indexOf('Depends on');
    if (depends === -1 || (stage === -1 && !header.includes('Phase'))) {
      problems.push(`${id}: its table has no "Depends on" column, or neither "Milestone" nor "Phase"`);
      continue;
    }
    const milestone = stage === -1 ? 'M1' : row[stage] ?? '';
    if (!/^M\d+$/u.test(milestone)) problems.push(`${id}: "${milestone}" is not a milestone`);
    units.push({ id, title: plainTitle(row[1] ?? ''), milestone, dependsOn: dependencyIds(row[depends] ?? '') });
  }
  if (units.length === 0) problems.push('no unit table was found');
  return { units, problems };
}

/** The units a dependency stands for: itself, or both halves of a unit that was split (`I1` is `I1a` and `I1b`). */
function resolveDependency(id: string, ids: ReadonlySet<string>): string[] | null {
  if (ids.has(id)) return [id];
  const halves = ['a', 'b'].map((half) => `${id}${half}`).filter((half) => ids.has(half));
  return halves.length > 0 ? halves : null;
}

/** For each unit, the dependencies that are not done, and a problem for every dependency that names no unit. */
export function waiting(units: readonly Unit[], done: ReadonlySet<string>): { readonly on: ReadonlyMap<string, readonly string[]>; readonly problems: readonly string[] } {
  const ids = new Set(units.map((unit) => unit.id));
  const on = new Map<string, readonly string[]>();
  const problems: string[] = [];
  for (const unit of units) {
    const open: string[] = [];
    for (const dependency of unit.dependsOn) {
      const resolved = resolveDependency(dependency, ids);
      if (resolved === null) problems.push(`${unit.id} depends on ${dependency}, which no table names`);
      else open.push(...resolved.filter((id) => !done.has(id)));
    }
    on.set(unit.id, [...new Set(open)]);
  }
  for (const id of done) if (!ids.has(id)) problems.push(`${id} is marked done and no table names it`);
  return { on, problems };
}

/** The ids whose row in the status file ends `done`. Nothing else in the file is read back. */
export function parseDone(status: string): Set<string> {
  const done = new Set<string>();
  for (const line of status.split(/\r?\n/u)) {
    if (!line.startsWith('|')) continue;
    const row = cells(line);
    const id = row[0] ?? '';
    if (UNIT_ID.test(id) && row[row.length - 1] === 'done') done.add(id);
  }
  return done;
}

/**
 * One row per unit, in the decomposition's order, and nothing that counts
 * them. A unit's pull request changes its own row and no other line, so two
 * units open at once do not meet in this file unless their rows are
 * neighbours. The counts and the ready units are printed, never committed.
 */
export function render(units: readonly Unit[], done: ReadonlySet<string>): string {
  const lines: string[] = [
    '# Unit status',
    '',
    '<!-- Generated by `node scripts/unit-status.ts write`. Do not edit by hand: `check` compares every byte. -->',
    '',
    'Every unit in [DECOMPOSITION.md](DECOMPOSITION.md), and whether it is done. A unit is',
    '`done` when its pull request has merged into `v2`: the unit\'s own pull request',
    'changes its row, so the merge is what makes the row true. Every other unit is',
    '**open**, and can start once every unit it depends on is done. Work in flight is not',
    'recorded here: an open `unit/<id>` branch or pull request is where to see it.',
    '',
    'For the counts, and the open units that are ready to start:',
    '',
    '```',
    'node scripts/unit-status.ts',
    '```',
    '',
    '| ID | Unit | Milestone | Depends on | Status |',
    '|---|---|---|---|---|',
    ...units.flatMap((unit) => [
      `| ${unit.id} | ${unit.title} | ${unit.milestone} | ${unit.dependsOn.length === 0 ? '—' : unit.dependsOn.join(', ')} | ${done.has(unit.id) ? 'done' : '**open**'} |`,
      fillerRow(unit.id),
    ]),
    '',
  ];
  return lines.join('\n');
}

/**
 * The row under each unit's row, which never changes (R121). Git reports a
 * conflict when two branches change lines that touch, and units open at once
 * have neighbouring rows; with this row between them, each unit's row has an
 * unchanged line on either side. It names its unit in a comment, so it
 * renders as an empty row, no reader takes it for a unit (its first cell is
 * no unit id), and no two filler rows are alike: identical ones would let
 * git's diff slide an insertion onto the line beside a neighbour's row.
 */
export function fillerRow(id: string): string {
  return `| <!-- ${id} --> | | | | |`;
}

/**
 * The decisions index, `docs/decisions/README.md` (R121). It lists every
 * file in `docs/decisions/` in two blocks, each between two marker lines:
 * the units' records, in the decomposition's order, and every other record
 * (amendments, tooling), by file name. In the units' block each unit has a
 * line of its own that never changes, `<!-- <id> -->`, and its record's line
 * goes directly above it, with a split unit's parent above its first half.
 * Two units open at once each insert above their own comment, so their lines
 * never meet, and an amendment that adds a unit adds its comment below the
 * last. Everything outside the two blocks is prose and is kept as written.
 */
export const INDEX_UNITS_BEGIN = '<!-- units: one comment per unit, kept by `node scripts/unit-status.ts write`; a unit\'s line goes directly above the comment that names it -->';
export const INDEX_UNITS_END = '<!-- end of units -->';
export const INDEX_OTHERS_BEGIN = '<!-- other records, by file name -->';
export const INDEX_OTHERS_END = '<!-- end of other records -->';

const INDEX_ANCHOR = /^<!-- ([A-Z]\d+[ab]?) -->$/u;
const INDEX_LINE = /^- \[([^\]]+)\]\(([^)]+)\): (.+)$/u;
const RECORD_STEM = /^([A-Z]\d+[ab]?)\.md$/u;

export interface DecisionsIndex {
  /** The prose before the units' block, the text between the two blocks, and the prose after, each as written. */
  readonly before: readonly string[];
  readonly between: readonly string[];
  readonly after: readonly string[];
  /** A unit's record (or a split unit's parent's) by its id: the text after the link. */
  readonly units: ReadonlyMap<string, string>;
  /** Every other record by its file name. */
  readonly others: ReadonlyMap<string, string>;
  /** False when the marker lines were not found, so nothing in the file was read as a block. */
  readonly found: boolean;
  readonly problems: readonly string[];
}

/** The line the index holds for one record. */
export function indexLine(file: string, text: string): string {
  return `- [${file}](${file}): ${text}`;
}

/** The comment that holds a unit's place in the index. */
export function indexAnchor(id: string): string {
  return `<!-- ${id} -->`;
}

/** The parent a split unit's first half carries above it: `R5` for `R5a`, nothing for any other unit. */
function parentOf(id: string): string | undefined {
  return id.endsWith('a') ? id.slice(0, -1) : undefined;
}

/**
 * Reads the index. Where a line stands inside a block is not read: `write`
 * puts each in its place, and `check` refuses a file that is not what `write`
 * makes. What a block may hold is: in the units' block, a unit's comment, or
 * the line of a record named for a unit or for a split unit's parent; in the
 * other block, the line of a record that is not.
 */
export function parseIndex(readme: string, units: readonly Unit[]): DecisionsIndex {
  const lines = readme.replace(/\r\n/gu, '\n').split('\n');
  const problems: string[] = [];
  const at = (marker: string): number => lines.indexOf(marker);
  const marks = [INDEX_UNITS_BEGIN, INDEX_UNITS_END, INDEX_OTHERS_BEGIN, INDEX_OTHERS_END].map(at);
  const [unitsBegin = -1, unitsEnd = -1, othersBegin = -1, othersEnd = -1] = marks;
  if (marks.some((mark) => mark === -1) || !(unitsBegin < unitsEnd && unitsEnd < othersBegin && othersBegin < othersEnd)) {
    return {
      before: lines, between: [], after: [], units: new Map(), others: new Map(), found: false,
      problems: ['docs/decisions/README.md: the four marker lines of the units\' block and the other block are not all there, in that order'],
    };
  }
  // A second copy of a marker, or a record's line outside both blocks, would
  // stay in the file as prose, unread and unchecked, so neither is accepted (codex-4).
  for (const marker of [INDEX_UNITS_BEGIN, INDEX_UNITS_END, INDEX_OTHERS_BEGIN, INDEX_OTHERS_END]) {
    if (lines.filter((line) => line === marker).length > 1) problems.push(`docs/decisions/README.md: a marker line appears more than once: ${marker}`);
  }
  for (const line of [...lines.slice(0, unitsBegin), ...lines.slice(unitsEnd + 1, othersBegin), ...lines.slice(othersEnd + 1)]) {
    if (INDEX_LINE.test(line)) problems.push(`docs/decisions/README.md: a record's line outside both blocks: ${line}`);
  }
  const ids = new Set(units.map((unit) => unit.id));
  const parents = new Set(units.map((unit) => parentOf(unit.id)).filter((id): id is string => id !== undefined));
  const unitRecords = new Map<string, string>();
  const others = new Map<string, string>();
  const read = (block: readonly string[], inUnits: boolean): void => {
    for (const line of block) {
      if (inUnits && INDEX_ANCHOR.test(line)) continue;
      const match = INDEX_LINE.exec(line);
      const [, file = '', link = '', text = ''] = match ?? [];
      if (match === null || file !== link) {
        problems.push(`docs/decisions/README.md: a line the index does not read, in the ${inUnits ? 'units\'' : 'other'} block: ${line === '' ? '(an empty line)' : line}`);
        continue;
      }
      const stem = RECORD_STEM.exec(file)?.[1];
      const isUnit = stem !== undefined && (ids.has(stem) || parents.has(stem));
      if (inUnits !== isUnit) {
        problems.push(`docs/decisions/README.md: ${file} is in the ${inUnits ? 'units\'' : 'other'} block, and belongs in the ${isUnit ? 'units\'' : 'other'} block`);
        continue;
      }
      const into = inUnits ? unitRecords : others;
      const key = inUnits && stem !== undefined ? stem : file;
      if (into.has(key)) problems.push(`docs/decisions/README.md: ${file} has two lines`);
      into.set(key, text);
    }
  };
  read(lines.slice(unitsBegin + 1, unitsEnd), true);
  read(lines.slice(othersBegin + 1, othersEnd), false);
  return {
    before: lines.slice(0, unitsBegin),
    between: lines.slice(unitsEnd + 1, othersBegin),
    after: lines.slice(othersEnd + 1),
    units: unitRecords,
    others,
    found: true,
    problems,
  };
}

/** The index as `write` makes it: each unit's comment in the decomposition's order, each record's line in its place. */
export function renderIndex(index: DecisionsIndex, units: readonly Unit[]): string {
  const unitBlock: string[] = [];
  for (const unit of units) {
    const parent = parentOf(unit.id);
    for (const id of parent === undefined ? [unit.id] : [parent, unit.id]) {
      const text = index.units.get(id);
      if (text !== undefined) unitBlock.push(indexLine(`${id}.md`, text));
    }
    unitBlock.push(indexAnchor(unit.id));
  }
  const otherBlock = [...index.others.keys()].sort().map((file) => indexLine(file, index.others.get(file) ?? ''));
  return [
    ...index.before,
    INDEX_UNITS_BEGIN, ...unitBlock, INDEX_UNITS_END,
    ...index.between,
    INDEX_OTHERS_BEGIN, ...otherBlock, INDEX_OTHERS_END,
    ...index.after,
  ].join('\n');
}

/**
 * Why the index is not current, one line each; empty when it is. `files` is
 * every file name in `docs/decisions/`: each but the index itself needs a
 * line, and no line may name a file that is not there.
 */
export function indexProblems(decomposition: string, readme: string, files: readonly string[]): string[] {
  const { units, problems: unitProblems } = parseUnits(decomposition);
  if (unitProblems.length > 0) return [...unitProblems];
  const index = parseIndex(readme, units);
  const problems = [...index.problems, ...listedProblems(index, files)];
  if (problems.length === 0 && renderIndex(index, units) !== readme.replace(/\r\n/gu, '\n')) {
    problems.push('docs/decisions/README.md is not what `node scripts/unit-status.ts write` makes of it: run it and commit the result');
  }
  return problems;
}

function listedProblems(index: DecisionsIndex, files: readonly string[]): string[] {
  const problems: string[] = [];
  if (!index.found) return problems;
  const listed = new Set([...[...index.units.keys()].map((id) => `${id}.md`), ...index.others.keys()]);
  const present = new Set(files.filter((file) => file !== 'README.md'));
  for (const file of [...present].sort()) {
    if (!listed.has(file)) problems.push(`docs/decisions/${file} has no line in docs/decisions/README.md: add one directly above its unit's comment, or in the other block`);
  }
  for (const file of [...listed].sort()) {
    if (!present.has(file)) problems.push(`docs/decisions/README.md has a line for ${file}, which is not in docs/decisions/`);
  }
  return problems;
}

/** What the bare command prints: the counts by milestone, then each open unit, the ready ones first. */
export function summary(units: readonly Unit[], done: ReadonlySet<string>): string[] {
  const { on } = waiting(units, done);
  const open = units.filter((unit) => !done.has(unit.id));
  const blockers = (unit: Unit): readonly string[] => on.get(unit.id) ?? [];
  const lines = [`${String(units.length - open.length)} of ${String(units.length)} units done, ${String(open.length)} remaining.`];
  for (const milestone of [...new Set(units.map((unit) => unit.milestone))].sort()) {
    const total = units.filter((unit) => unit.milestone === milestone).length;
    const left = open.filter((unit) => unit.milestone === milestone).length;
    lines.push(`  ${milestone}: ${String(total - left)} of ${String(total)} done, ${String(left)} remaining`);
  }
  lines.push('Ready to start:');
  for (const unit of open) if (blockers(unit).length === 0) lines.push(`  ${unit.id}  ${unit.milestone}  ${unit.title}`);
  lines.push('Waiting:');
  for (const unit of open) if (blockers(unit).length > 0) lines.push(`  ${unit.id}  ${unit.milestone}  ${unit.title} (on ${blockers(unit).join(', ')})`);
  return lines;
}

/** Why the status file is not current, one line each; empty when it is. `tagged` is null when the tags were not read. */
export function problemsOf(decomposition: string, status: string, tagged: readonly string[] | null): string[] {
  const { units, problems } = parseUnits(decomposition);
  const done = parseDone(status);
  const all = [...problems, ...waiting(units, done).problems];
  if (all.length === 0 && render(units, done) !== status.replace(/\r\n/gu, '\n')) {
    all.push('docs/plan/STATUS.md is not what `node scripts/unit-status.ts write` produces from DECOMPOSITION.md: run it and commit the result');
  }
  const ids = new Set(units.map((unit) => unit.id));
  for (const id of tagged ?? []) {
    if (ids.has(id) && !done.has(id)) all.push(`${id} has the tag reviewed/${id} and is not marked done: run \`node scripts/unit-status.ts write --done ${id}\``);
  }
  return all;
}

function reviewedTags(): string[] {
  const listed = spawnSync('git', ['tag', '--list', 'reviewed/*'], { cwd: ROOT, encoding: 'utf8' });
  if (listed.status !== 0) throw new Error(`git tag --list failed: ${listed.stderr}`);
  return listed.stdout.split(/\r?\n/u).filter((line) => line !== '').map((line) => line.slice('reviewed/'.length));
}

function main(argv: readonly string[]): number {
  const [command, ...rest] = argv;
  const decomposition = readFileSync(DECOMPOSITION, 'utf8');
  if (command === 'check') {
    const unknown = rest.filter((arg) => arg !== '--tags');
    if (unknown.length > 0) {
      console.error(`unit-status check: unknown argument ${unknown.join(' ')}`);
      return 2;
    }
    const problems = [
      ...problemsOf(decomposition, readFileSync(STATUS, 'utf8'), rest.includes('--tags') ? reviewedTags() : null),
      ...indexProblems(decomposition, readFileSync(INDEX, 'utf8'), readdirSync(DECISIONS)),
    ];
    for (const problem of problems) console.error(problem);
    if (problems.length === 0) console.log('docs/plan/STATUS.md and docs/decisions/README.md are current.');
    return problems.length === 0 ? 0 : 1;
  }
  const { units, problems } = parseUnits(decomposition);
  const done = parseDone(readFileSync(STATUS, 'utf8'));
  if (command === 'write') {
    for (let i = 0; i < rest.length; i += 2) {
      const id = rest[i + 1];
      if (rest[i] !== '--done' || id === undefined) {
        console.error('usage: node scripts/unit-status.ts write [--done <id>]...');
        return 2;
      }
      done.add(id);
    }
    const index = parseIndex(readFileSync(INDEX, 'utf8'), units);
    const all = [...problems, ...waiting(units, done).problems, ...index.problems, ...listedProblems(index, readdirSync(DECISIONS))];
    if (all.length > 0) {
      for (const problem of all) console.error(problem);
      return 1;
    }
    writeFileSync(STATUS, render(units, done));
    writeFileSync(INDEX, renderIndex(index, units));
    console.log(`wrote docs/plan/STATUS.md: ${String(done.size)} of ${String(units.length)} units done, and docs/decisions/README.md`);
    return 0;
  }
  if (command !== undefined) {
    console.error('usage: node scripts/unit-status.ts [write [--done <id>]... | check [--tags]]');
    return 2;
  }
  for (const line of summary(units, done)) console.log(line);
  return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
