/**
 * Files a coding agent or an editor runs or obeys when it opens a
 * repository: settings that start hooks, rules and instructions a model is
 * told, commands, agents and skills, tool servers, editor tasks. A change to
 * one steers whoever opens the repository next, a later run of this line
 * among them once it merges, without changing a line of product or test code.
 *
 * Whatever the policy's own protected-path list says, and whatever the stack,
 * a change to one is a protected path touched, so the exit it reaches waits
 * for a person who is told the path (R128). The list is the runtime's and not
 * the policy's: a policy written before a file joined it would never gain the
 * entry, and one line removed from it would turn it off.
 *
 * Matched at any depth, with dotfiles included and letter case ignored: a
 * file system that ignores case serves `.Claude/settings.json` to a tool that
 * opens `.claude/settings.json`. The directories are matched whole, since each
 * tool adds kinds of file under its own between versions.
 *
 * What the list does not reach: a file one of these names. An instruction
 * file can import another by path, and a hook or a task can run a script
 * anywhere in the tree. A change to that other file alone touches nothing
 * here, and an operator who has such files adds them to the policy's own
 * list. Nor is the list every tool there is: it holds the tools whose files
 * were read in their own documentation or seen loaded.
 */
import picomatch from 'picomatch';

export const AGENT_FILE_GLOBS: readonly string[] = [
  // Each tool's own directory: settings, hooks, rules, commands, agents, skills, config.
  '.claude/**', '.gemini/**', '.cursor/**', '.codex/**', '.agents/**',
  // Tool servers an agent starts, and the editor's tasks and settings.
  '.mcp.json', '.vscode/**', '*.code-workspace',
  // A development container: its commands run on the host and in the container when the folder is reopened in it.
  '.devcontainer/**', '.devcontainer.json',
  // Instructions a model is told.
  'CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'AGENTS.override.md', 'GEMINI.md', '.cursorrules',
  '.github/copilot-instructions.md',
  // Copilot's instructions, prompts, agents, skills, hooks and settings, and the workflows that prepare its machine.
  '.github/{instructions,prompts,agents,skills,hooks,copilot}/**', '.github/workflows/copilot-{setup-steps,code-review}.yml',
].map((glob) => `**/${glob}`);

const matcher = picomatch([...AGENT_FILE_GLOBS], { dot: true, nocase: true });

/** Whether a path, relative to a tree root with POSIX separators, is a file an agent or an editor runs or obeys. */
export function isAgentFile(relativePath: string): boolean {
  // A glob's wildcard stops at a line break, and a file name may hold one.
  return matcher(relativePath.replace(/[\n\r\u2028\u2029]/gu, '_'));
}
