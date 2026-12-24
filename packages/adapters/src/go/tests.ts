/**
 * What a Go test file holds, read from the parse with nothing run (R51):
 * its cases, the assertions that can fail them, and the markers that can stop
 * a test reaching a verdict.
 *
 * - **Cases** are the `Test`, `Fuzz` and `Example` functions `go test` runs,
 *   and each `Run` a test value makes with a name the parse can resolve: a
 *   literal, or a field or key of a table written as a composite literal in
 *   the same function with a literal in every row. Any other subtest is
 *   refused, naming the file and line, since a case the parse cannot count is
 *   a case a deletion could remove unseen.
 * - **Assertions** are the calls that can fail a test (`Error`, `Errorf`,
 *   `Fatal`, `Fatalf`, `Fail`, `FailNow` on a test value) and every call that
 *   hands a test value to a function, by the function's name and its other
 *   arguments, each under the conditions of the `if` statements that enclose
 *   it. A test value used any other way (stored, returned, sent) is refused.
 * - **Skip markers** are `Skip`, `Skipf` and `SkipNow` on a test value, a
 *   `TestMain`, and a call of `os.Exit` or `runtime.Goexit`.
 */
import type { SyntaxNode } from '@lezer/common';
import { refuse } from '../refusal.js';
import { childrenOf, flatText, importsOf, lineOf, stringValue, textOf, type GoFile } from './parse.js';

/** The methods of a test value that fail the test it belongs to. */
export const FAILS: ReadonlySet<string> = new Set(['Error', 'Errorf', 'Fatal', 'Fatalf', 'Fail', 'FailNow']);
const SKIPS = new Set(['Skip', 'Skipf', 'SkipNow']);
const TEST_KINDS = new Set(['T', 'B', 'F', 'TB']);
/** Statements that start a scope a subtest's name could be repeated in. */
const LOOPS = new Set(['ForStatement']);

export interface GoTestFile {
  /** Every case, qualified as `go test` names it: `TestTable/one`. */
  readonly cases: readonly string[];
  /** The top-level tests, fuzz tests and examples, which `-run` selects by name. */
  readonly topLevel: readonly string[];
  readonly assertions: ReadonlyArray<{ readonly line: number; readonly operator: string; readonly args: readonly string[] }>;
  readonly skips: readonly string[];
}

/** Whether two node handles are the same node: the parser hands out a new handle on every access. */
function same(a: SyntaxNode, b: SyntaxNode): boolean {
  return a.from === b.from && a.to === b.to && a.name === b.name;
}

function expressions(node: SyntaxNode): SyntaxNode[] {
  return childrenOf(node).filter((c) => /^[A-Z]/u.test(c.name) && c.name !== 'LineComment' && c.name !== 'BlockComment');
}

/** The local names `testing`, `os`, `runtime` and `syscall` are imported under in `go`. */
function importNames(go: GoFile): { testing: Set<string>; os: Set<string>; runtime: Set<string>; syscall: Set<string> } {
  const out = { testing: new Set<string>(), os: new Set<string>(), runtime: new Set<string>(), syscall: new Set<string>() };
  for (const [local, path] of importsOf(go)) {
    if (local === '.' && (path === 'testing' || path === 'os' || path === 'runtime' || path === 'syscall')) {
      refuse('unsupported-feature', `${go.file} imports ${path} with '.', so which calls are its own cannot be read`);
    }
    if (path === 'testing') out.testing.add(local);
    else if (path === 'os') out.os.add(local);
    else if (path === 'runtime') out.runtime.add(local);
    else if (path === 'syscall') out.syscall.add(local);
  }
  return out;
}

/** The kind of test value a parameter's type is (`T`, `B`, `F`, `TB`, or `M`), or undefined. */
function testKind(go: GoFile, type: SyntaxNode | undefined, testing: ReadonlySet<string>): string | undefined {
  if (type === undefined) return undefined;
  const qualified = type.name === 'PointerType' ? type.getChild('QualifiedType') : type.name === 'QualifiedType' ? type : null;
  if (qualified === null) return undefined;
  const pkg = qualified.getChild('VariableName');
  const name = qualified.getChild('TypeName');
  if (pkg === null || name === null || !testing.has(textOf(go, pkg))) return undefined;
  const kind = textOf(go, name);
  if (kind === 'TB') return type.name === 'QualifiedType' ? 'TB' : undefined;
  if (kind === 'M' || TEST_KINDS.has(kind)) return type.name === 'PointerType' ? kind : undefined;
  return undefined;
}

