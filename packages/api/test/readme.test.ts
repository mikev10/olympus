/**
 * What the README and the guides under docs/guide tell a person running
 * Olympus, held to the code (R42): every command block written for bash has a
 * PowerShell variant directly after it (#133), and the table of tiers names
 * the model each driver resolves a tier to (#144). A sentence nothing checks
 * goes false.
 */
import { readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { MODEL_TIERS } from '@olympus-ai/core';
import { ClaudeCodeDriver } from '@olympus-ai/driver-claude-code';
import { CodexDriver } from '@olympus-ai/driver-codex';
import { StubSandboxProvider } from '@olympus-ai/sandbox';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** The documents a person running Olympus reads: the README and every guide. A guide added is held to the same rules. */
const USER_DOCS: readonly string[] = ['README.md', ...readdirSync(join(ROOT, 'docs', 'guide')).filter((f) => f.endsWith('.md')).sort().map((f) => `docs/guide/${f}`)];

/** Every fenced block of every user document, with the document it is in. */
async function userBlocks(): Promise<Array<{ readonly doc: string; readonly blocks: Block[] }>> {
  return Promise.all(USER_DOCS.map(async (doc) => ({ doc, blocks: fencedBlocks(await readFile(join(ROOT, doc), 'utf8')) })));
}

/** A fenced block: the tag on its opening fence, its lines, and the line it opens on. */
interface Block {
  readonly tag: string;
  readonly lines: readonly string[];
  readonly line: number;
  /** The lines between the previous block's closing fence and this one's opening fence. */
  readonly before: readonly string[];
}

export function fencedBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.split(/\r?\n/u);
  let open: { tag: string; line: number; body: string[] } | null = null;
  let between: string[] = [];
  lines.forEach((text, i) => {
    // Indented too: a block inside a list item is a block, and is held to the same rules.
    const fence = /^\s*```(.*)$/u.exec(text);
    if (fence === null) {
      (open === null ? between : open.body).push(text);
    } else if (open === null) {
      open = { tag: (fence[1] ?? '').trim(), line: i + 1, body: [] };
    } else {
      blocks.push({ tag: open.tag, lines: open.body, line: open.line, before: between });
      open = null;
      between = [];
    }
  });
  // A fence left open would take the rest of the document out of every check below.
  const unclosed = open as { line: number } | null;
  if (unclosed !== null) throw new Error(`the block opened on line ${String(unclosed.line)} is never closed`);
  return blocks;
}

/** What a command block runs, whatever the shell: each program this project documents and each flag, in order. */
export function commandWords(block: Block): string[] {
  return block.lines.join('\n').match(/(?<![\w-])(?:--[a-z][a-z-]+|olympus-ai|factory-host|pnpm|npm|npx|git|docker|node|curl)(?![\w-])/gu) ?? [];
}

/** The shells a block may be tagged for: one shell's own syntax, or `sh` for a block that runs unchanged in both. */
const SHELL_TAGS = ['bash', 'powershell', 'sh'];
/** What a block that is not a command may be tagged. */
const OTHER_TAGS = ['text', 'yaml', 'json'];

describe('the README and the guides, held to the code (R42)', () => {
  test('the guides are there to be checked', () => {
    for (const guide of ['getting-started.md', 'configuration.md']) expect(USER_DOCS).toContain(`docs/guide/${guide}`);
  });

  test('every fenced block says what it is', async () => {
    for (const { doc, blocks } of await userBlocks()) {
      for (const block of blocks) expect([...SHELL_TAGS, ...OTHER_TAGS], `${doc}:${String(block.line)} opens a block tagged '${block.tag}'`).toContain(block.tag);
    }
  });

  test('every bash block has a PowerShell variant directly after it, with nothing but a line of prose between', async () => {
    const all = await userBlocks();
    expect(all.flatMap(({ blocks }) => blocks).filter((b) => b.tag === 'bash').length).toBeGreaterThan(0);
    for (const { doc, blocks } of all) blocks.forEach((block, i) => {
      if (block.tag !== 'bash') return;
      const next = blocks[i + 1];
      expect(next?.tag, `${doc}:${String(block.line)} is a bash block with no PowerShell block after it`).toBe('powershell');
      const prose = (next?.before ?? []).filter((line) => line.trim() !== '');
      expect(prose.length, `${doc}:${String(block.line)}: its PowerShell variant is not directly after it`).toBeLessThanOrEqual(1);
      // A variant runs the same programs with the same flags: a block of the right tag that does something else is not one.
      expect(next === undefined ? [] : commandWords(next), `${doc}:${String(block.line)}: its PowerShell variant does not run what it runs`).toEqual(commandWords(block));
      expect(commandWords(block).length, `${doc}:${String(block.line)} names no program or flag this test knows, so its variant cannot be compared`).toBeGreaterThan(0);
    });
  });

  test('the block reader refuses a fence that is never closed, reads an indented one, and tells a variant from a block of the same tag', () => {
    expect(() => fencedBlocks('text\n```bash\nfactory-host init\n')).toThrow(/never closed/u);
    expect(fencedBlocks('- item\n\n  ```bash\n  factory-host init\n  ```\n').map((b) => b.tag)).toEqual(['bash']);
    const [bash, same, other] = fencedBlocks('```bash\nfactory-host readiness --manifest a\n```\n```powershell\nfactory-host readiness --manifest a\n```\n```powershell\nWrite-Output "ready"\n```\n');
    if (bash === undefined || same === undefined || other === undefined) throw new Error('the fixture did not parse as three blocks');
    expect(commandWords(same)).toEqual(commandWords(bash));
    expect(commandWords(other)).not.toEqual(commandWords(bash));
  });

  test('a block that runs in either shell uses nothing only one of them reads', async () => {
    // What made the bash-only blocks fail in PowerShell (#133): a home directory written as ~, a line continued with a
    // backslash, export, and a variable read as $NAME.
    const bashOnly = [/(^|\s)~\//u, /\\$/u, /^\s*export\s/u, /\$[A-Z_]+\b/u, /\$env:/u, /`$/u];
    for (const { doc, blocks } of await userBlocks()) {
      for (const block of blocks.filter((b) => b.tag === 'sh')) {
        for (const line of block.lines) {
          for (const pattern of bashOnly) expect(pattern.test(line), `${doc}:${String(block.line)}: '${line}' is not the same in both shells`).toBe(false);
        }
      }
    }
  });

  test('a PowerShell block uses nothing PowerShell does not read', async () => {
    const notPowerShell = [/(^|\s)~\//u, /\\$/u, /^\s*export\s/u];
    for (const { doc, blocks } of await userBlocks()) {
      for (const block of blocks.filter((b) => b.tag === 'powershell')) {
        for (const line of block.lines) {
          for (const pattern of notPowerShell) expect(pattern.test(line), `${doc}:${String(block.line)}: '${line}' does not run in PowerShell`).toBe(false);
        }
      }
    }
  });

  test('the table of tiers in the configuration guide names the model each driver resolves the tier to', async () => {
    const readme = await readFile(join(ROOT, 'docs', 'guide', 'configuration.md'), 'utf8');
    // The columns are in the order the cells are compared in below: a header that swapped them would make every cell false.
    const all = readme.split(/\r?\n/u);
    const first = all.findIndex((line) => line.startsWith('| `fast` |'));
    expect(all.slice(first - 2, first), 'the tier table\'s header and rule').toEqual(['| Tier | Claude Code driver | Codex driver |', '|---|---|---|']);
    const rows = readme.split(/\r?\n/u).filter((line) => line.startsWith('| `')).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
    const provider = new StubSandboxProvider();
    const claude = new ClaudeCodeDriver({ provider });
    const codex = new CodexDriver({ provider });
    for (const tier of MODEL_TIERS) {
      const row = rows.find((cells) => cells[0] === `\`${tier}\``);
      expect(row, `docs/guide/configuration.md has no row for the tier ${tier}`).toBeDefined();
      expect(row?.slice(1), `docs/guide/configuration.md's row for ${tier}`).toEqual([`\`${claude.resolveModel(tier).model}\``, `\`${codex.resolveModel(tier).model}\``]);
    }
  });
});
