/**
 * R83: a security scan that read part of the tree is refused. A
 * static-analysis scan whose report leaves out one source file the tree
 * holds, and a secret scan whose path allowlist hides a subdirectory or a
 * kind of source, each end as a refusal naming the scanner and what was not
 * read, never as a clean scan (I5).
 *
 * Every row runs the pinned gitleaks and Semgrep images, on R80's rigs
 * (`scan-reach.ts`): two through the runtime's own `scanTree`, and the third
 * through the line and the nightly sweep.
 */
import { join } from 'node:path';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { withProvider } from './local-sandbox.js';
import { nightlyPolicy, recordOn, SECURITY, withNightly } from './nightly.js';
import {
  DEFAULT, EVAL_TS, FIXTURES_ALLOWED, JAVASCRIPT, lay, lineOverRealScanners, NODE_MANIFEST, PAT, PYTHON, PYTHON_MANIFEST, scan, semgrepRule, TYPESCRIPT, type Files,
} from './scan-reach.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

const NODE_LANGUAGES = semgrepRule('javascript, typescript');
const EVERY_LANGUAGE = semgrepRule('javascript, typescript, python');
/** Rules for TypeScript whose own `paths` leave one file out. */
const ONE_FILE_EXCLUDED = `${TYPESCRIPT}    paths:\n      exclude: ['src/b.ts']\n`;
const PLAIN_JS = 'module.exports = (x) => x;\n';
const PLAIN_PY = 'VALUE = 1\n';
/** `eval` as the rule `init` writes for `.mts` and `.cts` reads it: as text. */
const EVAL_MODULE = 'export const f = (x: string) => eval (x);\n';

/** A global path allowlist beside the default set. */
const allowing = (pattern: string): string => `${DEFAULT}\n[allowlist]\npaths = ['''${pattern}''']\n`;
/** #321: every file in every subdirectory is allowed, and the root is not. */
const SPARES_THE_ROOT = allowing('/');

const SCANNER = 'static-analysis scanner semgrep/semgrep';
const SECRET_SCANNER = 'secret-scan scanner zricethezav/gitleaks';
const SEED_HIDDEN = 'did not report the secret the runtime seeded in a';

/** Whether `reason` is a static-analysis refusal for a scan that read part of the source and names `file` as unread. */
function leftUnread(reason: string | undefined, file: string): boolean {
  return reason !== undefined && reason.includes(SCANNER) && reason.includes('did not scan') && reason.includes(`${file} among them`);
}