/**
 * Whether the go command takes a parameter of this type as `*<kind>`: it reads
 * the name alone, `*T` or `*anything.T`, since it cannot resolve the import
 * (`isTestFunc` in cmd/go/internal/load/test.go). An alias of a testing type
 * passes it, which `testKind` does not see (R51 review, codex-3).
 */
function goReadsAs(go: GoFile, type: SyntaxNode | undefined, kind: string): boolean {
  if (type?.name !== 'PointerType') return false;
  const inner = type.getChild('TypeName') ?? type.getChild('QualifiedType')?.getChild('TypeName') ?? null;
  return inner !== null && textOf(go, inner) === kind;
}

/** Each parameter of a `Parameters` node: its names (none for an unnamed one) and its type. */
function parameters(go: GoFile, params: SyntaxNode | null): Array<{ names: string[]; type: SyntaxNode | undefined }> {
  if (params === null) return [];
  return params.getChildren('Parameter').map((p) => {
    const parts = expressions(p);
    const names = parts.filter((c) => c.name === 'DefName').map((c) => textOf(go, c));
    const type = parts.filter((c) => c.name !== 'DefName').at(-1);
    return { names, type };
  });
}

/** The test values a function's parameters declare, by name. */
function testValuesOf(go: GoFile, fn: SyntaxNode, testing: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>();
  const lists = fn.getChildren('Parameters');
  // A method's first list is its receiver.
  const own = fn.name === 'MethodDecl' ? lists[1] ?? null : lists[0] ?? null;
  for (const { names, type } of parameters(go, own)) {
    const kind = testKind(go, type, testing);
    if (kind !== undefined && kind !== 'M') for (const name of names) out.set(name, kind);
  }
  return out;
}

function nameOf(go: GoFile, fn: SyntaxNode): string | undefined {
  const name = fn.getChild('DefName') ?? (fn.name === 'MethodDecl' ? fn.getChild('FieldName') : null);
  return name === null ? undefined : textOf(go, name);
}

/** Whether `name` is `prefix` followed by nothing or a rune that is not a lower-case letter (`isTest` in the go command). */
function isTestName(name: string, prefix: string): boolean {
  if (!name.startsWith(prefix)) return false;
  const next = name.slice(prefix.length, prefix.length + 1);
  return next === '' || next.toLowerCase() !== next || next.toUpperCase() === next;
}

/**
 * The output comment an example's body ends with, which `go test` compares
 * its output to, or null: its mode (`Output` or `Unordered output`), its
 * text as `go/doc` reads it, and the line it starts on. The comparison is
 * the example's assertion (R51 review, codex-6).
 */
function exampleOutput(go: GoFile, body: SyntaxNode | null): { mode: string; text: string; line: number } | null {
  if (body === null) return null;
  let lastStatementEnd = body.from;
  let output: SyntaxNode[] = [];
  const comment = (node: SyntaxNode): string => textOf(go, node).replace(/^\/\/ ?/u, '').replace(/^\/\*([\s\S]*)\*\/$/u, '$1');
  for (const child of childrenOf(body)) {
    if (child.name === 'LineComment' || child.name === 'BlockComment') {
      // The go command's own test: `(?i)^[[:space:]]*(unordered )?output:`.
      if (/^\s*(?:unordered )?output:/iu.test(comment(child))) output = [child];
      else if (output.length > 0) output.push(child);
    } else if (/^[A-Z]/u.test(child.name)) lastStatementEnd = child.to;
  }
  const [first] = output;
  if (first === undefined || first.from <= lastStatementEnd) return null;
  const text = output.map(comment).join('\n');
  const prefix = /^\s*(unordered )?output:/iu.exec(text);
  return { mode: prefix?.[1] === undefined ? 'Output' : 'Unordered output', text: text.slice(prefix?.[0].length ?? 0).trim(), line: lineOf(go, first.from) };
}

