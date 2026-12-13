/**
 * R80: a security scan that could find nothing is refused. A static-analysis
 * scan that read none of the tree's source, and a secret scan whose rules do
 * not report the secret the runtime seeds, each end as a refusal naming the
 * scanner and the reason, never as a clean scan (I5).
 *
 * The rows that say they need Docker run the pinned gitleaks and Semgrep
 * images. Two of them run the images through the runtime's own `scanTree`.
 * The third runs the line and the nightly sweep over them: the line's
 * sandbox is the stub for everything but a scanner's image, which a real
 * daemon runs, so the base and `verify` are held to what the real scanners
 * report without a model being called.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CheckSpec, SecurityCheckSpec } from '@olympus-ai/integrity';
import type { ExecOptions, ExecResult, SandboxHandle, SandboxProvider, SandboxSpec } from '@olympus-ai/sandbox';
import type { EvidenceBundle } from '@olympus-ai/vault';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { HELLO_TASK, readRecord, stubDriver, withLine, type LineRig } from './line.js';
import { withProvider } from './local-sandbox.js';
import { nightlyPolicy, recordOn, SECURITY, withNightly } from './nightly.js';
import { bundles, inTask, writes } from './verification.js';

const api = async () => import('@olympus-ai/api');
const adapters = async () => import('@olympus-ai/adapters');

/** This process's uid where the host has uids, so a real container can read the copy the runtime made. */
const USER = process.getuid === undefined || process.getgid === undefined ? { uid: 0, gid: 0 } : { uid: process.getuid(), gid: process.getgid() };
export const LIMITS = { cpus: 1, memoryMb: 1024, pids: 256 };

/** A token gitleaks' default rules call a GitHub personal access token. It grants nothing. */
export const PAT = 'ghp_8fK2mQ9xLp4vT7wZr1YbN3cJ6hD0sA5eU2iO';

export const semgrepRule = (language: string, pattern = 'pattern: eval(...)'): string =>
  `rules:\n  - id: seeded\n    languages: [${language}]\n    severity: ERROR\n    message: seeded\n    ${pattern}\n`;
const RUBY = semgrepRule('ruby');
export const PYTHON = semgrepRule('python');
export const TYPESCRIPT = semgrepRule('typescript');
export const JAVASCRIPT = semgrepRule('javascript');
const JSON_ONLY = semgrepRule('json', 'pattern-regex: name');

export const DEFAULT = '[extend]\nuseDefault = true\n';
export const FIXTURES_ALLOWED = `${DEFAULT}\n[allowlist]\npaths = ['''(^|/)fixtures/''']\n`;
/** #297's three shapes: each holds a rule or extends the default set, and each suppresses every finding. */
const ALLOW_EVERY_MATCH = `${DEFAULT}\n[allowlist]\nregexes = ['''.*''']\n`;
const ALLOW_EVERY_PATH = `${DEFAULT}\n[allowlist]\npaths = ['''.*''']\n`;
const OWN_RULE_ALLOWS_ALL = "[[rules]]\nid = \"own\"\nregex = '''ghp_[0-9a-zA-Z]{36}'''\n[rules.allowlist]\nregexes = ['''.*''']\n";
/** A configuration of its own rules alone: legitimate until R80, and one no seeded default-rule secret can prove. */
/** codex-3: the seeded token is allowed, and a rule of the configuration's own reports the text beside it in the seeded file. */
const PROOF_BY_ANOTHER_RULE = `${DEFAULT}\n[allowlist]\nregexes = ['''ghp_[0-9A-Za-z]{36}''']\n\n[[rules]]\nid = "token-label"\nregex = '''TOKEN='''\n`;
const OWN_RULES_ALONE = "[[rules]]\nid = \"own\"\nregex = '''MYCO-[0-9]{12}'''\n";

