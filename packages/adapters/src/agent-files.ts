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
 */
import picomatch from 'picomatch';

export const AGENT_FILE_GLOBS: readonly string[] = [
  // Each tool's own directory: settings, hooks, rules, commands, agents, skills, config.
  '.claude/**', '.gemini/**', '.cursor/**', '.codex/**', '.agents/**',
  // Tool servers an agent starts, and the editor's tasks and settings.
  '.mcp.json', '.vscode/**',
  // Instructions a model is told.
  'CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', 'AGENTS.override.md', 'GEMINI.md', '.cursorrules',
  '.github/copilot-instructions.md',
].map((glob) => `**/${glob}`);

const matcher = picomatch([...AGENT_FILE_GLOBS], { dot: true, nocase: true });

/** Whether a path, relative to a tree root with POSIX separators, is a file an agent or an editor runs or obeys. */
export function isAgentFile(relativePath: string): boolean {
  return matcher(relativePath);
}
