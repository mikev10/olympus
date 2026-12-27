/**
 * The registry's evaluation reads reports no code from the change could have
 * written after they were handed over (R81, #298).
 *
 * `test/registry.test.ts` reads every shard's and every suite's report and
 * decides what counts. Code that ran before it on the same runner, or inside
 * it, could rewrite a report before it is read, and an application package
 * is code a pull request can change without touching a gate path. So three
 * things hold, and this entry fails when any one stops holding:
 *
 * - its configuration, `vitest.config.registry.ts`, is one literal handed to
 *   `defineConfig` that names the files to run and two timeouts and nothing
 *   else: no setup file, reporter, runner, plugin, or alias. A sibling package
 *   is reachable from this package only through the alias (D-F3-04), so
 *   without one a value import of it fails to resolve instead of running;
 * - every module it loads, followed through each static value import and
 *   each literal `import()` wherever it stands, is a file of this package or a
 *   dependency that is not a workspace package; a workspace package is
 *   imported as a value only inside a function, where it would fail to
 *   resolve if it ran; and nothing loads a module this check cannot follow;
 * - the CI job that runs it is read as an allow-list: the checkout, the
 *   toolchain with no cache, the install of this package, the reports'
 *   downloads into report directories, each shard's into its own, the step
 *   that reads GitHub's records of the jobs (R108) after every download, and
 *   the evaluation last, with no environment, shell, or setting that changes
 *   what runs them. The job's permissions are read-only, and the records
 *   step alone is given the token;
 * - the file that step runs imports only Node's own modules, so it loads
 *   nothing a change to an application package could write either.
 *
 * It is a check on files a change cannot edit without the gate-change label,
 * so what it catches is drift in them, not an attack through them.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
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

/** The step that reads GitHub's records of the jobs, before the evaluation (R108). */
export const REGISTRY_RECORDS = 'node packages/conformance/src/kit/job-records.ts';

/** That file, relative to the conformance package. */
const RECORDS_SCRIPT = 'src/kit/job-records.ts';

/** The one environment a step may set: the records step's token. */
const RECORDS_ENV: ReadonlyMap<string, string> = new Map([['GH_TOKEN', '${{ github.token }}']]);

/** The registry job's permissions, exactly: read the code, the runs, and the jobs' annotations. */
const PERMISSIONS: ReadonlyMap<string, string> = new Map([
  ['contents', 'read'],
  ['actions', 'read'],
  ['checks', 'read'],
]);

/** The artifact pattern of the shard reports, and where they land. */
export const SHARD_PATTERN = 'registry-shard-*';
const SHARD_PATH = 'packages/conformance/.conformance/registry';

/** The only `if` a job or step of the registry job may carry. */
const NOT_CANCELLED = '${{ !cancelled() }}';

/** Each action the registry job may use, and the inputs it may be given. */
const ACTIONS: ReadonlyArray<{ readonly prefix: string; readonly inputs: readonly string[] }> = [
  { prefix: 'actions/checkout@', inputs: [] },
  { prefix: 'pnpm/action-setup@', inputs: [] },
  { prefix: 'actions/setup-node@', inputs: ['node-version'] },
  { prefix: 'actions/download-artifact@', inputs: ['pattern', 'path', 'merge-multiple'] },
];

const JOB_KEYS = ['name', 'if', 'needs', 'runs-on', 'timeout-minutes', 'permissions', 'steps'];
const STEP_KEYS = ['name', 'id', 'if', 'uses', 'with', 'env', 'run', 'continue-on-error'];
const WORKFLOW_KEYS_THAT_RUN = ['env', 'defaults'];

/** The configuration's keys: `test`, and under it the files and the timeouts. */
const CONFIG_TEST_KEYS = ['include', 'testTimeout', 'hookTimeout'];

/** A download lands in a package's report directory, or in the shard reports'. */
const REPORT_DIR = /^packages\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\/\.conformance(?:\/registry)?$/u;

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
  const read = readConfig(config);
  problems.push(...read.problems);
  if (read.include.length === 0) problems.push(`${REGISTRY_CONFIG}: names no test file to include`);
  const roots = [configFile, ...read.include.map((file) => join(inputs.conformanceDir, file))];
  problems.push(...closureProblems(roots, inputs));
  problems.push(...recordsScriptProblems(join(inputs.conformanceDir, RECORDS_SCRIPT)));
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

