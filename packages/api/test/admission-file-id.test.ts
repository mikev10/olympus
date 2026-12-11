/**
 * R103 review fix (codex-1, gemini-7): a file whose file system gives it no
 * file id cannot be told apart from another name for the same file, so it is
 * refused rather than admitted on its path alone. No file system this suite
 * runs on gives a zero id, so the handle's answer is made zero here for files
 * named `noid.md`, and only for them.
 */
import { writeFile } from 'node:fs/promises';
import type * as FsPromises from 'node:fs/promises';
import { join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { admitRun, type ComponentGraph } from '../src/index.js';
import { readWorkspaceFile } from '../src/workspace-file.js';
import { ARTIFACTS, makeWorkspace, removeWorkspace, runRequest, stubComponents } from './harness.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  const open: typeof actual.open = async (...args) => {
    const handle = await actual.open(...args);
    if (String(args[0]).endsWith('noid.md')) {
      const stat = handle.stat.bind(handle);
      handle.stat = (async (options?: { bigint?: boolean }) => {
        const facts = await stat(options as { bigint: true });
        Object.defineProperty(facts, 'ino', { value: 0n });
        return facts;
      }) as typeof handle.stat;
    }
    return handle;
  };
  return { ...actual, open };
});

let workspace: string;
let components: ComponentGraph;

beforeEach(async () => {
  workspace = await makeWorkspace('r103-noid-');
  components = stubComponents(workspace);
  await writeFile(join(workspace, 'noid.md'), 'a spec on a file system with no file ids');
});

afterEach(async () => {
  await removeWorkspace(workspace);
});

describe('a file with no file id', () => {
  test('the reader says it has no identity, and still reads it', async () => {
    const read = await readWorkspaceFile(workspace, 'noid.md');
    expect(read).toMatchObject({ ok: true, identity: null });
    const other = await readWorkspaceFile(workspace, 'spec.md');
    expect(other.ok && other.identity).toMatch(/^file:/);
  });

  test('admission refuses it as unreadable, naming why', async () => {
    const outcome = await admitRun(runRequest('r103-noid' as RunId, workspace, components, { artifacts: { ...ARTIFACTS, spec: ['spec.md', 'noid.md'] } }));
    expect(outcome).toMatchObject({ ok: false, reason: 'invalid-request' });
    if (outcome.ok || outcome.reason !== 'invalid-request') return;
    expect(outcome.problems).toContainEqual(expect.objectContaining({ path: 'artifacts.spec[1]', code: 'unreadable', message: expect.stringContaining('no file id') as unknown }));
  });
});
