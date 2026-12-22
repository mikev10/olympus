/**
 * R119: a finding says where on its line it starts, so two occurrences of
 * one secret are two findings (#451, A-R119-01). A file is read three ways:
 * in the scanner's own reads, in the windows R94 cuts, and in the pieces of
 * R112's second reading. Where a secret sits twice on one long line, and
 * each reading finds a different one, a path and a line cannot tell the two
 * apart, and a change could add a copy no comparison counts (I5).
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import type { CheckResult, Finding } from '@olympus-ai/integrity';
import type { BaseRunRecord } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { withVaultDirs } from './local-vault.js';
import { withProvider } from './local-sandbox.js';
import { DEFAULT, lay, PAT, scan } from './scan-reach.js';

const adapters = async () => import('@olympus-ai/adapters');

const ZIP = 'PK\u0003\u0004';
/** Ten lines before the long one, so a position is the line's and not the file's. */
const HEAD = 'line\n'.repeat(10);

/** `head`, then one line of `length` bytes holding the token at each of `offsets`, counted from the file's first byte. */
function oneLine(head: string, length: number, offsets: readonly number[]): string {
  let text = head;
  for (const offset of offsets) text += `${'b'.repeat(offset - 1 - text.length)} ${PAT} `;
  return `${text}${'c'.repeat(head.length + length - text.length)}\n`;
}

/** Where on its line each of `offsets` starts, as the amendment counts it: in bytes, from 1. */
const columns = (head: string, offsets: readonly number[]): number[] => offsets.map((offset) => offset - head.length + 1);

/** The token is whole in the file's second read and cut by the end of the piece across byte 10,000, at 15,000. */
const CUT_BY_A_PIECE = 14_980;
/** The token crosses byte 10,000, so only the piece across it holds it whole. */
const ACROSS_A_READ = 9_980;

