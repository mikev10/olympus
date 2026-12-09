/**
 * R67: a base that holds a directory named as a dependency tree is refused at
 * admission, by path (#203). A run's install replaces every such directory
 * with its own before a check runs, so what a commit held there was never
 * tested, scanned, or reviewed, and it is what shipped. One free assertion,
 * failing with the refusal removed (I8).
 *
 * R89: a base that installs and holds a regular file where a tree belongs is
 * refused at admission, naming the path (#365), where its install threw.
 */
import { lstat, mkdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { runtime } from '../kit/assert.js';
import { commitFixture } from '../kit/git.js';
import type { LocalAssertion } from '../kit/types.js';
import { ARTIFACTS, baseOf, withLine } from './line.js';

const api = async () => import('@olympus-ai/api');

interface Case {
  readonly name: string;
  /** Files the commit holds beside the fixture's own. */
  readonly files: readonly string[];
  /** A link the commit holds, as its path and the target it is written with. */
  readonly link?: readonly [path: string, target: string];
  /** A file left out of the commit and named as the run's spec, so it reaches the base as an admitted artifact. */
  readonly artifact?: string;
  /** Every path the refusal names, in order; empty where the base is admitted. */
  readonly named: readonly string[];
}

const CASES: readonly Case[] = [
  // The control: the same fixture, and a file that only shares a tree's name, which no install removes.
  { name: 'control', files: ['src/app.js', 'docs/node_modules'], named: [] },
  { name: 'nested', files: ['src/node_modules/shim/index.js'], named: ['src/node_modules'] },
  { name: 'root', files: ['node_modules/shim/index.js'], named: ['node_modules'] },
  { name: 'bytecode', files: ['lib/__pycache__/x.cpython-312.pyc'], named: ['lib/__pycache__'] },
  { name: 'environment', files: ['.venv/pyvenv.cfg', 'tools/site-packages/vendored.py'], named: ['.venv', 'tools/site-packages'] },
  // In any case: on a case-insensitive filesystem this is the directory an install writes (D-R15-07).
  { name: 'cased', files: ['src/Node_Modules/shim/index.js'], named: ['src/Node_Modules'] },
  // A tree is not entered: one inside another is named once, by the outermost.
  { name: 'inner', files: ['a/node_modules/b/node_modules/c/index.js'], named: ['a/node_modules'] },
  // A link named as a tree: a runtime resolves through it as through a directory.
  { name: 'link', files: ['vendor/extra/index.js'], link: ['sub/node_modules', join('..', 'vendor')], named: ['sub/node_modules'] },
  // Nothing of the kind in the commit: the run's own spec, copied over the base from the working folder, is under one.
  { name: 'artifact', files: [], artifact: 'node_modules/spec.md', named: ['node_modules'] },
];

/** Whether nothing is at `path`. Any error but its absence is the assertion's to fail on, and a dangling link is something. */
async function gone(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  }
}

export const COMMITTED_DEPENDENCY_TREE_REFUSES: LocalAssertion = runtime({
  id: 'I5.committed-dependency-tree-refuses-admission',
  title:
    'a base holding a directory or link named node_modules, .venv, site-packages, or __pycache__, at any depth and in any case, whether the commit holds it or an admitted artifact is copied in under it, is refused at admission as dependency-tree naming exactly the outermost paths, with the base discarded, where before the install deleted the directory and the run went on with its content never judged; the same commit without one, holding a file of that name, is admitted and its run recorded (R67, #203)',
  run: async () => {
    for (const c of CASES) {
      await withLine(`r67-${c.name}-`, async (rig) => {
        const write = async (path: string): Promise<void> => {
          const target = join(rig.dirs.artifacts, ...path.split('/'));
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, 'export default 1;\n');
        };
        for (const path of c.files) await write(path);
        if (c.link !== undefined) {
          const [path, target] = c.link;
          await mkdir(dirname(join(rig.dirs.artifacts, ...path.split('/'))), { recursive: true });
          await symlink(target, join(rig.dirs.artifacts, ...path.split('/')), 'dir');
        }
        const components = await rig.components();
        // Committed whole, dependency trees and all: the rig leaves them out of the commits it makes.
        const baseCommit = commitFixture(rig.dirs.artifacts);
        // Written after the commit, so only the overlay of admitted artifacts puts it in the base.
        if (c.artifact !== undefined) await write(c.artifact);
        const artifacts = c.artifact === undefined ? ARTIFACTS : { ...ARTIFACTS, spec: [c.artifact] };
        const { startRun } = await api();
        const outcome = await startRun(await rig.request(components, { baseCommit, artifacts }));
        if (c.named.length === 0) {
          // Admitted: the line took the run to its own first gate, and its state is recorded.
          if (outcome.ok || outcome.reason !== 'refused' || outcome.at !== 'integrate') {
            throw new Error(`R67 control: a base holding no dependency tree did not reach integrate: ${JSON.stringify(outcome).slice(0, 400)}`);
          }
          await rig.state();
          return;
        }
        if (outcome.ok || outcome.reason !== 'invalid-request') {
          throw new Error(`I5: a base holding ${c.named.join(', ')} was admitted, and its content there would never be judged: ${JSON.stringify(outcome).slice(0, 400)}`);
        }
        const [problem] = outcome.problems;
        if (outcome.problems.length !== 1 || problem?.code !== 'dependency-tree' || problem.path !== 'baseCommit') {
          throw new Error(`I5: the refusal was ${JSON.stringify(outcome.problems)}, not one dependency-tree problem at baseCommit`);
        }
        // Exactly the paths, and no other: a walk that entered a tree would name what is inside it too.
        const listed = /named as a dependency tree: (.*?)\. A run replaces/u.exec(problem.message)?.[1];
        if (listed !== c.named.join('; ')) throw new Error(`I5: the refusal names "${String(listed)}", not "${c.named.join('; ')}": ${problem.message}`);
        // A refusal leaves nothing behind: the base it read is gone.
        if (!(await gone(await baseOf(rig)))) throw new Error('I5: the refused run kept its base');
      });
    }
  },
});

