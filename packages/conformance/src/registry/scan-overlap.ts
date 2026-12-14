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
import type { CheckResult } from '@olympus-ai/integrity';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { withProvider } from './local-sandbox.js';
import { DEFAULT, lay, PAT, scan } from './scan-reach.js';

const adapters = async () => import('@olympus-ai/adapters');

const PREFIX = "TOKEN = '";
const ZIP = 'PK\u0003\u0004';

/** A file whose token starts `before` bytes ahead of `boundary`: filler of `head` and `b`s to the line before it, then the token's line. */
function across(head: string, boundary: number, before: number): string {
  const start = boundary - before;
  return `${head}${'b'.repeat(start - PREFIX.length - 1 - head.length)}\n${PREFIX}${PAT}'\n`;
}

const ACROSS_A_READ = runtime({
  id: 'I5.secret-scan-reads-a-secret-across-a-read-boundary',
  title:
    "the pinned gitleaks, run by the runtime under its default configuration and again under a pinned one, over a tree that holds a token whose bytes cross the end of the scanner's first read of a text file, one that crosses the end of its second, one that crosses the boundary between two of the windows the runtime cuts a file the scanner stops reading into, one across the boundary between that file's second and third windows, and one inside a single read, reports each once, under the github-pat rule, at the file's own path and line, with no name the runtime gave in the stored result (needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    const { SCAN_SET_ASIDE_DIR, secretFingerprint } = await adapters();
    const pat = secretFingerprint('github-pat', PAT);
    await withProvider('conformance-r112-overlap-', async (provider, _dirs, base) => {
      const tree = await lay(join(base, 'tree'), {
        // A text file the scanner reads whole: the token crosses byte 10,000, the end of its first read.
        'notes/first.txt': across('', 10_000, 20),
        // And byte 20,000, the end of its second.
        'notes/second.txt': across('', 20_000, 7),
        // A file the scanner stops reading at its first bytes, so R94 cuts it into windows of 9,999 of its bytes: the token crosses the first window's end.
        'data/first.dat': across(ZIP, 9_999, 15),
        // And the end of the second window, 19,998.
        'data/second.dat': across(ZIP, 19_998, 30),
        'plain.txt': `x\n${PREFIX}${PAT}'\n`,
      });
      const expected = ['data/first.dat:2', 'data/second.dat:2', 'notes/first.txt:2', 'notes/second.txt:2', 'plain.txt:2'];
      for (const [name, config] of [['default', null], ['pinned', DEFAULT]] as const) {
        const scanned = await scan(provider, join(base, `scratch-${name}`), tree, 'secret-scan', config);
        if (!scanned.ok) throw new Error(`I5: a tree whose tokens cross the scanner's reads was refused under the ${name} configuration: ${scanned.reason}`);
        const findings = (JSON.parse(scanned.stored) as CheckResult).findings ?? [];
        const ours = findings.filter((f) => f.fingerprint === pat).map((f) => `${f.location.path}:${String(f.location.line)}`).sort();
        if (JSON.stringify(ours) !== JSON.stringify(expected)) {
          throw new Error(`I5: under the ${name} configuration the token was reported under the github-pat rule at ${JSON.stringify(ours)}, not once at each of ${JSON.stringify(expected)}; every finding: ${JSON.stringify(scanned.at)}`);
        }
        if (scanned.stored.includes(SCAN_SET_ASIDE_DIR)) throw new Error(`I5: under the ${name} configuration a name the runtime gave is in the stored result`);
      }
    });
  },
});

export const R112_I5: readonly LocalAssertion[] = [ACROSS_A_READ];