const TOLD_APART = runtime({
  id: 'I5.secret-scan-tells-two-occurrences-on-one-line-apart',
  title:
    "the pinned gitleaks, run by the runtime under its default configuration and again under a pinned one, over files that hold one token twice on one line of over 5,000 bytes, reports each occurrence once, at the file's own path and line and at the byte of the line it starts on: one occurrence whole in a read and cut by a piece's edge beside one across a read boundary, two in different reads at the column the scanner gives both, and the same pair in a file cut into windows; an occurrence two readings hold is reported once; a token on a short line and one after characters of several bytes are each at their byte; and against a base that holds the first occurrence, a change that adds the second is one new finding (needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    const { newFindings, secretFingerprint } = await adapters();
    const pat = secretFingerprint('github-pat', PAT);
    const ours = (stored: string): Finding[] => {
      const { findings } = JSON.parse(stored) as { findings?: unknown };
      if (!Array.isArray(findings)) throw new Error(`I5: a scan's stored result holds no list of findings: ${stored}`);
      return (findings as Finding[]).filter((f) => f.fingerprint === pat);
    };
    const places = (findings: readonly Finding[]): string[] => findings.map((f) => `${f.location.path}:${String(f.location.line)}:${String(f.location.column)}`).sort();
    const zipped = `${ZIP}\n${HEAD}`;
    /** The same two reads, the same column in each: bytes 100 and 10,100 of a file that is one line. */
    const sameColumn = [100, 10_100];
    await withProvider('conformance-r119-position-', async (provider, _dirs, base) => {
      const both = [ACROSS_A_READ, CUT_BY_A_PIECE];
      const tree = await lay(join(base, 'tree'), {
        // #451: the file's own reads find the second alone, and the second reading the first alone.
        'issue.txt': oneLine(HEAD, 24_000, both),
        // gitleaks gives both line 1 and column 101.
        'same.txt': oneLine('', 13_000, sameColumn),
        // Read in windows of 9,999 of its bytes: one occurrence across the first window's end, one whole in the second window.
        'windows.dat': oneLine(zipped, 24_000, both),
        // Whole in the file's first read and in the piece across byte 10,000: one occurrence, two readings.
        'once.txt': oneLine(HEAD, 13_000, [7_000]),
        'short.txt': `one\nTOKEN = '${PAT}'\n`,
        // Each of the characters before the token is more than one byte.
        'wide.txt': `one\né€😀 ${PAT}\n`,
      });
      const expected = [
        ...columns(HEAD, both).map((column) => `issue.txt:11:${String(column)}`),
        ...columns('', sameColumn).map((column) => `same.txt:1:${String(column)}`),
        ...columns(zipped, both).map((column) => `windows.dat:12:${String(column)}`),
        ...columns(HEAD, [7_000]).map((column) => `once.txt:11:${String(column)}`),
        'short.txt:2:10',
        'wide.txt:2:11',
      ].sort();
      for (const [name, config] of [['default', null], ['pinned', DEFAULT]] as const) {
        const scanned = await scan(provider, join(base, `scratch-${name}`), tree, 'secret-scan', config);
        if (!scanned.ok) throw new Error(`I5: a tree that holds a token twice on one line was refused under the ${name} configuration: ${scanned.reason}`);
        const found = places(ours(scanned.stored));
        if (JSON.stringify(found) !== JSON.stringify(expected)) throw new Error(`I5: under the ${name} configuration the token was reported at ${JSON.stringify(found)}, not at each of ${JSON.stringify(expected)}`);
      }

      // The case the issue is about: the base holds one occurrence, and the change adds the other on the same line.
      const before = await scan(provider, join(base, 'scratch-before'), await lay(join(base, 'before'), { 'issue.txt': oneLine(HEAD, 24_000, [CUT_BY_A_PIECE]) }), 'secret-scan', null);
      const after = await scan(provider, join(base, 'scratch-after'), await lay(join(base, 'after'), { 'issue.txt': oneLine(HEAD, 24_000, both) }), 'secret-scan', null);
      if (!before.ok || !after.ok) throw new Error(`I5: a tree that holds one token on a long line was refused: ${JSON.stringify([before, after])}`);
      const held = ours(before.stored);
      if (held.length !== 1) throw new Error(`I5 control: the base holds one occurrence and the scan reported ${JSON.stringify(places(held))}`);
      const added = newFindings(held, ours(after.stored));
      if (added.length !== 1) throw new Error(`I5: a change that adds a second copy of a token beside the one its base holds makes ${String(added.length)} new findings, not one`);
    });
  },
});

/** Rules whose reports are the hard ones to place, each with a token no other rule reads. `bounded` turns on the character beside its match. */
const HARD_RULES = `${DEFAULT}
[[rules]]
id = "bounded"
regex = '''\\b(BOUND-[0-9]{12})\\b'''
[[rules]]
id = "repeated"
regex = '''(TWICE-[0-9]{12})(?: end TWICE-[0-9]{12})?'''
[[rules]]
id = "prefixed"
regex = '''(?:label-)?(PREFIXED-[0-9]{12})'''
[[rules]]
id = "any-two"
regex = '''mark=(..)'''
[[rules]]
id = "led"
regex = '''\\s*(LED-[0-9]{12})'''
`;
const HARD_IDS = new Set(['bounded', 'repeated', 'prefixed', 'any-two', 'led']);
const DIGITS = '123456789012';

/** One line of 13,000 bytes holding each of `texts` at its offset, between characters that are part of no word. */
function among(texts: Readonly<Record<number, string | Buffer>>): Buffer {
  const bytes = Buffer.alloc(13_000, '.');
  for (const [offset, text] of Object.entries(texts)) Buffer.from(text).copy(bytes, Number(offset));
  return Buffer.concat([bytes, Buffer.from('\n')]);
}

