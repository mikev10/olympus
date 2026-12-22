/**
 * `go.mod`, read on the host as text (R51). Only what the set and the
 * install judge is read: the module path, the `go` line, the requirements,
 * and the replacements. A directive this reader does not know is not an
 * error, since the toolchain decides what it means; a line it cannot read
 * where it needs one is refused.
 */
import { join } from 'node:path';
import { exists, readRegularFile } from '../files.js';
import { refuse } from '../refusal.js';

export interface GoRequirement { readonly path: string; readonly version: string }

/** A `replace` directive: the module (and version, where named) and what it is built from instead. */
export interface GoReplacement {
  readonly path: string;
  readonly version: string | null;
  /** A directory, `./` or `../` led or absolute, or a module path with its version. */
  readonly to: { readonly kind: 'directory'; readonly dir: string } | { readonly kind: 'module'; readonly path: string; readonly version: string };
  readonly line: number;
}

export interface GoModule {
  readonly path: string;
  /** The `go` line's version, e.g. `1.24` or `1.24.3`, or null where there is none. */
  readonly go: string | null;
  readonly requires: readonly GoRequirement[];
  readonly replaces: readonly GoReplacement[];
}

/** A `go.mod` cap: a manifest, never a large file. */
const GO_MOD_CAP = 1024 * 1024;

/**
 * Splits a line into tokens as the toolchain's go.mod lexer does: a quoted
 * string as one, `(` and `)` each a token of its own, and a word ended by
 * white space, a parenthesis or a `//` that starts a comment (R51 review,
 * gemini-2). Other punctuation the lexer treats as tokens is refused.
 */
function tokens(line: string, at: number): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|`([^`]*)`|(\/\/.*$)|([()])|([[\]{},])|((?:(?!\/\/)[^\s()[\]{},])+)/gu;
  for (const match of line.matchAll(re)) {
    if (match[3] !== undefined) break;
    if (match[5] !== undefined) refuse('unparseable', `go.mod line ${String(at)} holds '${match[5]}', which a go.mod does not`);
    const value = match[1] ?? match[2] ?? match[4] ?? match[6];
    if (value === undefined) refuse('unparseable', `go.mod line ${String(at)} cannot be read`);
    out.push(value);
  }
  return out;
}

/** The directives a go.mod holds; any other is refused, never passed over. */
const DIRECTIVES = new Set(['module', 'go', 'toolchain', 'godebug', 'require', 'exclude', 'replace', 'retract', 'tool', 'ignore']);

function isDirectory(target: string): boolean {
  return target.startsWith('./') || target.startsWith('../') || target === '.' || target === '..' || target.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(target);
}

/** Reads `go.mod`'s text. */
export function parseGoMod(text: string): GoModule {
  // Assigned inside the callbacks below, so held in an object the narrowing does not follow.
  const read = { path: null as string | null, go: null as string | null, block: null as string | null };
  const requires: GoRequirement[] = [];
  const replaces: GoReplacement[] = [];
  const lines = text.split('\n');
  lines.forEach((raw, index) => {
    const at = index + 1;
    const words = tokens(raw.trim(), at);
    if (words.length === 0) return;
    if (read.block !== null) {
      if (words[0] === ')') {
        read.block = null;
        return;
      }
      directive(read.block, words, at);
      return;
    }
    const [verb, ...rest] = words;
    if (verb === undefined) return;
    if (rest[0] === '(') {
      read.block = verb;
      return;
    }
    directive(verb, rest, at);
  });
  function directive(verb: string, args: readonly string[], at: number): void {
    if (!DIRECTIVES.has(verb)) refuse('unparseable', `go.mod line ${String(at)} is a '${verb}' directive, which a go.mod does not hold`);
    if (verb === 'module') read.path = args[0] ?? refuse('unparseable', `go.mod line ${String(at)} names no module`);
    else if (verb === 'go') read.go = args[0] ?? null;
    else if (verb === 'require') {
      const [module, version] = args;
      if (module === undefined || version === undefined) refuse('unparseable', `go.mod line ${String(at)} is a requirement with no version`);
      requires.push({ path: module, version });
    } else if (verb === 'replace') {
      const arrow = args.indexOf('=>');
      if (arrow < 1) refuse('unparseable', `go.mod line ${String(at)} is a replacement with no '=>'`);
      const from = args.slice(0, arrow);
      const to = args.slice(arrow + 1);
      const target = to[0];
      if (from[0] === undefined || target === undefined) refuse('unparseable', `go.mod line ${String(at)} is a replacement that names nothing`);
      const replacement: GoReplacement['to'] = isDirectory(target) && to.length === 1
        ? { kind: 'directory', dir: target }
        : { kind: 'module', path: target, version: to[1] ?? refuse('unparseable', `go.mod line ${String(at)} replaces with a module and no version`) };
      replaces.push({ path: from[0], version: from[1] ?? null, to: replacement, line: at });
    }
  }
  if (read.block !== null) refuse('unparseable', `go.mod has a ${read.block} block that is never closed`);
  if (read.path === null) refuse('unparseable', 'go.mod names no module');
  return { path: read.path, go: read.go, requires, replaces };
}

/** The root's `go.mod`, or null where it has none. */
export async function readGoMod(root: string): Promise<GoModule | null> {
  const file = join(root, 'go.mod');
  if (!(await exists(file))) return null;
  return parseGoMod(await readRegularFile(file, GO_MOD_CAP));
}

/** `1.24.3` as [1, 24, 3]; null for a version this reader does not know the form of. */
export function goVersion(version: string): readonly [number, number, number] | null {
  const match = /^1\.(\d+)(?:\.(\d+)|(?:rc|beta)\d+)?$/u.exec(version);
  if (match?.[1] === undefined) return null;
  return [1, Number(match[1]), Number(match[2] ?? 0)];
}
