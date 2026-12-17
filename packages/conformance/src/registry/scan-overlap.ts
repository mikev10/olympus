/**
 * R112: a secret that crosses one of the scanner's reads is reported. The
 * pinned gitleaks reads a file 10,000 bytes at a time and matches each read
 * on its own, with no overlap, so a secret whose bytes cross the end of a
 * read is not reported under its own rule. The runtime lays a second
 * reading whose reads cover each boundary of the first: of a file the
 * scanner reads whole, and of the windows R94 cuts a file the scanner stops
 * reading into. Each finding is reported once, at the file's own path and
 * line (I5).
 *
 * Each row runs the pinned gitleaks image on R80's rigs (`scan-reach.ts`).
 */
import { join } from 'node:path';
import type { Finding } from '@olympus-ai/integrity';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { withProvider } from './local-sandbox.js';
import { DEFAULT, lay, PAT, scan } from './scan-reach.js';

const adapters = async () => import('@olympus-ai/adapters');

const PREFIX = "TOKEN = '";
const ZIP = 'PK\u0003\u0004';
/** Ten lines before the token's, so a piece's line is mapped through the newlines before it. */
const HEAD = 'line\n'.repeat(10);

/** A file whose token starts `before` bytes ahead of `boundary`: `head`, filler to the line before it, then the token's line. */
function across(head: string, boundary: number, before: number): string {
  const start = boundary - before;
  return `${head}${'b'.repeat(start - PREFIX.length - 1 - head.length)}\n${PREFIX}${PAT}'\n`;
}

/** The README's limit, held at the pinned image: rules matching 5,000 and 5,001 bytes, pinned beside the default ones. */
// Spelled out: the scanner's regular expressions repeat at most 1,000 times, and it reports no match of one character repeated.
const FIVE_THOUSAND = 'Kq7'.repeat(1_667).slice(0, 5_000);
const ONE_MORE = 'Lw3'.repeat(1_667).slice(0, 5_001);
const LONG = `${DEFAULT}\n[[rules]]\nid = "long-match"\nregex = '''${FIVE_THOUSAND}'''\n\n[[rules]]\nid = "longer-match"\nregex = '''${ONE_MORE}'''\n`;

/** A match of `match` starting `at` bytes into a file of one line before it and filler after, past two reads. */
const placed = (at: number, match: string): string => `${'a'.repeat(at - 1)}\n${match}\n${'b'.repeat(12_000)}\n`;