const PLACED_OR_REFUSED = runtime({
  id: 'I5.secret-scan-report-it-cannot-place-is-refused',
  title:
    "the pinned gitleaks, run by the runtime under rules whose matches are hard to place, has each finding placed at its own byte or the scan refused, never a guess: a match that begins on the newline before its line, one whose first characters a piece cuts off, one that holds bytes that are no character beside one at the same column of another read that holds a character of the same length, and one a read's end cuts inside a character are each one finding; and where one read holds a match and another the same text at the same column that the rule did not match, or where a piece reports a second copy that lies inside a read's own match, the scan is refused naming the file and the line and not the secret (needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    await withProvider('conformance-r119-place-', async (provider, _dirs, base) => {
      const over = async (name: string, files: Readonly<Record<string, Buffer>>) => {
        const tree = await lay(join(base, name), { 'a.txt': 'x\n' });
        for (const [file, bytes] of Object.entries(files)) await writeFile(join(tree, file), bytes);
        return scan(provider, join(base, `scratch-${name}`), tree, 'secret-scan', HARD_RULES);
      };
      const bound = `BOUND-${DIGITS}`;
      const twice = `TWICE-${DIGITS}`;
      const placed = await over('placed', {
        'both.txt': among({ 100: bound, 10_100: bound }),
        // Bytes that are no character, and at the same column of the next read a character of two bytes.
        'bytes.txt': among({ 100: Buffer.from([...Buffer.from('mark='), 0xff, 0xff]), 10_100: 'mark=\u00e9!' }),
        // The character starts at byte 9,999, the read's last.
        'cut.txt': among({ 9_993: 'mark=a\ufffd' }),
        'led.txt': Buffer.from(`one\nLED-${DIGITS}\n`),
        // The piece across byte 10,000 starts at 5,001, inside the label.
        'prefixed.txt': among({ 4_998: `label-PREFIXED-${DIGITS}` }),
      });
      if (!placed.ok) throw new Error(`I5: a tree whose every finding has one place was refused: ${placed.reason}`);
      const { findings } = JSON.parse(placed.stored) as { findings: readonly Finding[] };
      const found = findings.filter((f) => HARD_IDS.has(f.rule)).map((f) => `${f.location.path}:${String(f.location.line)}:${String(f.location.column)}`).sort();
      const expected = ['both.txt:1:101', 'both.txt:1:10101', 'bytes.txt:1:106', 'bytes.txt:1:10106', 'cut.txt:1:9999', 'led.txt:2:1', 'prefixed.txt:1:5005'].sort();
      if (JSON.stringify(found) !== JSON.stringify(expected)) throw new Error(`I5: the findings were placed at ${JSON.stringify(found)}, not at ${JSON.stringify(expected)}`);

      const refused: ReadonlyArray<readonly [string, string, string, Buffer]> = [
        ['word.txt', bound, 'text the rule did not match, at the column of a match in another read,', among({ 100: bound, 10_099: `a${bound}` })],
        ['inside.txt', twice, "a copy of a secret inside another report's match", among({ 4_990: `${twice} end ${twice}` })],
      ];
      for (const [file, secret, what, bytes] of refused) {
        const outcome = await over(file.replace('.txt', ''), { [file]: bytes });
        if (outcome.ok) throw new Error(`I5: ${what} was counted by a guess: ${JSON.stringify(outcome.at)}`);
        if (!outcome.reason.includes(`reported a secret at line 1 of ${file}`)) throw new Error(`I5: the refusal does not say where: ${outcome.reason}`);
        if (outcome.reason.includes(secret)) throw new Error('I5: the refusal holds the secret');
      }
    });
  },
});

const HASH = 'a'.repeat(64);

/** A secret check's result over a base, holding `findings`. */
const resultOver = (findings: readonly Finding[]): CheckResult => ({
  checkId: 'secret-scan', exitCode: 0, stdout: '', stderr: '', suiteCount: null, expectation: null, findings, property: null, tests: null, durationMs: 1, startedAt: new Date(0).toISOString(),
});

