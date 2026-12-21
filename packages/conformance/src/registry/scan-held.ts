/**
 * R85: a security scan's coverage is held to what the tree holds, rule by
 * rule and path by path. A static-analysis scan holds each source file to a
 * rule of its own language, and source is named by the file whatever
 * manifest the tree has; a secret scan is proved at the path of every file,
 * a file the default rules' own allowlist hides is scanned under another
 * name, and a rule that replaces a default rule is refused where rules are
 * admitted. Each ends as a refusal naming the scanner and what was not
 * covered, never as a clean scan (I5).
 *
 * The rows that say they need Docker run the pinned gitleaks and Semgrep
 * images on R80's rigs (`scan-reach.ts`).
 */
import { chmod, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CheckSpec } from '@olympus-ai/integrity';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { specFor, withProvider, withSandbox } from './local-sandbox.js';
import { nightlyPolicy, recordOn, SECURITY, withNightly } from './nightly.js';
import { DEFAULT, EVAL_TS, JAVASCRIPT, lay, lineOverRealScanners, NODE_MANIFEST, PAT, PYTHON_MANIFEST, scan, semgrepRule, TYPESCRIPT, type Files } from './scan-reach.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

/** One Semgrep rule, and a rule set of several. */
const ruleOf = (id: string, languages: string, body: string): string => `  - id: ${id}\n    languages: [${languages}]\n    severity: ERROR\n    message: seeded\n    ${body}\n`;
const rules = (...each: string[]): string => `rules:\n${each.join('')}`;
const NEVER = 'pattern-regex: zzzneverzzz';
/** #350: a rule for TypeScript whose own `paths` leave one file out. */
const EXCLUDES_B = ruleOf('typescript-but-one', 'typescript', "pattern: eval(...)\n    paths:\n      exclude: ['src/b.ts']");
const READS_TYPESCRIPT = ruleOf('typescript', 'typescript', 'pattern: eval(...)');
/** Rules that read every file as text: Semgrep lists each file as scanned under any of them. */
const TEXT_ALL = ruleOf('text', 'regex', NEVER);
const GENERIC_ALL = ruleOf('generic-text', 'generic', NEVER);
/** A text rule that names the files it reads: the rule a `paths.include` requirement alone would admit. */
const TEXT_TS = ruleOf('text-typescript', 'regex', `${NEVER}\n    paths:\n      include: ['*.ts']`);
const NODE_LANGUAGES = semgrepRule('javascript, typescript');
const PLAIN_JS = 'module.exports = (x) => x;\n';
const PLAIN_PY = 'VALUE = 1\n';
/** `eval` as the rule `init` writes for `.mts` and `.cts` reads it: as text. */
const EVAL_MODULE = 'export const f = (x: string) => eval (x);\n';
const NODE_SCRIPT = '#!/usr/bin/env node\nmodule.exports = (x) => eval(x);\n';

const allowing = (pattern: string): string => `${DEFAULT}\n[allowlist]\npaths = ['''${pattern}''']\n`;
const TOKEN_LINE = `TOKEN = '${PAT}'\n`;

const STATIC = 'static-analysis scanner semgrep/semgrep';
const SECRET = 'secret-scan scanner zricethezav/gitleaks';

/** Whether `reason` refuses a static-analysis scan for a source file no rule read, naming `file`. */
function leftUnread(reason: string | undefined, file: string): boolean {
  return reason !== undefined && reason.includes(STATIC) && reason.includes('did not scan') && reason.includes(`${file} among them`);
}
/** Whether `reason` refuses a static-analysis scan for a source file only a text rule read, naming `file`. */
function readAsText(reason: string | undefined, file: string): boolean {
  return reason !== undefined && reason.includes(STATIC) && reason.includes('ran no rule of its own language over') && reason.includes(`${file} among them`);
}
/** Whether `reason` refuses a secret scan for paths of the tree its rules hide, `count` of them where one is given, naming `file`. */
function hidden(reason: string | undefined, count: number | null, file: string): boolean {
  return reason !== undefined && reason.includes(SECRET) && reason.includes(`did not report the secret the runtime put at ${count === null ? '' : `${String(count)} of the `}`) && reason.includes(`${file} among them`);
}

