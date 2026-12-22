/**
 * Changed-line coverage from a `go test -coverprofile` profile in `set` mode
 * (R51, run 7): after a `mode: set` line, one line per block,
 * `<import path>/<file>:<line>.<col>,<line>.<col> <statements> <count>`.
 * Files are named by import path, so each is mapped to the tree through the
 * module path `go.mod` declares. The profile is written by a check in the
 * sandbox; this adapter reads it on the host and runs nothing.
 *
 * A changed line is an obligation where a statement of a function body
 * starts on it, by the parse on the host. The profile decides only whether
 * a line ran: a line ran when a block that covers it ran. Its block starts
 * are not obligations, since they fall on a function's braces, and the
 * obligations come from the parse alone, so the profile can remove none
 * (D-P8-09; R51 review, gemini-10).
 */
import { join } from 'node:path';
import type { ChangedLineCoverage } from '@olympus-ai/integrity';
import { isConfigFile } from '../config-files.js';
import { coverageFraction, REPORT_CAP } from '../coverage.js';
import { diffTrees, exists, readRegularFile, SOURCE_FILE_CAP, VCS_DIRECTORIES } from '../files.js';
import { changedLines, splitLines } from '../line-diff.js';
import { refuse } from '../refusal.js';
import { isDependencyTree } from '../trees.js';
import type { CoverageAdapter } from '../types.js';
import { readGoMod } from './module.js';
import { lineOf, parseGo, type GoFile } from './parse.js';

export interface GoCoverageOptions {
  /** Absolute host path of the profile the coverage check wrote. */
  readonly report: string;
}

/** The statements `go tool cover` instruments: those of a function body. */
const STATEMENTS = new Set([
  'ExprStatement', 'SendStatement', 'IncDecStatement', 'Assignment', 'VarDecl', 'ConstDecl', 'TypeDecl', 'LabeledStatement', 'IfStatement',
  'SwitchStatement', 'TypeSwitchStatement', 'ForStatement', 'GoStatement', 'SelectStatement', 'ReturnStatement', 'GotoStatement',
  'FallthroughStatement', 'DeferStatement',
]);

/** The lines a statement of a function body starts on. */
export function executableGoLines(go: GoFile): Set<number> {
  const out = new Set<number>();
  go.tree.iterate({
    enter: (ref) => {
      if (!STATEMENTS.has(ref.name)) return;
      for (let p = ref.node.parent; p !== null; p = p.parent) {
        if (p.name === 'Block') {
          out.add(lineOf(go, ref.from));
          return;
        }
        if (p.name === 'SourceFile') return;
      }
    },
  });
  return out;
}

interface Block { readonly start: number; readonly end: number; readonly count: number }

const BLOCK = /^(.+):(\d+)\.(\d+),(\d+)\.(\d+) (\d+) (\d+)$/u;

export class GoCoverageAdapter implements CoverageAdapter {
  readonly #options: GoCoverageOptions;

  constructor(options: GoCoverageOptions) {
    this.#options = options;
  }

  /** The profile's blocks by tree path, for the module at `root`. */
  async #readProfile(root: string): Promise<Map<string, Block[]>> {
    const { report } = this.#options;
    if (!(await exists(report))) refuse('missing-report', `no coverage profile at ${report}`);
    const module = await readGoMod(root);
    if (module === null) refuse('malformed-report', `${root} has no go.mod, so the profile's import paths name nothing in it`);
    const lines = (await readRegularFile(report, REPORT_CAP)).split('\n').map((l) => l.trim()).filter((l) => l !== '');
    if (lines[0] !== 'mode: set') refuse('malformed-report', `${report} is not a set-mode Go coverage profile: it begins ${JSON.stringify(lines[0] ?? '')}`);
    const prefix = `${module.path}/`;
    const out = new Map<string, Block[]>();
    let named = 0;
    for (const line of lines.slice(1)) {
      const match = BLOCK.exec(line);
      if (match === null) refuse('malformed-report', `${report} has a line that is not a block: ${JSON.stringify(line.slice(0, 200))}`);
      const [, file = '', start = '', , end = '', , , count = ''] = match;
      named++;
      if (!file.startsWith(prefix)) continue;
      const path = file.slice(prefix.length);
      const blocks = out.get(path) ?? [];
      blocks.push({ start: Number(start), end: Number(end), count: Number(count) });
      out.set(path, blocks);
    }
    if (named > 0 && out.size === 0) refuse('malformed-report', `${report} names no file of module ${module.path}, so it is not a profile of this tree`);
    return out;
  }

  async changedLineCoverage(base: string, head: string): Promise<number> {
    return coverageFraction(await this.changedLineReport(base, head));
  }

  async changedLineReport(base: string, head: string): Promise<ChangedLineCoverage[]> {
    const profile = await this.#readProfile(head);
    const isSource = (path: string): boolean => path.endsWith('.go') && !path.endsWith('_test.go') && !isConfigFile(path);
    const changes = await diffTrees(base, head, isSource, { skipDirectory: (name) => isDependencyTree(name) || VCS_DIRECTORIES.has(name) });
    const out: ChangedLineCoverage[] = [];
    for (const { path, change } of changes) {
      if (change === 'removed') continue;
      const after = await readRegularFile(join(head, path), SOURCE_FILE_CAP);
      const before = change === 'added' ? '' : await readRegularFile(join(base, path), SOURCE_FILE_CAP);
      const changed = changedLines(change === 'added' ? [] : splitLines(before), splitLines(after));
      const blocks = profile.get(path) ?? [];
      const executable = executableGoLines(parseGo(after, path));
      const ran = (line: number): boolean => blocks.some((b) => b.count > 0 && b.start <= line && line <= b.end);
      const lines = [...changed].filter((line) => executable.has(line)).sort((a, b) => a - b);
      if (lines.length > 0) out.push({ path, executed: lines.filter(ran), unexecuted: lines.filter((line) => !ran(line)) });
    }
    return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }
}
