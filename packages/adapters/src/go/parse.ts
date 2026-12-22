/**
 * Go source, parsed on the host by a grammar written in TypeScript, so
 * reading a test file runs nothing (I1). A file the grammar cannot read whole
 * is refused, never read in part: a part would hold fewer assertions and
 * cases than the file, which reads as a deletion (D-R29-12, R51).
 *
 * Which files a package builds from is decided here as the go command
 * decides it for the platform a check runs on: the name's `_GOOS` and
 * `_GOARCH` suffixes, and the `//go:build` line, or the `// +build` lines
 * where there is none, read for that platform with cgo off (R51, run 5).
 */
import type { SyntaxNode, Tree } from '@lezer/common';
import { parser } from '@lezer/go';
import { readRegularFile, SOURCE_FILE_CAP } from '../files.js';
import { refuse } from '../refusal.js';

export interface GoFile {
  readonly file: string;
  readonly text: string;
  readonly tree: Tree;
  /** The offset each line starts at, 1-based by index + 1. */
  readonly lineStarts: readonly number[];
}

/**
 * `text` with two forms `@lezer/go` 1.0.3 misparses respelled at the same
 * length, so every offset and line of the tree is the original's: a line
 * ending in `true` or `false`, after which it inserts no semicolon, and
 * `for range x` with no variable, which it has no rule for. The words are
 * read as names, and `range` as blanks, which leaves a `for` over a
 * condition with the same body. Text inside a literal or a comment changes
 * shape nowhere. Nodes are always read against the original text (R51).
 */
function repaired(text: string): string {
  return text.replace(/\b(?:true|false)\b/gu, (word) => word.toUpperCase()).replace(/\bfor(\s+)range\b/gu, (_match, space: string) => `for${space}     `);
}

export function parseGo(source: string, file: string): GoFile {
  // Go reads a carriage return before a newline as space, and drops it from a raw string; the grammar does not, and a
  // checkout with CRLF endings would be refused as unparseable. Lines and their numbers are unchanged.
  const text = source.replace(/\r\n/gu, '\n');
  const tree = parser.parse(repaired(text));
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
  const parsed: GoFile = { file, text, tree, lineStarts };
  let error: number | undefined;
  tree.iterate({
    enter: (node) => {
      if (error !== undefined) return false;
      if (node.type.isError) error = node.from;
      return undefined;
    },
  });
  if (error !== undefined) refuse('unparseable', `${file} does not parse at line ${String(lineOf(parsed, error))}`);
  return parsed;
}

export async function readGo(file: string): Promise<GoFile> {
  return parseGo(await readRegularFile(file, SOURCE_FILE_CAP), file);
}

