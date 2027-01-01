import { splitRow, classifyVerdict, parseTriageTable, type UnclassedRow, type VerdictClass } from './triage-table.ts';

/**
 * One table of findings for the sampled units (R99, "One table of findings").
 * The rows for Codex and Gemini come from each unit's triage table, read by
 * the parser. The rows for the new reviewer come from the tables of this
 * unit's own triage files, read here and never typed in.
 *
 * A new reviewer's triage file opens with a table whose columns are, in this
 * order: Finding, Restatement, One with, Verdict, Still on v2. "One with" is
 * `new`, or a comma-separated list of the ids it is one with: a finding of the
 * unit's own triage by its id as that table writes it, or an earlier run's new
 * finding as `run<k>:<id>`.
 */

export interface RunRow {
  readonly id: string;
  readonly line: number;
  readonly oneWith: readonly string[];
  readonly verdict: VerdictClass;
}

/** A finding, as one entry whoever raised it. */
export interface Finding {
  /** `known:<id>` for a finding of the unit's triage, `run<k>:<id>` for one the new reviewer raised first. */
  readonly key: string;
  readonly codex: boolean;
  readonly gemini: boolean;
  /** The runs of the new reviewer that raised it, ascending. */
  readonly runs: readonly number[];
  readonly verdict: VerdictClass;
}

export interface UnitFindings {
  readonly unit: string;
  readonly pair: string;
  readonly findings: readonly Finding[];
  /** Each run's own rows, for the share of a run's findings that do not hold. */
  readonly runRows: Readonly<Record<string, readonly RunRow[]>>;
  readonly unclassed: ReadonlyArray<UnclassedRow & { readonly file: string }>;
}

const HEADER = ['finding', 'restatement', 'one with', 'verdict', 'still on v2'];

export function parseRunTriage(text: string, file: string): { readonly rows: readonly RunRow[]; readonly unclassed: ReadonlyArray<UnclassedRow & { readonly file: string }> } {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => {
    const cells = splitRow(line);
    return cells !== null && cells.map((cell) => cell.toLowerCase()).join('|') === HEADER.join('|');
  });
  if (start < 0) throw new Error(`${file} opens with no table headed ${HEADER.join(' | ')}`);
  const rows: RunRow[] = [];
  const unclassed: Array<UnclassedRow & { readonly file: string }> = [];
  for (let j = start + 2; j < lines.length; j += 1) {
    const cells = splitRow(lines[j] ?? '');
    if (cells === null) break;
    const line = j + 1;
    const id = cells[0] ?? '';
    if (cells.length !== HEADER.length) {
      unclassed.push({ file, line, finding: id, reason: `${String(cells.length)} cells where the header has ${String(HEADER.length)}` });
      continue;
    }
    const verdict = classifyVerdict(cells[3] ?? '');
    if (verdict === null) {
      unclassed.push({ file, line, finding: id, reason: `verdict not classed: ${JSON.stringify(cells[3])}` });
      continue;
    }
    const oneWithCell = (cells[2] ?? '').trim();
    const oneWith = oneWithCell.toLowerCase() === 'new' ? [] : oneWithCell.split(',').map((part) => part.trim().replace(/^`|`$/g, '')).filter((part) => part !== '');
    if (oneWithCell.toLowerCase() !== 'new' && oneWith.length === 0) {
      unclassed.push({ file, line, finding: id, reason: 'its "One with" cell is empty' });
      continue;
    }
    rows.push({ id, line, oneWith, verdict });
  }
  return { rows, unclassed };
}

/**
 * Builds a unit's findings from its triage and its runs' triage files, run by
 * run in ascending order, so a run can be one with an earlier run's new
 * finding and never with a later one's. A reference to a finding that is not
 * there is refused: the table is never filled in by guess.
 */
export function unitFindings(
  unit: string,
  pair: string,
  unitTriage: string,
  runTriages: ReadonlyMap<number, string>,
): UnitFindings {
  const table = parseTriageTable(unitTriage);
  if (table === null) throw new Error(`the triage of ${pair} has no table the parser reads`);
  const findings = new Map<string, { codex: boolean; gemini: boolean; runs: Set<number>; verdict: VerdictClass }>();
  for (const row of table.rows) {
    const key = `known:${row.finding}`;
    if (findings.has(key)) throw new Error(`the triage of ${pair} has two rows for ${row.finding}`);
    findings.set(key, { codex: row.codex, gemini: row.gemini, runs: new Set(), verdict: row.verdict });
  }
  const unclassed: Array<UnclassedRow & { readonly file: string }> = table.unclassed.map((row) => ({ ...row, file: `${pair}-triage.md` }));
  const runRows: Record<string, readonly RunRow[]> = {};
  for (const run of [...runTriages.keys()].sort((a, b) => a - b)) {
    const file = `${pair}-run${String(run)}.md`;
    const parsed = parseRunTriage(runTriages.get(run) ?? '', file);
    unclassed.push(...parsed.unclassed);
    runRows[String(run)] = parsed.rows;
    for (const row of parsed.rows) {
      if (row.oneWith.length === 0) {
        findings.set(`run${String(run)}:${row.id}`, { codex: false, gemini: false, runs: new Set([run]), verdict: row.verdict });
        continue;
      }
      for (const ref of row.oneWith) {
        const earlier = /^run(\d+):(.+)$/.exec(ref);
        const key = earlier === null ? `known:${ref}` : ref;
        if (earlier !== null && Number(earlier[1]) >= run) throw new Error(`${file}:${String(row.line)} is one with ${ref}, which is not an earlier run's`);
        const target = findings.get(key);
        if (target === undefined) throw new Error(`${file}:${String(row.line)} is one with ${ref}, which no table holds`);
        target.runs.add(run);
      }
    }
  }
  return {
    unit,
    pair,
    findings: [...findings.entries()].map(([key, value]) => ({
      key,
      codex: value.codex,
      gemini: value.gemini,
      runs: [...value.runs].sort((a, b) => a - b),
      verdict: value.verdict,
    })),
    runRows,
    unclassed,
  };
}

export function findingsJson(units: readonly UnitFindings[]): string {
  return `${JSON.stringify({ units }, null, 2)}\n`;
}