const UNREAD_SOURCE_IS_REFUSED = runtime({
  id: 'I5.static-analysis-that-left-a-source-file-unread-is-refused',
  title:
    "the pinned Semgrep, run by the runtime with rules that read some of a tree's source and leave one source file out of what it scanned, is refused naming the scanner and a file it did not read: rules for TypeScript over a tree that also holds a .js file, rules for Node.js over a tree that also declares Python, a rule whose own paths exclude a file, .mts and .cts files under language rules alone, an extension in another case, and Python source under a manifest in a subdirectory, whether the tree that names the stack holds that manifest or only the scanned tree does; each of those trees under rules that read every source file is not refused, the rule set init writes over the .mts and .cts tree among them, where it reports eval in both (needs Docker)",
  timeoutMs: 1_800_000,
  run: async () => {
    const { stackManifest } = await api();
    const initRules = (stackManifest('node').checks as ReadonlyArray<{ kind?: unknown; config?: unknown }>).find((c) => c.kind === 'static-analysis')?.config;
    if (typeof initRules !== 'string') throw new Error('R83: init writes no static-analysis rules for Node.js');
    await withProvider('conformance-r83-source-', async (provider, _dirs, base) => {
      const node = { 'package.json': NODE_MANIFEST, 'src/app.ts': EVAL_TS };
      const trees: Readonly<Record<string, Files>> = {
        two: { ...node, 'eslint.config.js': 'module.exports = [];\n' },
        mixed: { ...node, 'pyproject.toml': PYTHON_MANIFEST, 'tool.py': PLAIN_PY },
        service: { ...node, 'services/api/pyproject.toml': PYTHON_MANIFEST, 'services/api/app.py': PLAIN_PY },
        excluded: { 'package.json': NODE_MANIFEST, 'src/a.ts': EVAL_TS, 'src/b.ts': EVAL_TS },
        module: { ...node, 'legacy.cts': EVAL_MODULE, 'src/mod.mts': EVAL_MODULE, 'vitest.config.mts': EVAL_MODULE },
        cased: { ...node, 'src/UP.TS': EVAL_TS },
        // The base of a change that adds the service: it names Node.js alone.
        nodeOnly: node,
      };
      const roots = new Map<string, string>();
      for (const [name, files] of Object.entries(trees)) roots.set(name, await lay(join(base, name), files));
      const root = (name: string): string => {
        const path = roots.get(name);
        if (path === undefined) throw new Error(`R83: no tree ${name}`);
        return path;
      };
      // [label, tree, rules, the file a refusal names or null where the scan is admitted, the tree that names the stack]
      const cases: ReadonlyArray<readonly [string, string, string, string | null, string?]> = [
        ['typescript rules over a tree holding a .js file', 'two', TYPESCRIPT, 'eslint.config.js'],
        ['node rules over the same tree', 'two', NODE_LANGUAGES, null],
        ['node rules over a tree that declares python too', 'mixed', NODE_LANGUAGES, 'tool.py'],
        ['python rules over the same tree', 'mixed', PYTHON, 'src/app.ts'],
        ['rules for every language over the same tree', 'mixed', EVERY_LANGUAGE, null],
        ['node rules over python under a manifest in a subdirectory', 'service', NODE_LANGUAGES, 'services/api/app.py'],
        ['rules for every language over the same tree', 'service', EVERY_LANGUAGE, null],
        ['node rules over a service the scanned tree alone declares', 'service', NODE_LANGUAGES, 'services/api/app.py', 'nodeOnly'],
        ['a rule whose paths exclude one file', 'excluded', ONE_FILE_EXCLUDED, 'src/b.ts'],
        ['typescript rules over the same tree', 'excluded', TYPESCRIPT, null],
        ['node rules over .mts and .cts files', 'module', NODE_LANGUAGES, 'legacy.cts'],
        ["init's rules over the same tree", 'module', initRules, null],
        ['node rules over an extension in another case', 'cased', NODE_LANGUAGES, 'src/UP.TS'],
      ];
      for (const [index, [label, tree, rules, unread, stack]] of cases.entries()) {
        const outcome = await scan(provider, join(base, `scratch-${String(index)}`), root(tree), 'static-analysis', rules, stack === undefined ? undefined : root(stack));
        if (outcome.ok !== (unread === null)) throw new Error(`I5: ${label} was ${outcome.ok ? 'read as a scan' : `refused: ${outcome.reason}`}`);
        if (!outcome.ok && unread !== null && !leftUnread(outcome.reason, unread)) throw new Error(`I5: the refusal of ${label} does not name the scanner and ${unread}: ${outcome.reason}`);
        if (outcome.ok && rules === initRules && JSON.stringify(outcome.paths) !== '["legacy.cts","src/app.ts","src/mod.mts","vitest.config.mts"]') {
          throw new Error(`I5: init's rules reported eval at ${JSON.stringify(outcome.paths)}, not in the .ts, .mts and .cts files`);
        }
      }
    });
  },
});

