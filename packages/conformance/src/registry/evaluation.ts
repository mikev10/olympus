/**
 * The registry's evaluation reads reports no code from the change could have
 * written (R81, #298).
 *
 * `test/registry.test.ts` reads every shard's and every suite's report and
 * decides what counts. Code that ran before it on the same runner, or inside
 * it, could rewrite a report before it is read, and an application package
 * is code a pull request can change without touching a gate path. So three
 * things hold, and this entry fails when any one stops holding:
 *
 * - its configuration, `vitest.config.registry.ts`, names no setup file, no
 *   plugin, and no alias: a sibling package is reachable from this package
 *   only through the alias (D-F3-04), so without one a value import of it
 *   fails to resolve instead of running;
 * - every module it loads at start, followed through each static value
 *   import and each `import()` outside a function, is a file of this package
 *   or a dependency that is not a workspace package;
 * - the CI job that runs it runs nothing before it: no step but the install
 *   of this package and the evaluation itself, and no dependency cache
 *   another job could have saved.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { conformanceRoot, toPosix, workspacePackages, workspaceRoot } from '../kit/workspace.js';

/** The evaluation's configuration, relative to the conformance package. */
export const REGISTRY_CONFIG = 'vitest.config.registry.ts';

/** The CI job that evaluates the registry, by its key in the workflow. */
export const REGISTRY_JOB = 'registry';

/** The one install the registry job may run. */
export const REGISTRY_INSTALL = 'pnpm install --frozen-lockfile --filter @olympus-ai/conformance';

/** The evaluation command, as the registry job runs it. */
export const REGISTRY_EVALUATION = `pnpm --filter @olympus-ai/conformance exec vitest run --config ${REGISTRY_CONFIG} --reporter=verbose`;

/** Actions the registry job may use: the checkout, the toolchain, and the downloads of the reports. */
const ALLOWED_ACTIONS = ['actions/checkout@', 'pnpm/action-setup@', 'actions/setup-node@', 'actions/download-artifact@'];

/** Configuration keys that load code before or beside the tests, or reach a sibling package. */
const LOADING_KEYS = ['globalSetup', 'setupFiles', 'alias', 'plugins', 'resolve', 'deps', 'server', 'environment', 'pool', 'poolOptions', 'execArgv'];

export interface EvaluationInputs {
  /** The conformance package root. */
  readonly conformanceDir: string;
  /** The CI workflow that runs the evaluation. */
  readonly workflowFile: string;
  /** Every workspace package's name. */
  readonly workspaceNames: readonly string[];
}

function realInputs(): EvaluationInputs {
  return {
    conformanceDir: conformanceRoot(),
    workflowFile: join(workspaceRoot(), '.github', 'workflows', 'ci.yml'),
    workspaceNames: workspacePackages().map((p) => p.name),
  };
}

/** Every problem with the evaluation's isolation; empty when it holds. */
export function evaluationProblems(inputs: EvaluationInputs = realInputs()): string[] {
  const problems: string[] = [];
  const configFile = join(inputs.conformanceDir, REGISTRY_CONFIG);
  if (!existsSync(configFile)) return [`${REGISTRY_CONFIG}: not found; the registry has no evaluation of its own`];
  const config = ts.createSourceFile(configFile, readFileSync(configFile, 'utf8'), ts.ScriptTarget.Latest, true);
  problems.push(...configProblems(config));
  const include = includedFiles(config);
  if (include.length === 0) problems.push(`${REGISTRY_CONFIG}: names no test file to include`);
  const roots = [configFile, ...include.map((file) => join(inputs.conformanceDir, file))];
  problems.push(...closureProblems(roots, inputs));
  problems.push(...workflowProblems(inputs.workflowFile));
  return problems;
}

/** Throws with every problem, or returns when the evaluation loads nothing from the change. */
export function assertEvaluationLoadsNoApplicationCode(inputs?: EvaluationInputs): void {
  const problems = evaluationProblems(inputs);
  if (problems.length > 0) {
    throw new Error(`I8: the registry's evaluation can load code a change wrote, or read reports after it ran\n  ${problems.join('\n  ')}`);
  }
}

function propertyName(node: ts.PropertyAssignment | ts.ShorthandPropertyAssignment | ts.MethodDeclaration): string | undefined {
  const name = node.name;
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

function configProblems(config: ts.SourceFile): string[] {
  const problems: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isMethodDeclaration(node)) {
      const name = propertyName(node);
      if (name !== undefined && LOADING_KEYS.includes(name)) problems.push(`${REGISTRY_CONFIG}: sets \`${name}\`, which loads code or reaches a sibling package`);
    }
    if (ts.isSpreadAssignment(node)) problems.push(`${REGISTRY_CONFIG}: spreads another object into its configuration, so what it sets cannot be read here`);
    ts.forEachChild(node, visit);
  };
  visit(config);
  return problems;
}

/** The string literals of the configuration's `include`. */
function includedFiles(config: ts.SourceFile): string[] {
  const files: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && propertyName(node) === 'include' && ts.isArrayLiteralExpression(node.initializer)) {
      for (const element of node.initializer.elements) if (ts.isStringLiteral(element)) files.push(element.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(config);
  return files;
}

/** An import or re-export the compiler erases: `import type`, `export type`, or one whose every named binding is `type`. */
function isTypeOnly(statement: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(statement)) {
    return statement.isTypeOnly || (statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause) && statement.exportClause.elements.every((e) => e.isTypeOnly));
  }
  const clause = statement.importClause;
  if (clause === undefined) return false; // a bare import runs the module
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true;
  if (clause.name !== undefined) return false;
  const bindings = clause.namedBindings;
  return bindings !== undefined && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((e) => e.isTypeOnly);
}

