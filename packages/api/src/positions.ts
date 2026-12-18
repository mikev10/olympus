/**
 * Where a secret scanner's finding starts, in the bytes it scanned (R119,
 * A-R119-01). The scanner reads a file so many bytes at a time, matches each
 * read on its own, and counts a column inside the read. A line can run
 * through many reads, so a line and a column fit one place in each of them.
 * The runtime lists those places and keeps each that holds what the scanner
 * says it matched.
 */
import type { ReportedMatch } from '@olympus-ai/adapters';

/** A file's bytes, and the offset each of its lines starts at: line `n` at `lines[n - 1]`. */
export interface Scanned {
  readonly bytes: Buffer;
  readonly lines: readonly number[];
}

export function scannedBytes(bytes: Buffer): Scanned {
  const lines = [0];
  for (let at = bytes.indexOf(0x0a); at !== -1; at = bytes.indexOf(0x0a, at + 1)) lines.push(at + 1);
  return { bytes, lines };
}

const REPLACEMENT = '\ufffd';
const REPLACEMENT_BYTES = Buffer.from(REPLACEMENT);

/**
 * The offset just past `text` in `bytes` where it stands at `at` and ends by
 * `end`, or undefined where it does not. A report writes each byte that is
 * not UTF-8 as U+FFFD, so one in `text` stands for one such byte, or for the
 * character itself.
 */
function past(bytes: Buffer, at: number, end: number, text: string): number | undefined {
  let from = at;
  for (const [index, part] of text.split(REPLACEMENT).entries()) {
    if (index > 0) {
      if (bytes.subarray(from, from + REPLACEMENT_BYTES.length).equals(REPLACEMENT_BYTES)) from += REPLACEMENT_BYTES.length;
      else if ((bytes[from] ?? 0) >= 0x80) from += 1;
      else return undefined;
    }
    const expected = Buffer.from(part);
    if (from + expected.length > end || !bytes.subarray(from, from + expected.length).equals(expected)) return undefined;
    from += expected.length;
  }
  return from <= end ? from : undefined;
}

/**
 * Every offset in the file at which the secret of `match` starts, for a
 * match reported at line `line` of it by a scanner that reads `read` bytes at
 * a time. More than one where the line holds the same text at the same column
 * of more than one read: each is a copy of the secret in the file, and the
 * report does not say which it means (D-R119-02). Empty where no read holds
 * it: the report is not of these bytes.
 *
 * The secret is found in the match from its end. A read that starts inside a
 * match cuts what comes before the secret, such as a key's name, so the
 * secret's own start is the same in every reading and the match's is not
 * (D-R119-03).
 */
export function secretStarts({ bytes, lines }: Scanned, read: number, line: number, match: ReportedMatch): number[] {
  const start = lines[line - 1];
  const within = match.text.lastIndexOf(match.secret);
  if (start === undefined || within === -1) return [];
  const before = match.text.slice(0, within);
  // The newline that ends the line, or the end of the file.
  const last = (lines[line] ?? bytes.length + 1) - 1;
  const found: number[] = [];
  for (let from = Math.floor(start / read) * read; from === 0 || from < last; from += read) {
    // The read holds the line's first byte past its own: the report counts from the line. Otherwise it counts from the read.
    let at = from < start ? start + match.fromLine : from + match.fromRead;
    if (at < from || at >= Math.max(last, from + 1)) continue;
    const end = Math.min(from + read, bytes.length);
    // The report leaves out the newlines a match begins with.
    while (at < end && bytes[at] === 0x0a) at += 1;
    if (past(bytes, at, end, match.text) === undefined) continue;
    const secret = past(bytes, at, end, before);
    if (secret !== undefined) found.push(secret);
  }
  return found;
}
