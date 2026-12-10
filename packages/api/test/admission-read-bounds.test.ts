/**
 * R103 review fix (codex-5, gemini-2): how admission reads, not only what it
 * answers. Every read of a workspace file goes through `readWorkspaceFile`,
 * which is wrapped here to count the reads started and the most in flight at
 * once, so a request over the count reading anything, more than four reads at
 * once, or reads going on past the byte bound each fails a test. The count is
 * held to every slot a request can name, and to answering once.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { admitRun, ARTIFACTS_MAX_BYTES, ARTIFACTS_MAX_COUNT, requestProblems, type ComponentGraph } from '../src/index.js';
import type * as WorkspaceFile from '../src/workspace-file.js';
import { ARTIFACTS, makeWorkspace, removeWorkspace, runRequest, stubComponents } from './harness.js';

const reads = { started: 0, inFlight: 0, most: 0 };

vi.mock('../src/workspace-file.js', async (importOriginal) => {
  const actual = await importOriginal<typeof WorkspaceFile>();
  const readWorkspaceFile: typeof actual.readWorkspaceFile = async (workspace, path) => {
    reads.started += 1;
    reads.inFlight += 1;
    reads.most = Math.max(reads.most, reads.inFlight);
    try {
      // A turn of the event loop, so reads that could overlap do.
      await new Promise((resolve) => setTimeout(resolve, 2));
      return await actual.readWorkspaceFile(workspace, path);
    } finally {
      reads.inFlight -= 1;
    }
  };
  return { ...actual, readWorkspaceFile };
});

const runId = 'r103-reads' as RunId;
let workspace: string;
let components: ComponentGraph;

beforeEach(async () => {
  workspace = await makeWorkspace('r103-reads-');
  components = stubComponents(workspace);
  Object.assign(reads, { started: 0, inFlight: 0, most: 0 });
});

afterEach(async () => {
  await removeWorkspace(workspace);
});

async function files(dir: string, count: number, size: number): Promise<string[]> {
  await mkdir(join(workspace, dir), { recursive: true });
  const names = Array.from({ length: count }, (_, i) => `${dir}/${String(i)}.md`);
  for (const [i, name] of names.entries()) await writeFile(join(workspace, name), new Uint8Array(size).fill(0x61 + (i % 26)));
  return names;
}

describe('how admission reads a request', () => {
  test('a request over the count reads no file', async () => {
    const names = await files('many', ARTIFACTS_MAX_COUNT, 8);
    const outcome = await admitRun(runRequest(runId, workspace, components, { artifacts: { ...ARTIFACTS, spec: names } }));
    expect(outcome).toMatchObject({ ok: false, reason: 'invalid-request' });
    expect(reads.started).toBe(0);
  });

  test('at most four files are read at once', { timeout: 60_000 }, async () => {
    const names = await files('some', 40, 8);
    const outcome = await admitRun(runRequest(runId, workspace, components, { artifacts: { ...ARTIFACTS, spec: ['spec.md', ...names] } }));
    expect(outcome).toMatchObject({ ok: true });
    expect(reads.most).toBeLessThanOrEqual(4);
    expect(reads.most).toBeGreaterThan(1);
  });

  test('no read starts once the files read are past the byte bound', { timeout: 60_000 }, async () => {
    const mib = 1024 * 1024;
    const names = await files('large', 30, mib);
    const outcome = await admitRun(runRequest(runId, workspace, components, { artifacts: { ...ARTIFACTS, spec: names } }));
    expect(outcome).toMatchObject({ ok: false, reason: 'invalid-request' });
    // The bound is passed by the seventeenth file; the three reads still in flight then may finish, and none starts after.
    expect(reads.started).toBeLessThanOrEqual(ARTIFACTS_MAX_BYTES / mib + 4);
  });
});

describe('what the count counts', () => {
  const at = 'artifacts';
  const singles = {
    verificationManifest: 'verify.json',
    taskGraph: 'graph.json',
    acceptanceManifest: 'accept.json',
    observationPlan: 'plan.json',
    specParts: { security: 'security.json', runRequirements: 'requirements.json', questions: 'questions.json' },
  };
  const request = (artifacts: unknown) => ({ runId: 'r', baseCommit: 'HEAD', requestedLevel: 1, workspace, approvedCostUsd: null, artifacts });
  const over = (problems: ReturnType<typeof requestProblems>): boolean => problems.some((p) => p.path === at && p.code === 'too-many');
  // Seven single files and the test, so the spec list makes the total one over.
  const spec = Array.from({ length: ARTIFACTS_MAX_COUNT + 1 - 8 }, (_, i) => `s/${String(i)}.md`);

  test('every slot a request can name is counted', () => {
    expect(over(requestProblems(request({ spec, acceptanceTests: ['t.md'], ...singles })))).toBe(true);
    const without = (drop: string): unknown => {
      const { specParts, ...rest } = singles;
      const parts = Object.fromEntries(Object.entries(specParts).filter(([key]) => key !== drop));
      const top = Object.fromEntries(Object.entries(rest).filter(([key]) => key !== drop));
      return { spec, acceptanceTests: ['t.md'], ...top, specParts: parts };
    };
    for (const slot of ['verificationManifest', 'taskGraph', 'acceptanceManifest', 'observationPlan', 'security', 'runRequirements', 'questions']) {
      expect(over(requestProblems(request(without(slot)))), `${slot} is counted`).toBe(false);
    }
    expect(over(requestProblems(request({ spec: spec.slice(1), acceptanceTests: ['t.md', 'u.md'], ...singles })))).toBe(true);
  });

  test('a request over the count is answered once, however bad its names', () => {
    const problems = requestProblems(request({ ...ARTIFACTS, spec: new Array<string>(ARTIFACTS_MAX_COUNT + 50).fill('') }));
    expect(problems.filter((p) => p.path.startsWith('artifacts'))).toEqual([expect.objectContaining({ path: at, code: 'too-many' })]);
  });
});