const HIDDEN_SOURCE_IS_REFUSED = runtime({
  id: 'I5.secret-scan-whose-allowlist-hides-source-is-refused',
  title:
    "the pinned gitleaks, run by the runtime over a tree that holds a token in a subdirectory, is refused naming the scanner and the kind of seeded file it did not report under a path allowlist that spares the root and allows every subdirectory, and under one for each source extension the runtime knows, which names that extension; no refusal carries the seeded secret or a seeded path; under the default configuration and under one with a path allowlist for fixtures it reports the tree's token and nothing else, and no seeded secret or seeded path is in the stored result; a tree whose root holds the seeded directory's name, in either case, is refused before the scan (needs Docker)",
  timeoutMs: 1_800_000,
  run: async () => {
    const { SCANNERS } = await api();
    const { NODE_SOURCE, PYTHON_SOURCE, SCAN_PROOF_DIR } = await adapters();
    const proof = SCANNERS.secretScan.proof;
    if (proof === null) throw new Error('R83: the secret scanner declares no proof');
    const token = proof.text.trim().split('=').at(-1) ?? proof.text.trim();
    // Written out, never built from the constants under test: an extension deleted from one fails here (R83 review, codex-3).
    const extensions = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py'];
    if (JSON.stringify([...NODE_SOURCE, ...PYTHON_SOURCE]) !== JSON.stringify(extensions)) {
      throw new Error(`R83: the source extensions are ${JSON.stringify([...NODE_SOURCE, ...PYTHON_SOURCE])}, not ${JSON.stringify(extensions)}`);
    }
    for (const extension of extensions) {
      if (!proof.files.includes(`${SCAN_PROOF_DIR}/proof${extension}`)) throw new Error(`R83: the proof seeds no ${extension} file under ${SCAN_PROOF_DIR}/`);
    }
    await withProvider('conformance-r83-proof-', async (provider, _dirs, base) => {
      const tree = await lay(join(base, 'tree'), { 'services/api/app.py': `TOKEN = '${PAT}'\n` });
      // [label, configuration, what a refusal says of the seed it missed, or null where the scan is admitted]
      const cases: Array<readonly [string, string | null, string | null]> = [
        ['the default configuration', null, null],
        ['a path allowlist for fixtures', FIXTURES_ALLOWED, null],
        ['a path allowlist that spares the root', SPARES_THE_ROOT, 'file under a directory'],
        ...extensions.map((extension) => [`a path allowlist of ${extension} files`, allowing(`\\${extension}$`), `${SEED_HIDDEN} ${extension} file under a directory`] as const),
      ];
      for (const [index, [label, config, missed]] of cases.entries()) {
        const outcome = await scan(provider, join(base, `scratch-${String(index)}`), tree, 'secret-scan', config);
        if (outcome.ok !== (missed === null)) throw new Error(`I5: ${label} was ${outcome.ok ? 'read as a scan' : `refused: ${outcome.reason}`}`);
        if (!outcome.ok) {
          if (missed === null || !(outcome.reason.includes(SECRET_SCANNER) && outcome.reason.includes(SEED_HIDDEN) && outcome.reason.includes(missed))) {
            throw new Error(`I5: the refusal of ${label} does not name the scanner and the seed it missed: ${outcome.reason}`);
          }
          if (outcome.reason.includes(token) || outcome.reason.includes(SCAN_PROOF_DIR)) throw new Error(`I5: the refusal of ${label} carries the seeded secret or a seeded path`);
          continue;
        }
        if (JSON.stringify(outcome.paths) !== '["services/api/app.py"]') throw new Error(`I5: under ${label} the scan reported ${JSON.stringify(outcome.paths)}, not the tree's one token`);
        if (outcome.stored.includes(SCAN_PROOF_DIR) || outcome.stored.includes(token)) throw new Error(`I5: under ${label} the seeded secret or a seeded path is in the stored result`);
      }
      for (const [index, name] of [SCAN_PROOF_DIR, SCAN_PROOF_DIR.toUpperCase()].entries()) {
        const clash = await lay(join(base, `clash-${String(index)}`), { [`${name}/mine.txt`]: 'mine\n' });
        const refused = await scan(provider, join(base, `scratch-clash-${String(index)}`), clash, 'secret-scan', null);
        if (refused.ok || !refused.reason.includes(`could not hold the runtime's ${SCAN_PROOF_DIR}`)) throw new Error(`I5: a tree holding ${name}/ was not refused for it: ${JSON.stringify(refused)}`);
      }
    });
  },
});