export const EVAL_TS = 'export const f = (x: string) => eval(x);\n';
export const NODE_MANIFEST = '{ "name": "target", "private": true }\n';
export const PYTHON_MANIFEST = '[project]\nname = "target"\nversion = "0.1.0"\n';

export type Files = Readonly<Record<string, string>>;

export async function lay(root: string, files: Files): Promise<string> {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), text);
  }
  await mkdir(root, { recursive: true });
  return root;
}

/** `at` is each finding as `path:line`, sorted (R94); `by` is each as `path:rule`, sorted (R113). */
type Scanned = { ok: true; paths: string[]; at: string[]; by: string[]; stored: string } | { ok: false; reason: string };

/** `kind`'s pinned scanner over `tree` through the runtime's own scan, on a real daemon. */
export async function scan(provider: SandboxProvider, scratch: string, tree: string, kind: SecurityCheckSpec['kind'], config: string | null): Promise<Scanned> {
  const { scanTree, SCANNERS, scannerFor } = await api();
  const scanner = scannerFor(kind, SCANNERS);
  const check: SecurityCheckSpec = { id: kind, kind, image: scanner.image, config, required: true, timeoutMs: 300_000 };
  const outcome = await scanTree({
    sandbox: provider, tree, scratch: { dir: scratch, tree: join(scratch, 'tree'), config: join(scratch, 'config') },
    check, scanner, limits: LIMITS, user: USER, installed: [],
  });
  if (!outcome.ok) return { ok: false, reason: outcome.reason };
  if (outcome.result.findings === null) throw new Error(`R80: the ${kind} scan over ${JSON.stringify(config)} wrote no whole report (exit ${String(outcome.result.exitCode)})`);
  const { findings } = outcome.result;
  return { ok: true, paths: findings.map((f) => f.location.path).sort(), at: findings.map((f) => `${f.location.path}:${String(f.location.line)}`).sort(), by: findings.map((f) => `${f.location.path}:${f.rule}`).sort(), stored: JSON.stringify(outcome.result) };
}

const NO_SOURCE_READ_IS_REFUSED = runtime({
  id: 'I5.static-analysis-that-read-no-source-is-refused',
  title:
    "the pinned Semgrep, run by the runtime over a tree that holds source of its stack with rules that cover none of it, is refused naming the scanner and that it scanned none of the source: rules for another language over a Python tree, which scan no file, and rules for JSON over a Node.js tree, which scan its package.json and no code; the same rules over a tree that holds no source of its stack are not refused, and rules that cover the source are not (needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    await withProvider('conformance-r80-source-', async (provider, _dirs, base) => {
      const python = await lay(join(base, 'python'), { 'pyproject.toml': PYTHON_MANIFEST, 'app.py': 'import os\nos.system(input())\n' });
      const node = await lay(join(base, 'node'), { 'package.json': NODE_MANIFEST, 'src/app.ts': EVAL_TS });
      const bare = await lay(join(base, 'bare'), { 'package.json': NODE_MANIFEST, 'README.md': '# target\n' });
      const cases: ReadonlyArray<readonly [string, string, string, boolean]> = [
        ['python tree, ruby rules', python, RUBY, false],
        ['node tree, json rules', node, JSON_ONLY, false],
        ['node tree, python rules', node, PYTHON, false],
        ['python tree, python rules', python, PYTHON, true],
        ['node tree, typescript rules', node, TYPESCRIPT, true],
        // No source of its stack: nothing to have read, so nothing is refused.
        ['tree with no source, ruby rules', bare, RUBY, true],
      ];
      for (const [index, [label, tree, rules, admitted]] of cases.entries()) {
        const outcome = await scan(provider, join(base, `scratch-${String(index)}`), tree, 'static-analysis', rules);
        if (outcome.ok !== admitted) throw new Error(`I5: ${label} was ${outcome.ok ? 'read as a scan' : `refused: ${outcome.reason}`}`);
        if (!outcome.ok && !(outcome.reason.includes('static-analysis scanner semgrep/semgrep') && outcome.reason.includes('scanned none of the'))) {
          throw new Error(`I5: the refusal of ${label} does not name the scanner and the reason: ${outcome.reason}`);
        }
      }
    });
  },
});

