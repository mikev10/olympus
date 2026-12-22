/**
 * R103 (#395): admission bounds a request as a whole. R97 holds each file it
 * reads to the workspace and to 1 MiB; this holds how many files a request
 * may name and how many bytes they may hold together, and finds a file named
 * twice by the file itself, not by its spelling. Each refusal comes before a
 * base is taken, a sandbox provisioned, a model called, or anything
 * recorded, and each assertion fails when its check is deleted (I8).
 */
import { link, mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunRequest } from '@olympus-ai/api';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { refusedBeforeAnySpend, started } from './admission-reads.js';
import { ARTIFACTS, withLine, type LineRig } from './line.js';

const api = async () => import('@olympus-ai/api');

type Artifacts = RunRequest['artifacts'];

/** The stated figures, held here so a change to either is a change to this file too (D-R103-02). */
const STATED_COUNT = 256;
const STATED_BYTES = 16 * 1024 * 1024;

/** Every file the line fixture's artifacts name, read from them so a file added there moves the bounds' fixtures with it (review, gemini-6). */
const FIXTURE_FILES: readonly string[] = [...ARTIFACTS.spec, ...ARTIFACTS.acceptanceTests, ARTIFACTS.verificationManifest, ARTIFACTS.taskGraph, ...Object.values(ARTIFACTS.specParts)];

async function statedFigures(): Promise<void> {
  // Read as numbers: the code's figures are held to the stated ones, whatever literal type the code gives them.
  const { ARTIFACTS_MAX_COUNT, ARTIFACTS_MAX_BYTES }: { readonly ARTIFACTS_MAX_COUNT: number; readonly ARTIFACTS_MAX_BYTES: number } = await api();
  if (ARTIFACTS_MAX_COUNT !== STATED_COUNT) throw new Error(`R103: the stated most artifacts is ${String(ARTIFACTS_MAX_COUNT)}, not the ${String(STATED_COUNT)} the runs guide (docs/guide/runs.md) states`);
  if (ARTIFACTS_MAX_BYTES !== STATED_BYTES) throw new Error(`R103: the stated most bytes is ${String(ARTIFACTS_MAX_BYTES)}, not the ${String(STATED_BYTES)} the runs guide (docs/guide/runs.md) states`);
}

/** A request naming `total` files: the fixture's, and small spec files, each present and readable, so nothing but the count can refuse it. */
function named(rig: LineRig, total: number): { readonly artifacts: Artifacts; readonly arrange: () => Promise<void> } {
  const names = Array.from({ length: total - FIXTURE_FILES.length }, (_, i) => `specs/part-${String(i)}.md`);
  return {
    artifacts: { ...ARTIFACTS, spec: [...ARTIFACTS.spec, ...names] },
    arrange: async () => {
      await mkdir(join(rig.dirs.artifacts, 'specs'), { recursive: true });
      for (const [i, name] of names.entries()) await writeFile(join(rig.dirs.artifacts, name), `part ${String(i)} of the spec\n`);
    },
  };
}

/**
 * A request whose files hold `total` bytes together: the fixture's, and spec
 * files each at most the per-file size R97 states, so nothing but the total
 * can refuse it. The sizes are fixed by the fixture's, which `arrange` reads.
 */
async function sized(rig: LineRig, total: number): Promise<{ readonly artifacts: Artifacts; readonly arrange: () => Promise<void> }> {
  const { WORKSPACE_FILE_MAX_BYTES } = await api();
  let fixture = 0;
  for (const name of FIXTURE_FILES) fixture += (await stat(join(rig.dirs.artifacts, name))).size;
  const sizes: number[] = [];
  let left = total - fixture;
  while (left > 0) {
    const size = Math.min(left, WORKSPACE_FILE_MAX_BYTES);
    sizes.push(size);
    left -= size;
  }
  const names = sizes.map((_, i) => `large/part-${String(i)}.md`);
  return {
    artifacts: { ...ARTIFACTS, spec: [...ARTIFACTS.spec, ...names] },
    arrange: async () => {
      await mkdir(join(rig.dirs.artifacts, 'large'), { recursive: true });
      // Each file's bytes differ, so none is taken for another by anything but its name.
      for (const [i, name] of names.entries()) await writeFile(join(rig.dirs.artifacts, name), new Uint8Array(sizes[i] ?? 0).fill(0x61 + (i % 26)));
    },
  };
}