/** `go test`'s rewrite of a subtest's name: white space becomes `_`; a name with a control character is refused. */
function rewrite(go: GoFile, name: string, at: SyntaxNode): string {
  if (/[\p{Cc}\p{Cf}]/u.test(name.replace(/\s/gu, ''))) refuse('unsupported-feature', `${go.file} line ${String(lineOf(go, at.from))} names a subtest with a character go test escapes`);
  return name.replace(/\s/gu, '_');
}

/** A table a loop ranges over: each row's value for a struct field, or each literal key of a map. */
interface Table {
  readonly rows: readonly SyntaxNode[];
  readonly struct: readonly string[] | null;
  readonly map: boolean;
}

function structFields(go: GoFile, type: SyntaxNode | null): string[] | null {
  let struct = type?.name === 'StructType' ? type : null;
  // A struct type declared at the top of the same file, by name.
  if (type?.name === 'TypeName') {
    const wanted = textOf(go, type);
    for (const decl of go.tree.topNode.getChildren('TypeDecl')) {
      for (const spec of [...decl.getChildren('TypeSpec'), ...(decl.getChild('SpecList')?.getChildren('TypeSpec') ?? [])]) {
        const name = spec.getChild('DefName');
        if (name !== null && textOf(go, name) === wanted && spec.getChild('TypeParams') === null) struct = spec.getChild('StructType');
      }
    }
  }
  if (struct === null) return null;
  const fields: string[] = [];
  for (const decl of struct.getChild('StructBody')?.getChildren('FieldDecl') ?? []) {
    const names = decl.getChildren('FieldName').map((n) => textOf(go, n));
    if (names.length === 0) fields.push(textOf(go, expressions(decl).at(-1) ?? decl).replace(/^\*/u, '').replace(/^.*\./u, ''));
    else fields.push(...names);
  }
  return fields;
}

/** The table a composite literal is, where its type is written beside it. */
function tableOf(go: GoFile, literal: SyntaxNode | null | undefined): Table | null {
  if (literal?.name !== 'TypedLiteral') return null;
  const [type, value] = expressions(literal);
  if (type === undefined || value?.name !== 'LiteralValue') return null;
  const rows = value.getChildren('Element');
  if (type.name === 'SliceType' || type.name === 'ArrayType') return { rows, struct: structFields(go, expressions(type).at(-1) ?? null), map: false };
  if (type.name === 'MapType') return { rows, struct: structFields(go, expressions(type).at(-1) ?? null), map: true };
  return null;
}