/** A Go program that hands a shell a string, which init's Go rule reports (R51). */
const GO_SHELL = 'package main\n\nimport "os/exec"\n\nfunc main() {\n\t_ = exec.Command("sh", "-c", "echo hi").Run()\n}\n';

const HELD_TO_ITS_LANGUAGE = runtime({
  id: 'I5.static-analysis-holds-each-source-file-to-a-rule-of-its-language',
  title:
    "the pinned Semgrep, run by the runtime, is refused naming the scanner and the file where a source file was read by no rule of its own language: a TypeScript rule that excludes a file beside a regex rule, a generic rule, or a regex rule scoped to .ts files, each of which lists that file as scanned; a regex rule alone over TypeScript; and a script with no extension, read as text beside rules for another language; and where a file is source by what it is and no rule read it: a .py script in a tree whose only manifest is a package.json, a script with no extension whose first line names node, and a tree holding a script whose first line names node after an option of env that takes a word, beside a script with an extension the runtime does not know. A .py script read by a regex rule beside rules for Node.js is refused as read by no rule of its language. A language rule that reads every file beside the regex rule is not refused, nor are init's rules over .mts and .cts files, which its language rules read under a name they parse (R93), nor over the stray .py script, nor are rules for Node.js over those two scripts, and each reports eval where it is; a .go file read by rules for Node.js alone is refused as unread, and init's rules read it and report the shell it hands a string (R51) (needs Docker)",
  timeoutMs: 1_800_000,
  run: async () => {
    const { stackManifest } = await api();
    const initRules = (stackManifest().checks as ReadonlyArray<{ kind?: unknown; config?: unknown }>).find((c) => c.kind === 'static-analysis')?.config;
    if (typeof initRules !== 'string') throw new Error('R85: init writes no static-analysis rules');
    await withProvider('conformance-r85-language-', async (provider, _dirs, base) => {
      const node = { 'package.json': NODE_MANIFEST, 'src/app.ts': EVAL_TS };
      const trees: Readonly<Record<string, Files>> = {
        two: { 'package.json': NODE_MANIFEST, 'src/a.ts': EVAL_TS, 'src/b.ts': EVAL_TS },
        module: { ...node, 'legacy.cts': EVAL_MODULE, 'src/mod.mts': EVAL_MODULE },
        stray: { ...node, 'scripts/task.py': 'eval(input())\n' },
        script: { ...node, 'bin/cli': NODE_SCRIPT },
        // R85 review, codex-2, gemini-4 and gemini-5: each is run by its first line, and the pinned Semgrep reads each under a JavaScript rule.
        // R51: a Go module, whose .go file only a Go rule reads.
        go: { 'go.mod': 'module example.com/g\n\ngo 1.24\n', 'cmd/main.go': GO_SHELL, 'web/app.js': 'console.log(1);\n' },
        named: { ...node, 'bin/task': NODE_SCRIPT.replace('env node', 'env -S -u FOO node'), 'data/payload.dat': NODE_SCRIPT },
      };
      const roots = new Map<string, string>();
      for (const [name, files] of Object.entries(trees)) roots.set(name, await lay(join(base, name), files));
      const root = (name: string): string => {
        const path = roots.get(name);
        if (path === undefined) throw new Error(`R85: no tree ${name}`);
        return path;
      };
      // A language rule reads a script with no extension only where it is executable (run for R85).
      await chmod(join(root('script'), 'bin', 'cli'), 0o755);
      await chmod(join(root('named'), 'bin', 'task'), 0o755);
      await chmod(join(root('named'), 'data', 'payload.dat'), 0o755);
      type Expected = { readonly text: string } | { readonly unread: string } | { readonly found: readonly string[] };
      const cases: ReadonlyArray<readonly [string, string, string, Expected]> = [
        ['a TypeScript rule that excludes a file beside a regex rule', 'two', rules(EXCLUDES_B, TEXT_ALL), { text: 'src/b.ts' }],
        ['the same rule beside a generic rule', 'two', rules(EXCLUDES_B, GENERIC_ALL), { text: 'src/b.ts' }],
        ['the same rule beside a regex rule scoped to .ts files', 'two', rules(EXCLUDES_B, TEXT_TS), { text: 'src/b.ts' }],
        ['a regex rule alone over TypeScript', 'two', rules(TEXT_ALL), { text: 'src/a.ts' }],
        ['a TypeScript rule that reads both files beside the regex rule', 'two', rules(READS_TYPESCRIPT, TEXT_ALL), { found: ['src/a.ts', 'src/b.ts'] }],
        ["init's rules over .mts and .cts files", 'module', initRules, { found: ['legacy.cts', 'src/app.ts', 'src/mod.mts'] }],
        ['rules for Node.js over a tree holding a .py script and no Python manifest', 'stray', NODE_LANGUAGES, { unread: 'scripts/task.py' }],
        // R85 review, gemini-6: the probe lists a .py file, so a text rule does not stand in for a Python rule.
        ['rules for Node.js beside a regex rule over the same tree', 'stray', `${NODE_LANGUAGES}${TEXT_ALL}`, { text: 'scripts/task.py' }],
        ["init's rules over the same tree", 'stray', initRules, { found: ['scripts/task.py', 'src/app.ts'] }],
        ['rules for TypeScript over a tree holding a node script with no extension', 'script', TYPESCRIPT, { unread: 'bin/cli' }],
        ['the same rules beside a regex rule', 'script', rules(READS_TYPESCRIPT, TEXT_ALL), { text: 'bin/cli' }],
        ['rules for Node.js over the same tree', 'script', NODE_LANGUAGES, { found: ['bin/cli', 'src/app.ts'] }],
        ['rules for TypeScript over a tree holding a script named through env -u and one with an unknown extension', 'named', TYPESCRIPT, { unread: 'bin/task' }],
        ['rules for Node.js over the same tree', 'named', NODE_LANGUAGES, { found: ['bin/task', 'data/payload.dat', 'src/app.ts'] }],
        // The script beside it is read, so the refusal is one of a scan that read part of the tree (R51).
        ['rules for Node.js over a Go module that also holds a script', 'go', NODE_LANGUAGES, { unread: 'cmd/main.go' }],
        ["init's rules over the same module", 'go', initRules, { found: ['cmd/main.go'] }],
      ];
      for (const [index, [label, tree, pinned, expected]] of cases.entries()) {
        const outcome = await scan(provider, join(base, `scratch-${String(index)}`), root(tree), 'static-analysis', pinned);
        if (outcome.ok !== 'found' in expected) throw new Error(`I5: ${label} was ${outcome.ok ? 'read as a scan' : `refused: ${outcome.reason}`}`);
        if (!outcome.ok && 'text' in expected && !readAsText(outcome.reason, expected.text)) throw new Error(`I5: the refusal of ${label} does not name the scanner and ${expected.text} as read by no rule of its language: ${outcome.reason}`);
        if (!outcome.ok && 'unread' in expected && !leftUnread(outcome.reason, expected.unread)) throw new Error(`I5: the refusal of ${label} does not name the scanner and ${expected.unread} as unread: ${outcome.reason}`);
        if (outcome.ok && 'found' in expected && JSON.stringify(outcome.paths) !== JSON.stringify(expected.found)) {
          throw new Error(`I5: under ${label} the scan reported eval at ${JSON.stringify(outcome.paths)}, not at ${JSON.stringify(expected.found)}`);
        }
      }
    });
  },
});

