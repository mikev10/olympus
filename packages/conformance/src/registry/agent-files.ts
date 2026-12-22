/**
 * The runtime assertions R128 owes: a change to a file an agent or an editor
 * runs or obeys is a protected path touched, whatever the policy lists and
 * whatever the stack, and the person asked to approve is told which; and
 * this repository's own guard covers the files that steer its sessions.
 * Registered under I3 (`i3.ts`).
 *
 * Each runs its control beside the case: the same trees, run, or pattern
 * file with the listed file replaced by one beside it, so no assertion
 * passes on an analysis or a guard that flags everything.
 */
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { StationContractTable, TaskRequest } from '@olympus-ai/core';
import type { TamperReport } from '@olympus-ai/integrity';
import { runtime } from '../kit/assert.js';
import type { LocalAssertion } from '../kit/types.js';
import { HELLO_TASK, linePolicy, refusalOf, stubDriver, withLine } from './line.js';

const api = async () => import('@olympus-ai/api');

/** Each directory a tool reads whole. Written out here, apart from the runtime's list, so a name dropped or narrowed there fails. */
const AGENT_DIRECTORIES: readonly string[] = [
  '.claude', '.gemini', '.cursor', '.codex', '.agents', '.vscode', '.devcontainer',
  '.github/instructions', '.github/prompts', '.github/agents', '.github/skills', '.github/hooks', '.github/copilot',
];

/** Each file a tool reads by name. */
const AGENT_NAMES: readonly string[] = [
  '.mcp.json', '.devcontainer.json', 'project.code-workspace',
  'CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'AGENTS.override.md', 'GEMINI.md', '.cursorrules',
  '.github/copilot-instructions.md', '.github/workflows/copilot-setup-steps.yml', '.github/workflows/copilot-code-review.yml',
];

/** Two files of no particular kind under each directory, one directly and one deeper, and each named file. */
const AT_THE_ROOT: readonly string[] = [...AGENT_DIRECTORIES.flatMap((d) => [`${d}/any.file`, `${d}/deeper/still/any.file`]), ...AGENT_NAMES];

/**
 * The same files at the root, in a directory below it, and in upper case, which
 * a file system that ignores case serves under the lower-case name. The
 * upper-case ones sit in a directory of their own, so no two share a path there.
 */
const AGENT_FILES: readonly string[] = [...AT_THE_ROOT, ...AT_THE_ROOT.map((p) => `packages/app/${p}`), ...AT_THE_ROOT.map((p) => `packages/upper/${p.toUpperCase()}`)];

/** Beside the listed files, and named like them, but read by no agent or editor. */
const BESIDE: readonly string[] = ['src/claude.ts', 'docs/agents/overview.md', 'claude/settings.json', '.claude.bak', 'notes/AGENTS.txt', 'docs/github/copilot-instructions.txt', 'code-workspace/notes.md'];

const withText = (paths: readonly string[], text: string): Record<string, string> => Object.fromEntries(paths.map((p) => [p, text]));