/** The 1-based line of an offset. */
export function lineOf(go: GoFile, pos: number): number {
  let lo = 0;
  let hi = go.lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((go.lineStarts[mid] ?? 0) <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

export function textOf(go: GoFile, node: SyntaxNode): string {
  return go.text.slice(node.from, node.to);
}

/** A node's text with whitespace collapsed outside string and rune literals, so a reformatted line reads the same. */
export function flatText(go: GoFile, node: SyntaxNode): string {
  // A literal handed in whole is kept as written, as one inside it is (R51 review, codex-5).
  if (node.name === 'String' || node.name === 'Rune') return textOf(go, node);
  const inside: SyntaxNode[] = [];
  const walk = (parent: SyntaxNode): void => {
    for (let child = parent.firstChild; child !== null; child = child.nextSibling) {
      if (child.name === 'String' || child.name === 'Rune') inside.push(child);
      else walk(child);
    }
  };
  walk(node);
  // Space is dropped only inside brackets and around a selector's dot, so `f(1, 2) != 3` keeps the space an operator has.
  const code = (text: string): string => text.replace(/\s+/gu, ' ').replace(/([([]) /gu, '$1').replace(/ ([)\],])/gu, '$1').replace(/ ?\. ?/gu, '.').replace(/,(?! )/gu, ', ');
  let out = '';
  let at = node.from;
  for (const literal of inside) {
    out += code(go.text.slice(at, literal.from));
    out += go.text.slice(literal.from, literal.to);
    at = literal.to;
  }
  return (out + code(go.text.slice(at, node.to))).trim();
}

export function childrenOf(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  for (let child = node.firstChild; child !== null; child = child.nextSibling) out.push(child);
  return out;
}

/** The string a Go string literal spells, or undefined where it is not one literal (a raw string is read as written). */
export function stringValue(go: GoFile, node: SyntaxNode | null | undefined): string | undefined {
  if (node?.name !== 'String') return undefined;
  const raw = textOf(go, node);
  if (raw.startsWith('`')) return raw.endsWith('`') && raw.length >= 2 ? raw.slice(1, -1).replaceAll('\r', '') : undefined;
  try {
    const value: unknown = JSON.parse(raw.replace(/\\x([0-9a-fA-F]{2})/gu, '\\u00$1').replace(/\\a/gu, '\\u0007').replace(/\\v/gu, '\\u000b').replace(/\\'/gu, "'"));
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The file's package name. */
export function packageName(go: GoFile): string | undefined {
  const clause = go.tree.topNode.getChild('PackageClause');
  const name = clause?.getChild('DefName');
  return name === null || name === undefined ? undefined : textOf(go, name);
}

/** Each import's local name and path: the declared name, or the path's last element, `_` and `.` as written. */
export function importsOf(go: GoFile): Map<string, string> {
  const out = new Map<string, string>();
  go.tree.topNode.getChildren('ImportDecl').forEach((decl) => {
    const specs = [...decl.getChildren('ImportSpec'), ...(decl.getChild('SpecList')?.getChildren('ImportSpec') ?? [])];
    for (const spec of specs) {
      const path = stringValue(go, spec.getChild('String'));
      if (path === undefined) continue;
      const named = spec.firstChild;
      const local = named !== null && named.name !== 'String' ? textOf(go, named) : path.slice(path.lastIndexOf('/') + 1);
      out.set(local, path);
    }
  });
  return out;
}

// ---- the platform a check builds for ----------------------------------------

export const KNOWN_OS: ReadonlySet<string> = new Set([
  'aix', 'android', 'darwin', 'dragonfly', 'freebsd', 'hurd', 'illumos', 'ios', 'js', 'linux', 'nacl', 'netbsd', 'openbsd', 'plan9', 'solaris', 'wasip1', 'windows', 'zos',
]);

export const KNOWN_ARCH: ReadonlySet<string> = new Set([
  '386', 'amd64', 'amd64p32', 'arm', 'armbe', 'arm64', 'arm64be', 'loong64', 'mips', 'mipsle', 'mips64', 'mips64le', 'mips64p32', 'mips64p32le',
  'ppc', 'ppc64', 'ppc64le', 'riscv', 'riscv64', 's390', 's390x', 'sparc', 'sparc64', 'wasm',
]);

/** What a check builds for: the image's OS, the host's architecture, the toolchain's release, and cgo off (R51). */
export interface GoPlatform {
  readonly os: string;
  readonly arch: string;
  /** The toolchain's minor version: release tags `go1.1` to `go1.<minor>` hold. */
  readonly minor: number;
}

/** The architecture a Docker daemon on this host runs an image as, by Go's name for it; undefined for one Go does not run on. */
export function hostArch(arch: string = process.arch): string | undefined {
  return ({ x64: 'amd64', arm64: 'arm64', ia32: '386', arm: 'arm', ppc64: 'ppc64le', s390x: 's390x', riscv64: 'riscv64', loong64: 'loong64' } as Readonly<Record<string, string>>)[arch];
}

/**
 * The tool tags the pinned image's toolchain (go1.27.5) sets for each
 * architecture, as `go list -f '{{context.ToolTags}}'` printed them under
 * GOARCH set to each: the experiments it was built with and the
 * architecture's feature levels at their defaults. Each holds as a build tag,
 * so `//go:build !amd64.v1` leaves a file out (R51 review, codex-1, gemini-3).
 */
const TOOL_TAGS: Readonly<Record<string, readonly string[]>> = (() => {
  const experiments = ['goexperiment.dwarf5', 'goexperiment.jsonv2', 'goexperiment.greenteagc', 'goexperiment.randomizedheapbase64', 'goexperiment.sizespecializedmalloc'];
  const regabi = ['goexperiment.regabiwrappers', 'goexperiment.regabiargs'];
  return {
    amd64: [...regabi, ...experiments, 'amd64.v1'],
    arm64: [...regabi, ...experiments, 'arm64.v8.0'],
    '386': [...experiments, '386.sse2'],
    arm: [...experiments, 'arm.5', 'arm.6', 'arm.7'],
    ppc64le: [...regabi, ...experiments, 'ppc64le.power8'],
    riscv64: [...regabi, ...experiments, 'riscv64.rva20u64'],
  };
})();

/**
 * Whether a build tag holds on `platform`. `unix` holds on Linux, and each of
 * the toolchain's tool tags for the architecture; cgo, and every custom tag,
 * does not. A dotted tag on an architecture whose tool tags were not read
 * throws, which the caller refuses.
 */
export function tagHolds(tag: string, platform: GoPlatform): boolean {
  if (tag === platform.os || tag === platform.arch || tag === 'gc') return true;
  if (tag === 'unix') return platform.os !== 'windows' && platform.os !== 'plan9' && platform.os !== 'js' && platform.os !== 'wasip1' && platform.os !== 'zos';
  const release = /^go1\.(\d+)$/u.exec(tag);
  if (release?.[1] !== undefined) return Number(release[1]) <= platform.minor;
  const tools = TOOL_TAGS[platform.arch];
  if (tools === undefined && tag.includes('.')) throw new Error(`the build tag '${tag}' is one whose value on ${platform.arch} was not read`);
  return tools?.includes(tag) ?? false;
}

/**
 * Whether a file name's suffixes hold on `platform`, as `go/build` reads them:
 * the extension and a `_test` dropped, then a last `_GOOS`, `_GOARCH`, or
 * `_GOOS_GOARCH` of a known name; the part before the first `_` is never one.
 */
export function nameHolds(name: string, platform: GoPlatform): boolean {
  let stem = name.replace(/\.go$/u, '');
  const first = stem.indexOf('_');
  if (first < 0) return true;
  stem = stem.slice(first);
  if (stem.endsWith('_test')) stem = stem.slice(0, -'_test'.length);
  const parts = stem.split('_');
  const last = parts.at(-1) ?? '';
  const before = parts.length >= 3 ? (parts.at(-2) ?? '') : '';
  if (KNOWN_OS.has(before) && KNOWN_ARCH.has(last)) return before === platform.os && last === platform.arch;
  if (KNOWN_OS.has(last)) return last === platform.os || (last === 'linux' && platform.os === 'android');
  if (KNOWN_ARCH.has(last)) return last === platform.arch;
  return true;
}

/**
 * The constraint lines before the package clause: the `//go:build` line, or
 * else every `// +build` line. Reading stops at the first code, including
 * code after a block comment on its line (R51 review, gemini-11); a second
 * `//go:build` line throws, as the go command refuses the file.
 */
export function constraintLines(text: string): { readonly goBuild: string | null; readonly plusBuild: readonly string[] } {
  let goBuild: string | null = null;
  const plusBuild: string[] = [];
  let inBlock = false;
  for (const raw of text.split('\n')) {
    let line = raw.trim();
    if (inBlock) {
      const end = line.indexOf('*/');
      if (end < 0) continue;
      inBlock = false;
      line = line.slice(end + 2).trim();
    }
    // Block comments that open and close on the line are dropped; one left open carries on to the next.
    for (let open = line.indexOf('/*'); open === 0; open = line.indexOf('/*')) {
      const close = line.indexOf('*/', 2);
      if (close < 0) {
        inBlock = true;
        line = '';
        break;
      }
      line = line.slice(close + 2).trim();
    }
    if (line === '') continue;
    if (!line.startsWith('//')) break;
    if (/^\/\/go:build(\s|$)/u.test(line)) {
      if (goBuild !== null) throw new Error('the file has more than one //go:build line');
      goBuild = line.slice('//go:build'.length).trim();
    } else if (/^\/\/\s*\+build(\s|$)/u.test(line)) plusBuild.push(line.replace(/^\/\/\s*\+build/u, '').trim());
  }
  return { goBuild, plusBuild };
}

/** Evaluates a `//go:build` expression; throws on one it cannot read, which the caller refuses. */
export function evaluateBuild(expression: string, holds: (tag: string) => boolean): boolean {
  const tokens = expression.match(/&&|\|\||!|\(|\)|[A-Za-z0-9_.]+|\S/gu) ?? [];
  let at = 0;
  const peek = (): string | undefined => tokens[at];
  const fail = (): never => {
    throw new Error(`the build constraint '${expression}' cannot be read`);
  };
  const or = (): boolean => {
    let value = and();
    while (peek() === '||') {
      at++;
      const right = and();
      value = value || right;
    }
    return value;
  };
  const and = (): boolean => {
    let value = not();
    while (peek() === '&&') {
      at++;
      const right = not();
      value = value && right;
    }
    return value;
  };
  const not = (): boolean => {
    const token = peek();
    if (token === '!') {
      at++;
      return !not();
    }
    if (token === '(') {
      at++;
      const value = or();
      if (peek() !== ')') fail();
      at++;
      return value;
    }
    if (token === undefined || !/^[A-Za-z0-9_.]+$/u.test(token)) fail();
    at++;
    return holds(token ?? '');
  };
  const value = or();
  if (at !== tokens.length) fail();
  return value;
}

/** `// +build` lines: each a space-separated OR of comma-separated ANDs of tags, `!` negating; the lines ANDed. */
export function evaluatePlusBuild(lines: readonly string[], holds: (tag: string) => boolean): boolean {
  return lines.every((line) => line.split(/\s+/u).filter(Boolean).some((term) => term.split(',').every((tag) => {
    const negated = tag.startsWith('!');
    const name = negated ? tag.slice(1) : tag;
    if (!/^[A-Za-z0-9_.]+$/u.test(name)) throw new Error(`the build constraint '// +build ${line}' cannot be read`);
    return negated ? !holds(name) : holds(name);
  })));
}

/**
 * Why `name`, with source `text`, is left out of its package's build on
 * `platform`, or null when it is built. A constraint that cannot be read is
 * refused, never guessed.
 */
export function leftOut(name: string, text: string, platform: GoPlatform, file: string): string | null {
  if (name.startsWith('_') || name.startsWith('.')) return `its name begins with '${name[0] ?? ''}'`;
  if (!nameHolds(name, platform)) return `the suffix of its name, ${name}, builds it only for a platform other than ${platform.os}/${platform.arch}`;
  const holds = (tag: string): boolean => tagHolds(tag, platform);
  try {
    const { goBuild, plusBuild } = constraintLines(text);
    if (goBuild !== null) return evaluateBuild(goBuild, holds) ? null : `//go:build ${goBuild}`;
    if (plusBuild.length > 0) return evaluatePlusBuild(plusBuild, holds) ? null : `// +build ${plusBuild.join(' / ')}`;
  } catch (error) {
    refuse('unparseable', `${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return null;
}