const PROVED_AT_EVERY_PATH = runtime({
  id: 'I5.secret-scan-is-proved-at-every-path-the-tree-holds',
  title:
    "the pinned gitleaks, run by the runtime over a tree that holds a token in six files, is refused naming the scanner and a file of the tree its rules hide under each path allowlist no sample of paths catches: an extension in upper case, a .py file at the root, a directory two levels down, .json files, and a fixtures directory the tree has; no refusal carries the seeded secret or a seeded path. Under the default configuration it reports every token, and over a tree whose tokens are in files the default rules' own allowlist hides, go.sum, package-lock.json, a node_modules directory, a file whose path ends in bin, a .pdf file and its own .gitleaks.toml, it reports each at the file's own path, with no seeded secret, seeded path or set-aside name in the stored result; an allowlist of the names those files are moved to is refused naming a file of the tree, and a tree whose root holds the set-aside directory's name is refused before the scan (needs Docker)",
  timeoutMs: 1_800_000,
  run: async () => {
    const { SCANNERS, SET_ASIDE_SUFFIX } = await api();
    const { SCAN_PROOF_DIR, SCAN_SET_ASIDE_DIR } = await adapters();
    const proof = SCANNERS.secretScan.proof;
    if (proof === null) throw new Error('R85: the secret scanner declares no proof');
    const token = proof.text.trim().split('=').at(-1) ?? proof.text.trim();
    const leaks = (text: string): boolean => text.includes(token) || text.includes(SCAN_PROOF_DIR) || text.includes(SCAN_SET_ASIDE_DIR);
    await withProvider('conformance-r85-paths-', async (provider, _dirs, base) => {
      const held = ['a/b/c.py', 'conf/app.json', 'fixtures/keys.json', 'src/credentials.TS', 'sub/app.py', 'tool.py'];
      const tree = await lay(join(base, 'tree'), Object.fromEntries(held.map((file) => [file, TOKEN_LINE])));
      // [label, configuration, how many paths it hides and the first by name, or null where the scan is admitted]
      const cases: ReadonlyArray<readonly [string, string | null, readonly [number, string] | null]> = [
        ['the default configuration', null, null],
        ['an allowlist of an extension in upper case', allowing('\\.(TS|PY)$'), [1, 'src/credentials.TS']],
        ['an allowlist of .py files at the root', allowing('^[^/]+\\.py$'), [1, 'tool.py']],
        ['an allowlist of every directory two levels down', allowing('^[^/]+/[^/]+/'), [1, 'a/b/c.py']],
        ['an allowlist of .json files', allowing('\\.json$'), [2, 'conf/app.json']],
        ['an allowlist of a fixtures directory the tree has', allowing('(^|/)fixtures/'), [1, 'fixtures/keys.json']],
      ];
      for (const [index, [label, config, hides]] of cases.entries()) {
        const outcome = await scan(provider, join(base, `scratch-${String(index)}`), tree, 'secret-scan', config);
        if (outcome.ok !== (hides === null)) throw new Error(`I5: ${label} was ${outcome.ok ? 'read as a scan' : `refused: ${outcome.reason}`}`);
        if (!outcome.ok) {
          if (hides === null || !hidden(outcome.reason, hides[0], hides[1])) throw new Error(`I5: the refusal of ${label} does not name the scanner and the file its rules hide: ${outcome.reason}`);
          if (leaks(outcome.reason)) throw new Error(`I5: the refusal of ${label} carries the seeded secret or a path of the runtime's`);
          continue;
        }
        if (JSON.stringify(outcome.paths) !== JSON.stringify(held)) throw new Error(`I5: under ${label} the scan reported ${JSON.stringify(outcome.paths)}, not each of the tree's tokens`);
        if (leaks(outcome.stored)) throw new Error(`I5: under ${label} the seeded secret or a path of the runtime's is in the stored result`);
      }

      // #345: each of these is hidden by the default rules' own allowlist, read out of the pinned image. The last is the name the runtime gives the tree's `.gitleaks.toml`.
      const skipped = ['.gitleaks.toml', 'docs/report.pdf', 'go.sum', 'node_modules/p/i.js', 'package-lock.json', 'src/robin'];
      const lockfiles = await lay(join(base, 'lockfiles'), Object.fromEntries([...skipped, 'sub/app.py'].map((file) => [file, TOKEN_LINE])));
      const reported = await scan(provider, join(base, 'scratch-default'), lockfiles, 'secret-scan', null);
      if (!reported.ok) throw new Error(`I5: a tree holding files the default allowlist hides was refused: ${reported.reason}`);
      const expected = [`.gitleaks.toml${SET_ASIDE_SUFFIX}`, ...skipped.slice(1), 'sub/app.py'].sort();
      if (JSON.stringify(reported.paths) !== JSON.stringify(expected)) throw new Error(`I5: the scan reported tokens at ${JSON.stringify(reported.paths)}, not at ${JSON.stringify(expected)}`);
      if (leaks(reported.stored)) throw new Error("I5: the seeded secret or a path of the runtime's is in the stored result of a scan that moved files aside");

      const asideHidden = await scan(provider, join(base, 'scratch-aside'), lockfiles, 'secret-scan', allowing(`^${SCAN_SET_ASIDE_DIR}/`));
      if (asideHidden.ok || !hidden(asideHidden.reason, 6, `.gitleaks.toml${SET_ASIDE_SUFFIX}`)) throw new Error(`I5: an allowlist of the names files are moved to was not refused naming a file of the tree: ${JSON.stringify(asideHidden)}`);
      if (asideHidden.reason.includes(token) || asideHidden.reason.includes(SCAN_SET_ASIDE_DIR)) throw new Error('I5: that refusal carries the seeded secret or a set-aside name');

      const clash = await lay(join(base, 'clash'), { [`${SCAN_SET_ASIDE_DIR}/mine.txt`]: 'mine\n' });
      const refused = await scan(provider, join(base, 'scratch-clash'), clash, 'secret-scan', null);
      if (refused.ok || !refused.reason.includes(`could not hold the runtime's ${SCAN_SET_ASIDE_DIR}`)) throw new Error(`I5: a tree holding ${SCAN_SET_ASIDE_DIR}/ was not refused for it: ${JSON.stringify(refused)}`);
    });
  },
});