const ACROSS_A_READ = runtime({
  id: 'I5.secret-scan-reads-a-secret-across-a-read-boundary',
  title:
    "the pinned gitleaks, run by the runtime under its default configuration and again under a pinned one, over a tree that holds a token whose bytes cross the end of the scanner's first read of a text file, one that crosses the end of its second, one that crosses the boundary between two of the windows the runtime cuts a file the scanner stops reading into, one across the boundary between that file's second and third windows, one inside a single read that the piece across the next boundary also holds, and one in a file of one read, each after lines of its own, reports each once, under the github-pat rule, at the file's own path and line, with no name the runtime gave in the stored result; under rules matching 5,000 and 5,001 bytes, a 5,000-byte match from the first byte of the piece across a boundary and one to its last are each reported once, and a 5,001-byte match across the boundary is not; and a text file the scanner reads whole whose piece holds a tar's mark at the offset the scanner checks is refused naming it (needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    const { SCAN_SET_ASIDE_DIR, secretFingerprint } = await adapters();
    const findingsOf = (stored: string): Finding[] => {
      const { findings } = JSON.parse(stored) as { findings?: unknown };
      if (!Array.isArray(findings)) throw new Error(`I5: a scan's stored result holds no list of findings: ${stored}`);
      return findings as Finding[];
    };
    const at = (findings: readonly Finding[], fingerprint: string): string[] => findings.filter((f) => f.fingerprint === fingerprint).map((f) => `${f.location.path}:${String(f.location.line)}`).sort();
    const pat = secretFingerprint('github-pat', PAT);
    await withProvider('conformance-r112-overlap-', async (provider, _dirs, base) => {
      const tree = await lay(join(base, 'tree'), {
        // A text file the scanner reads whole: the token crosses byte 10,000, the end of its first read.
        'notes/first.txt': across(HEAD, 10_000, 20),
        // And byte 20,000, the end of its second.
        'notes/second.txt': across(HEAD, 20_000, 7),
        // A file the scanner stops reading at its first bytes, so it is cut into windows of 9,999 of its bytes: the token crosses the first window's end.
        'data/first.dat': across(`${ZIP}\n${HEAD}`, 9_999, 15),
        // And the end of the second window, 19,998.
        'data/second.dat': across(`${ZIP}\n${HEAD}`, 19_998, 30),
        // Whole in the file's first read and in the piece across byte 10,000: one finding, not two.
        'notes/both.txt': `${HEAD}${'a'.repeat(7_000)}\n${PREFIX}${PAT}'\n${'b'.repeat(8_000)}\n`,
        'plain.txt': `${HEAD}${PREFIX}${PAT}'\n`,
      });
      const expected = ['data/first.dat:13', 'data/second.dat:13', 'notes/both.txt:12', 'notes/first.txt:12', 'notes/second.txt:12', 'plain.txt:11'];
      for (const [name, config] of [['default', null], ['pinned', DEFAULT]] as const) {
        const scanned = await scan(provider, join(base, `scratch-${name}`), tree, 'secret-scan', config);
        if (!scanned.ok) throw new Error(`I5: a tree whose tokens cross the scanner's reads was refused under the ${name} configuration: ${scanned.reason}`);
        const ours = at(findingsOf(scanned.stored), pat);
        if (JSON.stringify(ours) !== JSON.stringify(expected)) {
          throw new Error(`I5: under the ${name} configuration the token was reported under the github-pat rule at ${JSON.stringify(ours)}, not once at each of ${JSON.stringify(expected)}; every finding: ${JSON.stringify(scanned.at)}`);
        }
        if (scanned.stored.includes(SCAN_SET_ASIDE_DIR)) throw new Error(`I5: under the ${name} configuration a name the runtime gave is in the stored result`);
      }

      // The limit: the piece across byte 10,000 holds the 4,999 bytes before it and the 5,000 after. The first match starts on the piece's first byte past its newline; the second on the last byte before the boundary.
      const edges = await lay(join(base, 'edges'), {
        'low.txt': placed(10_000 - 4_999, FIVE_THOUSAND),
        'high.txt': placed(10_000 - 1, FIVE_THOUSAND),
        'over.txt': placed(10_000 - 5_000, ONE_MORE),
      });
      const long = await scan(provider, join(base, 'scratch-edges'), edges, 'secret-scan', LONG);
      if (!long.ok) throw new Error(`I5: a tree of long matches across a read was refused: ${long.reason}`);
      const kept = findingsOf(long.stored);
      const reached = at(kept, secretFingerprint('long-match', FIVE_THOUSAND));
      if (JSON.stringify(reached) !== JSON.stringify(['high.txt:2', 'low.txt:2'])) throw new Error(`I5: 5,000-byte matches across a read at either edge of its piece were reported at ${JSON.stringify(reached)}, not once in each file`);
      if (at(kept, secretFingerprint('longer-match', ONE_MORE)).length > 0) throw new Error('I5: a 5,001-byte match across a read was reported, so the stated limit is not the one the runtime lays');

      // A piece the scanner does not read, for its bytes: a tar's mark at the piece's offset 257, which the file's own reads hold at 5,257.
      const tar = await lay(join(base, 'tar'), { 'plain.txt': `x\n${PREFIX}${PAT}'\n`, 'big.txt': `${'a'.repeat(5_257)}ustar${'c'.repeat(6_000)}\n` });
      const unread = await scan(provider, join(base, 'scratch-tar'), tar, 'secret-scan', null);
      if (unread.ok) throw new Error(`I5: a file whose piece the scanner does not read was scanned, reporting ${JSON.stringify(unread.at)}`);
      if (!unread.reason.includes('big.txt among them')) throw new Error(`I5: the refusal of a file whose piece the scanner does not read does not name it: ${unread.reason}`);
    });
  },
});

export const R112_I5: readonly LocalAssertion[] = [ACROSS_A_READ];
