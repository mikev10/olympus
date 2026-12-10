/**
 * `readWorkspaceFile` (R97, #369): a file a request names is read only from
 * inside the workspace as the file system resolves its path, only when it is
 * a regular file, and only up to a size. Admission's artifacts and the
 * pre-check's manifest are both read through it.
 */
import { execFileSync } from 'node:child_process';
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { workspacePathProblems } from '../src/validate.js';
import { readWorkspaceFile, WORKSPACE_FILE_MAX_BYTES } from '../src/workspace-file.js';

let workspace: string;
let outside: string;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'r97-workspace-'));
  outside = await mkdtemp(join(tmpdir(), 'r97-outside-'));
  await writeFile(join(outside, 'secret.txt'), 'a file of the host');
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe('readWorkspaceFile', () => {
  test('reads a regular file, in a directory or not, with exactly its bytes', async () => {
    await mkdir(join(workspace, 'docs'));
    await writeFile(join(workspace, 'docs', 'spec.md'), 'the spec');
    await writeFile(join(workspace, 'empty.md'), '');
    const read = await readWorkspaceFile(workspace, 'docs/spec.md');
    expect(read.ok && text(read.bytes)).toBe('the spec');
    const empty = await readWorkspaceFile(workspace, 'empty.md');
    expect(empty.ok && empty.bytes.byteLength).toBe(0);
  });

  test('refuses a link that leads out of the workspace, as the file or as a directory on the way', async () => {
    await symlink(join(outside, 'secret.txt'), join(workspace, 'linked.md'), 'file');
    await symlink(outside, join(workspace, 'linked'), 'junction');
    expect(await readWorkspaceFile(workspace, 'linked.md')).toMatchObject({ ok: false, code: 'escapes' });
    expect(await readWorkspaceFile(workspace, 'linked/secret.txt')).toMatchObject({ ok: false, code: 'escapes' });
  });

  // Review, gemini-3: a directory whose path begins with the workspace's own is still outside it.
  test('refuses a link into a sibling directory whose name begins with the workspace\'s', async () => {
    const sibling = `${workspace}-other`;
    await mkdir(sibling);
    try {
      await writeFile(join(sibling, 'secret.txt'), 'beside, not inside');
      await symlink(sibling, join(workspace, 'beside'), 'junction');
      expect(await readWorkspaceFile(workspace, 'beside/secret.txt')).toMatchObject({ ok: false, code: 'escapes' });
    } finally {
      await rm(sibling, { recursive: true, force: true });
    }
  });

  test('reads through a link that stays inside the workspace, as the file or as a directory on the way', async () => {
    await mkdir(join(workspace, 'real'));
    await writeFile(join(workspace, 'real', 'spec.md'), 'inside');
    await symlink(join(workspace, 'real', 'spec.md'), join(workspace, 'alias.md'), 'file');
    await symlink(join(workspace, 'real'), join(workspace, 'alias'), 'junction');
    const file = await readWorkspaceFile(workspace, 'alias.md');
    const through = await readWorkspaceFile(workspace, 'alias/spec.md');
    expect(file.ok && text(file.bytes)).toBe('inside');
    expect(through.ok && text(through.bytes)).toBe('inside');
  });

  // R103 (#395): two names for one file give one identity, however spelled or linked; two files with one content do not.
  test('names the file it read, the same for every name of one file and another for another file', async () => {
    await mkdir(join(workspace, 'real'));
    await writeFile(join(workspace, 'real', 'spec.md'), 'inside');
    await writeFile(join(workspace, 'copy.md'), 'inside');
    await symlink(join(workspace, 'real', 'spec.md'), join(workspace, 'alias.md'), 'file');
    await symlink(join(workspace, 'real'), join(workspace, 'alias'), 'junction');
    await link(join(workspace, 'real', 'spec.md'), join(workspace, 'hard.md'));
    const identity = async (path: string): Promise<string> => {
      const read = await readWorkspaceFile(workspace, path);
      if (!read.ok) throw new Error(`${path} was refused: ${read.why}`);
      if (read.identity === null) throw new Error(`${path} has no file id on this file system`);
      return read.identity;
    };
    const one = await identity('real/spec.md');
    for (const path of ['./real/spec.md', 'real/./spec.md', 'alias.md', 'alias/spec.md', 'hard.md']) expect(await identity(path)).toBe(one);
    expect(await identity('copy.md')).not.toBe(one);
  });

  test('refuses the workspace itself, a directory, and a file that is not there', async () => {
    await mkdir(join(workspace, 'folder'));
    expect(await readWorkspaceFile(workspace, '.')).toEqual({ ok: false, code: 'unreadable', why: 'it is not a regular file' });
    expect(await readWorkspaceFile(workspace, 'folder')).toEqual({ ok: false, code: 'unreadable', why: 'it is not a regular file' });
    expect(await readWorkspaceFile(workspace, 'absent.md')).toEqual({ ok: false, code: 'unreadable', why: '' });
  });

  test('reads a file of exactly the limit and refuses one a byte over, unread', async () => {
    await writeFile(join(workspace, 'at.md'), new Uint8Array(WORKSPACE_FILE_MAX_BYTES));
    await writeFile(join(workspace, 'over.md'), new Uint8Array(WORKSPACE_FILE_MAX_BYTES + 1));
    const at = await readWorkspaceFile(workspace, 'at.md');
    expect(at.ok && at.bytes.byteLength).toBe(WORKSPACE_FILE_MAX_BYTES);
    const over = await readWorkspaceFile(workspace, 'over.md');
    expect(over).toMatchObject({ ok: false, code: 'unreadable' });
    expect(!over.ok && over.why).toContain(String(WORKSPACE_FILE_MAX_BYTES + 1));
  });

  // Windows has no named pipe a directory can hold; there a directory is the only thing but a file a path can name.
  test.skipIf(process.platform === 'win32')('refuses a named pipe nobody writes to, and does not wait on it', async () => {
    execFileSync('mkfifo', [join(workspace, 'pipe.md')]);
    expect(await readWorkspaceFile(workspace, 'pipe.md')).toEqual({ ok: false, code: 'unreadable', why: 'it is not a regular file' });
  }, 5000);
});

describe('workspacePathProblems', () => {
  const codes = (path: string): string[] => workspacePathProblems('at', path, 'rule').map((p) => p.code);

  test('refuses an absolute path of either platform, a drive-relative one, and a .. segment', () => {
    expect(codes('/etc/passwd')).toEqual(['absolute']);
    expect(codes('C:\\Windows\\win.ini')).toEqual(['absolute']);
    expect(codes('C:spec.md')).toEqual(['absolute']);
    expect(codes('d:docs/spec.md')).toEqual(['absolute']);
    expect(codes('a/../../spec.md')).toEqual(['escapes']);
    expect(codes('a\\..\\spec.md')).toEqual(['escapes']);
  });

  test('takes a relative path, dots in a name included', () => {
    expect(codes('docs/spec.md')).toEqual([]);
    expect(codes('a..b/spec..md')).toEqual([]);
  });
});
