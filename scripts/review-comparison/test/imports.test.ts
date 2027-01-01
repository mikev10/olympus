import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const HERE = resolve(import.meta.dirname, '..');
const SCRIPTS = resolve(HERE, '..');

/** The runner's modules: the only files outside its own folder the comparison may import. */
function allowed(target: string): boolean {
  return target === join(SCRIPTS, 'run-external-review.ts') || target.startsWith(join(SCRIPTS, 'review-runner') + '\\') || target.startsWith(join(SCRIPTS, 'review-runner') + '/');
}

function sources(): ReadonlyArray<readonly [string, string]> {
  const own = readdirSync(HERE).filter((name) => name.endsWith('.ts')).map((name) => join(HERE, name));
  const tests = readdirSync(join(HERE, 'test')).filter((name) => name.endsWith('.ts')).map((name) => join(HERE, 'test', name));
  return [...own, ...tests, join(SCRIPTS, 'review-comparison.ts')].map((path) => [path, readFileSync(path, 'utf8')] as const);
}

export function strayImports(files: ReadonlyArray<readonly [string, string]>): readonly string[] {
  const stray: string[] = [];
  for (const [path, source] of files) {
    for (const match of source.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]/gm)) {
      const target = resolve(path, '..', match[1] ?? '');
      const inside = target.startsWith(HERE + '\\') || target.startsWith(HERE + '/');
      if (!inside && !allowed(target)) stray.push(`${path}: ${match[1] ?? ''}`);
    }
  }
  return stray;
}

describe('the runner is as it was', () => {
  it('no file of the comparison imports anything outside its folder but the runner\'s modules', () => {
    expect(strayImports(sources())).toEqual([]);
  });

  it('would catch one that did', () => {
    expect(strayImports([[join(HERE, 'x.ts'), "import { a } from '../../packages/core/src/index.ts';\n"]])).toHaveLength(1);
    expect(strayImports([[join(HERE, 'x.ts'), "import { a } from '../review-runner/payload.ts';\n"]])).toEqual([]);
  });
});
