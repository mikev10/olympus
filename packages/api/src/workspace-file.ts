/**
 * One file read from a person's working copy by a path a request names
 * (R97, #369): a run's artifacts at admission, and the manifest the security
 * pre-check reads. Both read through `readWorkspaceFile`, so the two cannot
 * come to disagree about the same file.
 *
 * The path is held inside the workspace as the file system resolves it, not
 * as it is spelled. What is read here is hashed, admitted, written into every
 * tree a run builds, and handed to its seats as text, so a link that leads
 * out of the workspace would carry a file of the host to all of them.
 */
import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

/** More than any artifact: a file past it is refused unread, so a request cannot have the host hold an arbitrary file in memory. */
export const WORKSPACE_FILE_MAX_BYTES = 1024 * 1024;

export type WorkspaceFileRead =
  | { readonly ok: true; readonly bytes: Uint8Array }
  /** `escapes`: a link, the file's own or a directory's on the way, leads out of the workspace. `unreadable`: anything else, with the reason where there is one to give. */
  | { readonly ok: false; readonly code: 'escapes' | 'unreadable'; readonly why: string };

/** Never waits on a pipe nobody writes to: the open returns, and the handle's own facts refuse it. Windows has no such flag and no such file. */
const READ_FLAGS = constants.O_RDONLY | ((constants as { readonly O_NONBLOCK?: number }).O_NONBLOCK ?? 0);

/**
 * The bytes of `path` under `workspace`: refused when the file resolves
 * outside the workspace, when it is not a regular file, and when it is over
 * `WORKSPACE_FILE_MAX_BYTES`. The size is read from the handle the bytes are
 * then read from. A link that stays inside the workspace is read.
 *
 * The caller has already refused a path that is absolute, drive-relative, or
 * holds a `..` segment (`workspacePathProblems`).
 */
export async function readWorkspaceFile(workspace: string, path: string): Promise<WorkspaceFileRead> {
  const unreadable = (why: string): WorkspaceFileRead => ({ ok: false, code: 'unreadable', why });
  let root: string;
  let file: string;
  try {
    root = await realpath(workspace);
    file = await realpath(resolve(workspace, path));
  } catch {
    return unreadable('');
  }
  const inside = relative(root, file);
  // The workspace itself is inside nothing else, and it is no file (review, gemini-6).
  if (inside === '') return unreadable('it is not a regular file');
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    return { ok: false, code: 'escapes', why: 'it is a link, or lies under one, that leads out of the workspace' };
  }
  try {
    const handle = await open(file, READ_FLAGS);
    try {
      const facts = await handle.stat();
      if (!facts.isFile()) return unreadable('it is not a regular file');
      if (facts.size > WORKSPACE_FILE_MAX_BYTES) {
        return unreadable(`it is ${String(facts.size)} bytes, and a file read from the workspace is at most ${String(WORKSPACE_FILE_MAX_BYTES)}`);
      }
      const bytes = new Uint8Array(facts.size);
      let read = 0;
      while (read < facts.size) {
        const { bytesRead } = await handle.read(bytes, read, facts.size - read, read);
        if (bytesRead === 0) break;
        read += bytesRead;
      }
      return { ok: true, bytes: bytes.subarray(0, read) };
    } finally {
      await handle.close();
    }
  } catch {
    return unreadable('');
  }
}
