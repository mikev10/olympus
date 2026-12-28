/**
 * The first kind of history anchor: a file the host names, one entry to a
 * line of JSON (A-R49-02). It is worth what the operator's protection of the
 * file is worth: on a volume the runtime's user can append to and not
 * rewrite, or under an append-only attribute, a party who holds the store
 * cannot rewrite what the anchor says the last night was.
 *
 * The runtime never creates, truncates, rewrites or removes the file. It is
 * opened to append with no create flag, so a missing file is an error and
 * never an empty anchor, and a file under Linux's append-only attribute,
 * which refuses a write open without `O_APPEND`, still takes the line.
 */
import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import type { HistoryAnchor, HistoryAnchorEntry } from '../types.js';

const SHA256 = /^[0-9a-f]{64}$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const ENTRY_KEYS = ['at', 'collectedBy', 'date', 'previous', 'record', 'schedule'];

/** Why `value` is not an anchor entry, or undefined. Every key, and no other. */
export function anchorEntryProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'it is not an object';
  const entry = value as Record<string, unknown>;
  const keys = Object.keys(entry).sort();
  if (JSON.stringify(keys) !== JSON.stringify(ENTRY_KEYS)) return `it holds the keys ${keys.join(', ')}, where an entry holds ${ENTRY_KEYS.join(', ')}`;
  if (typeof entry.schedule !== 'string' || entry.schedule === '') return 'its schedule is not a name';
  if (typeof entry.date !== 'string' || !DATE.test(entry.date)) return 'its date is not YYYY-MM-DD';
  if (typeof entry.record !== 'string' || !SHA256.test(entry.record)) return 'its record is not a SHA-256';
  if (entry.previous !== null && (typeof entry.previous !== 'string' || !SHA256.test(entry.previous))) return 'its previous is neither null nor a SHA-256';
  if (typeof entry.at !== 'string' || Number.isNaN(Date.parse(entry.at))) return 'its time is not a time';
  if (entry.collectedBy !== 'runtime') return "it was not collected by 'runtime'";
  return undefined;
}

/**
 * Every entry the file holds, in order, or a throw naming why it cannot be
 * read: a line that is not an entry, a last line with no newline (an append
 * that stopped part-way), or an entry whose `previous` is not the record of
 * the entry before it for the same schedule.
 */
export function readAnchorEntries(text: string, where: string): HistoryAnchorEntry[] {
  if (text === '') return [];
  if (!text.endsWith('\n')) throw new Error(`history anchor ${where}: its last line has no newline, so an append stopped part-way`);
  const entries: HistoryAnchorEntry[] = [];
  const last = new Map<string, string>();
  for (const [index, line] of text.slice(0, -1).split('\n').entries()) {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw new Error(`history anchor ${where}: line ${String(index + 1)} is not JSON`);
    }
    const problem = anchorEntryProblem(value);
    if (problem !== undefined) throw new Error(`history anchor ${where}: line ${String(index + 1)} is not an entry: ${problem}`);
    const entry = value as HistoryAnchorEntry;
    const before = last.get(entry.schedule) ?? null;
    if (entry.previous !== before) {
      throw new Error(`history anchor ${where}: line ${String(index + 1)} names ${String(entry.previous)} as the ${entry.schedule} record before it, and the entry before it names ${String(before)}`);
    }
    last.set(entry.schedule, entry.record);
    entries.push(entry);
  }
  return entries;
}

export class FileHistoryAnchor implements HistoryAnchor {
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  /** The file's path, which the host also hands the sandbox provider as a Vault path (I1). */
  get path(): string {
    return this.#path;
  }

  async latest(schedule: string): Promise<HistoryAnchorEntry | null> {
    // A missing file throws here: the operator made it, so its absence is never read as an empty anchor (I5).
    const text = await readFile(this.#path, 'utf8');
    return readAnchorEntries(text, this.#path).filter((e) => e.schedule === schedule).at(-1) ?? null;
  }

  async append(entry: HistoryAnchorEntry): Promise<void> {
    const problem = anchorEntryProblem(entry);
    if (problem !== undefined) throw new Error(`history anchor ${this.#path}: refusing an entry: ${problem}`);
    // No O_CREAT: a file that is gone is an error, never created again empty.
    const handle = await open(this.#path, constants.O_WRONLY | constants.O_APPEND);
    try {
      const line = `${JSON.stringify({ schedule: entry.schedule, date: entry.date, record: entry.record, previous: entry.previous, at: entry.at, collectedBy: entry.collectedBy })}\n`;
      const bytes = Buffer.from(line, 'utf8');
      const { bytesWritten } = await handle.write(bytes);
      if (bytesWritten !== bytes.length) throw new Error(`history anchor ${this.#path}: wrote ${String(bytesWritten)} of ${String(bytes.length)} bytes of the entry`);
    } finally {
      await handle.close();
    }
  }
}