const NO_DIRECTORY_SKIPPED = runtime({
  id: 'I5.static-analysis-skips-no-directory-of-its-own-accord',
  title:
    "the pinned Semgrep, run by the runtime, reports a seeded sink under test/, tests/, dist/, build/ and vendor/, in a node_modules the runtime's install did not make, and in a source file over 1 MB: with the tree's .semgrepignore set aside and none in its place Semgrep skips every one of them, so the runtime writes an empty one of its own into the copy it scans; a tree whose only source is under test/ is scanned, not refused (needs Docker)",
  timeoutMs: 600_000,
  run: async () => {
    await withProvider('conformance-r80-skipped-', async (provider, _dirs, base) => {
      const places = ['test/a.test.ts', 'tests/b.ts', 'dist/c.ts', 'build/d.ts', 'vendor/e.ts', 'node_modules/x/f.ts', 'src/large.ts'];
      const files = Object.fromEntries(places.map((p) => [p, EVAL_TS]));
      // Over the 1 MB above which Semgrep skips a file with no error (gemini-1).
      files['src/large.ts'] = `${EVAL_TS}${'// padding padding padding padding padding padding padding padding\n'.repeat(20_000)}`;
      const tree = await lay(join(base, 'tree'), { 'package.json': NODE_MANIFEST, '.semgrepignore': 'dist/\n', ...files });
      const outcome = await scan(provider, join(base, 'scratch'), tree, 'static-analysis', TYPESCRIPT);
      if (!outcome.ok) throw new Error(`I5: a tree whose source is under directories Semgrep skips by default was refused: ${outcome.reason}`);
      if (JSON.stringify(outcome.paths) !== JSON.stringify([...places].sort())) throw new Error(`I5: the scan reported sinks at ${JSON.stringify(outcome.paths)}, not at ${JSON.stringify(places)}`);
    });
  },
});

const SECRET_SCAN_PROVED = runtime({
  id: 'I5.secret-scan-that-cannot-find-is-refused',
  title:
    "the pinned gitleaks, run by the runtime over a tree that holds a token its default rules report, is refused naming the scanner and the seeded secret it did not report under each configuration that suppresses every finding: a global allowlist of every match, a global allowlist of every path, and a rule of its own that allows every match; under the default configuration and under one with a path allowlist for fixtures it reports the tree's token and nothing else, and the secret the runtime seeded is in no finding and no stored output; a tree that already holds the seeded file's name is refused before the scan (needs Docker)",
  timeoutMs: 900_000,
  run: async () => {
    const { SCANNERS } = await api();
    const proof = SCANNERS.secretScan.proof;
    if (proof === null) throw new Error('R80: the secret scanner declares no proof');
    await withProvider('conformance-r80-proof-', async (provider, _dirs, base) => {
      const tree = await lay(join(base, 'tree'), { 'x.py': `TOKEN = '${PAT}'\n` });
      const cases: ReadonlyArray<readonly [string, string | null, boolean]> = [
        ['the default configuration', null, true],
        ['a path allowlist for fixtures', FIXTURES_ALLOWED, true],
        ['an allowlist of every match', ALLOW_EVERY_MATCH, false],
        ['an allowlist of every path', ALLOW_EVERY_PATH, false],
        ['a rule of its own that allows every match', OWN_RULE_ALLOWS_ALL, false],
        ['rules of its own alone', OWN_RULES_ALONE, false],
        ['an allowlist of the seeded token beside a rule that reports its label', PROOF_BY_ANOTHER_RULE, false],
      ];
      for (const [index, [label, config, admitted]] of cases.entries()) {
        const outcome = await scan(provider, join(base, `scratch-${String(index)}`), tree, 'secret-scan', config);
        if (outcome.ok !== admitted) throw new Error(`I5: ${label} was ${outcome.ok ? 'read as a scan' : `refused: ${outcome.reason}`}`);
        if (!outcome.ok) {
          if (!(outcome.reason.includes('secret-scan scanner zricethezav/gitleaks') && outcome.reason.includes('did not report the secret the runtime seeded'))) {
            throw new Error(`I5: the refusal of ${label} does not name the scanner and the reason: ${outcome.reason}`);
          }
          if (outcome.reason.includes(proof.text.trim())) throw new Error('I5: a refusal carries the seeded secret');
          continue;
        }
        if (JSON.stringify(outcome.paths) !== '["x.py"]') throw new Error(`I5: under ${label} the scan reported ${JSON.stringify(outcome.paths)}, not the tree's one token`);
        const token = proof.text.trim().split('=').at(-1) ?? proof.text.trim();
        if (proof.files.some((file) => outcome.stored.includes(file)) || outcome.stored.includes(token)) throw new Error(`I5: under ${label} the seeded secret or one of its files is in the stored result`);
      }
      const [file] = proof.files;
      if (file === undefined) throw new Error('R80: the secret scanner seeds no file');
      const clash = await lay(join(base, 'clash'), { [file]: 'mine\n' });
      const refused = await scan(provider, join(base, 'scratch-clash'), clash, 'secret-scan', null);
      if (refused.ok || !refused.reason.includes(file)) throw new Error(`I5: a tree holding ${file} was not refused for it: ${JSON.stringify(refused)}`);
    });
  },
});

