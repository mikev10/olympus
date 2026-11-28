/**
 * Where the runtime tells a drafter to write (#151, R36b, D-R36b-11). A test
 * draft is read from two places: the declarations under `.drafts/<run>/`,
 * from which the runtime builds the manifest (R60), and
 * the test files under the locked spec's `testDirectory` from the tree's
 * root. A line naming only the first sent a real drafter's tests under
 * `.drafts/` on all three attempts, where they were discarded.
 */
import { describe, expect, test } from 'vitest';
import type { RunId } from '@olympus-ai/core';
import { draftDestination } from '../src/drafting.js';
import type { RunRequirements } from '../src/spec-parts.js';
import { NO_STACK_FACTS, type StackFacts } from '../src/stack-facts.js';

const run = { id: 'r1' as RunId } as never;
const requirements = { testDirectory: 'src/lib', framework: 'vitest' } as unknown as RunRequirements;

describe('the draft destination line', () => {
  test('at test-design it names the declarations under .drafts and the tests under the test directory from the root, and no manifest to write', () => {
    const line = draftDestination({ run, drafting: { defect: null } as never, requirements }, 'test-design');
    expect(line).toContain('.drafts/r1/declarations.json');
    expect(line).not.toContain('acceptance.json');
    expect(line).toContain('src/lib/');
    expect(line).toMatch(/root of your working directory/u);
    expect(line).toMatch(/not under \.drafts/u);
  });

  test('at spec it names every spec file under .drafts', () => {
    const line = draftDestination({ run, drafting: { defect: null } as never, requirements: null }, 'spec');
    expect(line).toContain('.drafts/r1/spec.md');
    expect(line).not.toMatch(/test directory/u);
    expect(line).not.toContain('[run-requirements]');
  });

  test('at spec it says which fields of the run-requirements part the runtime derived, and which the drafter owes (R60)', () => {
    const at = (facts: StackFacts): string => draftDestination({ run, drafting: { defect: null } as never, requirements: null }, 'spec', facts);
    const vitest = { framework: 'vitest@4', testCommand: ['node', 'node_modules/vitest/vitest.mjs', 'run'] as const };
    expect(at({ ...vitest, testDirectory: 'test' })).toMatch(/the runtime writes testCommand, framework, testDirectory from the repository; in run-requirements.json write publicInterface alone/u);
    expect(at({ ...vitest, testDirectory: null })).toMatch(/write publicInterface and testDirectory, which the repository gives the runtime nothing to derive/u);
    expect(at(NO_STACK_FACTS)).toMatch(/declares no test framework the runtime supports, so write testCommand, framework, testDirectory and publicInterface/u);
  });
});
