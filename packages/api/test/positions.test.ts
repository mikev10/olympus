/**
 * Where a secret scanner's finding is in the file (R119): the place is found
 * in the bytes the scanner read, from a line, a column counted inside one
 * read, and the text it matched.
 */
import type { ReportedMatch } from '@olympus-ai/adapters';
import { describe, expect, test } from 'vitest';
import { placesOf, scannedBytes, type Scanned } from '../src/positions.js';

const SECRET = 'SECRET-VALUE';
/** A match whose text starts `fromRead` into a read, or `fromLine` past its line's start. */
const match = (fromRead: number, fromLine: number, text = SECRET, secret = SECRET): ReportedMatch => ({
  finding: { rule: 'r', location: { path: 'a', line: 1, column: null }, fingerprint: 'f'.repeat(64) },
  file: 'a', text, secret, fromRead, fromLine,
});
/** `length` bytes of filler with each of `texts` laid at its offset. */
function laid(length: number, texts: Readonly<Record<number, string | Buffer>>): Buffer {
  const bytes = Buffer.alloc(length, 'a');
  for (const [at, text] of Object.entries(texts)) Buffer.from(text as string).copy(bytes, Number(at));
  return bytes;
}

/** Where the secret starts at each place `found` can be at, where the match holds it once. */
const secretStarts = (file: Scanned, read: number, line: number, found: ReportedMatch): number[] => placesOf(file, read, line, found).flatMap((place) => place.secret);

describe('the place of a match (R119)', () => {
  test('is counted from the start of the line where the line starts inside the read', () => {
    expect(secretStarts(scannedBytes(Buffer.from(`one\ntwo ${SECRET}\n`)), 100, 2, match(5, 4))).toEqual([8]);
  });

  test('is counted from the start of the read where the line began in an earlier one, or at its first byte', () => {
    // Line 2 starts at 10 and runs through the reads at 100 and 200.
    expect(secretStarts(scannedBytes(laid(300, { 9: '\n', 220: SECRET })), 100, 2, match(20, 19))).toEqual([220]);
    // Line 2 starts at 100, the first byte of the second read.
    expect(secretStarts(scannedBytes(laid(300, { 99: '\n', 104: SECRET })), 100, 2, match(4, 3))).toEqual([104]);
  });

  test('is every place the text is at that column, when more than one read of the line holds it', () => {
    expect(secretStarts(scannedBytes(laid(300, { 20: SECRET, 120: SECRET, 250: SECRET })), 100, 1, match(20, 19))).toEqual([20, 120]);
  });

  test('is nowhere when no read of the line holds the text, the line is not in the file, or the text does not hold the secret', () => {
    const file = scannedBytes(Buffer.from(`one\n${SECRET}\n`));
    expect(secretStarts(file, 100, 1, match(0, -1))).toEqual([]);
    expect(secretStarts(file, 100, 9, match(0, 0))).toEqual([]);
    expect(secretStarts(file, 100, 2, match(1, 0, SECRET, 'another'))).toEqual([]);
    // Whole in the file, and past the end of the read it would start in: the scanner could not have matched it there.
    expect(secretStarts(scannedBytes(laid(200, { 95: SECRET })), 100, 1, match(95, 94))).toEqual([]);
  });

  test("is the secret's own start, whatever a read cut from the match before it", () => {
    const file = scannedBytes(Buffer.from(`token_key = "${SECRET}"\n`));
    const whole = `token_key = "${SECRET}"`;
    expect(secretStarts(file, 100, 1, match(0, -1, whole))).toEqual([13]);
    expect(secretStarts(file, 100, 1, match(6, 5, whole.slice(6)))).toEqual([13]);
  });

  test('codex-2: is each place in the match that holds the secret, since the report does not say which the rule captured', () => {
    const file = scannedBytes(Buffer.from(`${SECRET} end ${SECRET}\n`));
    expect(placesOf(file, 100, 1, match(0, -1, `${SECRET} end ${SECRET}`))).toEqual([{ match: 0, secret: [0, 17] }]);
  });

  test('is past a newline the match begins with, which the report leaves out', () => {
    const file = scannedBytes(Buffer.from(`one\n${SECRET}\n`));
    expect(secretStarts(file, 100, 2, match(0, -1))).toEqual([4]);
  });

  test('reads U+FFFD as one byte that is not UTF-8, or as the character itself', () => {
    const invalid = Buffer.concat([Buffer.from('k'), Buffer.from([0xff, 0xe9]), Buffer.from(`=${SECRET}\n`)]);
    expect(secretStarts(scannedBytes(invalid), 100, 1, match(0, -1, `k\ufffd\ufffd=${SECRET}`))).toEqual([4]);
    expect(secretStarts(scannedBytes(Buffer.from(`k\ufffd=${SECRET}\n`)), 100, 1, match(0, -1, `k\ufffd=${SECRET}`))).toEqual([5]);
    // codex-3: the bytes of a whole character are never written as one, or as two.
    const accent = Buffer.concat([Buffer.from('k'), Buffer.from([0xc3, 0xa9]), Buffer.from(`=${SECRET}\n`)]);
    expect(secretStarts(scannedBytes(accent), 100, 1, match(0, -1, `k\ufffd\ufffd=${SECRET}`))).toEqual([]);
    expect(secretStarts(scannedBytes(accent), 100, 1, match(0, -1, `k\u00e9=${SECRET}`))).toEqual([4]);
    // gemini-2: a character the read's end cuts is the bytes of it the read holds, each written as one.
    const cut = scannedBytes(Buffer.concat([Buffer.from(`${SECRET}k`), Buffer.from([0xef, 0xbf, 0xbd]), Buffer.from('more\n')]));
    expect(secretStarts(cut, 14, 1, match(0, -1, `${SECRET}k\ufffd`))).toEqual([0]);
    expect(secretStarts(cut, 15, 1, match(0, -1, `${SECRET}k\ufffd\ufffd`))).toEqual([0]);
    expect(secretStarts(cut, 16, 1, match(0, -1, `${SECRET}k\ufffd`))).toEqual([0]);
    // An ASCII byte is never written as one.
    expect(secretStarts(scannedBytes(Buffer.from(`kx=${SECRET}\n`)), 100, 1, match(0, -1, `k\ufffd=${SECRET}`))).toEqual([]);
  });
});