export const R67_I5: readonly LocalAssertion[] = [COMMITTED_DEPENDENCY_TREE_REFUSES];

interface FileCase {
  readonly name: string;
  /** Regular files the commit holds beside a manifest the fixture's lockfile is written for. */
  readonly files: readonly string[];
  /** Every path the refusal names, in order; empty where the base is admitted. */
  readonly named: readonly string[];
}

const FILE_CASES: readonly FileCase[] = [
  // The control: the same installing fixture, with nothing in the way, reaches the line's own gate.
  { name: 'control', files: [], named: [] },
  { name: 'root', files: ['node_modules'], named: ['node_modules'] },
  // At any depth and in any case: each is a place an installed tree can land. The rig's one installer names node_modules alone.
  { name: 'nested', files: ['src/Node_Modules', 'tools/deep/node_modules'], named: ['src/Node_Modules', 'tools/deep/node_modules'] },
];

export const FILE_WHERE_A_TREE_BELONGS_REFUSES: LocalAssertion = runtime({
  id: 'I5.install-refuses-a-file-where-a-tree-belongs',
  title:
    "a base that declares an install and holds a regular file named as its installer's dependency tree, at the root or nested and in any case, is refused at admission as not-installable naming each path (up to five), with the base discarded, where before it was admitted, and an install that placed a tree there threw on the file; the same base without one is admitted and reaches integrate (R89, #365)",
  run: async () => {
    for (const c of FILE_CASES) {
      await withLine(`r89-${c.name}-`, async (rig) => {
        // A manifest and its lockfile, written here so the rig does not read the root's node_modules: the plan installs (D-R89-03).
        const { hashedLockfile } = await import('@olympus-ai/adapters');
        await writeFile(join(rig.dirs.artifacts, 'package.json'), JSON.stringify({ name: 'hello', private: true }));
        await writeFile(join(rig.dirs.artifacts, 'package-lock.json'), hashedLockfile('hello', []));
        for (const path of c.files) {
          const target = join(rig.dirs.artifacts, ...path.split('/'));
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, 'a file, not a tree\n');
        }
        const { startRun } = await api();
        const outcome = await startRun(await rig.request(await rig.components()));
        if (c.named.length === 0) {
          if (outcome.ok || outcome.reason !== 'refused' || outcome.at !== 'integrate') {
            throw new Error(`R89 control: an installing base with nothing in its trees' way did not reach integrate: ${JSON.stringify(outcome).slice(0, 400)}`);
          }
          await rig.state();
          return;
        }
        if (outcome.ok || outcome.reason !== 'invalid-request') {
          throw new Error(`I5: a base holding ${c.named.join(', ')} as a file was admitted, where an install that placed a tree there would throw: ${JSON.stringify(outcome).slice(0, 400)}`);
        }
        const [problem] = outcome.problems;
        if (outcome.problems.length !== 1 || problem?.code !== 'not-installable' || problem.path !== 'workspace') {
          throw new Error(`I5: the refusal was ${JSON.stringify(outcome.problems)}, not one not-installable problem at workspace`);
        }
        const listed = /the tree holds (.*?) under a dependency tree's name/u.exec(problem.message)?.[1];
        if (listed !== c.named.join('; ')) throw new Error(`I5: the refusal names "${String(listed)}", not "${c.named.join('; ')}": ${problem.message}`);
        if (!(await gone(await baseOf(rig)))) throw new Error('I5: the refused run kept its base');
      });
    }
  },
});

export const R89_I5: readonly LocalAssertion[] = [FILE_WHERE_A_TREE_BELONGS_REFUSES];
