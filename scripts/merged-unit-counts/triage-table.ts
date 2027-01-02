/**
 * Reads the finding table a triage record under `docs/reviews/` opens with.
 * The records spell the first columns many ways, so the table is found by two
 * columns every finding table has: `Verdict` and `Outcome`. A row it cannot
 * read is listed with its line and is in no count.
 */

export type OutcomeClass = 'rejected' | 'rejected-in-part' | 'other';

export interface TriageRow {
  /** 1-based line of the row in the file. */
  readonly line: number;
  /** The row's first cell, as written. */
  readonly finding: string;
  readonly verdict: string;
  readonly outcomeText: string;
  readonly outcome: OutcomeClass;
}

export interface UnreadRow {
  /** 0 when the file has no table to read at all. */
  readonly line: number;
  readonly reason: string;
}

export interface TriageTable {
  readonly file: string;
  /** From the file's name, `<date>-<id>-<slug>-triage.md`; null when the name holds none. */
  readonly unit: string | null;
  readonly rows: readonly TriageRow[];
  readonly unread: readonly UnreadRow[];
}

const NAME = /^\d{4}-\d{2}-\d{2}-([A-Z][0-9]+[a-z]?)-/;

/** Splits a Markdown table row; a pipe in a backtick span or escaped is text. */
export function cells(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return null;
  const out: string[] = [];
  let current = '';
  let inCode = false;
  for (let i = 1; i < trimmed.length; i += 1) {
    const ch = trimmed.charAt(i);
    if (ch === '\\' && trimmed.charAt(i + 1) === '|') {
      current += '|';
      i += 1;
    } else if (ch === '`') {
      inCode = !inCode;
      current += ch;
    } else if (ch === '|' && !inCode) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '') out.push(current.trim());
  return out;
}

export function outcomeClass(text: string): OutcomeClass {
  const plain = text.replace(/[*_`]/g, '').trim();
  if (/^reject(ed)?\b/i.test(plain)) return 'rejected';
  if (/\breject(ed)?\b/i.test(plain)) return 'rejected-in-part';
  return 'other';
}

export function readTriage(file: string, text: string): TriageTable {
  const unit = NAME.exec(file)?.[1] ?? null;
  const lines = text.split(/\r?\n/);
  const rows: TriageRow[] = [];
  const unread: UnreadRow[] = [];
  let header = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const row = cells(lines[i] ?? '');
    if (row === null) continue;
    const verdict = row.findIndex((c) => /^verdict$/i.test(c));
    const outcome = row.findIndex((c) => /^outcome$/i.test(c));
    if (verdict >= 0 && outcome >= 0) {
      header = i;
      break;
    }
  }
  if (header < 0) return { file, unit, rows, unread: [{ line: 0, reason: 'no table with a Verdict and an Outcome column' }] };
  const head = cells(lines[header] ?? '') ?? [];
  const verdictAt = head.findIndex((c) => /^verdict$/i.test(c));
  const outcomeAt = head.findIndex((c) => /^outcome$/i.test(c));
  // The line after the header is the rule; the table ends at the first line that is not a row.
  for (let i = header + 2; i < lines.length; i += 1) {
    const row = cells(lines[i] ?? '');
    if (row === null) break;
    if (row.length !== head.length) {
      unread.push({ line: i + 1, reason: `the row has ${String(row.length)} cells, the header ${String(head.length)}` });
      continue;
    }
    const outcomeText = row[outcomeAt] ?? '';
    rows.push({ line: i + 1, finding: row[0] ?? '', verdict: row[verdictAt] ?? '', outcomeText, outcome: outcomeClass(outcomeText) });
  }
  return { file, unit, rows, unread };
}
