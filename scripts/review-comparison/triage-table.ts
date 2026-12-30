/**
 * Reads the table a unit's triage opens with: one row per finding, who raised
 * it, and the verdict (`.claude/skills/triage-review/SKILL.md`, step 6). The
 * records spell the header nine ways, so a table is found by two of its
 * columns, "Raised by" and "Verdict", whatever the others are called.
 *
 * It never guesses. A row whose reviewers or verdict it cannot class is
 * listed with its line, and is in no figure (R99, I5).
 */

export type VerdictClass = 'holds' | 'holds-in-part' | 'does-not-hold';

export interface TriageRow {
  /** 1-based line of the row in the file. */
  readonly line: number;
  /** The row's first cell, as written. */
  readonly finding: string;
  readonly codex: boolean;
  readonly gemini: boolean;
  readonly verdict: VerdictClass;
}

export interface UnclassedRow {
  readonly line: number;
  readonly finding: string;
  readonly reason: string;
}

export interface TriageTable {
  readonly headerLine: number;
  readonly rows: readonly TriageRow[];
  readonly unclassed: readonly UnclassedRow[];
}

/**
 * Splits a Markdown table row into its cells. A pipe escaped with a
 * backslash, or inside a backtick span, is text and not a boundary.
 */
export function splitRow(line: string): readonly string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return null;
  const cells: string[] = [];
  let current = '';
  let inCode = false;
  for (let i = 1; i < trimmed.length; i += 1) {
    const ch = trimmed.charAt(i);
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (ch === '`') {
      inCode = !inCode;
      current += ch;
    } else if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  // A row ends with a pipe, so whatever follows the last one is not a cell.
  if (current.trim() !== '') cells.push(current.trim());
  return cells;
}

const SEPARATOR = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;

function plain(cell: string): string {
  return cell.replace(/[*_]/g, '').trim().toLowerCase();
}

/** One of the three verdicts, or null for anything else: never a guess. */
export function classifyVerdict(cell: string): VerdictClass | null {
  const text = plain(cell);
  if (/^holds? in part\b/.test(text)) return 'holds-in-part';
  if (/^does not hold\b/.test(text)) return 'does-not-hold';
  if (/^holds\b/.test(text)) return 'holds';
  return null;
}

/** Which of the two reviewers a cell names, or null where it names neither. */
export function raisedBy(cell: string): { readonly codex: boolean; readonly gemini: boolean } | null {
  const text = plain(cell);
  const both = /\bboth\b/.test(text);
  const codex = both || /\bcodex\b/.test(text);
  const gemini = both || /\bgemini\b/.test(text);
  return codex || gemini ? { codex, gemini } : null;
}

export function parseTriageTable(text: string): TriageTable | null {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const header = splitRow(lines[i] ?? '');
    if (header === null) continue;
    const names = header.map(plain);
    const raisedAt = names.indexOf('raised by');
    const verdictAt = names.indexOf('verdict');
    if (raisedAt < 0 || verdictAt < 0) continue;
    if (!SEPARATOR.test((lines[i + 1] ?? '').trim())) continue;

    const rows: TriageRow[] = [];
    const unclassed: UnclassedRow[] = [];
    for (let j = i + 2; j < lines.length; j += 1) {
      const cells = splitRow(lines[j] ?? '');
      if (cells === null) break;
      const line = j + 1;
      const finding = cells[0] ?? '';
      if (cells.length !== header.length) {
        unclassed.push({ line, finding, reason: `${String(cells.length)} cells where the header has ${String(header.length)}` });
        continue;
      }
      const raisedCell = cells[raisedAt] ?? '';
      const verdictCell = cells[verdictAt] ?? '';
      const who = raisedBy(raisedCell);
      if (who === null) {
        unclassed.push({ line, finding, reason: `raised by no reviewer the parser knows: ${JSON.stringify(raisedCell)}` });
        continue;
      }
      const verdict = classifyVerdict(verdictCell);
      if (verdict === null) {
        unclassed.push({ line, finding, reason: `verdict not classed: ${JSON.stringify(verdictCell)}` });
        continue;
      }
      rows.push({ line, finding, codex: who.codex, gemini: who.gemini, verdict });
    }
    return { headerLine: i + 1, rows, unclassed };
  }
  return null;
}
