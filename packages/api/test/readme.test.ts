/**
 * What the README tells a first user, held to the code (R42): every command
 * block written for bash has a PowerShell variant directly after it (#133),
 * and the table of tiers names the model each driver resolves a tier to
 * (#144). A README sentence nothing checks goes false.
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { MODEL_TIERS } from '@olympus-ai/core';
import { ClaudeCodeDriver } from '@olympus-ai/driver-claude-code';
import { CodexDriver } from '@olympus-ai/driver-codex';
import { StubSandboxProvider } from '@olympus-ai/sandbox';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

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
    const fence = /^```(.*)$/u.exec(text);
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
  return blocks;
}

/** The shells a block may be tagged for: one shell's own syntax, or `sh` for a block that runs unchanged in both. */
const SHELL_TAGS = ['bash', 'powershell', 'sh'];
/** What a block that is not a command may be tagged. */
const OTHER_TAGS = ['text', 'yaml', 'json'];

describe('the README, held to the code (R42)', () => {
  test('every fenced block says what it is', async () => {
    for (const block of fencedBlocks(await readFile(join(ROOT, 'README.md'), 'utf8'))) {
      expect([...SHELL_TAGS, ...OTHER_TAGS], `README.md:${String(block.line)} opens a block tagged '${block.tag}'`).toContain(block.tag);
    }
  });

  test('every bash block has a PowerShell variant directly after it, with nothing but a line of prose between', async () => {
    const blocks = fencedBlocks(await readFile(join(ROOT, 'README.md'), 'utf8'));
    const bash = blocks.filter((b) => b.tag === 'bash');
    expect(bash.length).toBeGreaterThan(0);
    blocks.forEach((block, i) => {
      if (block.tag !== 'bash') return;
      const next = blocks[i + 1];
      expect(next?.tag, `README.md:${String(block.line)} is a bash block with no PowerShell block after it`).toBe('powershell');
      const prose = (next?.before ?? []).filter((line) => line.trim() !== '');
      expect(prose.length, `README.md:${String(block.line)}: its PowerShell variant is not directly after it`).toBeLessThanOrEqual(1);
    });
  });

  test('a block that runs in either shell uses nothing only one of them reads', async () => {
    // What made the bash-only blocks fail in PowerShell (#133): a home directory written as ~, a line continued with a
    // backslash, export, and a variable read as $NAME.
    const bashOnly = [/(^|\s)~\//u, /\\$/u, /^\s*export\s/u, /\$[A-Z_]+\b/u, /\$env:/u, /`$/u];
    for (const block of fencedBlocks(await readFile(join(ROOT, 'README.md'), 'utf8')).filter((b) => b.tag === 'sh')) {
      for (const line of block.lines) {
        for (const pattern of bashOnly) expect(pattern.test(line), `README.md:${String(block.line)}: '${line}' is not the same in both shells`).toBe(false);
      }
    }
  });

  test('a PowerShell block uses nothing PowerShell does not read', async () => {
    const notPowerShell = [/(^|\s)~\//u, /\\$/u, /^\s*export\s/u];
    for (const block of fencedBlocks(await readFile(join(ROOT, 'README.md'), 'utf8')).filter((b) => b.tag === 'powershell')) {
      for (const line of block.lines) {
        for (const pattern of notPowerShell) expect(pattern.test(line), `README.md:${String(block.line)}: '${line}' does not run in PowerShell`).toBe(false);
      }
    }
  });

  test('the table of tiers names the model each driver resolves the tier to', async () => {
    const readme = await readFile(join(ROOT, 'README.md'), 'utf8');
    const rows = readme.split(/\r?\n/u).filter((line) => line.startsWith('| `')).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
    const provider = new StubSandboxProvider();
    const claude = new ClaudeCodeDriver({ provider });
    const codex = new CodexDriver({ provider });
    for (const tier of MODEL_TIERS) {
      const row = rows.find((cells) => cells[0] === `\`${tier}\``);
      expect(row, `README.md has no row for the tier ${tier}`).toBeDefined();
      expect(row?.slice(1), `README.md's row for ${tier}`).toEqual([`\`${claude.resolveModel(tier).model}\``, `\`${codex.resolveModel(tier).model}\``]);
    }
  });
});
