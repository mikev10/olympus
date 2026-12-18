/**
 * R104 (#400): an error while admission reads the base is a refusal that
 * leaves nothing behind. Admission writes the base from the commit and then
 * reads it before anything is spent; a read that threw left the error with
 * no reason and the base on disk. The read that throws on a base the runtime
 * wrote itself is the overlay of the run's artifacts, where the commit holds
 * a directory at an artifact's path or a file where its parent directory
 * would be. One free assertion, failing with the overlay's handling removed
 * (I8). A second holds the lookup for the directory a drafting run's drafts
 * are written in to the same rule: a file or a link there is refused, where a
 * loose lookup read it as no directory (review, gemini-1). The other reads
 * throw only on a host fault, and are shown handled by the api package's own
 * tests, which inject one.
 */
import { lstat, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runtime } from '../kit/assert.js';
import { commitFixture } from '../kit/git.js';
import type { LocalAssertion } from '../kit/types.js';
import { refusedBeforeAnySpend } from './admission-reads.js';
import { recordingSandbox } from './first-run-ready.js';
import { drafting } from './drafting.js';
import { ARTIFACTS, baseOf, stubDriver, withLine, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');

interface Case {
  readonly name: string;
  /** The working tree as the commit holds it, laid out before the commit. */
  readonly committed: (dir: string, spec: string) => Promise<void>;
  /** The working tree as the person holds it, laid out after the commit. */
  readonly working: (dir: string, spec: string) => Promise<void>;
  /** The path the run names as its spec. */
  readonly spec: string;
  readonly refused: boolean;
}

const CASES: readonly Case[] = [
  // The control: the spec is uncommitted under a directory the commit does not hold, and the overlay writes it.
  {
    name: 'control',
    committed: () => Promise.resolve(),
    working: async (dir, spec) => {
      await mkdir(join(dir, 'notes'), { recursive: true });
      await writeFile(join(dir, 'notes', 'spec.md'), spec);
    },
    spec: 'notes/spec.md',
    refused: false,
  },
  // The commit holds a directory where the spec is a file: the overlay cannot hash what the commit holds there.
  {
    name: 'directory',
    committed: async (dir) => {
      await rm(join(dir, 'spec.md'));
      await mkdir(join(dir, 'spec.md'));
      await writeFile(join(dir, 'spec.md', 'part.md'), 'a part\n');
    },
    working: async (dir, spec) => {
      await rm(join(dir, 'spec.md'), { recursive: true });
      await writeFile(join(dir, 'spec.md'), spec);
    },
    spec: 'spec.md',
    refused: true,
  },
  // The commit holds a file where the spec's directory is: the overlay cannot make the directory to write the spec in.
  {
    name: 'parent',
    committed: async (dir) => {
      await writeFile(join(dir, 'notes'), 'a file\n');
    },
    working: async (dir, spec) => {
      await rm(join(dir, 'notes'));
      await mkdir(join(dir, 'notes'));
      await writeFile(join(dir, 'notes', 'spec.md'), spec);
    },
    spec: 'notes/spec.md',
    refused: true,
  },
];

async function attempt(rig: LineRig, c: Case): Promise<void> {
  const { startRun, admitRun } = await api();
  const { DEPENDENCY_TREES } = await import('@olympus-ai/adapters');
  const recording = await recordingSandbox(null);
  const driver = await stubDriver();
  const components = await rig.components({ sandbox: recording.sandbox, driver });
  const spec = await readFile(join(rig.dirs.artifacts, 'spec.md'), 'utf8');
  await c.committed(rig.dirs.artifacts, spec);
  const baseCommit = commitFixture(rig.dirs.artifacts, { without: DEPENDENCY_TREES });
  await c.working(rig.dirs.artifacts, spec);
  const req = await rig.request(components, { baseCommit, artifacts: { ...ARTIFACTS, spec: [c.spec] } });
  if (!c.refused) {
    const outcome = await admitRun(req);
    if (!outcome.ok) throw new Error(`R104 control: a spec the commit does not hold was refused: ${JSON.stringify(outcome).slice(0, 600)}`);
    return;
  }
  let outcome;
  try {
    outcome = await startRun(req);
  } catch (error) {
    throw new Error(`I5: admission threw while it read the base (${c.name}), with no refusal and no reason: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const message = await refusedBeforeAnySpend(rig, `a base the overlay cannot write (${c.name})`, { outcome, provisioned: recording.specs.length, asked: driver.requests.length }, 'baseCommit', 'unreadable', 'R104');
  // The overlay names the artifact before the error: a bare path inside the error would not show the overlay said which (review, gemini-2).
  if (!message.includes(`write the run's artifacts over it: ${c.spec}: `)) {
    throw new Error(`R104: the refusal "${message}" does not name the read that failed and the artifact it failed on`);
  }
}

export const ADMISSION_REFUSES_A_BASE_IT_CANNOT_READ: LocalAssertion = runtime({
  id: 'I5.admission-refuses-a-base-it-cannot-read',
  title:
    "a run whose base commit holds a directory at an artifact's path, or a file where an artifact's directory would be, is refused at admission as unreadable at baseCommit, the refusal naming the overlay of the run's artifacts and the artifact, with no sandbox provisioned, no task handed to a driver, no run state and no base left, where before the error left admission with no reason and the base on disk; the same spec uncommitted under a directory the commit does not hold is admitted (R104, #400)",
  run: async () => {
    for (const c of CASES) await withLine(`r104-${c.name}-`, (rig) => attempt(rig, c));
  },
});


interface DraftsCase {
  readonly name: string;
  /** What the commit holds at the directory drafts are written in, or nothing. */
  readonly at: 'nothing' | 'file' | 'link';
}

const DRAFTS_CASES: readonly DraftsCase[] = [
  // The control: the same drafting run over a base with nothing there is admitted.
  { name: 'control', at: 'nothing' },
  // A file where the directory would be: looked up loosely it reads as no directory, and the run was admitted.
  { name: 'file', at: 'file' },
  // A link where the directory would be: what the drafts would be written through is not the base's own directory.
  { name: 'link', at: 'link' },
];

async function draftsAttempt(rig: LineRig, c: DraftsCase): Promise<void> {
  const { admitRun, DRAFT_DIR } = await api();
  const { DEPENDENCY_TREES } = await import('@olympus-ai/adapters');
  const r = await drafting(rig);
  if (c.at === 'file') await writeFile(join(rig.dirs.artifacts, DRAFT_DIR), 'not a directory\n');
  if (c.at === 'link') {
    await mkdir(join(rig.dirs.artifacts, 'elsewhere'), { recursive: true });
    await writeFile(join(rig.dirs.artifacts, 'elsewhere', 'keep.md'), 'kept\n');
    await symlink('elsewhere', join(rig.dirs.artifacts, DRAFT_DIR), 'dir');
  }
  const baseCommit = commitFixture(rig.dirs.artifacts, { without: DEPENDENCY_TREES });
  let outcome;
  try {
    outcome = await admitRun(await r.request({ baseCommit }));
  } catch (error) {
    throw new Error(`I5: admission threw while it looked for the drafts directory in the base (${c.name}): ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (c.at === 'nothing') {
    if (!outcome.ok) throw new Error(`R104 control: a drafting run over a base with nothing at ${DRAFT_DIR} was refused: ${JSON.stringify(outcome).slice(0, 600)}`);
    return;
  }
  if (outcome.ok || outcome.reason !== 'invalid-request') {
    throw new Error(`I5: a drafting run over a base holding a ${c.at} at ${DRAFT_DIR} was ${outcome.ok ? 'admitted' : `refused as ${outcome.reason}`}, not refused as unreadable`);
  }
  const problem = outcome.problems.find((p) => p.path === 'baseCommit' && p.code === 'unreadable');
  if (problem === undefined || !problem.message.includes('look for the directory its drafts are written in') || !problem.message.includes(DRAFT_DIR)) {
    throw new Error(`R104: the refusal was ${JSON.stringify(outcome.problems)}, not one naming the drafts lookup and ${DRAFT_DIR}`);
  }
  if (!(await gone(await baseOf(rig)))) throw new Error(`I5: the refused run kept its base (${c.name})`);
}

export const ADMISSION_REFUSES_A_BASE_WHERE_DRAFTS_CANNOT_GO: LocalAssertion = runtime({
  id: 'I5.admission-refuses-a-base-where-drafts-cannot-go',
  title:
    'a drafting run whose base commit holds a file or a link where the directory its drafts are written in would be is refused at admission as unreadable at baseCommit, naming the lookup and the directory, with no base left, where before the lookup read either as no directory and admitted the run; the same drafting run over a base with nothing there is admitted (R104, #400, review gemini-1)',
  run: async () => {
    for (const c of DRAFTS_CASES) await withLine(`r104-drafts-${c.name}-`, (rig) => draftsAttempt(rig, c));
  },
});

export const R104_I5: readonly LocalAssertion[] = [ADMISSION_REFUSES_A_BASE_IT_CANNOT_READ, ADMISSION_REFUSES_A_BASE_WHERE_DRAFTS_CANNOT_GO];

/** Whether nothing is at `path`. Any error but its absence is the assertion's to fail on. */
async function gone(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  }
}
