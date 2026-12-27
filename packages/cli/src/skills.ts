/**
 * The skills a person's own assistant session drives this CLI with (R133).
 *
 * They are files this package ships, beside this module under `skills/`, so
 * they carry its version. `skills install` copies them into the person's home
 * directory, where each supported assistant reads its own skills, and into no
 * repository: Claude Code reads `~/.claude/skills`, and Codex reads
 * `~/.agents/skills`, each observed by running the pinned CLI (D-R133-01).
 * They run in the person's session, outside any run; no seat loads them.
 *
 * Each skill directory written holds a record of the package and version
 * that wrote it and the SHA-256 of every file written. A directory without
 * one, or whose files are no longer the bytes recorded, was not written by
 * this command as it stands, and the install refuses before writing
 * anything: a person's own skill, or their edit to one of these, is never
 * overwritten.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Where the package's own skills are: `skills/` beside this module, in `src/` and in `dist/` alike (the build copies them). */
export const SHIPPED_SKILLS = join(dirname(fileURLToPath(import.meta.url)), 'skills');

/** The record a written skill directory holds. */
export const RECORD = '.installed.json';

/** The home-relative directories the skills are written to: one per supported assistant. */
export const SKILL_ROOTS: ReadonlyArray<readonly [string, string]> = [
  ['.claude', 'skills'],
  ['.agents', 'skills'],
];

/** This package's name and version, from the manifest one directory above this module, in `src/` and `dist/` alike. */
export function packageIdentity(): { readonly name: string; readonly version: string } {
  const manifest = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')) as { name?: unknown; version?: unknown };
  if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') throw new Error('this package\'s manifest names no name or no version');
  return { name: manifest.name, version: manifest.version };
}

interface InstallRecord {
  readonly package: string;
  readonly version: string;
  /** Each file written, relative to the skill directory with `/`, and the SHA-256 of its bytes. */
  readonly files: Readonly<Record<string, string>>;
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Every file under `dir`, relative to it with `/`, in sorted order. */
function filesUnder(dir: string, prefix = ''): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) out.push(...filesUnder(join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out;
}

/** The shipped skills: each directory under `SHIPPED_SKILLS` that holds a `SKILL.md`, with its files' bytes. */
export function shippedSkills(source: string = SHIPPED_SKILLS): ReadonlyArray<{ readonly name: string; readonly files: ReadonlyMap<string, Buffer> }> {
  if (!existsSync(source)) throw new Error(`this package ships no skills at ${source}`);
  const skills = readdirSync(source, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(source, e.name, 'SKILL.md')))
    .map((e) => e.name)
    .sort();
  if (skills.length === 0) throw new Error(`this package ships no skills at ${source}`);
  return skills.map((name) => ({ name, files: new Map(filesUnder(join(source, name)).map((rel) => [rel, readFileSync(join(source, name, ...rel.split('/')))])) }));
}

function readRecord(dir: string): InstallRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(dir, RECORD), 'utf8')) as unknown;
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { package: pkg, version, files } = parsed as { package?: unknown; version?: unknown; files?: unknown };
  if (typeof pkg !== 'string' || typeof version !== 'string' || typeof files !== 'object' || files === null || Array.isArray(files)) return null;
  if (!Object.values(files).every((v) => typeof v === 'string')) return null;
  return { package: pkg, version, files: files as Record<string, string> };
}

/** Whether `dir` holds exactly the files its record names, each with the bytes recorded. */
function asRecorded(dir: string, record: InstallRecord): boolean {
  const present = filesUnder(dir).filter((rel) => rel !== RECORD);
  const named = Object.keys(record.files).sort();
  if (present.length !== named.length || present.some((rel, i) => rel !== named[i])) return false;
  return named.every((rel) => sha256(readFileSync(join(dir, ...rel.split('/')))) === record.files[rel]);
}

export type InstallOutcome =
  | { readonly ok: true; readonly written: readonly string[]; readonly current: readonly string[] }
  | { readonly ok: false; readonly refused: readonly string[] };

/**
 * Writes every shipped skill under each assistant's directory in `home`.
 * A skill already there at this version, with the bytes shipped, is left
 * alone; one this command wrote at another version is replaced; anything
 * else in the way is refused, and then nothing at all is written.
 */
export async function installSkills(home: string, identity = packageIdentity(), source: string = SHIPPED_SKILLS): Promise<InstallOutcome> {
  const skills = shippedSkills(source);
  const plan: Array<{ dir: string; files: ReadonlyMap<string, Buffer>; replace: InstallRecord | null }> = [];
  const current: string[] = [];
  const refused: string[] = [];
  for (const root of SKILL_ROOTS) {
    for (const skill of skills) {
      const dir = join(home, ...root, skill.name);
      if (!existsSync(dir)) {
        plan.push({ dir, files: skill.files, replace: null });
        continue;
      }
      if (!statSync(dir).isDirectory()) {
        refused.push(`${dir} is not a directory this command wrote`);
        continue;
      }
      const record = readRecord(dir);
      // No record, or another package's: either way, not a skill this command wrote.
      const ours = record !== null && record.package === identity.name ? record : null;
      if (ours === null) {
        refused.push(`${dir} holds a skill this command did not write`);
        continue;
      }
      if (!asRecorded(dir, ours)) {
        refused.push(`${dir} has been changed since this command wrote it`);
        continue;
      }
      const same = ours.version === identity.version
        && Object.keys(ours.files).length === skill.files.size
        && [...skill.files].every(([rel, bytes]) => ours.files[rel] === sha256(bytes));
      if (same) current.push(dir);
      else plan.push({ dir, files: skill.files, replace: ours });
    }
  }
  if (refused.length > 0) return { ok: false, refused };
  for (const step of plan) {
    if (step.replace !== null) {
      for (const rel of Object.keys(step.replace.files)) await rm(join(step.dir, ...rel.split('/')), { force: true });
      await rm(join(step.dir, RECORD), { force: true });
    }
    const files: Record<string, string> = {};
    for (const [rel, bytes] of step.files) {
      const target = join(step.dir, ...rel.split('/'));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
      files[rel] = sha256(bytes);
    }
    // The record last: a directory whose writing stopped part way holds no record, and the next install refuses it rather than trusting it.
    const record: InstallRecord = { package: identity.name, version: identity.version, files };
    await writeFile(join(step.dir, RECORD), `${JSON.stringify(record, null, 2)}\n`);
  }
  return { ok: true, written: plan.map((s) => s.dir), current };
}

/** Each installed skill this package wrote at a version other than `identity`'s, by directory. */
export function staleSkills(home: string, identity = packageIdentity()): ReadonlyArray<{ readonly dir: string; readonly version: string }> {
  const stale: Array<{ dir: string; version: string }> = [];
  for (const root of SKILL_ROOTS) {
    const parent = join(home, ...root);
    if (!existsSync(parent)) continue;
    let entries: string[];
    try {
      entries = readdirSync(parent, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    } catch {
      continue;
    }
    for (const name of entries) {
      const record = readRecord(join(parent, name));
      if (record !== null && record.package === identity.name && record.version !== identity.version) stale.push({ dir: join(parent, name), version: record.version });
    }
  }
  return stale;
}
