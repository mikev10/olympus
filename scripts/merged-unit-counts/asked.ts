/**
 * What was asked and what was not (R124, the third count): the decision
 * entries the units recorded, and the lines of the record that say an entry
 * was reversed. Which of those the maintainer reversed at the merge gate is a
 * reading of the line, so each candidate is classed by hand in the judgments
 * file, and one with no class is listed and in no count.
 */
import { createHash } from 'node:crypto';

export interface ReversalCandidate {
  /** `<file>#<first 12 hex of the line's sha256>`, so a line that moves keeps its key. */
  readonly key: string;
  readonly file: string;
  /** 1-based line in the file when it was read. */
  readonly line: number;
  readonly text: string;
}

const ENTRY_ID = /\bD-[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*-\d{2}\b/;
const REVERSAL = /\b(revers(es|ed)|supersed(es|ed)|overrul(es|ed)|overturn(s|ed)|withdr(aws|awn|ew)|replaced by)\b/i;
// Every entry carries a line saying how it would be reversed; that is not a reversal.
const REVERSE_LINE = /^\s*[-*]?\s*\**(reverse|to reverse|how to reverse)\b[^:]*:/i;

export function reversalCandidates(file: string, text: string): ReversalCandidate[] {
  const out: ReversalCandidate[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, i) => {
    if (!ENTRY_ID.test(raw) || !REVERSAL.test(raw) || REVERSE_LINE.test(raw)) return;
    const text = raw.trim();
    const digest = createHash('sha256').update(text).digest('hex').slice(0, 12);
    out.push({ key: `${file}#${digest}`, file, line: i + 1, text });
  });
  return out;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The entries a unit's record holds: its `## D-<id>-NN` and `### D-<id>-NN` headings. */
export function decisionEntries(unit: string, text: string): number {
  return (text.match(new RegExp(`^#{2,3} D-${escapeRegExp(unit)}-\\d+\\b`, 'gm')) ?? []).length;
}