const DEFAULT_RULE_REPLACED = runtime({
  id: 'I5.secret-scan-rules-that-replace-a-default-rule-are-refused',
  title:
    "a secret-scan configuration that extends the default set and holds a rule under a default rule's id, which replaces that rule where the seeded secret of another cannot show it, under a key in either case, is refused naming the rule at each point rules are admitted: a manifest's check at admission, a policy file's nightly scanner at load, and a nightly scanner of a policy that came by another way before its sandbox is provisioned; so is one that turns default rules off; the same rule under an id of its own is admitted at each; and the default rule ids the runtime holds are the ones the pinned gitleaks image holds (needs Docker)",
  timeoutMs: 600_000,
  run: async () => {
    const { securityProblems, SCANNERS, parsePolicyYaml } = await api();
    const { SECRET_SCAN_IMAGE, SECRET_SCAN_DEFAULT_RULES } = await adapters();
    const own = (id: string): string => `${DEFAULT}\n[[rules]]\nid = "${id}"\nregex = '''MYCO-[0-9]{12}'''\n`;
    const replaces = own('aws-access-token');
    const off = '[extend]\nuseDefault = true\ndisabledRules = ["aws-access-token"]\n';
    const check = (config: string): CheckSpec[] => [{ id: 'secret-scan', kind: 'secret-scan', image: SECRET_SCAN_IMAGE, config, required: true, timeoutMs: 120_000 }];
    const scanners = { secretScan: SCANNERS.secretScan, staticAnalysis: null };
    // gitleaks reads a key in any case: `[[RULES]]` replaced github-pat in the pinned image (R85 review, gemini-1).
    const upper = replaces.replace('[[rules]]', '[[RULES]]');
    for (const [config, why] of [[replaces, 'the default rule aws-access-token'], [upper, 'the default rule aws-access-token'], [off, 'extend.disabledRules'], [off.replace('disabledRules', 'disabledrules'), 'extend.disabledRules']] as const) {
      const refused = securityProblems(check(config), scanners);
      if (refused.length !== 1 || refused[0]?.path !== 'manifest.checks[0].config' || !refused[0].message.includes(why)) {
        throw new Error(`I5: admission said ${JSON.stringify(refused)} of a configuration that takes a default rule away`);
      }
    }
    const admitted = securityProblems(check(own('myco-token')), scanners);
    if (admitted.length !== 0) throw new Error(`I5: admission refused a rule under an id of its own: ${JSON.stringify(admitted)}`);

    const example = (await readFile(new URL('../../../../examples/policy.yaml', import.meta.url))).toString('utf8');
    if (!/^triggers:\n/mu.test(example)) throw new Error('R85: the example policy has no triggers block to extend');
    for (const [config, loads] of [[replaces, false], [off, false], [own('myco-token'), true]] as const) {
      const block = `triggers:\n  nightly:\n    advisoryHost: registry.npmjs.org\n    scanners:\n    - { kind: secret-scan, config: ${JSON.stringify(config)} }\n`;
      const loaded = parsePolicyYaml(Buffer.from(example.replace(/^triggers:\n/mu, block)));
      if (loaded.ok !== loads) throw new Error(`I5: a policy file whose nightly secret scan pins ${JSON.stringify(config)} ${loaded.ok ? 'loaded' : `was refused: ${loaded.message}`}`);
      if (!loaded.ok && !loaded.message.includes('triggers.nightly.scanners[0].config')) throw new Error(`I5: the refusal does not name the scanner's rules: ${loaded.message}`);
    }

    await withNightly('r85-replaced-', { stdout: '', exitCode: 0 }, async ({ vault, intake, sandbox }) => {
      const policy = await nightlyPolicy({ scanners: [{ kind: 'secret-scan', config: replaces }], advisoryHost: 'registry.npmjs.org' });
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const refusal = record.outcome.kind === 'refused' ? record.outcome.refusals.find((r) => r.part === 'secret-scan') : undefined;
      if (refusal?.detail.includes('the default rule aws-access-token') !== true) throw new Error(`I5: a sweep's secret scan that replaces a default rule was not refused for it: ${JSON.stringify(record.outcome)}`);
      if (sandbox.provisioned.some((p) => p.spec.image === SECRET_SCAN_IMAGE)) throw new Error('I5: a sandbox was provisioned for a scan whose rules were refused');
    });

    // The ids are the image's: read out of its embedded default configuration, so the list moves with the pin or this fails.
    await withProvider('conformance-r85-rules-', async (provider, dirs) => {
      const listed = await withSandbox(provider, specFor(dirs, 'ro', { image: SECRET_SCAN_IMAGE }), (handle) => provider.exec(handle, ['sh', '-c', "strings -n 2 /usr/bin/gitleaks | grep '^id = \"'"]));
      if (listed.exitCode !== 0) throw new Error(`R85: the pinned image did not list its default rules (exit ${String(listed.exitCode)}): ${listed.stderr}`);
      const ids = listed.stdout.split('\n').map((line) => /^id = "(.+)"$/u.exec(line.trim())?.[1]).filter((id): id is string => id !== undefined).sort();
      if (ids.length === 0 || JSON.stringify(ids) !== JSON.stringify([...SECRET_SCAN_DEFAULT_RULES].sort())) {
        throw new Error(`I5: the pinned gitleaks holds ${String(ids.length)} default rules and the runtime holds ${String(SECRET_SCAN_DEFAULT_RULES.length)}, or their ids differ`);
      }
    });
  },
});

