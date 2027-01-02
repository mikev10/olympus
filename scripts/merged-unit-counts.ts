/**
 * R124: what a merged unit let through, what triage rejected, and what a
 * session decided without asking, counted from git and GitHub.
 *
 *     node scripts/merged-unit-counts.ts write [--ref <rev>] [--repo <owner/name>]
 *
 * Reads every record at `--ref` (default `HEAD`), GitHub as it stands, and the
 * judgments in `docs/counts/judgments.json`, and writes
 * `docs/counts/merged-units.md`. Run it again on a later `v2` and it adds the
 * units merged since; a sample's earlier picks never move. The method and the
 * limits are in `docs/counts/README.md`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { collect, repoName } from './merged-unit-counts/collect.ts';
import { count } from './merged-unit-counts/count.ts';
import { render } from './merged-unit-counts/render.ts';

const OUT = 'docs/counts/merged-units.md';
const JUDGMENTS = 'docs/counts/judgments.json';

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  if (command !== 'write') {
    console.error('usage: node scripts/merged-unit-counts.ts write [--ref <rev>] [--repo <owner/name>]');
    return 2;
  }
  const { values } = parseArgs({ args: rest, options: { ref: { type: 'string', default: 'HEAD' }, repo: { type: 'string' } }, strict: true });
  if (!existsSync(JUDGMENTS)) {
    console.error(`${JUDGMENTS} is missing; run from the repository's root`);
    return 1;
  }
  const repo = values.repo ?? repoName();
  const result = count(collect(values.ref, repo, readFileSync(JUDGMENTS, 'utf8')));
  writeFileSync(OUT, render(result));
  const left = result.escapeChecks.filter((c) => c.check === null).length;
  const unread = result.rejected.sample.length - result.rejected.rereads.length;
  console.log(`${OUT}: ${String(result.units.length)} units; ${String(left)} escape picks unchecked, ${String(unread)} rejected picks not read again, ${String(result.asked.comments.unjudged.length)} comments and ${String(result.asked.reversals.unjudged.length)} reversal lines not classed; ${String(result.orphans.length)} judgments name no record`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