/** The composite literal a name is bound to by a declaration earlier in the same function body, or null. */
function boundLiteral(go: GoFile, name: string, use: SyntaxNode, body: SyntaxNode): SyntaxNode | null {
  let found: SyntaxNode | null = null;
  const visit = (node: SyntaxNode): void => {
    for (const child of childrenOf(node)) {
      if (child.from >= use.from) return;
      if (child.name === 'FunctionLiteral') continue;
      if (child.name === 'VarDecl' || child.name === 'VarSpec') {
        const parts = expressions(child);
        const names = parts.filter((p) => p.name === 'DefName');
        const values = parts.filter((p) => p.name !== 'DefName' && p.name !== 'VarSpec' && p.name !== 'SpecList');
        const index = names.findIndex((n) => textOf(go, n) === name);
        if (index >= 0 && names.length === values.length) found = values[index] ?? null;
        else if (index >= 0) found = null;
      }
      visit(child);
    }
  };
  visit(body);
  // A table assigned to again, or appended to, holds rows the literal does not.
  const seen = { assigned: false };
  const again = (node: SyntaxNode): void => {
    for (const child of childrenOf(node)) {
      if (child.name === 'Assignment' || child.name === 'IncDecStatement') {
        const target = expressions(child)[0];
        if (target !== undefined && flatText(go, target).split(/[.[]/u)[0] === name) seen.assigned = true;
      }
      if (child.name === 'UnaryExp' && textOf(go, child).replace(/\s/gu, '') === `&${name}`) seen.assigned = true;
      again(child);
    }
  };
  again(body);
  return seen.assigned ? null : found;
}

/** The literal string a row of `table` holds for `field` (null field: the row's map key), or undefined. */
function rowValue(go: GoFile, table: Table, row: SyntaxNode, field: string | null): string | undefined {
  if (field === null) {
    if (!table.map) return undefined;
    const key = row.getChild('Key');
    return stringValue(go, key === null ? null : expressions(key)[0]);
  }
  const value = table.map ? expressions(row).at(-1) : expressions(row)[0];
  if (value?.name !== 'LiteralValue') return undefined;
  const elements = value.getChildren('Element');
  const keyed = elements.filter((e) => e.getChild('Key') !== null);
  if (keyed.length > 0) {
    const element = keyed.find((e) => textOf(go, e.getChild('Key') ?? e) === field);
    return element === undefined ? undefined : stringValue(go, expressions(element).at(-1));
  }
  const index = table.struct?.indexOf(field) ?? -1;
  return index < 0 ? undefined : stringValue(go, expressions(elements[index] ?? value)[0]);
}

interface Scope {
  /** The test values in scope, by name, and their kind. */
  readonly values: ReadonlyMap<string, string>;
  /** The top-level function this code is in, for a marker's owner. */
  readonly owner: string;
}

/** Reads one Go file. `test` is whether it is a test file, whose cases are read; a source file yields only its assertions and markers. */
export function readGoFile(go: GoFile, test: boolean): GoTestFile {
  const names = importNames(go);
  const cases: string[] = [];
  const topLevel: string[] = [];
  const assertions: Array<{ line: number; operator: string; args: string[] }> = [];
  const skips: string[] = [];
  const pkg = textOf(go, go.tree.topNode.getChild('PackageClause')?.getChild('DefName') ?? go.tree.topNode);
  const at = (node: SyntaxNode): string => `${go.file} line ${String(lineOf(go, node.from))}`;

  /**
   * The `if` conditions enclosing `node` inside `fn`, outermost first, an
   * `else` branch's negated, each after the statement the `if` runs before
   * its condition, which decides what the condition sees (R51 review,
   * codex-4); and the innermost condition's node.
   */
  const guards = (node: SyntaxNode, fn: SyntaxNode): { texts: string[]; innermost: SyntaxNode | null } => {
    const out: string[] = [];
    let innermost: SyntaxNode | null = null;
    for (let child = node, parent = node.parent; parent !== null && !same(parent, fn); child = parent, parent = parent.parent) {
      if (parent.name !== 'IfStatement') continue;
      const parts = expressions(parent);
      const blockIndex = parts.findIndex((p) => p.name === 'Block');
      const condition = parts[blockIndex - 1];
      const init = blockIndex >= 2 ? parts[blockIndex - 2] : undefined;
      if (condition === undefined || same(child, condition) || (init !== undefined && same(child, init))) continue;
      const text = flatText(go, condition);
      const before = init === undefined ? '' : `${flatText(go, init)}; `;
      innermost ??= condition;
      const then = parts[blockIndex];
      if (then !== undefined && same(child, then)) out.unshift(`${before}${text}`);
      else if (child.from > (parts[blockIndex]?.to ?? 0)) out.unshift(`${before}!(${text})`);
    }
    return { texts: out, innermost };
  };

  /**
   * What an assertion is about, which a weakened one keeps: the left side of
   * the innermost guard where that is a comparison (`got` in `got != want`),
   * else the whole guard, else the call's first argument. Two assertions are
   * paired by it, so a changed condition reads as weakened, not as removed.
   */
  const subjectOf = (guard: SyntaxNode | null, first: SyntaxNode | undefined): string => {
    if (guard !== null) {
      const parts = childrenOf(guard);
      const left = parts[0];
      return guard.name === 'BinaryExp' && parts[1]?.name === 'CompareOp' && left !== undefined ? flatText(go, left) : flatText(go, guard);
    }
    return first === undefined ? '' : flatText(go, first);
  };

  /** The case names a `Run` call makes: one for a literal, one per row for a table field or key. Refuses any other. */
  const subtestNames = (call: SyntaxNode, nameArg: SyntaxNode, fn: SyntaxNode, body: SyntaxNode): string[] => {
    const literal = stringValue(go, nameArg);
    const loops: SyntaxNode[] = [];
    for (let p = call.parent; p !== null && !same(p, fn); p = p.parent) if (LOOPS.has(p.name)) loops.push(p);
    if (literal !== undefined) {
      if (loops.length > 0) refuse('unsupported-feature', `${at(call)}: a subtest named ${JSON.stringify(literal)} inside a loop runs a number of times the parse cannot count`);
      return [rewrite(go, literal, nameArg)];
    }
    // A field of the loop's value (`c.name`), or the loop's key (`name`), over a table literal.
    const [loop, ...outer] = loops;
    const range = loop?.getChild('RangeClause');
    if (loop === undefined || range === null || range === undefined || outer.length > 0) {
      refuse('unsupported-feature', `${at(call)}: a subtest's name '${flatText(go, nameArg)}' is not a literal or a field of a table the parse can read`);
    }
    const bound = expressions(range).filter((p) => p.name === 'DefName' || p.name === 'VariableName');
    const over = expressions(range).at(-1);
    const [keyVar, valueVar] = bound.slice(0, bound.length - (over !== undefined && bound.includes(over) ? 1 : 0)).map((n) => textOf(go, n));
    let table: Table | null = null;
    if (over?.name === 'TypedLiteral') table = tableOf(go, over);
    else if (over?.name === 'VariableName') table = tableOf(go, boundLiteral(go, textOf(go, over), range, body));
    let field: string | null | undefined;
    if (nameArg.name === 'VariableName' && table?.map === true && textOf(go, nameArg) === keyVar) field = null;
    else if (nameArg.name === 'SelectorExpr') {
      const [base, member] = expressions(nameArg);
      if (base?.name === 'VariableName' && textOf(go, base) === valueVar && member !== undefined) field = textOf(go, member);
    }
    if (table === null || field === undefined) {
      refuse('unsupported-feature', `${at(call)}: a subtest's name '${flatText(go, nameArg)}' is not a literal or a field of a table the parse can read`);
    }
    return table.rows.map((row) => {
      const value = rowValue(go, table, row, field);
      if (value === undefined) refuse('unsupported-feature', `${at(row)}: a row of the table names its subtest with something other than a literal`);
      return rewrite(go, value, row);
    });
  };

  /** Records the subtests under `prefix` that `fn`'s body makes on the test values in `scope`. */
  const walkSubtests = (fn: SyntaxNode, scope: Scope, prefix: string | null, used: Map<string, number>): void => {
    const body = fn.getChild('Block');
    if (body === null) return;
    const visit = (node: SyntaxNode): void => {
      for (const child of childrenOf(node)) {
        if (child.name === 'CallExpr') {
          const [callee, args] = expressions(child);
          const [receiver, member] = callee?.name === 'SelectorExpr' ? expressions(callee) : [];
          if (receiver?.name === 'VariableName' && scope.values.has(textOf(go, receiver)) && member !== undefined && textOf(go, member) === 'Run' && args !== undefined) {
            const [nameArg, fnArg] = expressions(args);
            if (nameArg === undefined) refuse('unsupported-feature', `${at(child)}: a subtest started with no name`);
            if (prefix === null) refuse('unsupported-feature', `${at(child)}: a subtest started outside a test function cannot be named`);
            for (const name of subtestNames(child, nameArg, fn, body)) {
              const seen = used.get(name) ?? 0;
              used.set(name, seen + 1);
              const unique = seen === 0 ? name : `${name}#${String(seen).padStart(2, '0')}`;
              const qualified = `${prefix}/${unique}`;
              cases.push(qualified);
              if (fnArg?.name === 'FunctionLiteral') walkSubtests(fnArg, { values: new Map([...scope.values, ...testValuesOf(go, fnArg, names.testing)]), owner: scope.owner }, qualified, new Map());
            }
            continue;
          }
        }
        if (child.name === 'FunctionLiteral') continue;
        visit(child);
      }
    };
    visit(body);
  };

  /**
   * Whether `name` is the key of a composite literal's element that names a
   * field (`{t: "hello"}`), not a value: a bare name as the key of any
   * literal whose type is not written as a map. A literal of a named map type
   * keyed by the test value is read as a field name too, which the record of
   * R51 names as the one form this lets through.
   */
  const fieldKey = (name: SyntaxNode): boolean => {
    const key = name.parent;
    if (key?.name !== 'Key' || childrenOf(key).length !== 1) return false;
    const literal = key.parent?.parent;
    const typed = literal?.parent;
    return !(typed?.name === 'TypedLiteral' && typed.firstChild?.name === 'MapType');
  };

  /**
   * Records `sel` as a marker where it names a way out of a test, called or
   * not (R51 review, gemini-5): `os.Exit`, `runtime.Goexit` or `syscall.Exit`
   * by reference, which a value or parentheses carry as well as a call; or a
   * skip on a receiver that is not a test value in scope, such as a helper's
   * interface, in a file that is a test file or imports testing.
   */
  const marker = (sel: SyntaxNode, owner: string, values: ReadonlyMap<string, string>): void => {
    const [base, member] = expressions(sel);
    if (base === undefined || member === undefined) return;
    const method = textOf(go, member);
    const local = base.name === 'VariableName' ? textOf(go, base) : null;
    const exits = local !== null && ((names.os.has(local) && method === 'Exit') || (names.runtime.has(local) && method === 'Goexit') || (names.syscall.has(local) && method === 'Exit'));
    const skipped = SKIPS.has(method) && (local === null || !values.has(local)) && (test || names.testing.size > 0);
    if (exits || skipped) skips.push(`${flatText(go, sel)}: ${owner}`);
  };

  /** Reads `fn`'s assertions and markers, then those of every function literal in it, under the test values in scope. */
  const walkCalls = (fn: SyntaxNode, scope: Scope): void => {
    const body = fn.getChild('Block');
    if (body === null) return;
    const visit = (node: SyntaxNode): void => {
      for (const child of childrenOf(node)) {
        if (child.name === 'FunctionLiteral') {
          const own = testValuesOf(go, child, names.testing);
          // A parameter that takes a test value's name and is not one hides it (R51 review, gemini-1).
          for (const { names: declared } of parameters(go, child.getChild('Parameters'))) {
            for (const name of declared) {
              if (scope.values.has(name) && !own.has(name)) refuse('unsupported-feature', `${at(child)}: a parameter declares the test value '${name}' again, so which calls are on it cannot be read`);
            }
          }
          walkCalls(child, { values: new Map([...scope.values, ...own]), owner: scope.owner });
          continue;
        }
        if (child.name === 'DefName' && scope.values.has(textOf(go, child))) {
          refuse('unsupported-feature', `${at(child)}: the name of the test value '${textOf(go, child)}' is declared again, so which calls are on it cannot be read`);
        }
        if (child.name === 'VariableName' && scope.values.has(textOf(go, child))) {
          const parent = child.parent;
          if (parent?.name === 'SelectorExpr' && parent.firstChild?.from === child.from) {
            // A method of the test value taken as a value runs where the parse cannot see (R51 review, codex-2).
            const outer = parent.parent;
            const called = outer?.name === 'CallExpr' && outer.firstChild !== null && same(outer.firstChild, parent);
            // A benchmark's iteration count is a field, not a method.
            const field = scope.values.get(textOf(go, child)) === 'B' && textOf(go, parent.lastChild ?? parent) === 'N';
            if (!called && !field) refuse('unsupported-feature', `${at(child)}: the test value's method '${flatText(go, parent)}' is taken without being called, so whether it runs cannot be read`);
          } else if (parent?.name !== 'Arguments' && !fieldKey(child)) {
            refuse('unsupported-feature', `${at(child)}: the test value '${textOf(go, child)}' is used where the parse cannot follow it`);
          }
        }
        if (child.name === 'SelectorExpr') marker(child, scope.owner, scope.values);
        if (child.name === 'CallExpr') call(child, fn, scope);
        visit(child);
      }
    };
    visit(body);
  };

  const call = (node: SyntaxNode, fn: SyntaxNode, scope: Scope): void => {
    const [callee, args] = expressions(node);
    if (callee === undefined) return;
    const argList = args === undefined ? [] : expressions(args);
    const line = lineOf(go, node.from);
    const enclosing = guards(node, fn);
    const guard = enclosing.texts.join(' && ') || 'true';
    if (callee.name === 'SelectorExpr') {
      const [receiver, member] = expressions(callee);
      const method = member === undefined ? '' : textOf(go, member);
      const base = receiver?.name === 'VariableName' ? textOf(go, receiver) : '';
      if (scope.values.has(base)) {
        if (FAILS.has(method)) assertions.push({ line, operator: method, args: [subjectOf(enclosing.innermost, argList[0]), guard, ...argList.map((a) => flatText(go, a))] });
        if (SKIPS.has(method)) skips.push(`${base}.${method}: ${scope.owner}`);
        return;
      }
    }
    const handed = argList.some((a) => a.name === 'VariableName' && scope.values.has(textOf(go, a)));
    if (handed) {
      const rest = argList.filter((a) => !(a.name === 'VariableName' && scope.values.has(textOf(go, a))));
      assertions.push({ line, operator: flatText(go, callee), args: [subjectOf(enclosing.innermost, rest[0]), guard, ...rest.map((a) => flatText(go, a))] });
    }
  };

  /**
   * A declaration outside every function: its function literals are read as
   * functions are, and a way out it names is a marker of the package
   * (`var stop = os.Exit`).
   */
  const walkPackageLevel = (decl: SyntaxNode): void => {
    const owner = `package ${pkg}`;
    const visit = (node: SyntaxNode): void => {
      for (const child of childrenOf(node)) {
        if (child.name === 'FunctionLiteral') {
          const scope: Scope = { values: testValuesOf(go, child, names.testing), owner };
          walkCalls(child, scope);
          if (scope.values.size > 0) walkSubtests(child, scope, null, new Map());
          continue;
        }
        if (child.name === 'SelectorExpr') marker(child, owner, new Map());
        visit(child);
      }
    };
    visit(decl);
  };

  /**
   * Records `decl` as go test does by its name and signature, which it reads
   * without resolving the import: a test, a fuzz test, an example (with its
   * output as its assertion), `TestMain` as a marker whatever its parameter's
   * spelling, or nothing. A test or fuzz test the go command would run whose
   * test value the parse cannot tell is testing's is refused. Returns the
   * prefix its subtests are named under: the test's name, null for a fuzz
   * test, undefined for anything else.
   */
  const recordTopLevel = (decl: SyntaxNode, name: string): string | null | undefined => {
    const params = parameters(go, decl.getChild('Parameters'));
    const kinds = params.map((p) => testKind(go, p.type, names.testing));
    // A result list is a second `Parameters`; a single result type is any other node beside the name, the list and the body.
    const results = decl.getChildren('Parameters').length > 1 || expressions(decl).some((c) => !['DefName', 'Parameters', 'Block', 'TypeParams'].includes(c.name));
    const one = params.length === 1 && (params[0]?.names.length ?? 0) <= 1 && !results;
    const type = params[0]?.type;
    if (name === 'TestMain' && !(one && goReadsAs(go, type, 'T'))) {
      skips.push(`TestMain: package ${pkg}`);
      return undefined;
    }
    for (const [prefix, kind] of [['Test', 'T'], ['Fuzz', 'F']] as const) {
      if (isTestName(name, prefix) && one && goReadsAs(go, type, kind) && kinds[0] !== kind) {
        refuse('unsupported-feature', `${at(decl)}: ${name}'s parameter is a ${type === undefined ? '' : flatText(go, type)} that go test runs as a test, and the parse cannot tell it is testing's`);
      }
    }
    const isTest = isTestName(name, 'Test') && one && kinds[0] === 'T';
    const isFuzz = isTestName(name, 'Fuzz') && one && kinds[0] === 'F';
    const output = isTestName(name, 'Example') && params.length === 0 && !results ? exampleOutput(go, decl.getChild('Block')) : null;
    if (!isTest && !isFuzz && output === null) return undefined;
    topLevel.push(name);
    cases.push(name);
    if (output !== null) assertions.push({ line: output.line, operator: output.mode, args: [name, 'true', output.text] });
    return isTest ? name : isFuzz ? null : undefined;
  };

  for (const decl of childrenOf(go.tree.topNode)) {
    if (decl.name !== 'FunctionDecl' && decl.name !== 'MethodDecl') {
      if (decl.name !== 'PackageClause' && decl.name !== 'ImportDecl') walkPackageLevel(decl);
      continue;
    }
    const name = nameOf(go, decl) ?? '(anonymous)';
    const values = testValuesOf(go, decl, names.testing);
    const scope: Scope = { values, owner: name };
    walkCalls(decl, scope);
    const prefix = test && decl.name === 'FunctionDecl' && decl.getChild('TypeParams') === null ? recordTopLevel(decl, name) : undefined;
    // A helper's subtests cannot be named, so a `Run` in one is refused (R51 review, gemini-8).
    if (prefix !== undefined || values.size > 0) walkSubtests(decl, scope, prefix ?? null, new Map());
  }
  return { cases, topLevel, assertions, skips };
}