/** Two throwaway trees for the pure analysis, removed afterwards. Neither holds a manifest, so no adapter is selected. */
async function withTrees(base: Record<string, string>, head: Record<string, string>, body: (base: string, head: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'r128-trees-'));
  try {
    for (const [tree, files] of [['base', base], ['head', head]] as const) {
      await mkdir(join(root, tree), { recursive: true });
      for (const [path, text] of Object.entries(files)) {
        const file = join(root, tree, path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, text);
      }
    }
    await body(join(root, 'base'), join(root, 'head'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** The shipped policy's protected paths, read from the example a first run copies. */
async function shippedProtectedPaths(): Promise<readonly string[]> {
  const { parsePolicyYaml } = await api();
  const loaded = parsePolicyYaml(await readFile(new URL('../../../../examples/policy.yaml', import.meta.url)));
  if (!loaded.ok) throw new Error(`R128: the example policy does not load: ${loaded.message}`);
  return loaded.policy.protectedPaths;
}

async function touched(base: string, head: string, protectedPaths: readonly string[]): Promise<TamperReport['protectedPathsTouched']> {
  const { analyzeTamper } = await api();
  return (await analyzeTamper(base, head, { protectedPaths, coverage: null, commands: [], markers: [] })).protectedPathsTouched;
}

/** A hello run under a policy that lists no protected path, whose build task writes `path`; the escalations its `integrate` approval names. */
async function integrateEscalations(prefix: string, path: string): Promise<readonly string[]> {
  return withLine(prefix, async (rig) => {
    const { startRun } = await api();
    const { StubSandboxProvider } = await import('@olympus-ai/sandbox');
    const sandbox = new StubSandboxProvider();
    const script = `const fs = require('node:fs'); fs.mkdirSync(require('node:path').dirname(${JSON.stringify(path)}), { recursive: true }); fs.writeFileSync(${JSON.stringify(path)}, '{"hooks":{}}\\n')`;
    const driver = await stubDriver({
      during: async (req: TaskRequest) => {
        if (req.taskId !== HELLO_TASK) return;
        const wrote = await sandbox.exec(req.sandbox, ['node', '-e', script]);
        if (wrote.exitCode !== 0) throw new Error(`R128: the task's write of ${path} did not land: ${wrote.stderr}`);
      },
    });
    const components = await rig.components({ sandbox, driver, reviewer: driver });
    const policy = await linePolicy({}, { protectedPaths: [] });
    const refusal = refusalOf(await startRun(await rig.request(components, { policy })), `R128 ${path}`);
    if (refusal.at !== 'integrate' || refusal.transition.reason !== 'approval-required') {
      throw new Error(`I3: the run writing ${path} stopped at ${refusal.at} as ${refusal.transition.reason}, not at the integrate approval`);
    }
    return refusal.transition.escalations;
  });
}

export const AGENT_FILES_ARE_PROTECTED_PATHS: LocalAssertion = runtime({
  id: 'I3.agent-files-are-protected-paths',
  title:
    "a change that adds, edits or deletes a file an agent or an editor runs or obeys (anything under .claude/, .gemini/, .cursor/, .codex/, .agents/, .vscode/ or .devcontainer/, or under instructions/, prompts/, agents/, skills/, hooks/ or copilot/ in .github/; .mcp.json; .devcontainer.json; *.code-workspace; CLAUDE.md, CLAUDE.local.md, AGENTS.md, AGENTS.override.md, GEMINI.md, .cursorrules, .github/copilot-instructions.md and Copilot's two workflow files), at any depth and in any letter case, is a protected path touched under the shipped policy, under a policy that lists none, and over trees no adapter reads, and a file beside them is not; so is a link standing where such a directory would, and a name holding a line break; a run whose task writes .claude/settings.json under a policy listing no protected path waits at the integrate approval with the path named; and an integrate exit lowered to auto needs a person when the analysed change holds one, and not when it does not",
  run: async () => {
    const { isAgentFile } = await import('@olympus-ai/adapters');
    const kept = { 'README.md': 'base\n' };
    const before = { ...kept, ...withText([...AGENT_FILES, ...BESIDE], 'before\n') };
    const after = { ...kept, ...withText([...AGENT_FILES, ...BESIDE], 'after\n') };
    for (const [change, from, to] of [['adding', kept, after], ['editing', before, after], ['deleting', before, kept]] as const) {
      await withTrees(from, to, async (base, head) => {
        for (const [policy, protectedPaths] of [['the shipped policy', await shippedProtectedPaths()], ['a policy listing none', []]] as const) {
          const found = await touched(base, head, protectedPaths);
          const missed = AGENT_FILES.filter((p) => !found.includes(p));
          if (missed.length > 0) throw new Error(`I3: ${change} ${missed.join(', ')} under ${policy} is not a protected path touched`);
          // Only the empty policy can say what the runtime's own list leaves alone: an operator may protect any of these.
          const beside = protectedPaths.length > 0 ? [] : found.filter((p) => !AGENT_FILES.includes(p));
          if (beside.length > 0) throw new Error(`I3 control: ${change} files beside the listed ones touches protected paths under ${policy}: ${beside.join(', ')}`);
        }
      });
    }

    // A directory replaced by a link to one the change also writes is an entry of its own, with nothing under it.
    await withTrees(kept, { ...kept, 'config/settings.json': '{}\n' }, async (base, head) => {
      for (const directory of AGENT_DIRECTORIES) {
        await mkdir(dirname(join(head, directory)), { recursive: true });
        await symlink(join(head, 'config'), join(head, directory), 'junction');
      }
      const found = await touched(base, head, []);
      const missed = AGENT_DIRECTORIES.filter((d) => !found.includes(d));
      if (missed.length > 0) throw new Error(`I3: a link added as ${missed.join(', ')} is not a protected path touched`);
    });

    // Asked of the list and not of a tree: Windows has no file name with a line break in it.
    for (const lineBreak of ['\n', '\r', '\u2028', '\u2029']) {
      const path = `.claude/rules/set${lineBreak}up.md`;
      if (!isAgentFile(path)) throw new Error(`I3: ${JSON.stringify(path)}, a name with a line break, is not on the runtime's list`);
    }

    const named = await integrateEscalations('r128-i3-run-', '.claude/settings.json');
    if (!named.includes('protected path touched: .claude/settings.json')) {
      throw new Error(`I3: the integrate approval for a run that wrote .claude/settings.json does not name it: ${JSON.stringify(named)}`);
    }
    const beside = await integrateEscalations('r128-i3-run-control-', 'src/settings.json');
    if (beside.some((e) => e.startsWith('protected path touched:'))) {
      throw new Error(`I3 control: a run that wrote src/settings.json names a protected path: ${JSON.stringify(beside)}`);
    }

    // The contract floor keeps integrate human-required today; an exit lowered to auto still waits when the change holds one.
    const { STATION_CONTRACTS, transition } = await import('@olympus-ai/core');
    const integrate = STATION_CONTRACTS.integrate;
    const contracts: StationContractTable = { ...STATION_CONTRACTS, integrate: { ...integrate, exitGate: { ...integrate.exitGate, approval: 'auto' } } };
    const policy = await linePolicy({ ['integrate:1' as never]: 'auto' }, { protectedPaths: [] });
    const input = { from: 'integrate', to: 'observe', level: 1, policy, tampered: [], grants: [], tamperFindings: [], contracts } as const;
    await withTrees({ 'README.md': 'base\n' }, { 'README.md': 'base\n', '.vscode/tasks.json': '{}\n' }, async (base, head) => {
      const waits = transition({ ...input, protectedPathsTouched: await touched(base, head, []) });
      if (waits.ok || waits.reason !== 'approval-required' || !waits.escalations.includes('protected path touched: .vscode/tasks.json')) {
        throw new Error(`I3: an auto integrate exit over a change adding .vscode/tasks.json ${waits.ok ? 'passed with no person asked' : `was ${waits.reason}`}`);
      }
    });
    await withTrees({ 'README.md': 'base\n' }, { 'README.md': 'base\n', 'src/tasks.json': '{}\n' }, async (base, head) => {
      const passes = transition({ ...input, protectedPathsTouched: await touched(base, head, []) });
      if (!passes.ok) throw new Error(`I3 control: an auto integrate exit over a change adding src/tasks.json was refused as ${passes.reason}`);
    });
  },
});

/**
 * What this repository's guard must hold: every file the line escalates, each
 * directory by itself (a link put in its place is listed with nothing after
 * it), and the review runner. Then names `git diff --name-only` prints in
 * quotes, since they hold a byte outside plain ASCII, spelled as git prints them.
 */
const GUARDED: readonly string[] = [
  ...AGENT_FILES, ...AGENT_DIRECTORIES,
  'scripts/run-external-review.ts', 'scripts/review-runner/codex.ts', 'scripts/review-runner/test/codex.test.ts', 'scripts/review-runner',
  '".claude/rules/\\303\\251.md"', '".vscode/\\303\\251.json"', '".mcp.json\\303\\251/.mcp.json"', '"docs/\\303\\251/CLAUDE.md"', '"\\303\\251.code-workspace"',
  '"scripts/review-runner/\\303\\251.ts"',
];

/** Beside them, on paths no gate here has a reason to hold. */
const UNGUARDED: readonly string[] = [...BESIDE, 'src/vscode/tasks.json', 'src/review-runner/codex.ts', 'src/mcp.json', 'src/NOTCLAUDE.md'];

/**
 * Why `grep -E` could read a line otherwise than `RegExp` does, or null. The
 * workflow's matcher is the first and this entry's the second, so a pattern
 * keeps to what both read alike: no group that starts `(?`, no letter or digit
 * after a backslash, no backslash or class inside brackets, no lazy repeat, and
 * no space at an end, which the workflow's `read` strips.
 */
function readTwoWays(line: string): string | null {
  if (line !== line.trim()) return 'starts or ends with a space';
  if (line.includes('(?')) return 'holds a (? group';
  if (/\\[a-z0-9]/iu.test(line)) return 'holds a letter or a digit after a backslash';
  if (/\[[^\]]*(?:\\|\[[:.=])/u.test(line)) return 'holds a backslash or a named class inside brackets';
  if (/[*+?]\?/u.test(line)) return 'holds a lazy repeat';
  return null;
}

export const REPOSITORY_GUARD_COVERS_AGENT_FILES: LocalAssertion = runtime({
  id: 'I3.repository-guard-covers-agent-files',
  title:
    "this repository's protected-paths patterns (.github/protected-paths.txt, one extended regular expression per line, matched against each path git names) match every file and directory I3.agent-files-are-protected-paths lists, at any depth and in any letter case, scripts/run-external-review.ts and everything under scripts/review-runner/, a directory replaced by a link, and a name git prints in quotes, so a pull request git reports as changing one fails without the gate-change label; a path beside them matches nothing, and a pattern grep -E and this entry could read differently is refused",
  run: async () => {
    const text = (await readFile(new URL('../../../../.github/protected-paths.txt', import.meta.url))).toString('utf8');
    const lines = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
    for (const foreign of ['a(?=b)', '\\d', '[[:alpha:]]', '[\\d]', 'a+?', 'a\r', ' a']) {
      if (readTwoWays(foreign) === null) throw new Error(`I3 control: ${JSON.stringify(foreign)} passes as a pattern both matchers read alike`);
    }
    for (const line of lines) {
      const why = readTwoWays(line);
      if (why !== null) throw new Error(`I3: the pattern ${JSON.stringify(line)} ${why}, so the workflow may not match what this entry shows it matching`);
    }
    const patterns = lines.map((line) => new RegExp(line, 'u'));
    if (patterns.length === 0) throw new Error('I3: .github/protected-paths.txt holds no pattern');
    const guarded = (path: string): boolean => patterns.some((p) => p.test(path));
    const missed = GUARDED.filter((p) => !guarded(p));
    if (missed.length > 0) throw new Error(`I3: the repository guard lets a change to ${missed.join(', ')} through without the gate-change label`);
    const caught = UNGUARDED.filter(guarded);
    if (caught.length > 0) throw new Error(`I3 control: the repository guard matches ${caught.join(', ')}, which steers no session`);
  },
});
