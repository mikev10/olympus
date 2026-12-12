/**
 * R109 (#431): a discard that cannot remove a run's directory says what it
 * left, never throws, and what it left is removed by `removeDiscarded`, which
 * the service runs as it starts. The registry shows a real hold on this
 * host's file system; the faults no host gives on demand — a hold that ends
 * within the retry, a copy that cannot be removed once moved aside, and a
 * directory that cannot be recorded — are injected here by replacing
 * `rename` and `rm`. Each case fails with its handling removed.
 */
import { mkdir, mkdtemp, readdir, rm as realRm, stat, writeFile } from 'node:fs/promises';
import type * as Fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunId } from '@olympus-ai/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { discardRun, removeDiscarded, type WorkspaceStore } from '../src/workspace.js';

/** How many more renames, and removals of a path under `.discarded`, fail as a held file fails them. */
const fault = vi.hoisted(() => ({ renames: 0, removals: 0 }));

function held(): Error {
  return Object.assign(new Error('EBUSY: resource busy or locked (injected)'), { code: 'EBUSY' });
}

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof Fs>();
  return {
    ...actual,
    rename: async (...args: Parameters<typeof actual.rename>) => {
      if (fault.renames > 0) {
        fault.renames -= 1;
        throw held();
      }
      return actual.rename(...args);
    },
    rm: async (...args: Parameters<typeof actual.rm>) => {
      if (fault.removals > 0 && String(args[0]).includes('.discarded')) {
        fault.removals -= 1;
        throw held();
      }
      return actual.rm(...args);
    },
  };
});

const RUN = 'r109-run' as RunId;
let root: string;
let store: WorkspaceStore;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'r109-discard-'));
  store = { root, user: { uid: 0, gid: 0 } };
  fault.renames = 0;
  fault.removals = 0;
});

afterEach(async () => {
  fault.renames = 0;
  fault.removals = 0;
  await realRm(root, { recursive: true, force: true });
});

/** A run's directory with a base in it, as admission leaves one when it refuses. */
async function runWithBase(): Promise<string> {
  const dir = join(root, RUN);
  await mkdir(join(dir, 'base', 'src'), { recursive: true });
  await writeFile(join(dir, 'base', 'src', 'a.ts'), 'export {};\n');
  return dir;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, (error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  });
}

describe('discardRun', () => {
  test('a hold that ends within the retry: nothing is left, and nothing is said', async () => {
    const dir = await runWithBase();
    fault.renames = 2;
    expect(await discardRun(store, RUN)).toBeNull();
    expect(await exists(dir)).toBe(false);
    expect(fault.renames).toBe(0);
  });

  test('nothing to discard is not a failure', async () => {
    expect(await discardRun(store, RUN)).toBeNull();
  });

  test('a copy that cannot be removed once moved aside is named, and the run id is free at once', async () => {
    const dir = await runWithBase();
    fault.removals = 1;
    const left = await discardRun(store, RUN);
    expect(left).not.toBeNull();
    expect(left?.retried).toBe('at-host-start');
    expect(left?.directory.startsWith(join(root, '.discarded'))).toBe(true);
    expect(left?.reason).toContain('EBUSY');
    // Moved aside whole: the run's own directory is gone, so another admission of the id starts clean.
    expect(await exists(dir)).toBe(false);
    expect(await exists(left?.directory ?? '')).toBe(true);
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(left?.directory ?? '')).toBe(false);
  });

  test('a directory that cannot be moved is left whole, recorded, and removed once it can be', async () => {
    const dir = await runWithBase();
    fault.renames = 5;
    const left = await discardRun(store, RUN);
    expect(left).toEqual({ directory: dir, reason: expect.stringContaining('EBUSY') as unknown, retried: 'at-host-start' });
    // Nothing of it was removed: its base is whole, so no other admission of the id can take it (BaseExists).
    expect(await exists(join(dir, 'base', 'src', 'a.ts'))).toBe(true);
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(dir)).toBe(false);
    expect(await readdir(join(root, '.discarded'))).toEqual([]);
  });

  test('a directory with no base in it is not recorded, so it is named as a person’s to remove', async () => {
    const dir = join(root, RUN);
    await mkdir(dir, { recursive: true });
    fault.renames = 5;
    const left = await discardRun(store, RUN);
    expect(left).toEqual({ directory: dir, reason: expect.stringContaining('EBUSY') as unknown, retried: 'by-hand' });
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(dir)).toBe(true);
  });
});

describe('removeDiscarded', () => {
  test('a recorded directory made again since, under the same run id, is not taken for it', async () => {
    const dir = await runWithBase();
    fault.renames = 5;
    expect((await discardRun(store, RUN))?.retried).toBe('at-host-start');
    // A person removes it, and an admission of the same id takes a base of its own.
    await realRm(dir, { recursive: true, force: true });
    await runWithBase();
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(join(dir, 'base', 'src', 'a.ts'))).toBe(true);
    // The record is dropped: the directory it named is gone.
    expect(await readdir(join(root, '.discarded'))).toEqual([]);
  });

  test('a recorded directory whose base was made again since is not taken for it', async () => {
    const dir = await runWithBase();
    fault.renames = 5;
    expect((await discardRun(store, RUN))?.retried).toBe('at-host-start');
    await realRm(join(dir, 'base'), { recursive: true, force: true });
    await mkdir(join(dir, 'base'));
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(join(dir, 'base'))).toBe(true);
  });

  test('a recorded directory still held is said again, and kept for the next start', async () => {
    const dir = await runWithBase();
    fault.renames = 5;
    await discardRun(store, RUN);
    fault.renames = 5;
    const left = await removeDiscarded(store);
    expect(left).toEqual([{ directory: dir, reason: expect.stringContaining('EBUSY') as unknown, retried: 'at-host-start' }]);
    expect(await exists(dir)).toBe(true);
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(dir)).toBe(false);
  });

  test('a run directory nothing recorded is never touched', async () => {
    const dir = await runWithBase();
    await mkdir(join(root, '.discarded'));
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(join(dir, 'base', 'src', 'a.ts'))).toBe(true);
  });
});
