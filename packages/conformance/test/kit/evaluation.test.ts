/**
 * I8.registry-evaluation-loads-no-application-code against fixtures: it passes
 * the real repository and an isolated fixture, and refuses each way the
 * evaluation could come to load code a change wrote (R81, D-R81-02), the
 * constructions the external review gave included (D-R81-09).
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  REGISTRY_EVALUATION,
  REGISTRY_INSTALL,
  REGISTRY_RECORDS,
  evaluationProblems,
  jobLines,
  type EvaluationInputs,
} from '../../src/registry/evaluation.js';

const CONFIG = `import { defineConfig } from 'vitest/config';
// A comment that says globalSetup is not a setting.
export default defineConfig({ test: { include: ['test/registry.test.ts'], testTimeout: 60_000 } });
`;

const META = `import { describe } from 'vitest';
import type { Assertion } from '@olympus-ai/core';
import { REGISTRY } from '../src/registry/index.js';
describe('registry', () => undefined);
`;

const INDEX = `import { type Thing } from '@olympus-ai/vault';
import { helper } from '../kit/helper.js';
export const REGISTRY = { run: async () => { await import('@olympus-ai/vault'); } };
`;

const HELPER = `import ts from 'typescript';
export const helper = ts;
`;

const SHARDS = `      - name: Shard reports
        if: \${{ !cancelled() }}
        continue-on-error: true
        uses: actions/download-artifact@v4
        with:
          pattern: registry-shard-*
          path: packages/conformance/.conformance/registry
`;

const SUITE = `      - name: Claude Code driver report
        if: \${{ !cancelled() }}
        continue-on-error: true
        uses: actions/download-artifact@v4
        with:
          pattern: registry-input-claude-code
          path: packages/drivers/claude-code/.conformance
          merge-multiple: true
`;

const RECORDS = `      - name: Records of the jobs that handed over the reports
        if: \${{ !cancelled() }}
        env:
          GH_TOKEN: \${{ github.token }}
        run: ${REGISTRY_RECORDS}
`;

const RECORDS_SCRIPT = `import { readFileSync } from 'node:fs';
import type { Thing } from './provenance.js';
export const read = readFileSync;
`;

const steps = (extra = '', downloads = SHARDS + SUITE, records = RECORDS): string => `name: CI
jobs:
  static:
    runs-on: ubuntu-latest
    steps:
      - run: pnpm lint

  registry:
    name: conformance registry
    if: \${{ !cancelled() }}
    needs: [static]
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      actions: read
      checks: read
    steps:
      - uses: actions/checkout@v5
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - run: ${REGISTRY_INSTALL}
${downloads}${extra}${records}      # The evaluation.
      - name: Conformance registry
        if: \${{ !cancelled() }}
        run: ${REGISTRY_EVALUATION}

  gate:
    runs-on: ubuntu-latest
    steps:
      - run: |
          echo gate
`;

let dir: string | undefined;

function fixture(files: Record<string, string>, workflow = steps()): EvaluationInputs {
  dir = mkdtempSync(join(tmpdir(), 'evaluation-'));
  const conformanceDir = join(dir, 'packages', 'conformance');
  const all: Record<string, string> = {
    'vitest.config.registry.ts': CONFIG,
    'test/registry.test.ts': META,
    'src/registry/index.ts': INDEX,
    'src/kit/helper.ts': HELPER,
    'src/kit/job-records.ts': RECORDS_SCRIPT,
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    const file = join(conformanceDir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const workflowFile = join(dir, 'ci.yml');
  writeFileSync(workflowFile, workflow);
  return { conformanceDir, workflowFile, workspaceNames: ['@olympus-ai/core', '@olympus-ai/vault', 'cli-app'] };
}

const problemsOf = (files: Record<string, string>, workflow?: string): string[] => evaluationProblems(fixture(files, workflow));
const withConfig = (config: string): string[] => problemsOf({ 'vitest.config.registry.ts': config });
const withHelper = (helper: string, more: Record<string, string> = {}): string[] => problemsOf({ 'src/kit/helper.ts': helper, ...more });
const withJob = (workflow: string): string[] => problemsOf({}, workflow);
const OUTSIDE = { '../sandbox/test/hook.ts': 'export const hook = 1;\n' };

afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('the registry evaluation loads no application code', () => {
  test('the real repository passes', () => {
    expect(evaluationProblems()).toEqual([]);
  });

  test('an isolated fixture passes: type-only imports and a workspace import() inside a function are not loads', () => {
    expect(evaluationProblems(fixture({}))).toEqual([]);
  });

  describe('the configuration is read as an allow-list', () => {
    test('a setup file, an alias, a reporter, or a runner is refused', () => {
      for (const key of ["globalSetup: ['../sandbox/test/sweep-setup.ts']", "setupFiles: ['../sandbox/test/hook.ts']", "reporters: ['../sandbox/test/registry-reporter.ts']", "runner: '../sandbox/test/runner.ts'"]) {
        expect(withConfig(CONFIG.replace('include:', `${key}, include:`)), key).toEqual([expect.stringContaining(`sets \`${key.split(':')[0] ?? ''}\``)]);
      }
      expect(withConfig(CONFIG.replace('test: {', "resolve: { alias: { '@olympus-ai/vault': '../vault/src/index.ts' } }, test: {"))).toEqual([
        expect.stringContaining('sets `resolve`'),
      ]);
    });

    test('a computed key, a getter, a spread, or a non-literal include is refused (codex-4, gemini-5)', () => {
      expect(withConfig(CONFIG.replace('include:', "['setupFiles']: ['../sandbox/test/hook.ts'], include:"))).toContainEqual(expect.stringContaining('a property this check cannot read'));
      expect(withConfig(CONFIG.replace('include:', "get globalSetup() { return []; }, include:"))).toContainEqual(expect.stringContaining('a property this check cannot read'));
      expect(withConfig(CONFIG.replace('test: {', '...base, test: {'))).toContainEqual(expect.stringContaining('a property this check cannot read'));
      expect(withConfig(CONFIG.replace("['test/registry.test.ts']", "['test/registry.test.ts', extra]"))).toContainEqual(expect.stringContaining('`include` holds an entry that is not a file name'));
    });

    test('a configuration built another way than one literal handed to defineConfig is refused', () => {
      expect(withConfig("import { defineConfig, mergeConfig } from 'vitest/config';\nimport base from './vitest.config.ts';\nexport default mergeConfig(base, defineConfig({ test: { include: ['test/registry.test.ts'] } }));\n")).not.toEqual([]);
    });

    test('an include pattern is refused with a reason, not misread as a path (codex-6)', () => {
      expect(withConfig(CONFIG.replace("'test/registry.test.ts'", "'test/registry*.test.ts'"))).toContainEqual(expect.stringContaining('`include` holds an entry that is not a file name'));
    });
  });

  describe('every module the evaluation loads is followed', () => {
    test('a value import of a workspace package, at any depth, is refused', () => {
      expect(withHelper(`import { isNoRunState } from '@olympus-ai/vault';\nexport const helper = isNoRunState;\n`)).toEqual([
        'src/kit/helper.ts: imports @olympus-ai/vault as a value, and the evaluation would load application code',
      ]);
      expect(withHelper(`export const loaded = await import('cli-app/run');\n`)).toEqual([
        'src/kit/helper.ts: imports cli-app/run as a value, and the evaluation would load application code',
      ]);
    });

    test('an empty re-export runs its module and is refused (gemini-4c)', () => {
      expect(withHelper(`export {} from '@olympus-ai/vault';\n`)).toEqual([
        'src/kit/helper.ts: imports @olympus-ai/vault as a value, and the evaluation would load application code',
      ]);
    });

    test('a module outside the conformance package is refused, statically or by import() inside a function (codex-3, gemini-4a)', () => {
      const outside = ['../sandbox/test/hook.ts: outside the conformance package, and the evaluation loads it'];
      expect(withHelper(`export { hook } from '../../../sandbox/test/hook.js';\n`, OUTSIDE)).toEqual(outside);
      expect(withHelper(`const initialize = async () => import('../../../sandbox/test/hook.ts');\nawait initialize();\n`, OUTSIDE)).toEqual(outside);
      expect(withHelper(`await (async () => { await import('../../../sandbox/test/hook.js'); })();\n`, OUTSIDE)).toEqual(outside);
    });

    test('createRequire, a require() call, and an import() at load with a computed specifier are refused (gemini-4b)', () => {
      expect(withHelper(`import { createRequire } from 'node:module';\nexport const req = createRequire(import.meta.url);\n`)).toEqual([
        expect.stringContaining('imports node:module, whose createRequire loads modules this check cannot follow'),
      ]);
      expect(withHelper(`export const load = () => require('../../../sandbox/test/hook.ts');\n`)).toContainEqual(expect.stringContaining('a require() call'));
      expect(withHelper(`const name = '../../../sandbox/test/hook.ts';\nawait import(name);\n`)).toContainEqual(expect.stringContaining('whose specifier is not a string literal'));
    });

    test('a glob is followed to every file it matches, and a glob this check cannot expand is refused (R121)', () => {
      const glob = `export const units = import.meta.glob('./units/*.ts', { eager: true });\n`;
      expect(withHelper(glob, { 'src/kit/units/R1.ts': 'export const ENTRIES = {};\n' })).toEqual([]);
      // A glob over a directory that is not there is a problem, as an import of a file that is not there is (gemini-5).
      expect(withHelper(glob)).toEqual(['src/kit/helper.ts: globs ./units/*.ts, which matches no directory']);
      expect(withHelper(glob, { 'src/kit/units/R1.ts': 'export const ENTRIES = {};\n', 'src/kit/units/R2.ts': `import { isNoRunState } from '@olympus-ai/vault';\nexport const ENTRIES = isNoRunState;\n` })).toEqual([
        'src/kit/units/R2.ts: imports @olympus-ai/vault as a value, and the evaluation would load application code',
      ]);
      expect(withHelper(glob, { 'src/kit/units/R2.ts': `export { hook } from '../../../../sandbox/test/hook.js';\n`, ...OUTSIDE })).toEqual([
        '../sandbox/test/hook.ts: outside the conformance package, and the evaluation loads it',
      ]);
      for (const pattern of ["'./units/**/*.ts'", "'../../../sandbox/test/*.ts'", "'./units/*.js'", 'pattern']) {
        expect(withHelper(`const pattern = './units/*.ts';\nexport const units = import.meta.glob(${pattern}, { eager: true });\n`), pattern).toContainEqual(
          expect.stringContaining('an import.meta.glob whose pattern is not a literal ./<directory>/*.ts'),
        );
      }
    });

    test('a symbolic link is followed to where it leads, by a glob or an import, and judged there (gemini-1)', () => {
      const glob = `export const units = import.meta.glob('./units/*.ts', { eager: true });\nexport { hook } from './linked.js';\n`;
      const vaulted = `import { isNoRunState } from '@olympus-ai/vault';\nexport const ENTRIES = isNoRunState;\n`;
      const inputs = fixture({ 'src/kit/helper.ts': glob, 'src/kit/vaulted.ts': vaulted, ...OUTSIDE });
      const kit = join(inputs.conformanceDir, 'src', 'kit');
      const hook = join(inputs.conformanceDir, '..', 'sandbox', 'test', 'hook.ts');
      mkdirSync(join(kit, 'units'), { recursive: true });
      symlinkSync(hook, join(kit, 'units', 'R2.ts'), 'file');
      symlinkSync(join(kit, 'vaulted.ts'), join(kit, 'units', 'R3.ts'), 'file');
      symlinkSync(hook, join(kit, 'linked.ts'), 'file');
      expect(evaluationProblems(inputs)).toEqual([
        '../sandbox/test/hook.ts: outside the conformance package, and the evaluation loads it',
        'src/kit/vaulted.ts: imports @olympus-ai/vault as a value, and the evaluation would load application code',
      ]);
    });

    test('a glob entry that leads to a directory, or to nothing, is a problem (gemini-1)', () => {
      const glob = `export const units = import.meta.glob('./units/*.ts', { eager: true });\n`;
      const inputs = fixture({ 'src/kit/helper.ts': glob, 'src/kit/folder/x.ts': 'export const x = 1;\n' });
      const kit = join(inputs.conformanceDir, 'src', 'kit');
      mkdirSync(join(kit, 'units'), { recursive: true });
      symlinkSync(join(kit, 'folder'), join(kit, 'units', 'R2.ts'), 'junction');
      symlinkSync(join(kit, 'gone.ts'), join(kit, 'units', 'R3.ts'), 'file');
      expect(evaluationProblems(inputs)).toEqual([
        'src/kit/folder: the evaluation loads it, and it is not a file',
        'src/kit/units/R3.ts: the evaluation loads it, and it is not there',
      ]);
    });

    test('an extensionless import of a directory is followed to its index (gemini-8)', () => {
      expect(withHelper(`export { other } from './lib';\n`, { 'src/kit/lib/index.ts': 'export const other = 1;\n' })).toEqual([]);
    });
  });

  describe('the registry job is read as an allow-list', () => {
    test('a step that runs anything of the change before the evaluation, a script, or a cache is refused', () => {
      const entries = `      - name: Registry entries that read the suites' reports
        run: pnpm --filter @olympus-ai/conformance exec vitest run --config vitest.config.entries.ts test/registry/I8.test.ts
`;
      expect(withJob(steps(entries))).toEqual([
        'the `registry` job runs `pnpm --filter @olympus-ai/conformance exec vitest run --config vitest.config.entries.ts test/registry/I8.test.ts`, and only its install, its records step and its evaluation may run',
      ]);
      expect(withJob(steps(`      - name: Docker\n        run: |\n          docker version\n`))).toContainEqual(expect.stringContaining('runs a script'));
      expect(withJob(steps().replace('node-version: 22', 'node-version: 22\n          cache: pnpm'))).toContainEqual(expect.stringContaining('sets `cache` on actions/setup-node'));
      expect(withJob(steps().replace(REGISTRY_INSTALL, 'pnpm install --frozen-lockfile'))).toEqual([
        'the `registry` job runs `pnpm install --frozen-lockfile`, and only its install, its records step and its evaluation may run',
        `the \`registry\` job does not install with \`${REGISTRY_INSTALL}\``,
      ]);
    });

    test('what runs a step is checked with the command: env, shell, run_install, continue-on-error, and if (codex-5, gemini-6a)', () => {
      const evaluation = `        run: ${REGISTRY_EVALUATION}`;
      expect(withJob(steps().replace(evaluation, `        env:\n          NODE_OPTIONS: --import=./packages/sandbox/test/hook.mjs\n${evaluation}`))).toContainEqual(expect.stringContaining('sets `env`'));
      expect(withJob(steps().replace(evaluation, `        shell: node {0}\n${evaluation}`))).toContainEqual(expect.stringContaining('sets `shell`'));
      expect(withJob(steps().replace('      - uses: pnpm/action-setup@v4\n', '      - uses: pnpm/action-setup@v4\n        with:\n          run_install: true\n'))).toEqual([
        expect.stringContaining('sets `run_install` on pnpm/action-setup'),
      ]);
      expect(withJob(steps().replace(evaluation, `        continue-on-error: true\n${evaluation}`))).toContainEqual(expect.stringContaining('`continue-on-error` on a step that is not a download'));
      expect(withJob(steps().replace(`        if: \${{ !cancelled() }}\n${evaluation}`, `        if: false\n${evaluation}`))).toContainEqual(expect.stringContaining('`if: false`'));
      expect(withJob(steps().replace('  registry:\n', '  registry:\n    env:\n      NODE_OPTIONS: --require ./hook.cjs\n'))).toContainEqual(expect.stringContaining('sets `env`'));
      expect(withJob(steps().replace('jobs:\n', 'env:\n  NODE_OPTIONS: --require ./hook.cjs\njobs:\n'))).toContainEqual(expect.stringContaining('the workflow sets `env`'));
    });

    test('a download outside a report directory, or the shard reports merged into one directory, is refused (gemini-2)', () => {
      expect(withJob(steps().replace('path: packages/drivers/claude-code/.conformance', 'path: packages/conformance/src'))).toContainEqual(expect.stringContaining('downloads into packages/conformance/src'));
      expect(withJob(steps().replace('path: packages/conformance/.conformance/registry\n', 'path: packages/conformance/.conformance/registry\n          merge-multiple: true\n'))).toEqual([
        expect.stringContaining('merges the shard reports into one directory'),
      ]);
    });

    test('the records step runs once, after every download, with the token alone, under read-only permissions (R108)', () => {
      expect(withJob(steps('', SHARDS + SUITE, ''))).toEqual([
        `the \`registry\` job does not read the jobs' records with \`${REGISTRY_RECORDS}\` exactly once`,
      ]);
      expect(withJob(steps('', SHARDS + RECORDS + SUITE, ''))).toEqual([
        "the `registry` job downloads a report after it reads the jobs' records, so that report is held to none",
      ]);
      expect(withJob(steps().replace('GH_TOKEN: ${{ github.token }}', 'GH_TOKEN: ${{ github.token }}\n          NODE_OPTIONS: --require ./hook.cjs'))).toEqual([
        "the `registry` job's records step sets env GH_TOKEN=${{ github.token }}, NODE_OPTIONS=--require ./hook.cjs, where it may set only the token",
      ]);
      expect(withJob(steps().replace('      checks: read\n', '      checks: write\n'))).toEqual([
        'the `registry` job grants `checks: write`, and it may hold only contents: read, actions: read, checks: read',
      ]);
      expect(withJob(steps().replace('      checks: read\n', '      checks: read\n      pull-requests: write\n'))).toEqual([
        'the `registry` job grants `pull-requests: write`, and it may hold only contents: read, actions: read, checks: read',
      ]);
      expect(withJob(steps().replace('    permissions:\n      contents: read\n      actions: read\n      checks: read\n', '    permissions: write-all\n'))).toEqual([
        'the `registry` job sets `permissions: write-all`, where it may list only read permissions',
      ]);
      // codex-6, gemini-5b: a permission dropped, or the whole block, is a problem as an added one is.
      expect(withJob(steps().replace('      checks: read\n', ''))).toEqual([
        'the `registry` job does not grant `checks: read`, and it must hold exactly contents: read, actions: read, checks: read',
      ]);
      expect(withJob(steps().replace('    permissions:\n      contents: read\n      actions: read\n      checks: read\n', ''))).toEqual([
        "the `registry` job lists no permissions, so it takes the workflow's, and it must hold exactly contents: read, actions: read, checks: read",
      ]);
    });

    test('the file the records step runs loads only Node\'s own modules (R108)', () => {
      expect(problemsOf({ 'src/kit/job-records.ts': `import { helper } from './helper.js';\nexport const h = helper;\n` })).toEqual([
        "src/kit/job-records.ts: imports ./helper.js, and the file the registry job runs before its evaluation may load only Node's own modules",
      ]);
      expect(problemsOf({ 'src/kit/job-records.ts': `export const load = async () => import('@olympus-ai/vault');\n` })).toEqual([
        "src/kit/job-records.ts: imports @olympus-ai/vault, and the file the registry job runs before its evaluation may load only Node's own modules",
      ]);
      // codex-3, gemini-5a: a computed import inside a function loads whatever its argument names, later.
      expect(problemsOf({ 'src/kit/job-records.ts': `async function load(path: string) {\n  return import(path);\n}\nawait load('../../../api/src/index.ts');\n` })).toEqual([
        'src/kit/job-records.ts: an import() whose specifier is not a string literal, which this check cannot follow',
      ]);
    });

    test('a comment on a job key does not move where the job is read (gemini-6b)', () => {
      expect(withJob(steps().replace('  registry:\n', '  registry: # the evaluation\n').replace('  gate:\n', '  gate: # the required check\n'))).toEqual([]);
    });

    test('a job is read up to the next job and no further', () => {
      expect(jobLines(steps(), 'registry')?.some((line) => line.includes('pnpm lint'))).toBe(false);
      expect(jobLines(steps(), 'absent')).toBeUndefined();
    });
  });
});