const MUST_EXTEND_DEFAULT = runtime({
  id: 'I5.secret-scan-rules-must-extend-the-default-set',
  title:
    "a secret-scan configuration of its own rules alone, which no secret the default rules report can prove, is refused before any scan at each point rules are admitted: a manifest's check at admission, a policy file's nightly scanner at load, and a nightly scanner of a policy that came by another way before its sandbox is provisioned; the same rules beside an extension of the default set are admitted at each",
  run: async () => {
    const { securityProblems, SCANNERS, parsePolicyYaml } = await api();
    const { SECRET_SCAN_IMAGE } = await adapters();
    const beside = `${DEFAULT}\n${OWN_RULES_ALONE}`;
    const check = (config: string): CheckSpec[] => [{ id: 'secret-scan', kind: 'secret-scan', image: SECRET_SCAN_IMAGE, config, required: true, timeoutMs: 120_000 }];
    const scanners = { secretScan: SCANNERS.secretScan, staticAnalysis: null };
    const refused = securityProblems(check(OWN_RULES_ALONE), scanners);
    if (refused.length !== 1 || refused[0]?.path !== 'manifest.checks[0].config' || !refused[0].message.includes('do not extend the default set')) {
      throw new Error(`I5: admission said ${JSON.stringify(refused)} of a configuration of its own rules alone`);
    }
    const admitted = securityProblems(check(beside), scanners);
    if (admitted.length !== 0) throw new Error(`I5: admission refused rules beside the default set: ${JSON.stringify(admitted)}`);

    const example = (await readFile(new URL('../../../../examples/policy.yaml', import.meta.url))).toString('utf8');
    if (!/^triggers:\n/mu.test(example)) throw new Error('R80: the example policy has no triggers block to extend');
    for (const [config, loads] of [[OWN_RULES_ALONE, false], [beside, true]] as const) {
      const block = `triggers:\n  nightly:\n    advisoryHost: registry.npmjs.org\n    scanners:\n    - { kind: secret-scan, config: ${JSON.stringify(config)} }\n`;
      const loaded = parsePolicyYaml(Buffer.from(example.replace(/^triggers:\n/mu, block)));
      if (loaded.ok !== loads) throw new Error(`I5: a policy file whose nightly secret scan pins ${JSON.stringify(config)} ${loaded.ok ? 'loaded' : `was refused: ${loaded.message}`}`);
      if (!loaded.ok && !loaded.message.includes('triggers.nightly.scanners[0].config')) throw new Error(`I5: the refusal does not name the scanner's rules: ${loaded.message}`);
    }

    await withNightly('r80-own-rules-', { stdout: '', exitCode: 0 }, async ({ vault, intake, sandbox }) => {
      const policy = await nightlyPolicy({ scanners: [{ kind: 'secret-scan', config: OWN_RULES_ALONE }], advisoryHost: 'registry.npmjs.org' });
      await intake.fire(policy, SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const refusal = record.outcome.kind === 'refused' ? record.outcome.refusals.find((r) => r.part === 'secret-scan') : undefined;
      if (refusal?.detail.includes('do not extend the default set') !== true) throw new Error(`I5: a sweep's secret scan of its own rules alone was not refused for them: ${JSON.stringify(record.outcome)}`);
      if (sandbox.provisioned.some((p) => p.spec.image === SECRET_SCAN_IMAGE)) throw new Error('I5: a sandbox was provisioned for a scan whose rules were refused');
    });
  },
});

/**
 * The stub for every sandbox but a scanner's, which a real daemon runs: the
 * line's tasks and commands stay on the host, and each security check runs
 * the image it pins. The stub's graph has no profile, so a scan asks for no
 * limits and the rig's user; a real container is given both here.
 */
class ScannersOnDocker implements SandboxProvider {
  readonly id: string;
  readonly #real = new Set<SandboxHandle>();
  constructor(private readonly stub: SandboxProvider, private readonly docker: SandboxProvider, private readonly images: ReadonlySet<string>) {
    this.id = stub.id;
  }
  async provision(spec: SandboxSpec): Promise<SandboxHandle> {
    if (!this.images.has(spec.image)) return this.stub.provision(spec);
    const handle = await this.docker.provision({ ...spec, limits: { ...LIMITS, wallClockMs: spec.limits.wallClockMs }, user: USER });
    this.#real.add(handle);
    return handle;
  }
  exec(h: SandboxHandle, cmd: string[], options?: ExecOptions): Promise<ExecResult> {
    return (this.#real.has(h) ? this.docker : this.stub).exec(h, cmd, options);
  }
  destroy(h: SandboxHandle): ReturnType<SandboxProvider['destroy']> {
    return (this.#real.has(h) ? this.docker : this.stub).destroy(h);
  }
  capabilities(): ReturnType<SandboxProvider['capabilities']> {
    return this.stub.capabilities();
  }
}

export interface LineRun {
  readonly task: string | undefined;
  /** Why each check did not start at the base, by check id. */
  readonly base: ReadonlyMap<string, string>;
  /** Why each check did not start at `verify`, by check id, one map per iteration. */
  readonly verify: ReadonlyArray<ReadonlyMap<string, string>>;
  readonly driverCalls: number;
  readonly stored: string;
}

/** The hello run over `files` committed to the base and `change` written by its task, with the real scanners' images run on a real daemon. */
export async function lineOverRealScanners(prefix: string, files: Files, change: Files, pins: { secret: string | null; rules: string }): Promise<LineRun> {
  const { SCANNERS } = await api();
  const { LocalDockerProvider, StubSandboxProvider } = await import('@olympus-ai/sandbox');
  return withLine(prefix, async (rig: LineRig) => {
    await lay(rig.dirs.artifacts, files);
    const file = join(rig.dirs.artifacts, 'verify.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { checks: unknown[] };
    const pinned = [
      { id: 'secret-scan', kind: 'secret-scan', image: SCANNERS.secretScan.image, config: pins.secret, required: true, timeoutMs: 300_000 },
      { id: 'static-analysis', kind: 'static-analysis', image: SCANNERS.staticAnalysis.image, config: pins.rules, required: true, timeoutMs: 300_000 },
    ];
    // In place of any the fixture pins: each kind is pinned once.
    const others = manifest.checks.filter((c) => !pinned.some((mine) => mine.kind === (c as { kind?: unknown }).kind));
    await writeFile(file, JSON.stringify({ ...manifest, checks: [...others, ...pinned] }));
    const docker = await LocalDockerProvider.create({ vaultPaths: [rig.dirs.store] });
    const sandbox = new ScannersOnDocker(new StubSandboxProvider(), docker, new Set([SCANNERS.secretScan.image, SCANNERS.staticAnalysis.image]));
    const { startRun } = await api();
    // The task writes through this graph's sandbox, which is the one that provisioned it.
    const driver = await stubDriver({ during: async (req) => { if (req.taskId === HELLO_TASK && Object.keys(change).length > 0) await inTask(sandbox, req, writes({ ...change })); } });
    const components = await rig.components({ sandbox, driver, reviewer: driver, scanners: SCANNERS });
    const { vault } = components;
    const outcome = await startRun(await rig.request(components));
    const state = await rig.state().catch(() => { throw new Error(`R80: the run was not admitted: ${JSON.stringify(outcome)}`); });
    const { requests } = driver;
    const baseRef = await vault.readBaseRun(rig.runId, null);
    const baseRecord = baseRef === null ? { unstarted: [] } : await readRecord<{ unstarted: ReadonlyArray<{ checkId: string; reason: string }> }>(vault, baseRef);
    const evidence: EvidenceBundle[] = await bundles(vault, state);
    return {
      task: Object.hasOwn(state.tasks, HELLO_TASK) ? state.tasks[HELLO_TASK] : undefined,
      base: new Map(baseRecord.unstarted.map((u) => [u.checkId, u.reason])),
      verify: evidence.map((b) => new Map(b.unstarted.map((u) => [u.checkId, u.reason] as const))),
      driverCalls: requests.length,
      stored: JSON.stringify([baseRecord, evidence]),
    };
  });
}

const REFUSED_WHERE_EVERY_SCAN_RUNS = runtime({
  id: 'I5.scan-that-could-find-nothing-refuses-base-verify-and-sweep',
  title:
    "through the pinned images, a scan that could find nothing is a refusal at each point a scan runs, naming the scanner and the reason: at the base, static-analysis rules that cover none of the base's source and a secret-scan configuration that allows every match each leave their check unstarted, so the test-design exit is not crossed and no task runs; at verify, rules that cover none of the source a change wrote leave the check unstarted on every iteration and the task does not pass; in the nightly sweep each is a scan-failed refusal and the scanner is not recorded as having run; with rules that cover the source the same run passes, and the seeded secret is in no base record and no evidence bundle (needs Docker)",
  timeoutMs: 1_800_000,
  run: async () => {
    const { SCANNERS } = await api();
    const proof = SCANNERS.secretScan.proof;
    if (proof === null) throw new Error('R80: the secret scanner declares no proof');
    const token = proof.text.trim().split('=').at(-1) ?? proof.text.trim();
    const names = (reason: string | undefined, scanner: string, why: string): boolean => reason !== undefined && reason.includes(scanner) && reason.includes(why);
    const node = { 'package.json': NODE_MANIFEST };
    const source = { 'app.js': 'module.exports = (x) => x;\n' };

    const atBase = await lineOverRealScanners('r80-base-rules-', { ...node, ...source }, {}, { secret: null, rules: RUBY });
    if (!names(atBase.base.get('static-analysis'), 'semgrep/semgrep', 'scanned none of the')) throw new Error(`I5: the base scan under rules that cover no source left ${JSON.stringify([...atBase.base])}`);
    if (atBase.driverCalls !== 0 || atBase.task === 'passed') throw new Error(`I5: a run whose base scan read no source drove ${String(atBase.driverCalls)} tasks and left its task ${String(atBase.task)}`);

    const baseSecret = await lineOverRealScanners('r80-base-secret-', { ...node, ...source }, {}, { secret: ALLOW_EVERY_MATCH, rules: JAVASCRIPT });
    if (!names(baseSecret.base.get('secret-scan'), 'zricethezav/gitleaks', 'did not report the secret the runtime seeded')) throw new Error(`I5: the base scan under an allowlist of every match left ${JSON.stringify([...baseSecret.base])}`);
    if (baseSecret.driverCalls !== 0) throw new Error(`I5: a run whose secret scan could find nothing drove ${String(baseSecret.driverCalls)} tasks`);

    // The base holds no source, so its scan has none to have read; the change writes the first.
    const atVerify = await lineOverRealScanners('r80-verify-', node, source, { secret: null, rules: RUBY });
    if (atVerify.base.size !== 0) throw new Error(`I5 control: a base with no source did not pass its scans: ${JSON.stringify([...atVerify.base])}`);
    // Every iteration, not any one of them (gemini-7).
    if (atVerify.verify.length === 0 || !atVerify.verify.every((iteration) => names(iteration.get('static-analysis'), 'semgrep/semgrep', 'scanned none of the'))) {
      throw new Error(`I5: verify under rules that cover none of the change's source left ${JSON.stringify(atVerify.verify.map((iteration) => [...iteration]))}`);
    }
    if (atVerify.task === 'passed') throw new Error('I5: a task whose static analysis read none of its source passed');

    const control = await lineOverRealScanners('r80-control-', node, source, { secret: null, rules: JAVASCRIPT });
    if (control.task !== 'passed') throw new Error(`I5 control: the same run under rules that cover its source left its task ${String(control.task)}: ${JSON.stringify([[...control.base], control.verify.map((iteration) => [...iteration])])}`);
    for (const run of [atBase, baseSecret, atVerify, control]) {
      if (run.stored.includes(token) || proof.files.some((file) => run.stored.includes(file))) throw new Error('I5: the seeded secret or one of its files reached a base record or an evidence bundle');
    }

    const nightly = { scanners: [{ kind: 'secret-scan' as const, config: ALLOW_EVERY_PATH }, { kind: 'static-analysis' as const, config: RUBY }], advisoryHost: 'registry.npmjs.org' };
    await withNightly('r80-sweep-', { stdout: '', exitCode: 0 }, async ({ vault, intake }) => {
      await intake.fire(await nightlyPolicy(nightly), SECURITY, '2026-11-02');
      const record = await recordOn(vault, 'security', '2026-11-02');
      const refusals = record.outcome.kind === 'refused' ? record.outcome.refusals : [];
      for (const [part, scanner, why] of [['secret-scan', 'zricethezav/gitleaks', 'did not report the secret the runtime seeded'], ['static-analysis', 'semgrep/semgrep', 'scanned none of the']] as const) {
        const refusal = refusals.find((r) => r.part === part);
        if (refusal?.cause !== 'scan-failed' || !names(refusal.detail, scanner, why)) throw new Error(`I5: the sweep's ${part} scan was not refused naming ${scanner}: ${JSON.stringify(record.outcome)}`);
        if (record.security?.ran.includes(part) === true) throw new Error(`I5: a ${part} scan that could find nothing is recorded as having run`);
      }
      if (JSON.stringify(record).includes(token)) throw new Error('I5: the seeded secret reached the nightly record');
    }, { tree: { 'pyproject.toml': PYTHON_MANIFEST, 'target.py': 'VALUE = 1\n' }, nightly, real: true });
  },
});

export const R80_I5: readonly LocalAssertion[] = [NO_SOURCE_READ_IS_REFUSED, NO_DIRECTORY_SKIPPED, SECRET_SCAN_PROVED, MUST_EXTEND_DEFAULT, REFUSED_WHERE_EVERY_SCAN_RUNS];
