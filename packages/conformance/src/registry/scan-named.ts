/**
 * R93: static analysis reads each source file under a name its language
 * rule parses. The pinned Semgrep parses no `.mts` or `.cts` file, no
 * extension in another case, no script named by its first line that is not
 * executable, and no script whose first line names `deno`, `bun` or `tsx`.
 * The change under review chooses a file's name and mode, so the runtime
 * gives each such file, in its own copy, a name the language rules parse,
 * and reports what they find at the file's own path. A file still read by
 * no rule of its language is refused, never held to a text rule (I5).
 *
 * Every row runs the pinned Semgrep image on R80's rigs (`scan-reach.ts`).
 */
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { withProvider } from './local-sandbox.js';
import { EVAL_TS, lay, NODE_MANIFEST, scan, semgrepRule, type Files } from './scan-reach.js';

const adapters = async () => import('@olympus-ai/adapters');

/**
 * Rules for every language the runtime calls source, and no text rule: what reads a file must parse it. Each language's
 * rule matches a call the other's does not, so a file parsed as the wrong language reports nothing (R93 review, codex-5,
 * gemini-4).
 */
const LANGUAGE_RULES = `${semgrepRule('javascript, typescript')}${semgrepRule('python', 'pattern: exec(...)').replace('rules:\n', '').replace('id: seeded', 'id: seeded-python')}`;
/** A text rule scoped to `.mts` files by their own name, as `init` wrote one until R93. */
const MTS_TEXT_RULE = "  - id: text-mts\n    languages: [regex]\n    severity: ERROR\n    message: seeded\n    pattern-regex: \\beval\\s*\\(\n    paths:\n      include: ['*.mts']\n";
const TEXT_ALONE = `rules:\n${MTS_TEXT_RULE}`;
const EVAL_MODULE = 'export const f = (x: string) => eval (x);\n';
const NODE_SCRIPT = '#!/usr/bin/env node\nmodule.exports = (x) => eval(x);\n';
const DENO_SCRIPT = '#!/usr/bin/env -S deno run\nconst f = (x: string): number => eval(x);\nexport { f };\n';
const PYTHON_SCRIPT = '#!/usr/bin/env python3\nexec(input())\n';
/** A Python script whose first line also names node, as an operand of `-u`: which interpreter `env` runs is not worked out. */
const AMBIGUOUS_SCRIPT = '#!/usr/bin/env -S -u node python3\nexec(input())\n';

const STATIC = 'static-analysis scanner semgrep/semgrep';