const REFUSED_WHERE_EVERY_SCAN_RUNS = runtime({
  id: 'I5.scan-that-read-part-of-the-tree-refuses-base-verify-and-sweep',
  title:
    "through the pinned images, a scan that read part of the tree is a refusal at each point a scan runs, naming the scanner and what was not read: at the base, static-analysis rules that read the base's .ts file and not its .js file, and a secret-scan path allowlist that spares the root, each leave their check unstarted, so the test-design exit is not crossed and no task runs; at verify, a change that writes a Python service with a manifest of its own under rules for Node.js leaves the check unstarted on every iteration, naming the service's file, and the task does not pass; in the nightly sweep each is a scan-failed refusal and the scanner is not recorded as having run; with a change those rules read the same run passes, and no seeded secret or seeded path is in a base record, an evidence bundle or the nightly record (needs Docker)",
  timeoutMs: 1_800_000,
  run: async () => {
    const { SCANNERS } = await api();
    const { SCAN_PROOF_DIR } = await adapters();
    const proof = SCANNERS.secretScan.proof;
    if (proof === null) throw new Error('R83: the secret scanner declares no proof');
    const token = proof.text.trim().split('=').at(-1) ?? proof.text.trim();
    const node = { 'package.json': NODE_MANIFEST, 'app.js': PLAIN_JS };
    const hidden = (reason: string | undefined): boolean => reason !== undefined && reason.includes(SECRET_SCANNER) && reason.includes(`${SEED_HIDDEN} `) && reason.includes('file under a directory');

    const atBase = await lineOverRealScanners('r83-base-rules-', { ...node, 'lib.ts': EVAL_TS.replace('eval(x)', 'x') }, {}, { secret: null, rules: TYPESCRIPT });
    if (!leftUnread(atBase.base.get('static-analysis'), 'app.js')) throw new Error(`I5: the base scan under rules that leave app.js unread left ${JSON.stringify([...atBase.base])}`);
    if (atBase.driverCalls !== 0 || atBase.task === 'passed') throw new Error(`I5: a run whose base scan left source unread drove ${String(atBase.driverCalls)} tasks and left its task ${String(atBase.task)}`);

    const baseSecret = await lineOverRealScanners('r83-base-secret-', node, {}, { secret: SPARES_THE_ROOT, rules: JAVASCRIPT });
    if (!hidden(baseSecret.base.get('secret-scan'))) throw new Error(`I5: the base scan under an allowlist of every subdirectory left ${JSON.stringify([...baseSecret.base])}`);
    if (baseSecret.driverCalls !== 0) throw new Error(`I5: a run whose secret scan read the root alone drove ${String(baseSecret.driverCalls)} tasks`);

    // The base names Node.js alone and passes; the change adds a stack the locked rules do not read.
    const service = { 'services/api/pyproject.toml': PYTHON_MANIFEST, 'services/api/app.py': PLAIN_PY };
    const atVerify = await lineOverRealScanners('r83-verify-', node, service, { secret: null, rules: JAVASCRIPT });
    if (atVerify.base.size !== 0) throw new Error(`I5 control: a base whose source the rules read did not pass its scans: ${JSON.stringify([...atVerify.base])}`);
    if (atVerify.verify.length === 0 || !atVerify.verify.every((iteration) => leftUnread(iteration.get('static-analysis'), 'services/api/app.py'))) {
      throw new Error(`I5: verify under rules that do not read the service a change wrote left ${JSON.stringify(atVerify.verify.map((iteration) => [...iteration]))}`);
    }
    if (atVerify.task === 'passed') throw new Error('I5: a task whose static analysis left its Python service unread passed');

    const control = await lineOverRealScanners('r83-control-', node, { 'lib.ts': EVAL_TS.replace('eval(x)', 'x') }, { secret: null, rules: JAVASCRIPT });
    if (control.task !== 'passed') throw new Error(`I5 control: the same run under a change its rules read left its task ${String(control.task)}: ${JSON.stringify([[...control.base], control.verify.map((iteration) => [...iteration])])}`);
    for (const run of [atBase, baseSecret, atVerify, control]) {
      if (run.stored.includes(token) || run.stored.includes(SCAN_PROOF_DIR)) throw new Error('I5: the seeded secret or a seeded path reached a base record or an evidence bundle');
    }

    const nightly = { scanners: [{ kind: 'secret-scan' as const, config: SPARES_THE_ROOT }, { kind: 'static-analysis' as const, config: PYTHON }], advisoryHost: 'registry.npmjs.org' };
    await withNightly('r83-sweep-', { stdout: '', exitCode: 0 }, async ({ vault, intake }) => {
      await intake.fire(await nightlyPolicy(nightly), SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const refusals = record.outcome.kind === 'refused' ? record.outcome.refusals : [];
      const secret = refusals.find((r) => r.part === 'secret-scan');
      if (secret?.cause !== 'scan-failed' || !hidden(secret.detail)) throw new Error(`I5: the sweep's secret scan was not refused for the seed it missed: ${JSON.stringify(record.outcome)}`);
      const rules = refusals.find((r) => r.part === 'static-analysis');
      if (rules?.cause !== 'scan-failed' || !leftUnread(rules.detail, 'web/app.js')) throw new Error(`I5: the sweep's static-analysis scan was not refused naming web/app.js: ${JSON.stringify(record.outcome)}`);
      for (const part of ['secret-scan', 'static-analysis'] as const) {
        if (record.security?.ran.includes(part) === true) throw new Error(`I5: a ${part} scan that read part of the tree is recorded as having run`);
      }
      if (JSON.stringify(record).includes(token) || JSON.stringify(record).includes(SCAN_PROOF_DIR)) throw new Error('I5: the seeded secret or a seeded path reached the nightly record');
    }, { tree: { 'pyproject.toml': PYTHON_MANIFEST, 'target.py': PLAIN_PY, 'web/package.json': NODE_MANIFEST, 'web/app.js': PLAIN_JS }, nightly, real: true });
  },
});

export const R83_I5: readonly LocalAssertion[] = [UNREAD_SOURCE_IS_REFUSED, HIDDEN_SOURCE_IS_REFUSED, REFUSED_WHERE_EVERY_SCAN_RUNS];
