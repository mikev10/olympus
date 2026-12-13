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
import { discardRun, removeDiscarded, takenAt, type WorkspaceStore } from '../src/workspace.js';

/** How many more renames, and removals of a path under `.discarded`, fail as a held file fails them. */
const fault = vi.hoisted(() => ({ renames: 0, removals: 0, renameCalls: 0, noBirthTime: false, markRemovals: 0, beforeRename: null as ((call: number) => Promise<void>) | null }));

function held(): Error {
  return Object.assign(new Error('EBUSY: resource busy or locked (injected)'), { code: 'EBUSY' });
}

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof Fs>();
  return {
    ...actual,
    rename: async (...args: Parameters<typeof actual.rename>) => {
      fault.renameCalls += 1;
      if (fault.beforeRename !== null) await fault.beforeRename(fault.renameCalls);
      if (fault.renames > 0) {
        fault.renames -= 1;
        throw held();
      }
      return actual.rename(...args);
    },
    lstat: (async (...args: Parameters<typeof actual.lstat>) => {
      const facts = await actual.lstat(...args);
      // A file system that keeps no birth time reports it as 0.
      if (fault.noBirthTime && 'birthtimeNs' in facts) Object.defineProperty(facts, 'birthtimeNs', { value: 0n });
      return facts;
    }) as typeof actual.lstat,
    rm: async (...args: Parameters<typeof actual.rm>) => {
      if (fault.markRemovals > 0 && String(args[0]).endsWith('.json')) {
        fault.markRemovals -= 1;
        throw held();
      }
      if (fault.removals > 0 && String(args[0]).includes('.discarded')) {
        fault.removals -= 1;
        throw held();
      }
      return actual.rm(...args);
    },
  };
});

const RUN = 'r109-run' as RunId;
/** More failures than any move retries. */
const ATTEMPTS_ALL = 10;
let root: string;
let store: WorkspaceStore;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'r109-discard-'));
  store = { root, user: { uid: 0, gid: 0 } };
  fault.renames = 0;
  fault.removals = 0;
  fault.renameCalls = 0;
  fault.noBirthTime = false;
  fault.markRemovals = 0;
  fault.beforeRename = null;
});

afterEach(async () => {
  fault.renames = 0;
  fault.removals = 0;
  fault.beforeRename = null;
  await realRm(root, { recursive: true, force: true });
});

/** A run's directory with a base in it, as admission leaves one when it refuses. */
async function runWithBase(): Promise<string> {
  const dir = join(root, RUN);
  await mkdir(join(dir, 'base', 'src'), { recursive: true });
  await writeFile(join(dir, 'base', 'src', 'a.ts'), 'export {};\n');
  return dir;
}

/** What admission took, as it records it when it takes the base. */
async function discard(): Promise<Awaited<ReturnType<typeof discardRun>>> {
  return discardRun(store, RUN, await takenAt(store, RUN));
}

/** A person removes the run's directory by hand, and an admission of the same id takes a base of its own. */
async function replaced(): Promise<void> {
  const dir = join(root, RUN);
  await realRm(dir, { recursive: true, force: true });
  await mkdir(join(dir, 'base', 'src'), { recursive: true });
  await writeFile(join(dir, 'base', 'src', 'b.ts'), 'export {};\n');
}

/** Whether the directory at the run's path is the replacement, whole. */
async function replacementKept(): Promise<boolean> {
  return exists(join(root, RUN, 'base', 'src', 'b.ts'));
}

async function copies(): Promise<string[]> {
  return readdir(join(root, '.discarded')).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  });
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
    expect(await discard()).toBeNull();
    expect(await exists(dir)).toBe(false);
    expect(await copies()).toEqual([]);
    expect(fault.renames).toBe(0);
  });

  test('nothing to discard is not a failure', async () => {
    expect(await discard()).toBeNull();
  });

  test('a copy that cannot be removed once moved aside is named, and the run id is free at once', async () => {
    const dir = await runWithBase();
    fault.removals = 1;
    const left = await discard();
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
    const left = await discard();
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
    const left = await discard();
    expect(left).toEqual({ directory: dir, reason: expect.stringContaining('EBUSY') as unknown, retried: 'by-hand' });
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(dir)).toBe(true);
  });
});