const NAMED_FOR_ITS_LANGUAGE = runtime({
  id: 'I5.static-analysis-reads-each-source-file-under-a-name-its-language-parses',
  title:
    "the pinned Semgrep, run by the runtime with a rule for JavaScript and TypeScript that matches eval and one for Python that matches exec, and no text rule, finds eval in a .mts file, a .cts file, a file named UP.TS, a script whose first line names node, neither executable, and a script whose first line names deno, and exec in a script whose first line names python3, not executable, and reports each at the file's own path, with no name the runtime gave in the stored result; a text rule scoped to .mts files beside those rules still reports at the .mts file; a text rule alone over the .mts file is refused naming the scanner and the file as read by no rule of its language; a tree that already holds the name a file would be given, in any case, is refused naming the file; and a .js file whose first line names python3, and a script whose first line names node as an option's operand before python3, are each refused naming the file as one whose language could not be named (needs Docker)",
  timeoutMs: 1_800_000,
  run: async () => {
    const { semgrepParsedAs } = await adapters();
    await withProvider('conformance-r93-named-', async (provider, _dirs, base) => {
      const odd: Files = {
        'package.json': NODE_MANIFEST,
        'src/app.ts': EVAL_TS,
        'src/mod.mts': EVAL_MODULE,
        'legacy.cts': EVAL_MODULE,
        'src/UP.TS': EVAL_TS,
        'bin/cli': NODE_SCRIPT,
        'bin/tool': PYTHON_SCRIPT,
        'bin/task': DENO_SCRIPT,
      };
      const tree = await lay(join(base, 'odd'), odd);
      // Not executable where the host keeps modes: the pinned Semgrep parses such a script only when it is (run for R85).
      for (const script of ['cli', 'tool', 'task']) await chmod(join(tree, 'bin', script), 0o644);

      const found = await scan(provider, join(base, 'scratch-found'), tree, 'static-analysis', LANGUAGE_RULES);
      if (!found.ok) throw new Error(`I5: language rules over source the runtime can name for its language were refused: ${found.reason}`);
      const own = ['bin/cli', 'bin/task', 'bin/tool', 'legacy.cts', 'src/UP.TS', 'src/app.ts', 'src/mod.mts'];
      if (JSON.stringify(found.paths) !== JSON.stringify(own)) throw new Error(`I5: the language rules reported eval at ${JSON.stringify(found.paths)}, not at ${JSON.stringify(own)}`);
      // The names the runtime gives, asked of the scanner's own rule, so a change to the scheme is still checked.
      const given = Object.entries(odd).map(([path, text]) => semgrepParsedAs(path, text.split('\n')[0] ?? '')).filter((name): name is string => typeof name === 'string');
      if (given.length !== 6) throw new Error(`I5: the runtime gives ${String(given.length)} of the tree's files a name, not the 6 its language rules do not parse: ${JSON.stringify(given)}`);
      for (const name of given) {
        if (found.stored.includes(name)) throw new Error(`I5: the name ${name} the runtime gave a file is in the stored result`);
      }

      const beside = await scan(provider, join(base, 'scratch-beside'), tree, 'static-analysis', `${LANGUAGE_RULES}${MTS_TEXT_RULE}`);
      if (!beside.ok) throw new Error(`I5: a text rule scoped to .mts beside the language rules was refused: ${beside.reason}`);
      if (beside.paths.filter((path) => path === 'src/mod.mts').length !== 2) throw new Error(`I5: the text rule scoped to .mts files did not read src/mod.mts by its own name: ${JSON.stringify(beside.paths)}`);

      const module = await lay(join(base, 'module'), { 'package.json': NODE_MANIFEST, 'src/mod.mts': EVAL_MODULE });
      const text = await scan(provider, join(base, 'scratch-text'), module, 'static-analysis', TEXT_ALONE);
      if (text.ok || !(text.reason.includes(STATIC) && text.reason.includes('ran no rule of its own language over') && text.reason.includes('src/mod.mts among them'))) {
        throw new Error(`I5: a text rule alone over a .mts file was not refused as read by no rule of its language: ${JSON.stringify(text)}`);
      }

      // R93 review, codex-1, codex-2, gemini-1, gemini-3: run directly, each runs as Python, whatever else its name or line says.
      for (const [label, path, text] of [['a .js file whose first line names python3', 'bin/tool.js', PYTHON_SCRIPT], ['a script whose first line names node before python3', 'bin/tool', AMBIGUOUS_SCRIPT]] as const) {
        const tree = await lay(join(base, `unnamed-${path.replace(/\W/g, '-')}`), { 'package.json': NODE_MANIFEST, 'src/app.ts': EVAL_TS, [path]: text });
        const refused = await scan(provider, join(base, `scratch-unnamed-${path.replace(/\W/g, '-')}`), tree, 'static-analysis', LANGUAGE_RULES);
        if (refused.ok || !(refused.reason.includes(STATIC) && refused.reason.includes(`could not give ${path} a name its language rules parse as the language it runs as`))) {
          throw new Error(`I5: ${label} was not refused naming the file: ${JSON.stringify(refused)}`);
        }
      }

      for (const [index, held] of ['src/mod.mts.ts', 'src/MOD.MTS.TS'].entries()) {
        const clash = await lay(join(base, `clash-${String(index)}`), { 'package.json': NODE_MANIFEST, 'src/mod.mts': EVAL_MODULE, [held]: EVAL_TS });
        const refused = await scan(provider, join(base, `scratch-clash-${String(index)}`), clash, 'static-analysis', LANGUAGE_RULES);
        if (refused.ok || !(refused.reason.includes(STATIC) && refused.reason.includes('src/mod.mts') && refused.reason.includes('already holds'))) {
          throw new Error(`I5: a tree holding ${held} beside src/mod.mts was not refused naming the file: ${JSON.stringify(refused)}`);
        }
      }
    });
  },
});

export const R93_I5: readonly LocalAssertion[] = [NAMED_FOR_ITS_LANGUAGE];