const HELD_WHERE_EVERY_SCAN_RUNS = runtime({
  id: 'I5.scan-coverage-is-held-at-base-verify-and-sweep',
  title:
    "through the pinned images, a scan that covered less than the tree holds is a refusal at each point a scan runs, naming the scanner and what was not covered: at the base, rules for JavaScript over a base that holds a .py script and no Python manifest, and a secret-scan allowlist of .json files, each leave their check unstarted, so the test-design exit is not crossed and no task runs; at verify, a change that writes a .py script leaves the static-analysis check unstarted on every iteration, naming the script, and the task does not pass, and a change that writes a token into a file named go.sum, which the default rules' own allowlist hides, has that token reported at go.sum and does not pass; in the nightly sweep a language rule that excludes a file beside a regex rule, and the .json allowlist, are each a scan-failed refusal and the scanner is not recorded as having run; a change that writes a go.sum holding no secret passes, and no seeded secret, seeded path or set-aside name is in a base record, an evidence bundle or the nightly record (needs Docker)",
  timeoutMs: 1_800_000,
  run: async () => {
    const { SCANNERS } = await api();
    const { SCAN_PROOF_DIR, SCAN_SET_ASIDE_DIR } = await adapters();
    const proof = SCANNERS.secretScan.proof;
    if (proof === null) throw new Error('R85: the secret scanner declares no proof');
    const token = proof.text.trim().split('=').at(-1) ?? proof.text.trim();
    const leaks = (text: string): boolean => text.includes(token) || text.includes(SCAN_PROOF_DIR) || text.includes(SCAN_SET_ASIDE_DIR);
    const node = { 'package.json': NODE_MANIFEST, 'app.js': PLAIN_JS };
    const JSON_ALLOWED = allowing('\\.json$');

    const atBase = await lineOverRealScanners('r85-base-rules-', { ...node, 'scripts/task.py': PLAIN_PY }, {}, { secret: null, rules: JAVASCRIPT });
    if (!leftUnread(atBase.base.get('static-analysis'), 'scripts/task.py')) throw new Error(`I5: the base scan under rules that leave a .py script unread left ${JSON.stringify([...atBase.base])}`);
    if (atBase.driverCalls !== 0 || atBase.task === 'passed') throw new Error(`I5: a run whose base scan left source unread drove ${String(atBase.driverCalls)} tasks and left its task ${String(atBase.task)}`);

    const baseSecret = await lineOverRealScanners('r85-base-secret-', { ...node, 'conf/app.json': '{}\n' }, {}, { secret: JSON_ALLOWED, rules: JAVASCRIPT });
    if (!hidden(baseSecret.base.get('secret-scan'), null, 'conf/app.json')) throw new Error(`I5: the base scan under an allowlist of .json files left ${JSON.stringify([...baseSecret.base])}`);
    if (baseSecret.driverCalls !== 0) throw new Error(`I5: a run whose secret scan hid the tree's .json files drove ${String(baseSecret.driverCalls)} tasks`);

    // The base names Node.js alone and passes; the change adds a script no manifest names.
    const atVerify = await lineOverRealScanners('r85-verify-rules-', node, { 'scripts/task.py': PLAIN_PY }, { secret: null, rules: JAVASCRIPT });
    if (atVerify.base.size !== 0) throw new Error(`I5 control: a base whose source the rules read did not pass its scans: ${JSON.stringify([...atVerify.base])}`);
    if (atVerify.verify.length === 0 || !atVerify.verify.every((iteration) => leftUnread(iteration.get('static-analysis'), 'scripts/task.py'))) {
      throw new Error(`I5: verify under rules that do not read the script a change wrote left ${JSON.stringify(atVerify.verify.map((iteration) => [...iteration]))}`);
    }
    if (atVerify.task === 'passed') throw new Error('I5: a task whose static analysis left its .py script unread passed');

    // #345: a task picks its own file names, and the default rules skip this one. A go.sum at the root
    // beside package-lock.json is a second lockfile the install refuses to choose between (R51), so the
    // file sits a directory down, where the default rules skip it all the same.
    const inGoSum = await lineOverRealScanners('r85-verify-secret-', node, { 'tools/go.sum': TOKEN_LINE }, { secret: null, rules: JAVASCRIPT });
    if (inGoSum.base.size !== 0 || inGoSum.verify.some((iteration) => iteration.size !== 0)) {
      throw new Error(`I5: a change that writes a token into go.sum left a check unstarted: ${JSON.stringify([[...inGoSum.base], inGoSum.verify.map((iteration) => [...iteration])])}`);
    }
    if (inGoSum.task === 'passed') throw new Error('I5: a task that wrote a token into a file named go.sum passed');
    if (!inGoSum.stored.includes('"path":"tools/go.sum"')) throw new Error('I5: the token a change wrote into go.sum is reported at no finding of that path');

    const control = await lineOverRealScanners('r85-control-', node, { 'tools/go.sum': 'example.com/x v1.0.0 h1:placeholder=\n' }, { secret: null, rules: JAVASCRIPT });
    if (control.task !== 'passed') throw new Error(`I5 control: a change that writes a go.sum holding no secret left its task ${String(control.task)}: ${JSON.stringify([[...control.base], control.verify.map((iteration) => [...iteration])])}`);
    for (const run of [atBase, baseSecret, atVerify, inGoSum, control]) {
      if (leaks(run.stored)) throw new Error("I5: the seeded secret or a path of the runtime's reached a base record or an evidence bundle");
    }

    const excludes = ruleOf('javascript-but-one', 'javascript', "pattern: eval(...)\n    paths:\n      exclude: ['web/app.js']");
    const nightly = {
      scanners: [{ kind: 'secret-scan' as const, config: JSON_ALLOWED }, { kind: 'static-analysis' as const, config: rules(ruleOf('python', 'python', 'pattern: eval(...)'), excludes, TEXT_ALL) }],
      advisoryHost: 'registry.npmjs.org',
    };
    await withNightly('r85-sweep-', { stdout: '', exitCode: 0 }, async ({ vault, intake }) => {
      await intake.fire(await nightlyPolicy(nightly), SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const refusals = record.outcome.kind === 'refused' ? record.outcome.refusals : [];
      const secret = refusals.find((r) => r.part === 'secret-scan');
      if (secret?.cause !== 'scan-failed' || !hidden(secret.detail, 1, 'web/package.json')) throw new Error(`I5: the sweep's secret scan was not refused naming the file its rules hide: ${JSON.stringify(record.outcome)}`);
      const analysis = refusals.find((r) => r.part === 'static-analysis');
      if (analysis?.cause !== 'scan-failed' || !readAsText(analysis.detail, 'web/app.js')) throw new Error(`I5: the sweep's static-analysis scan was not refused naming web/app.js: ${JSON.stringify(record.outcome)}`);
      for (const part of ['secret-scan', 'static-analysis'] as const) {
        if (record.security?.ran.includes(part) === true) throw new Error(`I5: a ${part} scan that covered less than the tree is recorded as having run`);
      }
      if (leaks(JSON.stringify(record))) throw new Error("I5: the seeded secret or a path of the runtime's reached the nightly record");
    }, { tree: { 'pyproject.toml': PYTHON_MANIFEST, 'target.py': PLAIN_PY, 'web/package.json': NODE_MANIFEST, 'web/app.js': PLAIN_JS }, nightly, real: true });
  },
});

export const R85_I5: readonly LocalAssertion[] = [HELD_TO_ITS_LANGUAGE, PROVED_AT_EVERY_PATH, DEFAULT_RULE_REPLACED, HELD_WHERE_EVERY_SCAN_RUNS];
