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

/**
 * Splits a Markdown table row. A pipe escaped with a backslash, or inside a
 * code span, is text. A code span opens on a run of backticks and closes on a
 * run of the same length, as CommonMark reads it (codex-8).
 */
export function cells(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|')) return null;
  const out: string[] = [];
  let current = '';
  let fence = 0;
  for (let i = 1; i < trimmed.length; i += 1) {
    const ch = trimmed.charAt(i);
    if (ch === '\\' && trimmed.charAt(i + 1) === '|') {
      current += '|';
      i += 1;
    } else if (ch === '`') {
      let run = 1;
      while (trimmed.charAt(i + run) === '`') run += 1;
      if (fence === 0) fence = run;
      else if (fence === run) fence = 0;
      current += '`'.repeat(run);
      i += run - 1;
    } else if (ch === '|' && fence === 0) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '') out.push(current.trim());
  return out;
}

const isRule = (row: readonly string[]): boolean => row.length > 0 && row.every((c) => /^:?-{3,}:?$/.test(c));

const REJECT_WORD = /\b(?:reject(?:ed)?|declined?|dismissed|won't fix|will not fix)\b/i;
const NOT_REJECTED = /\bnot\s+(?:reject(?:ed)?|declined?|dismissed)\b/i;
const NEGATIVE_VERDICT = /^(?:does not hold|doesn't hold|not a defect|no defect|not a finding)\b/i;
const NO_ACTION = /^(?:none|no change|no action|noted|n\/a|\u2014|\u2013|-)(?=$|[\s,.;:(])/i;

/**
 * Classes a row's outcome, reading its verdict too. A finding that does not
 * hold, with no action taken, was rejected even where its outcome says only
 * "none" (codex-9, gemini-3). "Not rejected" is not a rejection.
 */
export function outcomeClass(text: string, verdict = ''): OutcomeClass {
  const plain = text.replace(/[*_`]/g, '').trim();
  const judged = verdict.replace(/[*_`]/g, '').trim();
  if (NEGATIVE_VERDICT.test(judged) && NO_ACTION.test(plain)) return plain.includes(';') ? 'rejected-in-part' : 'rejected';
  const without = plain.replace(new RegExp(NOT_REJECTED.source, 'gi'), '');
  const at = without.search(REJECT_WORD);
  if (at < 0) return 'other';
  return at === 0 ? 'rejected' : 'rejected-in-part';
}

/**
 * Reads every table with a `Verdict` and an `Outcome` column, not only the
 * first, so a summary table above the findings cannot hide them (codex-4,
 * gemini-4). A header with no rule row under it is listed and not read.
 */
export function readTriage(file: string, text: string): TriageTable {
  const unit = NAME.exec(file)?.[1] ?? null;
  const lines = text.split(/\r?\n/);
  const rows: TriageRow[] = [];
  const unread: UnreadRow[] = [];
  let tables = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const head = cells(lines[i] ?? '');
    if (head === null) continue;
    const verdictAt = head.findIndex((c) => /^verdict$/i.test(c));
    const outcomeAt = head.findIndex((c) => /^outcome$/i.test(c));
    if (verdictAt < 0 || outcomeAt < 0) continue;
    tables += 1;
    const rule = cells(lines[i + 1] ?? '');
    if (rule === null || !isRule(rule)) {
      unread.push({ line: i + 1, reason: 'a Verdict and Outcome header with no rule row under it' });
      continue;
    }
    let j = i + 2;
    for (; j < lines.length; j += 1) {
      const row = cells(lines[j] ?? '');
      if (row === null) break;
      if (row.length !== head.length) {
        unread.push({ line: j + 1, reason: `the row has ${String(row.length)} cells, the header ${String(head.length)}` });
        continue;
      }
      const verdict = row[verdictAt] ?? '';
      const outcomeText = row[outcomeAt] ?? '';
      rows.push({ line: j + 1, finding: row[0] ?? '', verdict, outcomeText, outcome: outcomeClass(outcomeText, verdict) });
    }
    i = j - 1;
  }
  if (tables === 0) unread.push({ line: 0, reason: 'no table with a Verdict and an Outcome column' });
  return { file, unit, rows, unread };
}
