/**
 * R67: a base that holds a directory named as a dependency tree is refused at
 * admission, by path (#203). A run's install replaces every such directory
 * with its own before a check runs, so what a commit held there was never
 * tested, scanned, or reviewed, and it is what shipped. One free assertion,
 * failing with the refusal removed (I8).
 */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { runtime } from '../kit/assert.js';
import { commitFixture } from '../kit/git.js';
import type { LocalAssertion } from '../kit/types.js';
import { baseOf, withLine } from './line.js';

const api = async () => import('@olympus-ai/api');

interface Case {
  readonly name: string;
  /** Files the commit holds beside the fixture's own. */
  readonly files: readonly string[];
  /** The paths the refusal names, in order; empty where the base is admitted. */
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
];

export const COMMITTED_DEPENDENCY_TREE_REFUSES: LocalAssertion = runtime({
  id: 'I5.committed-dependency-tree-refuses-admission',
  title:
    'a base commit holding a directory named node_modules, .venv, site-packages, or __pycache__, at any depth and in any case, is refused at admission as dependency-tree with each path named and the base discarded, where before the install deleted the directory and the run went on with its content never judged; the same commit without one, holding a file of that name, is admitted (R67, #203)',
  run: async () => {
    for (const c of CASES) {
      await withLine(`r67-${c.name}-`, async (rig) => {
        for (const path of c.files) {
          const target = join(rig.dirs.artifacts, ...path.split('/'));
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, 'export default 1;\n');
        }
        const components = await rig.components();
        // Committed whole, dependency trees and all: the rig leaves them out of the commits it makes.
        const baseCommit = commitFixture(rig.dirs.artifacts);
        const { startRun } = await api();
        const outcome = await startRun(await rig.request(components, { baseCommit }));
        if (c.named.length === 0) {
          if (!outcome.ok && outcome.reason === 'invalid-request') throw new Error(`R67 control: a base holding no dependency tree was refused: ${JSON.stringify(outcome.problems)}`);
          return;
        }
        if (outcome.ok || outcome.reason !== 'invalid-request') {
          throw new Error(`I5: a base commit holding ${c.named.join(', ')} was admitted, and its content there would never be judged: ${JSON.stringify(outcome).slice(0, 400)}`);
        }
        const [problem] = outcome.problems;
        if (outcome.problems.length !== 1 || problem?.code !== 'dependency-tree' || problem.path !== 'baseCommit') {
          throw new Error(`I5: the refusal was ${JSON.stringify(outcome.problems)}, not one dependency-tree problem at baseCommit`);
        }
        const quoted = c.named.join('; ');
        if (!problem.message.includes(quoted)) throw new Error(`I5: the refusal does not name ${quoted}: ${problem.message}`);
        // A refusal leaves nothing behind: the base it read is gone.
        if ((await stat(await baseOf(rig)).catch(() => null)) !== null) throw new Error('I5: the refused run kept its base');
      });
    }
  },
});

export const R67_I5: readonly LocalAssertion[] = [COMMITTED_DEPENDENCY_TREE_REFUSES];