/**
 * The configuration, read as an allow-list: an import of `defineConfig` from
 * `vitest/config`, and a default export of `defineConfig` called on one object
 * literal holding `test`, which holds `include` (file names) and the two
 * timeouts (numbers). Anything else is a problem, however harmless, because a
 * check that has to know which settings load code can always miss one.
 */
function readConfig(config: ts.SourceFile): { problems: string[]; include: string[] } {
  const problems: string[] = [];
  const include: string[] = [];
  const refuse = (what: string): void => {
    problems.push(`${REGISTRY_CONFIG}: ${what}; it may hold only \`test\` with ${CONFIG_TEST_KEYS.map((k) => `\`${k}\``).join(', ')}`);
  };
  let exported = false;
  for (const statement of config.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const named = clause?.namedBindings;
      const onlyDefineConfig =
        ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === 'vitest/config' && clause?.name === undefined
        && named !== undefined && ts.isNamedImports(named) && named.elements.length === 1 && named.elements[0]?.name.text === 'defineConfig'
        && named.elements[0].propertyName === undefined;
      if (!onlyDefineConfig) refuse(`imports ${statement.moduleSpecifier.getText(config)} as something other than \`defineConfig\` from vitest/config`);
      continue;
    }
    if (ts.isExportAssignment(statement) && !exported) {
      exported = true;
      const call = statement.expression;
      const [argument, extra] = ts.isCallExpression(call) ? call.arguments : [];
      if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || call.expression.text !== 'defineConfig' || argument === undefined || extra !== undefined || !ts.isObjectLiteralExpression(argument)) {
        refuse('exports something other than `defineConfig` called on one object literal');
        continue;
      }
      for (const property of argument.properties) {
        const name = literalName(property);
        if (name !== 'test' || !ts.isPropertyAssignment(property) || !ts.isObjectLiteralExpression(property.initializer)) {
          refuse(name === undefined ? 'holds a property this check cannot read' : `sets \`${name}\``);
          continue;
        }
        for (const setting of property.initializer.properties) {
          const key = literalName(setting);
          if (key === undefined || !ts.isPropertyAssignment(setting)) {
            refuse('holds a property this check cannot read');
          } else if (!CONFIG_TEST_KEYS.includes(key)) {
            refuse(`sets \`${key}\``);
          } else if (key === 'include') {
            const files = ts.isArrayLiteralExpression(setting.initializer) ? setting.initializer.elements : undefined;
            for (const element of files ?? []) {
              if (ts.isStringLiteral(element) && /^[\w./-]+$/u.test(element.text) && !element.text.includes('..')) include.push(element.text);
              else refuse(`\`include\` holds an entry that is not a file name in the package (${element.getText(config)}); name each file, not a pattern`);
            }
            if (files === undefined) refuse('`include` is not a list of file names');
          } else if (!ts.isNumericLiteral(setting.initializer)) {
            refuse(`\`${key}\` is not a number`);
          }
        }
      }
      continue;
    }
    refuse(`holds a statement this check cannot read (${ts.SyntaxKind[statement.kind]})`);
  }
  if (!exported) refuse('exports no configuration');
  return { problems, include };
}

