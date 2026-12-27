/**
 * The unit status document (D-TOOLING-21): it is derived from the
 * decomposition and its own list of done units, and the committed file is
 * held to that derivation byte for byte.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
  INDEX_OTHERS_BEGIN,
  INDEX_OTHERS_END,
  INDEX_UNITS_BEGIN,
  INDEX_UNITS_END,
  dependencyIds,
  fillerRow,
  indexAnchor,
  indexLine,
  indexProblems,
  parseDone,
  parseIndex,
  parseUnits,
  plainTitle,
  problemsOf,
  render,
  renderIndex,
  summary,
  waiting,
  type Unit,
} from '../unit-status.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const DECOMPOSITION = [
  '| ID | Unit | Phase | Owner | Depends on | Size |',
  '|---|---|---|---|---|---|',
  '| F1 | Spine | 0 | maintainer | — | done |',
  '| P1 | Vault | 2 | contributor | F1 | 2–3 |',
  '| I1a | The real line | 3 | maintainer | F1–F1, P1 | 3 |',
  '| I1b | The proof | 3 | maintainer | I1a | 2 |',
  '',
  'Prose between the tables.',
  '',
  '| ID | Unit | Milestone | Depends on | Spec |',
  '|---|---|---|---|---|',
  '| R1 | Readiness ([#1](https://example.test/1)) (opens with a contract amendment) | M2 | P1, I1 | — |',
  '| R2 | Outcomes | M3 | R1 | — |',
  '',
  '| Some | Other | Table |',
  '|---|---|---|',
  '| R9 | not a unit row | x |',
].join('\n');

describe('unit-status', () => {
  test('every row of both unit tables is read, and no other table is', () => {
    const { units, problems } = parseUnits(DECOMPOSITION);
    expect(problems).toEqual([]);
    expect(units.map((unit) => `${unit.id} ${unit.milestone}`)).toEqual(['F1 M1', 'P1 M1', 'I1a M1', 'I1b M1', 'R1 M2', 'R2 M3']);
    expect(units.find((unit) => unit.id === 'R1')?.title).toBe('Readiness');
  });

  test('a title loses its issue list and its amendment note, and nothing else in parentheses', () => {
    expect(plainTitle('Sandbox (local Docker)')).toBe('Sandbox (local Docker)');
    expect(plainTitle('A ([#1](u), [#2](u) to [#3](u)) (opens with a contract amendment)')).toBe('A');
  });

  test('a range of dependencies is every unit in it', () => {
    expect(dependencyIds('P1–P3, R8a, I1')).toEqual(['P1', 'P2', 'P3', 'R8a', 'I1']);
    expect(dependencyIds('—')).toEqual([]);
  });

  test('a unit waits on each dependency that is not done, and a split unit\'s parent means both halves', () => {
    const { units } = parseUnits(DECOMPOSITION);
    const { on, problems } = waiting(units, new Set(['F1', 'P1', 'I1a']));
    expect(problems).toEqual([]);
    expect(on.get('I1b')).toEqual([]);
    expect(on.get('R1')).toEqual(['I1b']);
    expect(on.get('R2')).toEqual(['R1']);
  });

  test('a dependency or a done unit that no table names is a problem', () => {
    const { units } = parseUnits(`${DECOMPOSITION}\n\n| ID | Unit | Milestone | Depends on | Spec |\n|---|---|---|---|---|\n| R3 | Browser | M3 | R77 | — |`);
    expect(waiting(units, new Set(['Z9'])).problems).toEqual(['R3 depends on R77, which no table names', 'Z9 is marked done and no table names it']);
  });

  test('two rows for one unit, and a row with no id, are problems', () => {
    const twice = parseUnits(`${DECOMPOSITION}\n\n| ID | Unit | Milestone | Depends on | Spec |\n|---|---|---|---|---|\n| R1 | Again | M2 | — | — |\n| soon | Later | M2 | — | — |`);
    expect(twice.problems).toHaveLength(2);
    expect(twice.problems[0]).toBe('R1 has two rows');
  });

  test('what is written reads back as the same done units, and passes its own check', () => {
    const { units } = parseUnits(DECOMPOSITION);
    const done = new Set(['F1', 'P1']);
    const written = render(units, done);
    expect(parseDone(written)).toEqual(done);
    expect(problemsOf(DECOMPOSITION, written, null)).toEqual([]);
    expect(written).toContain('| P1 | Vault | M1 | F1 | done |');
    expect(written).toContain('| R1 | Readiness | M2 | P1, I1 | **open** |');
  });

  test('marking one unit done changes its row and no other line', () => {
    const { units } = parseUnits(DECOMPOSITION);
    const before = render(units, new Set(['F1'])).split('\n');
    const after = render(units, new Set(['F1', 'P1'])).split('\n');
    expect(after).toHaveLength(before.length);
    expect(after.filter((line, i) => line !== before[i])).toEqual(['| P1 | Vault | M1 | F1 | done |']);
  });

  test('each unit row has an unchanged row under it that no reader takes for a unit (R121)', () => {
    const { units } = parseUnits(DECOMPOSITION);
    const lines = render(units, new Set(['F1'])).split('\n');
    const p1 = lines.indexOf('| P1 | Vault | M1 | F1 | **open** |');
    expect(lines[p1 + 1]).toBe(fillerRow('P1'));
    expect(lines[p1 - 1]).toBe(fillerRow('F1'));
    expect(new Set(lines.filter((line) => line.startsWith('| <!--'))).size).toBe(units.length);
    expect(parseDone(lines.join('\n'))).toEqual(new Set(['F1']));
  });

  test('the summary counts by milestone and separates the ready units from the waiting', () => {
    const { units } = parseUnits(DECOMPOSITION);
    expect(summary(units, new Set(['F1', 'P1']))).toEqual([
      '2 of 6 units done, 4 remaining.',
      '  M1: 2 of 4 done, 2 remaining',
      '  M2: 0 of 1 done, 1 remaining',
      '  M3: 0 of 1 done, 1 remaining',
      'Ready to start:',
      '  I1a  M1  The real line',
      'Waiting:',
      '  I1b  M1  The proof (on I1a)',
      '  R1  M2  Readiness (on I1a, I1b)',
      '  R2  M3  Outcomes (on R1)',
    ]);
  });

  test('a hand edit, a new unit, and a tagged unit not marked done each fail the check', () => {
    const { units } = parseUnits(DECOMPOSITION);
    const written = render(units, new Set(['F1']));
    expect(problemsOf(DECOMPOSITION, written.replace('| P1 | Vault |', '| P1 | The Vault |'), null)).toHaveLength(1);
    const grown = `${DECOMPOSITION}\n\n| ID | Unit | Milestone | Depends on | Spec |\n|---|---|---|---|---|\n| R3 | Browser | M3 | R1 | — |`;
    expect(problemsOf(grown, written, null)).toHaveLength(1);
    expect(problemsOf(DECOMPOSITION, written, ['F1', 'P1', 'TOOLING'])).toEqual([
      'P1 has the tag reviewed/P1 and is not marked done: run `node scripts/unit-status.ts write --done P1`',
    ]);
  });

  test('the committed STATUS.md is what the committed DECOMPOSITION.md derives', () => {
    const decomposition = readFileSync(join(ROOT, 'docs', 'plan', 'DECOMPOSITION.md'), 'utf8');
    const status = readFileSync(join(ROOT, 'docs', 'plan', 'STATUS.md'), 'utf8');
    expect(problemsOf(decomposition, status, null)).toEqual([]);
    expect(parseDone(status).size).toBeGreaterThan(0);
  });
});

const INDEX = [
  '# Decisions',
  '',
  'Prose.',
  '',
  INDEX_UNITS_BEGIN,
  indexAnchor('F1'),
  indexLine('P1.md', 'P1: Vault'),
  indexAnchor('P1'),
  indexLine('I1.md', 'Amendment: I1 split'),
  indexAnchor('I1a'),
  indexAnchor('I1b'),
  indexAnchor('R1'),
  indexAnchor('R2'),
  INDEX_UNITS_END,
  '',
  'Other records:',
  '',
  INDEX_OTHERS_BEGIN,
  indexLine('tooling.md', 'Tooling'),
  INDEX_OTHERS_END,
  '',
].join('\n');
const FILES = ['README.md', 'P1.md', 'I1.md', 'tooling.md'];

describe('the decisions index (R121)', () => {
  const { units } = parseUnits(DECOMPOSITION);

  test('each unit has its comment, a record\'s line goes above its unit\'s, and a split unit\'s parent above its first half', () => {
    expect(indexProblems(DECOMPOSITION, INDEX, FILES)).toEqual([]);
    const index = parseIndex(INDEX, units);
    expect([...index.units.keys()]).toEqual(['P1', 'I1']);
    expect([...index.others.keys()]).toEqual(['tooling.md']);
  });

  test('write puts a line added anywhere in its block in its place, and an added unit gets its comment', () => {
    const misplaced = INDEX.replace(`${indexLine('P1.md', 'P1: Vault')}\n`, '').replace(indexAnchor('R2'), `${indexAnchor('R2')}\n${indexLine('P1.md', 'P1: Vault')}`);
    expect(indexProblems(DECOMPOSITION, misplaced, FILES)).toEqual([expect.stringContaining('is not what')]);
    expect(renderIndex(parseIndex(misplaced, units), units)).toBe(INDEX);
    const grown = `${DECOMPOSITION}\n\n| ID | Unit | Milestone | Depends on | Spec |\n|---|---|---|---|---|\n| R3 | Browser | M3 | R1 | — |`;
    const { units: more } = parseUnits(grown);
    expect(renderIndex(parseIndex(INDEX, more), more)).toBe(INDEX.replace(`${indexAnchor('R2')}\n`, `${indexAnchor('R2')}\n${indexAnchor('R3')}\n`));
  });

  test('a file with no line, a line with no file, a record in the wrong block, and a line it cannot read are each refused', () => {
    expect(indexProblems(DECOMPOSITION, INDEX, [...FILES, 'R2.md'])).toEqual([expect.stringContaining('docs/decisions/R2.md has no line')]);
    expect(indexProblems(DECOMPOSITION, INDEX, ['README.md', 'P1.md', 'I1.md'])).toEqual([expect.stringContaining('has a line for tooling.md')]);
    expect(indexProblems(DECOMPOSITION, INDEX.replace(INDEX_OTHERS_END, `${indexLine('R2.md', 'R2')}\n${INDEX_OTHERS_END}`), [...FILES, 'R2.md'])).toContainEqual(
      expect.stringContaining('R2.md is in the other block, and belongs in the units\' block'),
    );
    expect(indexProblems(DECOMPOSITION, INDEX.replace(indexAnchor('R1'), `${indexLine('amendment-x.md', 'x')}\n${indexAnchor('R1')}`), [...FILES, 'amendment-x.md'])).toContainEqual(
      expect.stringContaining('amendment-x.md is in the units\' block, and belongs in the other block'),
    );
    expect(indexProblems(DECOMPOSITION, INDEX.replace(indexAnchor('R1'), `| [R1.md](R1.md) | R1 |\n${indexAnchor('R1')}`), FILES)).toEqual([expect.stringContaining('a line the index does not read')]);
    expect(indexProblems(DECOMPOSITION, INDEX.replace(`${INDEX_UNITS_END}\n`, ''), FILES)).toEqual([expect.stringContaining('the four marker lines')]);
  });

  test('a marker line twice, or a record\'s line outside both blocks, is refused (codex-4)', () => {
    const twice = INDEX.replace('Other records:', `Other records:\n\n${INDEX_UNITS_END}`);
    expect(indexProblems(DECOMPOSITION, twice, FILES)).toContainEqual(expect.stringContaining('appears more than once'));
    for (const at of ['Prose.', 'Other records:']) {
      const outside = INDEX.replace(at, `${at}\n${indexLine('P1.md', 'P1: stale')}`);
      expect(indexProblems(DECOMPOSITION, outside, FILES)).toContainEqual(expect.stringContaining('outside both blocks: - [P1.md](P1.md): P1: stale'));
    }
  });

  test('the committed index lists every file in docs/decisions/ and is what write makes of it', () => {
    const decomposition = readFileSync(join(ROOT, 'docs', 'plan', 'DECOMPOSITION.md'), 'utf8');
    const readme = readFileSync(join(ROOT, 'docs', 'decisions', 'README.md'), 'utf8');
    expect(indexProblems(decomposition, readme, readdirSync(join(ROOT, 'docs', 'decisions')))).toEqual([]);
  });
});

/**
 * The property R121 exists for: two branches cut from one commit, each doing
 * what a unit's pull request does in the three files every unit edits, merge
 * in either order, when each starts and when each is marked done. The files
 * are this repository's own, so the property is held on the layout in use,
 * and each mechanism is removed in turn to show the property is its work.
 */