describe('a directory made again under the same run id (codex-1, codex-2, gemini-1)', () => {
  test('before the discard: left alone', async () => {
    await runWithBase();
    const taken = await takenAt(store, RUN);
    await replaced();
    expect(await discardRun(store, RUN, taken)).toBeNull();
    expect(await replacementKept()).toBe(true);
    expect(await copies()).toEqual([]);
  });

  test('while the move is retried: not moved', async () => {
    await runWithBase();
    fault.renames = 1;
    fault.beforeRename = async (call) => { if (call === 1) await replaced(); };
    expect(await discard()).toBeNull();
    expect(await replacementKept()).toBe(true);
    expect(await copies()).toEqual([]);
  });

  test('after the last move failed: not recorded, so the start-up never takes it', async () => {
    await runWithBase();
    fault.renames = 5;
    fault.beforeRename = async (call) => { if (call === 5) await replaced(); };
    expect(await discard()).toBeNull();
    expect(await copies()).toEqual([]);
    fault.beforeRename = null;
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await replacementKept()).toBe(true);
  });

  test('between the check and the move: put back', async () => {
    await runWithBase();
    fault.beforeRename = async (call) => { if (call === 1) await replaced(); };
    expect(await discard()).toBeNull();
    expect(await replacementKept()).toBe(true);
    expect(await copies()).toEqual([]);
  });

  test('moved, and not put back: kept from the sweep and named for a person', async () => {
    await runWithBase();
    fault.beforeRename = async (call) => {
      if (call === 1) await replaced();
      if (call === 2) fault.renames = ATTEMPTS_ALL;
    };
    const left = await discard();
    expect(left?.retried).toBe('by-hand');
    expect(left?.directory.startsWith(join(root, '.discarded'))).toBe(true);
    fault.renames = 0;
    fault.beforeRename = null;
    expect(await removeDiscarded(store)).toEqual([expect.objectContaining({ directory: left?.directory, retried: 'by-hand' })]);
    expect(await exists(join(left?.directory ?? '', 'base', 'src', 'b.ts'))).toBe(true);
  });

  test('at the start-up, while its move is retried: not taken', async () => {
    await runWithBase();
    fault.renames = 5;
    expect((await discard())?.retried).toBe('at-host-start');
    fault.renames = 1;
    fault.beforeRename = async (call) => { if (call === 6) await replaced(); };
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await replacementKept()).toBe(true);
    expect(await copies()).toEqual([]);
  });

  test('at the start-up, between its check and its move: put back', async () => {
    await runWithBase();
    fault.renames = 5;
    expect((await discard())?.retried).toBe('at-host-start');
    fault.beforeRename = async (call) => { if (call === 6) await replaced(); };
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await replacementKept()).toBe(true);
    expect(await copies()).toEqual([]);
  });
});

describe('a file system that keeps no birth time (gemini-2)', () => {
  test('a directory whose identity cannot be proved is not recorded, and is named for a person', async () => {
    const dir = await runWithBase();
    fault.noBirthTime = true;
    fault.renames = 5;
    expect(await discard()).toEqual({ directory: dir, reason: expect.stringContaining('EBUSY') as unknown, retried: 'by-hand' });
    expect(await copies()).toEqual([]);
  });

  test('a record carrying no birth time is not one a discard writes, and its directory is left', async () => {
    const dir = await runWithBase();
    fault.noBirthTime = true;
    const taken = await takenAt(store, RUN);
    fault.noBirthTime = false;
    await mkdir(join(root, '.discarded'));
    await writeFile(join(root, '.discarded', `${RUN}.0.json`), JSON.stringify({ runId: RUN, directory: taken.directory, base: taken.base }));
    expect(await removeDiscarded(store)).toEqual([expect.objectContaining({ retried: 'by-hand' })]);
    expect(await exists(join(dir, 'base', 'src', 'a.ts'))).toBe(true);
  });
});

describe('removeDiscarded', () => {
  test('a recorded directory made again since, under the same run id, is not taken for it', async () => {
    const dir = await runWithBase();
    fault.renames = 5;
    expect((await discard())?.retried).toBe('at-host-start');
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
    expect((await discard())?.retried).toBe('at-host-start');
    await realRm(join(dir, 'base'), { recursive: true, force: true });
    await mkdir(join(dir, 'base'));
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(join(dir, 'base'))).toBe(true);
  });

  test('a recorded directory still held is said again, and kept for the next start', async () => {
    const dir = await runWithBase();
    fault.renames = 5;
    await discard();
    fault.renames = 5;
    const left = await removeDiscarded(store);
    expect(left).toEqual([{ directory: dir, reason: expect.stringContaining('EBUSY') as unknown, retried: 'at-host-start' }]);
    expect(await exists(dir)).toBe(true);
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(dir)).toBe(false);
  });

  test('a record that cannot be removed is named, and the start-up goes on (codex-5, gemini-3)', async () => {
    const dir = await runWithBase();
    fault.renames = 5;
    expect((await discard())?.retried).toBe('at-host-start');
    fault.markRemovals = 1;
    const left = await removeDiscarded(store);
    expect(left).toEqual([{ directory: expect.stringMatching(/\.json$/u) as unknown, reason: expect.stringContaining('EBUSY') as unknown, retried: 'at-host-start' }]);
    // The directory it recorded was taken and removed all the same.
    expect(await exists(dir)).toBe(false);
    expect(await copies()).toEqual([expect.stringMatching(/\.json$/u)]);
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await copies()).toEqual([]);
  });

  test('a run directory nothing recorded is never touched', async () => {
    const dir = await runWithBase();
    await mkdir(join(root, '.discarded'));
    expect(await removeDiscarded(store)).toEqual([]);
    expect(await exists(join(dir, 'base', 'src', 'a.ts'))).toBe(true);
  });
});
