/**
 * R104 (#400): every read admission makes of the base before the record,
 * when it throws, discards the run and is refused at `baseCommit` naming the
 * read. Only the overlay throws on a base the runtime wrote itself, and the
 * registry shows that on the real path; the others throw on a host fault,
 * which is injected here one read at a time by replacing the module each is
 * imported from. Each case fails with its read's handling removed: the
 * fault then leaves `admitRun` as an error.
 */
import { stat } from 'node:fs/promises';
import type * as Adapters from '@olympus-ai/adapters';
import type * as Compiler from '@olympus-ai/compiler';
import type { RunId } from '@olympus-ai/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { admitRun, basePath, type BuiltGraph } from '../src/index.js';
import type * as Property from '../src/property.js';
import type * as Verification from '../src/verification.js';
import type * as Workspace from '../src/workspace.js';
import { makeWorkspace, removeWorkspace, runRequest, stubComponents } from './harness.js';

/** The read that throws in the case running, or null for none. */
const fault = vi.hoisted(() => ({ at: null as string | null, reached: new Set<string>() }));

function reach(read: string): void {
  fault.reached.add(read);
  if (fault.at === read) throw new Error(`injected fault in ${read}`);
}

vi.mock('@olympus-ai/adapters', async (importOriginal) => {
  const actual = await importOriginal<typeof Adapters>();
  return {
    ...actual,
    dependencyTrees: async (...args: Parameters<typeof actual.dependencyTrees>) => {
      reach('dependencyTrees');
      return actual.dependencyTrees(...args);
    },
    planInstall: async (...args: Parameters<typeof actual.planInstall>) => {
      reach('planInstall');
      return actual.planInstall(...args);
    },
    // Admission's stack detection is the one call that names a static-analysis scanner; the suite and property
    // reads ask without one, and answer null on a throw of their own.
    buildAdapterSet: async (...args: Parameters<typeof actual.buildAdapterSet>) => {
      if ('staticAnalysis' in args[1]) reach('buildAdapterSet');
      return actual.buildAdapterSet(...args);
    },
  };
});

vi.mock('@olympus-ai/compiler', async (importOriginal) => {
  const actual = await importOriginal<typeof Compiler>();
  return {
    ...actual,
    readRepoInstructions: async (...args: Parameters<typeof actual.readRepoInstructions>) => {
      reach('readRepoInstructions');
      return actual.readRepoInstructions(...args);
    },
  };
});

vi.mock('../src/workspace.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Workspace>();
  return {
    ...actual,
    hashAt: async (...args: Parameters<typeof actual.hashAt>) => {
      reach('hashAt');
      return actual.hashAt(...args);
    },
    writeFiles: async (...args: Parameters<typeof actual.writeFiles>) => {
      reach('writeFiles');
      return actual.writeFiles(...args);
    },
    treeDigest: async (...args: Parameters<typeof actual.treeDigest>) => {
      reach('treeDigest');
      return actual.treeDigest(...args);
    },
  };
});

vi.mock('../src/verification.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Verification>();
  return {
    ...actual,
    suiteBindingProblems: async (...args: Parameters<typeof actual.suiteBindingProblems>) => {
      reach('suiteBindingProblems');
      return actual.suiteBindingProblems(...args);
    },
  };
});

vi.mock('../src/property.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Property>();
  return {
    ...actual,
    propertyAdmissionProblems: async (...args: Parameters<typeof actual.propertyAdmissionProblems>) => {
      reach('propertyAdmissionProblems');
      return actual.propertyAdmissionProblems(...args);
    },
  };
});

/** Each read, by the function that makes it, and how the refusal names it. */
const READS: ReadonlyArray<readonly [read: string, named: string]> = [
  ['hashAt', "write the run's artifacts over it"],
  ['writeFiles', "write the run's artifacts over it"],
  ['dependencyTrees', 'look for directories named as a dependency tree'],
  ['treeDigest', 'digest it'],
  ['planInstall', 'plan its install'],
  ['suiteBindingProblems', 'bind the suite checks to its test framework'],
  ['propertyAdmissionProblems', "read the property checks' registrations"],
  ['buildAdapterSet', 'detect its stack'],
  ['readRepoInstructions', 'read its repository instructions'],
];

const runId = 'r104-reads' as RunId;
let workspace: string;
let components: BuiltGraph;

beforeEach(async () => {
  workspace = await makeWorkspace('r104-reads-');
  components = stubComponents(workspace);
  fault.at = null;
  fault.reached.clear();
});

afterEach(async () => {
  await removeWorkspace(workspace);
});

async function baseLeft(): Promise<boolean> {
  try {
    await stat(basePath(components.workspaces, runId));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

describe('a read of the base that throws', () => {
  test('the control: with no fault the run is admitted, and every read is made', { timeout: 60_000 }, async () => {
    const outcome = await admitRun(runRequest(runId, workspace, components));
    expect(outcome).toMatchObject({ ok: true });
    expect([...fault.reached].sort()).toEqual(READS.map(([read]) => read).sort());
  });

  test.each(READS)('a fault in %s is a refusal naming the read, and no base is left', { timeout: 60_000 }, async (read, named) => {
    fault.at = read;
    const outcome = await admitRun(runRequest(runId, workspace, components));
    expect(outcome).toEqual({
      ok: false,
      reason: 'invalid-request',
      problems: [{ path: 'baseCommit', code: 'unreadable', message: expect.stringContaining(`the base could not be read to ${named}: `) as unknown }],
    });
    expect(JSON.stringify(outcome)).toContain(`injected fault in ${read}`);
    expect(await baseLeft()).toBe(false);
  });
});