describe('two units in flight do not conflict (R121)', () => {
  const read = (...path: string[]): string => readFileSync(join(ROOT, ...path), 'utf8').replace(/\r\n/gu, '\n');
  const STATUS_PATH = 'docs/plan/STATUS.md';
  const INDEX_PATH = 'docs/decisions/README.md';
  const REGISTRY_PATH = 'packages/conformance/src/registry/i5.ts';
  // The spread, as a line of code with any spacing; a comment holding the text is not one (codex-5).
  const GATHER = /^[ \t]*\.\.\.UNIT_ENTRIES\.I5[ \t]*,?[ \t]*\n/mu;

  interface Removed {
    readonly fillers?: true;
    readonly anchors?: true;
    readonly gather?: true;
  }

  /** The two units an amendment placed last, with the next free ids, added to the real decomposition. */
  function placed(): { decomposition: string; units: readonly Unit[]; ids: readonly [string, string] } {
    const decomposition = read('docs', 'plan', 'DECOMPOSITION.md');
    const highest = Math.max(...parseUnits(decomposition).units.map((unit) => Number(/^R(\d+)/u.exec(unit.id)?.[1] ?? 0)));
    const ids = [`R${String(highest + 1)}`, `R${String(highest + 2)}`] as const;
    const grown = `${decomposition}\n\n| ID | Unit | Milestone | Depends on | Spec |\n|---|---|---|---|---|\n| ${ids[0]} | First | M2 | — | — |\n| ${ids[1]} | Second | M2 | — | — |\n`;
    return { decomposition: grown, units: parseUnits(grown).units, ids };
  }

  /** The decomposition's first two units, taken as open with no record yet: the pair with no unit row above the first (codex-2). */
  function first(): { decomposition: string; units: readonly Unit[]; ids: readonly [string, string] } {
    const decomposition = read('docs', 'plan', 'DECOMPOSITION.md');
    const { units } = parseUnits(decomposition);
    const [one, two] = units;
    if (one === undefined || two === undefined) throw new Error('the decomposition names fewer than two units');
    return { decomposition, units, ids: [one.id, two.id] };
  }

  /** The output apart from the diagnostics, so an OID is read from what git printed for it (gemini-3). */
  function git(cwd: string, ...args: string[]): { status: number; stdout: string; stderr: string } {
    const ran = spawnSync('git', ['-c', 'user.name=r121', '-c', 'user.email=r121@example.test', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
    return { status: ran.status ?? -1, stdout: ran.stdout, stderr: ran.stderr };
  }

  interface Outcome {
    readonly started: number[];
    readonly done: number[];
    /** The status file and the index of each merge of the two done branches, in either order. */
    readonly merged: ReadonlyArray<{ readonly status: string; readonly index: string }>;
  }

  const PAIRS = [['the two placed last', placed], ['the first two in the decomposition', first]] as const;

  function scenario(removed: Removed, pair = placed()): Outcome {
    const { units, ids } = pair;
    const status = (text: string): string => (removed.fillers ? text.split('\n').filter((line) => !line.startsWith('| <!--')).join('\n') : text);
    const index = (text: string): string => (removed.anchors ? text.split('\n').filter((line) => !/^<!-- [A-Z]\d+[ab]? -->$/u.test(line)).join('\n') : text);
    const registry = (text: string): string => (removed.gather ? text.replace(GATHER, '') : text);
    const dir = mkdtempSync(join(tmpdir(), 'r121-'));
    try {
      const write = (path: string, text: string): void => {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      };
      const at = (path: string): string => readFileSync(join(dir, path), 'utf8');
      const commit = (message: string): void => {
        expect(git(dir, 'add', '-A').status).toBe(0);
        expect(git(dir, 'commit', '--no-verify', '-qm', message).status).toBe(0);
      };
      expect(git(dir, 'init', '-q', '-b', 'base').status).toBe(0);
      // The base has neither unit done, and neither unit's record.
      const doneAtBase = parseDone(read(...STATUS_PATH.split('/')));
      const indexAtBase = parseIndex(read(...INDEX_PATH.split('/')), units);
      const records = new Map(indexAtBase.units);
      for (const id of ids) {
        doneAtBase.delete(id);
        records.delete(id);
      }
      write(STATUS_PATH, status(render(units, doneAtBase)));
      write(INDEX_PATH, index(renderIndex({ ...indexAtBase, units: records }, units)));
      write(REGISTRY_PATH, registry(read(...REGISTRY_PATH.split('/'))));
      commit('base');
      for (const id of ids) {
        expect(git(dir, 'checkout', '-q', '-b', id, 'base').status).toBe(0);
        // What the unit's claim commit does: its record, its index line, and one registry entry.
        write(`docs/decisions/${id}.md`, `# Decisions: ${id}\n`);
        const lines = at(INDEX_PATH).split('\n');
        const anchor = lines.indexOf(indexAnchor(id));
        const lastUnitLine = lines.reduce((last, line, i) => (/^- \[[A-Z]\d+[ab]?\.md\]/u.test(line) ? i : last), -1);
        lines.splice(anchor === -1 ? lastUnitLine + 1 : anchor, 0, indexLine(`${id}.md`, `D-${id}-01: what ${id} builds`));
        write(INDEX_PATH, lines.join('\n'));
        const i5 = at(REGISTRY_PATH);
        if (GATHER.test(i5)) {
          write(`packages/conformance/src/registry/units/${id}.ts`, `export const ENTRIES = { I5: [] };\n`);
        } else {
          const imports = i5.split('\n');
          imports.splice(imports.reduce((last, line, i) => (line.startsWith('import ') ? i : last), -1) + 1, 0, `import { ${id}_I5 } from './${id.toLowerCase()}.js';`);
          imports.splice(imports.indexOf('  assertions: [') + 1, 0, `    ...${id}_I5,`);
          write(REGISTRY_PATH, imports.join('\n'));
          write(`packages/conformance/src/registry/${id.toLowerCase()}.ts`, `export const ${id}_I5 = [];\n`);
        }
        commit(`${id}: claim`);
        expect(git(dir, 'branch', `${id}-started`).status).toBe(0);
        // What \`write --done <id>\` does when the unit ships.
        write(STATUS_PATH, status(render(units, new Set([...parseDone(at(STATUS_PATH)), id]))));
        write(INDEX_PATH, index(renderIndex(parseIndex(at(INDEX_PATH), units), units)));
        commit(`${id}: done`);
      }
      const [first, second] = ids;
      const merge = (a: string, b: string): number => git(dir, 'merge-tree', '--write-tree', a, b).status;
      const started = [merge(`${first}-started`, `${second}-started`), merge(`${second}-started`, `${first}-started`)];
      const done = [merge(first, second), merge(second, first)];
      const merged = [[first, second], [second, first]].flatMap(([a = '', b = '']) => {
        const tree = git(dir, 'merge-tree', '--write-tree', a, b);
        if (tree.status !== 0) return [];
        const oid = tree.stdout.split('\n')[0] ?? '';
        const show = (path: string): string => {
          const shown = git(dir, 'show', `${oid}:${path}`);
          expect(shown.status, shown.stderr).toBe(0);
          return shown.stdout;
        };
        return [{ status: show(STATUS_PATH), index: show(INDEX_PATH) }];
      });
      return { started, done, merged };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test.each(PAIRS)('two units with neighbouring ids merge in either order, when each starts and when each is marked done: %s', (_, pairOf) => {
    const pair = pairOf();
    const { started, done, merged } = scenario({}, pair);
    expect({ started, done }).toEqual({ started: [0, 0], done: [0, 0] });
    const { decomposition, units, ids } = pair;
    expect(merged).toHaveLength(2);
    for (const { status, index } of merged) {
      // Each merge is what `write` would make, so `check` passes on it with no further edit (gemini-3).
      expect(problemsOf(decomposition, status, null)).toEqual([]);
      expect(parseIndex(index, units).problems).toEqual([]);
      expect(renderIndex(parseIndex(index, units), units)).toBe(index);
      for (const id of ids) {
        expect(parseDone(status).has(id), id).toBe(true);
        expect(index).toContain(`${indexLine(`${id}.md`, `D-${id}-01: what ${id} builds`)}\n${indexAnchor(id)}`);
      }
    }
  }, 60_000);

  test.each(PAIRS)('without the row under each unit row, marking the two done conflicts: %s', (_, pairOf) => {
    expect(scenario({ fillers: true }, pairOf()).done).toEqual([1, 1]);
  }, 60_000);

  test.each(PAIRS)('without a comment for each unit in the index, the two index lines conflict: %s', (_, pairOf) => {
    expect(scenario({ anchors: true }, pairOf()).started).toEqual([1, 1]);
  }, 60_000);

  test.each(PAIRS)('without the gather, the two registry entries conflict: %s', (_, pairOf) => {
    expect(scenario({ gather: true }, pairOf()).started).toEqual([1, 1]);
  }, 60_000);
});