/** Throws unless admitting `artifacts` over the workspace `arrange` leaves succeeds. */
async function admitted(rig: LineRig, what: string, arrange: () => Promise<void>, artifacts: Artifacts): Promise<void> {
  const { admitRun } = await api();
  const req = await rig.request(await rig.components());
  await arrange();
  const outcome = await admitRun({ ...req, artifacts });
  if (!outcome.ok) throw new Error(`R103 control: ${what} was refused: ${JSON.stringify(outcome).slice(0, 600)}`);
}

export const ADMISSION_BOUNDS_HOW_MANY_ARTIFACTS_A_REQUEST_NAMES: LocalAssertion = runtime({
  id: 'I5.admission-bounds-how-many-artifacts-a-request-names',
  title:
    'a run whose artifacts name one file more than the stated most, which is 256, counted across the spec, the acceptance tests and every single file, is refused at admission as too many, the refusal naming the bound, though every file is present and readable, with no sandbox provisioned, no task handed to a driver, no run state and no base left; a request naming exactly 256 is admitted (R103, #395)',
  run: async () => {
    await statedFigures();
    await withLine('r103-many-', async (rig) => {
      const over = named(rig, STATED_COUNT + 1);
      const run = await started(rig, over.arrange, over.artifacts);
      const message = await refusedBeforeAnySpend(rig, 'a request naming one artifact over the bound', run, 'artifacts', 'too-many', 'R103');
      if (!message.includes(String(STATED_COUNT)) || !message.includes(String(STATED_COUNT + 1))) throw new Error(`R103: too many artifacts were refused with "${message}", which names neither the count nor the bound`);
    });
    await withLine('r103-count-at-', async (rig) => {
      const at = named(rig, STATED_COUNT);
      await admitted(rig, 'a request naming exactly the most artifacts', at.arrange, at.artifacts);
    });
  },
});

export const ADMISSION_BOUNDS_THE_BYTES_A_REQUEST_READS: LocalAssertion = runtime({
  id: 'I5.admission-bounds-the-bytes-a-request-reads',
  title:
    'a run whose artifacts hold one byte more together than the stated most, which is 16 MiB, each file within the size R97 states, is refused at admission as too large, the refusal naming the bound, with no sandbox provisioned, no task handed to a driver, no run state and no base left; artifacts of exactly 16 MiB together are admitted (R103, #395)',
  run: async () => {
    await statedFigures();
    await withLine('r103-large-', async (rig) => {
      const over = await sized(rig, STATED_BYTES + 1);
      const run = await started(rig, over.arrange, over.artifacts);
      const message = await refusedBeforeAnySpend(rig, 'a request one byte over the bound', run, 'artifacts', 'too-large', 'R103');
      if (!message.includes(String(STATED_BYTES))) throw new Error(`R103: artifacts over the bound were refused with "${message}", which does not name it`);
    });
    await withLine('r103-bytes-at-', async (rig) => {
      const at = await sized(rig, STATED_BYTES);
      await admitted(rig, 'artifacts of exactly the most bytes', at.arrange, at.artifacts);
    });
  },
});