/** Whether `node` runs when its module loads: no function encloses it. */
function runsAtLoad(node: ts.Node): boolean {
  return ts.findAncestor(node.parent, ts.isFunctionLike) === undefined;
}

/** Every specifier the module loads when it loads, with a description of a load this check cannot follow. */
function loadedAtStart(file: ts.SourceFile): { specifiers: string[]; unreadable: string[] } {
  const specifiers: string[] = [];
  const unreadable: string[] = [];
  for (const statement of file.statements) {
    if (!(ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))) continue;
    const specifier = statement.moduleSpecifier;
    if (specifier === undefined || !ts.isStringLiteral(specifier) || isTypeOnly(statement)) continue;
    specifiers.push(specifier.text);
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && runsAtLoad(node)) {
      const [argument] = node.arguments;
      if (argument !== undefined && ts.isStringLiteralLike(argument)) specifiers.push(argument.text);
      else unreadable.push('an import() at load whose specifier is not a string literal');
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require' && runsAtLoad(node)) {
      unreadable.push('a require() at load');
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { specifiers, unreadable };
}

/** `./x.js` -> the `.ts` file the kit means, as vitest maps it. */
function resolveRelative(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier);
  const candidates = specifier.endsWith('.js') ? [`${base.slice(0, -3)}.ts`, base] : [base, `${base}.ts`, join(base, 'index.ts')];
  return candidates.find((candidate) => existsSync(candidate));
}

/** The package a bare specifier names: `@scope/name/sub` -> `@scope/name`. */
function packageOf(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
}

function closureProblems(roots: readonly string[], inputs: EvaluationInputs): string[] {
  const problems: string[] = [];
  const inside = `${toPosix(resolve(inputs.conformanceDir))}/`;
  const name = (file: string): string => toPosix(relative(inputs.conformanceDir, file));
  const seen = new Set<string>();
  const queue = [...roots];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    const key = toPosix(resolve(file));
    if (seen.has(key)) continue;
    seen.add(key);
    if (!key.startsWith(inside)) {
      problems.push(`${name(file)}: outside the conformance package, and the evaluation loads it`);
      continue;
    }
    if (!existsSync(file)) {
      problems.push(`${name(file)}: the evaluation loads it, and it is not there`);
      continue;
    }
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const { specifiers, unreadable } = loadedAtStart(source);
    for (const what of unreadable) problems.push(`${name(file)}: ${what}, which this check cannot follow`);
    for (const specifier of specifiers) {
      if (specifier.startsWith('.')) {
        const target = resolveRelative(file, specifier);
        if (target === undefined) problems.push(`${name(file)}: imports ${specifier}, which resolves to no file`);
        else queue.push(target);
      } else if (specifier.startsWith('/') || /^[A-Za-z]:/.test(specifier) || specifier.startsWith('file:')) {
        problems.push(`${name(file)}: imports ${specifier} by an absolute path`);
      } else if (inputs.workspaceNames.includes(packageOf(specifier)) || specifier.startsWith('@olympus-ai/')) {
        problems.push(`${name(file)}: imports ${specifier} as a value, and the evaluation would load application code`);
      }
    }
  }
  return problems;
}

/** The lines of one top-level job in a workflow, without its key line; undefined when it is absent. */
export function jobLines(workflow: string, job: string): string[] | undefined {
  const lines = workflow.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `  ${job}:`);
  if (start < 0) return undefined;
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(line) || /^\S/.test(line)) break;
    out.push(line);
  }
  return out;
}

function workflowProblems(workflowFile: string): string[] {
  if (!existsSync(workflowFile)) return [`${toPosix(workflowFile)}: not found`];
  const lines = jobLines(readFileSync(workflowFile, 'utf8'), REGISTRY_JOB);
  if (lines === undefined) return [`the workflow has no \`${REGISTRY_JOB}\` job`];
  const problems: string[] = [];
  const runs: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('#')) continue;
    const run = /^(?:- )?run:\s*(.*)$/.exec(line);
    if (run !== null) {
      const command = (run[1] ?? '').trim();
      if (command === '' || command.startsWith('|') || command.startsWith('>')) problems.push(`the \`${REGISTRY_JOB}\` job runs a script, and only its install and its evaluation may run`);
      else runs.push(command);
    }
    const uses = /^(?:- )?uses:\s*(\S+)/.exec(line);
    if (uses?.[1] !== undefined && !ALLOWED_ACTIONS.some((action) => uses[1]?.startsWith(action) === true)) {
      problems.push(`the \`${REGISTRY_JOB}\` job uses ${uses[1]}, which is not the checkout, the toolchain, or a report's download`);
    }
    if (/^cache(-dependency-path)?:/.test(line)) problems.push(`the \`${REGISTRY_JOB}\` job restores a dependency cache, which another job of the change could have saved`);
  }
  const extra = runs.filter((command) => command !== REGISTRY_INSTALL && command !== REGISTRY_EVALUATION);
  for (const command of extra) problems.push(`the \`${REGISTRY_JOB}\` job runs \`${command}\`, and only its install and its evaluation may run`);
  if (!runs.includes(REGISTRY_INSTALL)) problems.push(`the \`${REGISTRY_JOB}\` job does not install with \`${REGISTRY_INSTALL}\``);
  if (runs.at(-1) !== REGISTRY_EVALUATION) problems.push(`the \`${REGISTRY_JOB}\` job's last command is not the evaluation, \`${REGISTRY_EVALUATION}\``);
  return problems;
}