const OLD_RECORD_LOSES_NOTHING = runtime({
  id: 'I5.base-record-without-positions-loses-no-finding',
  title:
    "a base record stored before a finding carried its place on its line is read back with every finding it lists, and each counts against what a later scan reports as one that carries a place does: two findings at one line are two, so a change that adds a third is one new finding and the two are none; the Vault refuses to write a base record whose finding in a file names no place, one whose place is not a whole number from 1, and one that gives a place to a finding in a path itself",
  run: async () => {
    const { newFindings } = await adapters();
    const { LocalVault } = await import('@olympus-ai/vault');
    await withVaultDirs('conformance-r119-old-', async (dirs) => {
      const vault = new LocalVault(dirs);
      const at = (column: number | null, line = 1): Finding => ({ rule: 'github-pat', location: { path: 'a.txt', line, column }, fingerprint: HASH });
      const record = (runId: string, findings: readonly Finding[]): BaseRunRecord => ({
        runId: runId as RunId, draft: null, baseTreeSha256: HASH, checks: [resultOver(findings)], unstarted: [], install: null, collectedBy: 'runtime',
      });
      const ref = await vault.recordBaseRun(record('run-old', [at(5), at(105)]));

      // The same record as the runtime wrote it before the amendment, with no place in it, put where such a record lies: under its hash and its fixed name.
      const { file, named } = await storedAt(dirs.store, ref.hash);
      const stored = await readFile(file, 'utf8');
      const old = stored.replaceAll(/,\s*"column":\s*\d+/g, '');
      if (old === stored || old.includes('column')) throw new Error(`I5 control: the stored record names no place to take out: ${stored}`);
      const { createHash } = await import('node:crypto');
      const hash = createHash('sha256').update(old).digest('hex');
      await rm(file);
      const moved = file.replace(ref.hash, hash);
      await mkdir(dirname(moved), { recursive: true });
      await writeFile(moved, old);
      await rm(named);
      await writeFile(named, old);

      const held = await vault.readBaseRun('run-old' as RunId, null);
      if (held?.hash !== hash) throw new Error(`I5: a base record with no places is read as ${JSON.stringify(held)}`);
      const read = JSON.parse(new TextDecoder().decode(await vault.read(held))) as BaseRunRecord;
      const before = read.checks[0]?.findings ?? [];
      if (before.length !== 2) throw new Error(`I5: a base record that lists two findings with no places was read as holding ${String(before.length)}`);
      if (newFindings(before, [at(5), at(105)]).length !== 0) throw new Error('I5: findings a base record lists without places read as new ones');
      if (newFindings(before, [at(5), at(105), at(205)]).length !== 1) throw new Error('I5: a third occurrence beside the two a base record lists is not one new finding');

      const { column: _none, ...unplaced } = at(5).location;
      const refused: ReadonlyArray<readonly [string, unknown]> = [
        ['no place at a line of a file', at(null)],
        ['no column at all', { ...at(5), location: unplaced }],
        ['a place before the line', at(0)],
        ['a place that is no whole number', at(1.5)],
        ['a place in a path itself', at(5, 0)],
      ];
      for (const [index, [label, finding]] of refused.entries()) {
        const outcome = await vault.recordBaseRun(record(`run-${String(index)}`, [finding as Finding])).then(() => 'written', () => 'refused');
        if (outcome !== 'refused') throw new Error(`I5: a base record whose finding holds ${label} was written`);
      }
      await vault.recordBaseRun(record('run-path', [at(null, 0)]));
    });
  },
});

/** Where the store at `store` holds the base record of `hash`: the file under its hash, and the one under its fixed name. */
async function storedAt(store: string, hash: string): Promise<{ readonly file: string; readonly named: string }> {
  const { readdir } = await import('node:fs/promises');
  const files = (await readdir(store, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  const file = files.find((path) => path.includes(hash));
  const bytes = file === undefined ? '' : await readFile(file, 'utf8');
  for (const path of files) if (file !== undefined && path !== file && (await readFile(path, 'utf8')) === bytes) return { file, named: path };
  throw new Error(`I5 control: the store holds no base record ${hash} under its hash and its name: ${files.join(', ')}`);
}

export const R119_I5: readonly LocalAssertion[] = [TOLD_APART, PLACED_OR_REFUSED, OLD_RECORD_LOSES_NOTHING];