export const ADMISSION_REFUSES_ONE_FILE_NAMED_TWICE: LocalAssertion = runtime({
  id: 'I5.admission-refuses-one-file-named-twice',
  title:
    "a run that names one file twice is refused at admission as a duplicate, at the second name, with no sandbox provisioned, no task handed to a driver, no run state and no base left, whether the two names are `spec.md` and `./spec.md` in one list or in two, a file and a link to it inside the workspace, one file reached through a linked directory and directly, a file and a hard link to it, a single file named again in another slot, or (where the file system ignores case) two spellings that differ only in case; two files with the same bytes are admitted (R103, #395)",
  run: async () => {
    // Each case names where the second name is and what the first name was, which the refusal must give (review, codex-7 and gemini-3).
    const cases: Array<readonly [string, string, string, Artifacts]> = [
      ['a spec and the same spec spelled with ./', 'artifacts.spec[1]', 'spec.md', { ...ARTIFACTS, spec: ['spec.md', './spec.md'] }],
      ['a spec named again as an acceptance test', 'artifacts.acceptanceTests[1]', 'spec.md', { ...ARTIFACTS, acceptanceTests: ['acceptance.md', './spec.md'] }],
      ['a spec and a file link to it', 'artifacts.spec[1]', 'spec.md', { ...ARTIFACTS, spec: ['spec.md', 'alias.md'] }],
      ['a file directly and through a linked directory', 'artifacts.spec[2]', 'real/part.md', { ...ARTIFACTS, spec: ['spec.md', 'real/part.md', 'linked/part.md'] }],
      ['a spec and a hard link to it', 'artifacts.spec[1]', 'spec.md', { ...ARTIFACTS, spec: ['spec.md', 'hard.md'] }],
      // A single file named twice, not only a list's entry (review, gemini-2).
      ['the verification manifest named again as the acceptance manifest', 'artifacts.acceptanceManifest', 'verify.json', { ...ARTIFACTS, acceptanceManifest: './verify.json' }],
    ];
    for (const [index, [what, at, firstName, artifacts]] of cases.entries()) {
      await withLine(`r103-twice-${String(index)}-`, async (rig) => {
        const dir = rig.dirs.artifacts;
        const run = await started(rig, async () => {
          await mkdir(join(dir, 'real'));
          await writeFile(join(dir, 'real', 'part.md'), 'a part of the spec\n');
          await symlink(join(dir, 'real'), join(dir, 'linked'), 'junction');
          await symlink(join(dir, 'spec.md'), join(dir, 'alias.md'), 'file');
          await link(join(dir, 'spec.md'), join(dir, 'hard.md'));
        }, artifacts);
        const message = await refusedBeforeAnySpend(rig, what, run, at, 'duplicate', 'R103');
        if (!message.includes(`'${firstName}'`)) throw new Error(`R103: ${what} was refused with "${message}", which does not name the first name, '${firstName}'`);
      });
    }
    // Where the file system ignores case, a name that differs only in case is the same file.
    await withLine('r103-case-', async (rig) => {
      // Only "no such file" says the file system keeps case; any other failure to look is thrown, never read as an answer (review, codex-6).
      const ignoresCase = await stat(join(rig.dirs.artifacts, 'SPEC.MD')).then(() => true, (error: unknown) => {
        if ((error as { code?: unknown }).code === 'ENOENT') return false;
        throw error;
      });
      if (!ignoresCase) return;
      const run = await started(rig, () => Promise.resolve(), { ...ARTIFACTS, spec: ['spec.md', 'SPEC.MD'] });
      await refusedBeforeAnySpend(rig, 'a spec and the same spec in capitals', run, 'artifacts.spec[1]', 'duplicate', 'R103');
    });
    // The control: a duplicate is one file, not the same bytes.
    await withLine('r103-copy-', async (rig) => {
      await admitted(rig, 'a spec and a copy of it', async () => {
        await writeFile(join(rig.dirs.artifacts, 'copy.md'), await readFile(join(rig.dirs.artifacts, 'spec.md')));
      }, { ...ARTIFACTS, spec: ['spec.md', 'copy.md'] });
    });
  },
});

export const R103_I5: readonly LocalAssertion[] = [
  ADMISSION_BOUNDS_HOW_MANY_ARTIFACTS_A_REQUEST_NAMES,
  ADMISSION_BOUNDS_THE_BYTES_A_REQUEST_READS,
  ADMISSION_REFUSES_ONE_FILE_NAMED_TWICE,
];
