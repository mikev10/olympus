/**
 * I8.registry-evaluation-loads-no-application-code against fixtures: it passes
 * the real repository and an isolated fixture, and refuses each way the
 * evaluation could come to load code a change wrote (R81, D-R81-02).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  REGISTRY_EVALUATION,
  REGISTRY_INSTALL,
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

const steps = (extra = ''): string => `name: CI
jobs:
  static:
    runs-on: ubuntu-latest
    steps:
      - run: pnpm lint

  registry:
    name: conformance registry
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - run: ${REGISTRY_INSTALL}
      - name: Shard reports
        uses: actions/download-artifact@v4
${extra}      # The evaluation.
      - name: Conformance registry
        run: ${REGISTRY_EVALUATION}

  gate:
    runs-on: ubuntu-latest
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
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    const file = join(conformanceDir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const workflowFile = join(dir, 'ci.yml');
  writeFileSync(workflowFile, workflow);
  return { conformanceDir, workflowFile, workspaceNames: ['@olympus-ai/core', '@olympus-ai/vault', 'olympus-ai'] };
}

afterEach(() => {
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('the registry evaluation loads no application code', () => {
  test('the real repository passes', () => {
    expect(evaluationProblems()).toEqual([]);
  });

  test('an isolated fixture passes: type-only imports and an import() inside a function are not loads', () => {
    expect(evaluationProblems(fixture({}))).toEqual([]);
  });

  test('a setup file or an alias in the configuration is refused', () => {
    const setup = CONFIG.replace("include:", "globalSetup: ['../sandbox/test/sweep-setup.ts'], include:");
    expect(evaluationProblems(fixture({ 'vitest.config.registry.ts': setup }))).toEqual([expect.stringContaining('sets `globalSetup`')]);
    const alias = CONFIG.replace('test: {', "resolve: { alias: { '@olympus-ai/vault': '../vault/src/index.ts' } }, test: {");
    const problems = evaluationProblems(fixture({ 'vitest.config.registry.ts': alias }));
    expect(problems).toContainEqual(expect.stringContaining('sets `alias`'));
  });

  test('a value import of a workspace package, at any depth, is refused', () => {
    const helper = `import { isNoRunState } from '@olympus-ai/vault';\nexport const helper = isNoRunState;\n`;
    expect(evaluationProblems(fixture({ 'src/kit/helper.ts': helper }))).toEqual([
      'src/kit/helper.ts: imports @olympus-ai/vault as a value, and the evaluation would load application code',
    ]);
    const atLoad = `export const loaded = await import('olympus-ai/cli');\n`;
    expect(evaluationProblems(fixture({ 'src/kit/helper.ts': atLoad }))).toEqual([
      'src/kit/helper.ts: imports olympus-ai/cli as a value, and the evaluation would load application code',
    ]);
  });

  test('a module outside the conformance package is refused', () => {
    const helper = `export { sweep } from '../../../sandbox/test/sweep-setup.js';\n`;
    const problems = evaluationProblems(fixture({ 'src/kit/helper.ts': helper, '../sandbox/test/sweep-setup.ts': 'export const sweep = 1;\n' }));
    expect(problems).toEqual(['../sandbox/test/sweep-setup.ts: outside the conformance package, and the evaluation loads it']);
  });

  test('a registry job that runs anything of the change before the evaluation, or restores a cache, is refused', () => {
    const entries = `      - name: Registry entries that read the suites' reports
        run: pnpm --filter @olympus-ai/conformance exec vitest run --config vitest.config.entries.ts test/registry/I8.test.ts
`;
    expect(evaluationProblems(fixture({}, steps(entries)))).toEqual([
      'the `registry` job runs `pnpm --filter @olympus-ai/conformance exec vitest run --config vitest.config.entries.ts test/registry/I8.test.ts`, and only its install and its evaluation may run',
    ]);
    const script = `      - name: Docker
        run: |
          docker version
`;
    expect(evaluationProblems(fixture({}, steps(script)))).toEqual(['the `registry` job runs a script, and only its install and its evaluation may run']);
    const cached = steps().replace('node-version: 22', 'node-version: 22\n          cache: pnpm');
    expect(evaluationProblems(fixture({}, cached))).toEqual(['the `registry` job restores a dependency cache, which another job of the change could have saved']);
    const unfiltered = steps().replace(REGISTRY_INSTALL, 'pnpm install --frozen-lockfile');
    expect(evaluationProblems(fixture({}, unfiltered))).toEqual([
      'the `registry` job runs `pnpm install --frozen-lockfile`, and only its install and its evaluation may run',
      `the \`registry\` job does not install with \`${REGISTRY_INSTALL}\``,
    ]);
  });

  test('a job is read up to the next job and no further', () => {
    expect(jobLines(steps(), 'registry')?.some((line) => line.includes('pnpm lint'))).toBe(false);
    expect(jobLines(steps(), 'absent')).toBeUndefined();
  });
});
