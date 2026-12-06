/**
 * `regularFileIn`: whether a tree-relative path names a regular file of a
 * tree, reached through no link (R44a, gemini-1). A drafted command may
 * name such a file of the base; a path that passes through a linked
 * directory names whatever the link points at, under another spelling than
 * the one a change to it would be reported by.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { regularFileIn } from '../src/workspace.js';

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'regular-file-'));
  await mkdir(join(root, 'real', 'deep'), { recursive: true });
  await writeFile(join(root, 'real', 'file.txt'), 'x');
  await writeFile(join(root, 'real', 'deep', 'file.txt'), 'x');
  // A junction on Windows, which needs no privilege; the type is ignored elsewhere.
  await symlink(join(root, 'real'), join(root, 'linked'), 'junction');
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('regularFileIn', () => {
  it('takes a regular file reached through directories alone', async () => {
    expect(await regularFileIn(root, 'real/file.txt')).toBe(true);
    expect(await regularFileIn(root, 'real/deep/file.txt')).toBe(true);
  });

  it('refuses a directory, an absent path, and a link', async () => {
    expect(await regularFileIn(root, 'real')).toBe(false);
    expect(await regularFileIn(root, 'real/absent.txt')).toBe(false);
    expect(await regularFileIn(root, 'linked')).toBe(false);
  });

  it('refuses a file reached through a linked directory, at any depth', async () => {
    expect(await regularFileIn(root, 'linked/file.txt')).toBe(false);
    expect(await regularFileIn(root, 'linked/deep/file.txt')).toBe(false);
  });
});
