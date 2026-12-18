/**
 * Where a secret scanner's finding starts, in the bytes it scanned (R119,
 * A-R119-01). The scanner reads a file so many bytes at a time, matches each
 * read on its own, and counts a column inside the read. A line can run
 * through many reads, so a line and a column fit one place in each of them.
 * The runtime lists those places and keeps each that holds what the scanner
 * says it matched.
 */
import { isUtf8 } from 'node:buffer';
import type { ReportedMatch } from '@olympus-ai/adapters';

/** A file's bytes, and the offset each of its lines starts at: line `n` at `lines[n - 1]`. */
export interface Scanned {
  readonly bytes: Buffer;
  readonly lines: readonly number[];
}

/** One place a reported match can be at, as offsets in the bytes scanned. */
export interface Place {
  /** Where the match starts, past any newline it begins with. */
  readonly match: number;
  /**
   * Where the secret starts: each place in the match that holds its text. The
   * report names the secret and not which of them the rule captured, so there
   * is more than one where the match holds the text more than once.
   */
  readonly secret: readonly number[];
}

export function scannedBytes(bytes: Buffer): Scanned {
  const lines = [0];
  for (let at = bytes.indexOf(0x0a); at !== -1; at = bytes.indexOf(0x0a, at + 1)) lines.push(at + 1);
  return { bytes, lines };
}

const REPLACEMENT = '\ufffd';

/** How many bytes the character at `at` takes, read no further than `end`: 1 for a byte that begins none, as the scanner's report writes it. */
function widthAt(bytes: Buffer, at: number, end: number): { readonly width: number; readonly valid: boolean } {
  const lead = bytes[at] ?? 0;
  if (lead < 0x80) return { width: 1, valid: true };
  const width = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : 2;
  const valid = at + width <= end && isUtf8(bytes.subarray(at, at + width));
  return { width: valid ? width : 1, valid };
}

/**
 * The offset in `bytes` of each character of `text`, by its index, where
 * `text` stands at `at` and ends by `end`, the end of the scanner's read; or
 * undefined where it does not. A report writes each byte that is part of no
 * whole character of the read as U+FFFD, so one in `text` is one such byte or
 * that character itself, and never a byte of another character.
 */
function standsAt(bytes: Buffer, at: number, end: number, text: string): Map<number, number> | undefined {
  const offsets = new Map<number, number>();
  let from = at;
  let index = 0;
  for (const character of text) {
    if (from >= end) return undefined;
    const { width, valid } = widthAt(bytes, from, end);
    const here = valid ? bytes.toString('utf8', from, from + width) : REPLACEMENT;
    if (here !== character) return undefined;
    offsets.set(index, from);
    index += character.length;
    from += width;
  }
  return offsets;
}

/** Every index at which `text` holds `secret`, one overlapping another included. */
function indexesOf(text: string, secret: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(secret); at !== -1; at = text.indexOf(secret, at + 1)) found.push(at);
  return found;
}

/**
 * Every place in the file that `match` can be at, reported at line `line` of
 * it by a scanner that reads `read` bytes at a time. More than one where the
 * line holds the same text at the same column of more than one read. Text
 * alone does not show that the rule matched there, since a rule can turn on
 * what stands beside its match, so the caller holds the places to how many
 * times the scanner reported them (D-R119-08). Empty where no read holds the
 * text: the report is not of these bytes.
 */
export function placesOf({ bytes, lines }: Scanned, read: number, line: number, match: ReportedMatch): Place[] {
  const start = lines[line - 1];
  const within = indexesOf(match.text, match.secret);
  if (start === undefined || within.length === 0) return [];
  // The newline that ends the line, or the end of the file.
  const last = (lines[line] ?? bytes.length + 1) - 1;
  const found: Place[] = [];
  for (let from = Math.floor(start / read) * read; from === 0 || from < last; from += read) {
    // Where the line starts past the read's first byte the report counts from the line. Otherwise it counts from the read.
    let at = from < start ? start + match.fromLine : from + match.fromRead;
    if (at < from || at >= Math.max(last, from + 1)) continue;
    const end = Math.min(from + read, bytes.length);
    // The report leaves out the newlines a match begins with.
    while (at < end && bytes[at] === 0x0a) at += 1;
    const offsets = standsAt(bytes, at, end, match.text);
    if (offsets === undefined) continue;
    found.push({ match: at, secret: within.flatMap((index) => offsets.get(index) ?? []) });
  }
  return found;
}
