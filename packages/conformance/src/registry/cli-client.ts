/**
 * The CLI is a client, and nothing of the runtime runs in its process (I9,
 * D-P9-07). Since R133 the CLI also starts the host program, as a process of
 * its own, for `init` and `host`; that is a way to start it and must hold
 * none of it. So the CLI's source may name a workspace package only for its
 * types, which the compiler erases: no value import, no side-effect import,
 * no re-export of a value, no `import()`, and no `require()`. Resolving a
 * package's manifest to find the program to start loads none of its code,
 * and is not an import.
 */
import ts from 'typescript';
import { packageProgram, sourceFilesOutsideProgram } from '../kit/scan.js';
import { workspacePackages, workspaceRelative } from '../kit/workspace.js';

/** The scope every workspace package is named under. */
const SCOPE = '@olympus-ai/';

function inScope(node: ts.Node | undefined): string | null {
  return node !== undefined && ts.isStringLiteralLike(node) && node.text.startsWith(SCOPE) ? node.text : null;
}

/** Whether an import declaration brings in nothing but types, so the compiler erases it whole. */
function typeOnly(clause: ts.ImportClause | undefined): boolean {
  if (clause === undefined) return false;
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true;
  if (clause.name !== undefined) return false;
  const bindings = clause.namedBindings;
  if (bindings === undefined || ts.isNamespaceImport(bindings)) return false;
  return bindings.elements.length > 0 && bindings.elements.every((e) => e.isTypeOnly);
}

/** Every place in `sf` that loads code from a workspace package at run time, as `line: what`. */
export function codeImports(sf: ts.SourceFile): string[] {
  const hits: string[] = [];
  const at = (node: ts.Node): string => String(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const name = inScope(node.moduleSpecifier);
      if (name !== null && !typeOnly(node.importClause)) hits.push(`${at(node)}: imports code from ${name}`);
    } else if (ts.isExportDeclaration(node)) {
      const name = inScope(node.moduleSpecifier);
      const types = node.isTypeOnly || (node.exportClause !== undefined && ts.isNamedExports(node.exportClause) && node.exportClause.elements.length > 0 && node.exportClause.elements.every((e) => e.isTypeOnly));
      if (name !== null && !types) hits.push(`${at(node)}: re-exports code from ${name}`);
    } else if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
      const name = inScope(node.moduleReference.expression);
      if (name !== null) hits.push(`${at(node)}: requires ${name}`);
    } else if (ts.isCallExpression(node)) {
      const name = inScope(node.arguments[0]);
      const callee = node.expression;
      if (name !== null && callee.kind === ts.SyntaxKind.ImportKeyword) hits.push(`${at(node)}: loads ${name} with import()`);
      if (name !== null && ts.isIdentifier(callee) && callee.text === 'require') hits.push(`${at(node)}: loads ${name} with require()`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** What the detector must find, each line a way of loading the API's code; a detector that misses one is no check. */
const SEEDED = [
  "import { createApiServer } from '@olympus-ai/api';",
  "import api from '@olympus-ai/api';",
  "import * as api from '@olympus-ai/api';",
  "import '@olympus-ai/api';",
  "import { type RunView, createApiServer } from '@olympus-ai/api';",
  "export { createApiServer } from '@olympus-ai/api';",
  "export * from '@olympus-ai/api';",
  "import api = require('@olympus-ai/api');",
  "await import('@olympus-ai/api');",
  "require('@olympus-ai/api');",
];

/** What it must pass: types alone, and finding the host program by its manifest. */
const ALLOWED = [
  "import type { RunView } from '@olympus-ai/api';",
  "import { type RunView, type CreatedRun } from '@olympus-ai/api';",
  "export type { RunView } from '@olympus-ai/api';",
  "const manifest = import.meta.resolve('@olympus-ai/api/package.json');",
];

export function assertCliImportsNoApiCode(): void {
  for (const line of SEEDED) {
    if (codeImports(ts.createSourceFile('seeded.ts', line, ts.ScriptTarget.Latest, true)).length !== 1) throw new Error(`I9: the import scan does not find the code loaded by: ${line}`);
  }
  for (const line of ALLOWED) {
    const hits = codeImports(ts.createSourceFile('allowed.ts', line, ts.ScriptTarget.Latest, true));
    if (hits.length > 0) throw new Error(`I9: the import scan refuses what loads no code: ${line}`);
  }
  const pkg = workspacePackages().find((p) => p.name === 'olympus-ai');
  if (pkg === undefined) throw new Error('I9: the CLI package is not in the workspace');
  const omitted = sourceFilesOutsideProgram(pkg);
  if (omitted.length > 0) throw new Error(`I9: the CLI's tsconfig leaves source files out of its program, where this scan cannot see them\n  ${omitted.join('\n  ')}`);
  const sources = packageProgram(pkg).files.filter((f) => workspaceRelative(f.fileName).startsWith('packages/cli/src/'));
  if (sources.length === 0) throw new Error('I9: the CLI has no source files in its program');
  const hits = sources.flatMap((sf) => codeImports(sf).map((hit) => `${workspaceRelative(sf.fileName)}:${hit}`));
  if (hits.length > 0) throw new Error(`I9: the CLI loads code from a workspace package, so the runtime runs in the client's process\n  ${hits.join('\n  ')}`);
}