/** A property's name when it is written as a plain name or a string, and undefined for anything computed, spread, or accessed. */
function literalName(node: ts.ObjectLiteralElementLike): string | undefined {
  if (ts.isSpreadAssignment(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) return undefined;
  const name = node.name;
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

/** An import or re-export the compiler erases: `import type`, `export type`, or one whose every named binding is `type`. */
function isTypeOnly(statement: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(statement)) {
    if (statement.isTypeOnly) return true;
    const clause = statement.exportClause;
    // `export {} from` names nothing and still runs the module.
    return clause !== undefined && ts.isNamedExports(clause) && clause.elements.length > 0 && clause.elements.every((e) => e.isTypeOnly);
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

interface Load {
  readonly specifier: string;
  /** Whether it is loaded when the module is, rather than only if a function runs. */
  readonly atLoad: boolean;
  /** An `import.meta.glob` pattern, `./<directory>/*.ts`, rather than one module: every file it matches is loaded (R121). */
  readonly glob?: true;
}

/** The one glob pattern this check can expand: every `.ts` file directly inside one directory, named relative to the file. */
const GLOB_PATTERN = /^(\.\/(?:[\w-]+\/)+)\*\.ts$/u;

/** `import.meta.glob(...)`, which vitest compiles into an import of every file its pattern matches. */
function isImportGlob(node: ts.CallExpression): boolean {
  const callee = node.expression;
  return ts.isPropertyAccessExpression(callee) && callee.name.text === 'glob'
    && ts.isMetaProperty(callee.expression) && callee.expression.keywordToken === ts.SyntaxKind.ImportKeyword && callee.expression.name.text === 'meta';
}

/**
 * Every module the file can load, with a description of each load this check
 * cannot follow. `everywhere` counts a computed `import()` inside a function
 * too, for a file that may load nothing it has not named.
 */
function loadsOf(file: ts.SourceFile, everywhere = false): { loads: Load[]; unreadable: string[] } {
  const loads: Load[] = [];
  const unreadable: string[] = [];
  for (const statement of file.statements) {
    if (!(ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))) continue;
    const specifier = statement.moduleSpecifier;
    if (specifier === undefined || !ts.isStringLiteral(specifier) || isTypeOnly(statement)) continue;
    loads.push({ specifier: specifier.text, atLoad: true });
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      // Followed wherever it stands: a function can be called at load, and a
      // relative module needs no alias to resolve (codex-3).
      const [argument] = node.arguments;
      const atLoad = runsAtLoad(node);
      if (argument !== undefined && ts.isStringLiteralLike(argument)) loads.push({ specifier: argument.text, atLoad });
      else if (atLoad) unreadable.push('an import() at load whose specifier is not a string literal');
      else if (everywhere) unreadable.push('an import() whose specifier is not a string literal');
    }
    if (ts.isCallExpression(node) && isImportGlob(node)) {
      // A glob is followed only where its pattern is a literal this check can
      // expand, so no file it loads goes unread (R121).
      const [argument] = node.arguments;
      const atLoad = runsAtLoad(node);
      if (argument !== undefined && ts.isStringLiteralLike(argument) && GLOB_PATTERN.test(argument.text)) loads.push({ specifier: argument.text, atLoad, glob: true });
      else unreadable.push('an import.meta.glob whose pattern is not a literal ./<directory>/*.ts');
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
      unreadable.push('a require() call');
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { loads, unreadable };
}

/** The records step's file loads Node's own modules and nothing else, at load or later. */
function recordsScriptProblems(file: string): string[] {
  if (!existsSync(file)) return [`${RECORDS_SCRIPT}: not found, and the registry job runs it`];
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  // Later as well as at load (codex-3, gemini-5a): the script calls its own functions.
  const { loads, unreadable } = loadsOf(source, true);
  const problems = unreadable.map((what) => `${RECORDS_SCRIPT}: ${what}, which this check cannot follow`);
  for (const { specifier } of loads) {
    if (!specifier.startsWith('node:') || MODULE_API.includes(specifier)) {
      problems.push(`${RECORDS_SCRIPT}: imports ${specifier}, and the file the registry job runs before its evaluation may load only Node's own modules`);
    }
  }
  return problems;
}

/** Every file a glob pattern matches, as vitest expands it: each `.ts` file directly inside the directory it names; undefined when there is no such directory. */
function globbed(from: string, pattern: string): string[] | undefined {
  const directory = resolve(dirname(from), GLOB_PATTERN.exec(pattern)?.[1] ?? '.');
  if (!existsSync(directory)) return undefined;
  return readdirSync(directory, { withFileTypes: true })
    // A link is listed as vitest's glob lists it, and walked where it leads (gemini-1).
    .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && entry.name.endsWith('.ts'))
    .map((entry) => join(directory, entry.name));
}

/** `./x.js` -> the `.ts` file the kit means, as vitest maps it; a directory -> its index. */
function resolveRelative(from: string, specifier: string): string | undefined {
  const base = resolve(dirname(from), specifier);
  const candidates = specifier.endsWith('.js') ? [`${base.slice(0, -3)}.ts`, base] : [base, `${base}.ts`, join(base, 'index.ts')];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

/** The package a bare specifier names: `@scope/name/sub` -> `@scope/name`. */
function packageOf(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
}

/** Node's module API, whose `createRequire` loads by any path at run time. */
const MODULE_API = ['node:module', 'module'];

/** Where a path leads: through every symbolic link, as Node loads a module; the path itself where nothing is there. */
function realPathOf(path: string): string {
  return existsSync(path) ? realpathSync(path) : resolve(path);
}

function closureProblems(roots: readonly string[], inputs: EvaluationInputs): string[] {
  const problems: string[] = [];
  // Judged by real path, so a link inside the package to a file outside it is outside (gemini-1).
  const conformanceDir = realPathOf(inputs.conformanceDir);
  const inside = `${toPosix(conformanceDir)}/`;
  const name = (file: string): string => toPosix(relative(conformanceDir, file));
  const seen = new Set<string>();
  const queue = [...roots];
  for (let queued = queue.shift(); queued !== undefined; queued = queue.shift()) {
    const file = realPathOf(queued);
    const key = toPosix(file);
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
    if (!statSync(file).isFile()) {
      problems.push(`${name(file)}: the evaluation loads it, and it is not a file`);
      continue;
    }
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const { loads, unreadable } = loadsOf(source);
    for (const what of unreadable) problems.push(`${name(file)}: ${what}, which this check cannot follow`);
    for (const { specifier, atLoad, glob } of loads) {
      if (glob === true) {
        const matched = globbed(file, specifier);
        if (matched === undefined) problems.push(`${name(file)}: globs ${specifier}, which matches no directory`);
        else queue.push(...matched);
      } else if (specifier.startsWith('.')) {
        const target = resolveRelative(file, specifier);
        if (target === undefined) problems.push(`${name(file)}: imports ${specifier}, which resolves to no file`);
        else queue.push(target);
      } else if (specifier.startsWith('/') || /^[A-Za-z]:/u.test(specifier) || specifier.startsWith('file:')) {
        problems.push(`${name(file)}: imports ${specifier} by an absolute path`);
      } else if (MODULE_API.includes(specifier)) {
        problems.push(`${name(file)}: imports ${specifier}, whose createRequire loads modules this check cannot follow`);
      } else if (atLoad && (inputs.workspaceNames.includes(packageOf(specifier)) || specifier.startsWith('@olympus-ai/'))) {
        problems.push(`${name(file)}: imports ${specifier} as a value, and the evaluation would load application code`);
      }
    }
  }
  return problems;
}

/** A line without the comment that ends it, where one does. */
function withoutComment(line: string): string {
  return line.replace(/\s+#.*$/u, '').replace(/^\s*#.*$/u, '');
}

const JOB_KEY = /^ {2}([A-Za-z0-9_-]+):\s*$/u;

/** The lines of one top-level job in a workflow, without its key line; undefined when it is absent. */
export function jobLines(workflow: string, job: string): string[] | undefined {
  const lines = workflow.split(/\r?\n/u);
  const start = lines.findIndex((line) => JOB_KEY.exec(withoutComment(line))?.[1] === job);
  if (start < 0) return undefined;
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const bare = withoutComment(line);
    if (JOB_KEY.test(bare) || /^\S/u.test(bare)) break;
    out.push(line);
  }
  return out;
}

interface Step {
  readonly keys: Map<string, string>;
  readonly inputs: Map<string, string>;
  readonly env: Map<string, string>;
}

/** `key: value` at a given indentation, the value unquoted. */
function keyValue(line: string): { key: string; value: string } | undefined {
  const match = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/u.exec(line.trim().replace(/^- /u, ''));
  if (match === null) return undefined;
  return { key: match[1] ?? '', value: (match[2] ?? '').replace(/^(['"])(.*)\1$/u, '$2') };
}

function workflowProblems(workflowFile: string): string[] {
  if (!existsSync(workflowFile)) return [`${toPosix(workflowFile)}: not found`];
  const workflow = readFileSync(workflowFile, 'utf8');
  const problems: string[] = [];
  for (const line of workflow.split(/\r?\n/u)) {
    const top = /^([A-Za-z0-9_-]+):/u.exec(withoutComment(line));
    if (top?.[1] !== undefined && WORKFLOW_KEYS_THAT_RUN.includes(top[1])) problems.push(`the workflow sets \`${top[1]}\`, which reaches every job's steps`);
  }
  const lines = jobLines(workflow, REGISTRY_JOB);
  if (lines === undefined) return [...problems, `the workflow has no \`${REGISTRY_JOB}\` job`];
  const job = `the \`${REGISTRY_JOB}\` job`;
  const steps: Step[] = [];
  const permissions = new Map<string, string>();
  let section: 'job' | 'permissions' | 'steps' | 'with' | 'env' = 'job';
  for (const raw of lines) {
    const line = withoutComment(raw);
    if (line.trim() === '') continue;
    const indent = line.length - line.trimStart().length;
    const pair = keyValue(line);
    if (pair === undefined) {
      problems.push(`${job} holds a line this check cannot read: ${line.trim()}`);
      continue;
    }
    if (pair.value.startsWith('|') || pair.value.startsWith('>')) {
      problems.push(`${job} ${pair.key === 'run' ? 'runs a script' : `sets \`${pair.key}\` to a block`}, and only its install and its evaluation may run`);
      continue;
    }
    if (indent === 4) {
      section = pair.key === 'steps' ? 'steps' : pair.key === 'permissions' ? 'permissions' : 'job';
      if (!JOB_KEYS.includes(pair.key)) problems.push(`${job} sets \`${pair.key}\`, which can change what its steps run`);
      else if (pair.key === 'if' && pair.value !== NOT_CANCELLED) problems.push(`${job} carries \`if: ${pair.value}\``);
      else if (pair.key === 'permissions' && pair.value !== '') problems.push(`${job} sets \`permissions: ${pair.value}\`, where it may list only read permissions`);
    } else if (indent === 6 && section === 'permissions' && !line.trimStart().startsWith('- ')) {
      permissions.set(pair.key, pair.value);
    } else if (indent === 6 && line.trimStart().startsWith('- ') && section !== 'job' && section !== 'permissions') {
      steps.push({ keys: new Map([[pair.key, pair.value]]), inputs: new Map(), env: new Map() });
      section = pair.key === 'with' ? 'with' : pair.key === 'env' ? 'env' : 'steps';
    } else if (indent === 8 && steps.length > 0 && section !== 'permissions') {
      steps.at(-1)?.keys.set(pair.key, pair.value);
      section = pair.key === 'with' ? 'with' : pair.key === 'env' ? 'env' : 'steps';
    } else if (indent === 10 && section === 'with') {
      steps.at(-1)?.inputs.set(pair.key, pair.value);
    } else if (indent === 10 && section === 'env') {
      steps.at(-1)?.env.set(pair.key, pair.value);
    } else {
      problems.push(`${job} holds a line this check cannot read: ${line.trim()}`);
    }
  }
  const allowed = [...PERMISSIONS].map(([k, v]) => `${k}: ${v}`).join(', ');
  for (const [key, value] of permissions) {
    if (PERMISSIONS.get(key) !== value) problems.push(`${job} grants \`${key}: ${value}\`, and it may hold only ${allowed}`);
  }
  // Exactly, both ways (codex-6, gemini-5b): a job that lists none takes the
  // workflow's, and one that drops a read cannot gather the records.
  // A scalar `permissions:` is already a problem above.
  if (permissions.size === 0) {
    if (!problems.some((p) => p.startsWith(`${job} sets \`permissions: `))) problems.push(`${job} lists no permissions, so it takes the workflow's, and it must hold exactly ${allowed}`);
  } else {
    for (const [key, value] of PERMISSIONS) {
      if (!permissions.has(key)) problems.push(`${job} does not grant \`${key}: ${value}\`, and it must hold exactly ${allowed}`);
    }
  }
  problems.push(...stepProblems(job, steps));
  return problems;
}

function stepProblems(job: string, steps: readonly Step[]): string[] {
  const problems: string[] = [];
  const runs: string[] = [];
  steps.forEach((step, index) => {
    for (const key of step.keys.keys()) if (!STEP_KEYS.includes(key)) problems.push(`${job} has a step that sets \`${key}\`, which can change what it runs`);
    const condition = step.keys.get('if');
    if (condition !== undefined && condition !== NOT_CANCELLED) problems.push(`${job} has a step that carries \`if: ${condition}\``);
    const uses = step.keys.get('uses');
    const run = step.keys.get('run');
    const action = uses === undefined ? undefined : ACTIONS.find((a) => uses.startsWith(a.prefix));
    const download = action?.prefix === 'actions/download-artifact@';
    if (step.keys.has('continue-on-error') && (!download || step.keys.get('continue-on-error') !== 'true')) {
      problems.push(`${job} sets \`continue-on-error\` on a step that is not a download, so a failure there would pass`);
    }
    if (uses !== undefined && run !== undefined) problems.push(`${job} has a step that both uses an action and runs a command`);
    if (uses !== undefined && action === undefined) problems.push(`${job} uses ${uses}, which is not the checkout, the toolchain, or a report's download`);
    if (uses === undefined && run === undefined) problems.push(`${job} has a step that neither uses an action nor runs a command`);
    if (action !== undefined) {
      for (const input of step.inputs.keys()) if (!action.inputs.includes(input)) problems.push(`${job} sets \`${input}\` on ${action.prefix.slice(0, -1)}, which it may not`);
    }
    if (download) {
      const path = step.inputs.get('path') ?? '';
      if (!REPORT_DIR.test(path)) problems.push(`${job} downloads into ${path === '' ? 'the working directory' : path}, which is not a report directory`);
      if (step.inputs.get('pattern') === SHARD_PATTERN) {
        if (path !== SHARD_PATH) problems.push(`${job} downloads the shard reports into ${path}, not ${SHARD_PATH}`);
        if (step.inputs.get('merge-multiple') === 'true') problems.push(`${job} merges the shard reports into one directory, where one shard's artifact can replace another's report`);
      }
    }
    if (step.keys.has('env') && run !== REGISTRY_RECORDS) problems.push(`${job} sets \`env\` on a step that is not the records step`);
    if (run === REGISTRY_RECORDS) {
      const env = [...step.env].map(([k, v]) => `${k}=${v}`).join(', ');
      if (env !== [...RECORDS_ENV].map(([k, v]) => `${k}=${v}`).join(', ')) problems.push(`${job}'s records step sets env ${env === '' ? 'nothing' : env}, where it may set only the token`);
      if (steps.slice(index + 1).some((later) => later.keys.get('uses')?.startsWith('actions/download-artifact@') === true)) {
        problems.push(`${job} downloads a report after it reads the jobs' records, so that report is held to none`);
      }
    }
    if (run !== undefined) {
      runs.push(run);
      if (run !== REGISTRY_INSTALL && run !== REGISTRY_EVALUATION && run !== REGISTRY_RECORDS) {
        problems.push(`${job} runs \`${run}\`, and only its install, its records step and its evaluation may run`);
      }
      if (run === REGISTRY_EVALUATION && index !== steps.length - 1) problems.push(`${job} runs a step after its evaluation`);
    }
  });
  if (runs.filter((r) => r === REGISTRY_RECORDS).length !== 1) problems.push(`${job} does not read the jobs' records with \`${REGISTRY_RECORDS}\` exactly once`);
  if (!runs.includes(REGISTRY_INSTALL)) problems.push(`${job} does not install with \`${REGISTRY_INSTALL}\``);
  if (runs.filter((r) => r === REGISTRY_INSTALL).length > 1) problems.push(`${job} installs more than once`);
  if (runs.filter((r) => r === REGISTRY_EVALUATION).length !== 1 || runs.at(-1) !== REGISTRY_EVALUATION) {
    problems.push(`${job}'s last command is not the evaluation, \`${REGISTRY_EVALUATION}\`, run once`);
  }
  return problems;
}
