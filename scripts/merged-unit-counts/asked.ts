/**
 * What was asked and what was not (R124, the third count): the decision
 * entries the units recorded, and the paragraphs of the record that say an
 * entry was reversed. Which of those the maintainer reversed at the merge gate is a
 * reading of the line, so each candidate is classed by hand in the judgments
 * file, and one with no class is listed and in no count.
 */
import { createHash } from 'node:crypto';

export interface ReversalCandidate {
  /** `<file>#<first 12 hex of the paragraph's sha256>`, so a paragraph that moves keeps its key; a repeat in the same file adds `~<n>`. */
  readonly key: string;
  readonly file: string;
  /** 1-based first line of the paragraph when it was read. */
  readonly line: number;
  readonly text: string;
}

/** A unit's entry (`D-R20-14`, `D-A-CI-11`) or an amendment's (`A-HS-03`), with two digits or more (gemini-5). */
const ENTRY_ID = /\b(?:D|A)-[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*-\d{2,}\b/;
/** Words that say a reversal happened, enough on their own under an entry's heading. */
const STRONG = /\b(?:revers(?:es|ed|ing)|supersed(?:es|ed|ing)|overrul(?:es|ed|ing)|overturn(?:s|ed|ing)|withdr(?:aws|awn|ew)|changed at the (?:merge )?gate)\b/i;
/** Words that say so only when an entry id stands beside them. */
const WEAK = /\b(?:overrid(?:es|den|ing)|overrode|replaced by|replaces)\b/i;
// Every entry carries a line saying how it would be reversed; that is not a reversal.
const REVERSE_LINE = /^\s*[-*]?\s*\**(reverse|to reverse|how to reverse)\b[^:]*:/i;
const HEADING = /^#{1,6}\s/;
const ITEM = /^\s*(?:[-*+]|\d+\.)\s/;

/**
 * A paragraph that says an entry was reversed: it names an entry and a word
 * that says so, or sits under an entry's heading and says so in a strong
 * word. A paragraph is a run of lines between blank lines, headings and list
 * items; a heading and a table row are each a paragraph of their own
 * (codex-7, gemini-5).
 */
export function reversalCandidates(file: string, text: string): ReversalCandidate[] {
  const out: ReversalCandidate[] = [];
  const seen = new Map<string, number>();
  let entry = false;
  let para: Array<{ line: number; text: string }> = [];
  const flush = (): void => {
    const kept = para.filter((l) => !REVERSE_LINE.test(l.text));
    const first = kept[0];
    para = [];
    if (first === undefined) return;
    const joined = kept.map((l) => l.text.trim()).join(' ');
    const named = ENTRY_ID.test(joined);
    if (!((named && (STRONG.test(joined) || WEAK.test(joined))) || (entry && STRONG.test(joined)))) return;
    const digest = createHash('sha256').update(joined).digest('hex').slice(0, 12);
    const n = (seen.get(digest) ?? 0) + 1;
    seen.set(digest, n);
    out.push({ key: `${file}#${digest}${n > 1 ? `~${String(n)}` : ''}`, file, line: first.line, text: joined });
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    if (HEADING.test(raw)) {
      flush();
      entry = false;
      para = [{ line: i + 1, text: raw }];
      flush();
      entry = ENTRY_ID.test(raw);
      return;
    }
    if (raw.trim() === '' || ITEM.test(raw) || raw.trim().startsWith('|')) flush();
    if (raw.trim() !== '') para.push({ line: i + 1, text: raw });
    if (raw.trim().startsWith('|')) flush();
  });
  flush();
  return out;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The entries a unit's record holds: its `## D-<id>-NN` and `### D-<id>-NN` headings. */
export function decisionEntries(unit: string, text: string): number {
  return (text.match(new RegExp(`^#{2,3} D-${escapeRegExp(unit)}-\\d+\\b`, 'gm')) ?? []).length;
}
