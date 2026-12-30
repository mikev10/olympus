import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sha256 } from '../../review-runner/payload.ts';
import { methodSha256, parseMethod } from '../method.ts';
import { buildSample, listPopulation, sampleJson } from '../population.ts';
import { check, main, RUNS_DIR, TRIAGE_DIR } from '../records.ts';
import { CODEX_MODEL, GEMINI_MODEL, memoryDir, methodMarkdown, pairFiles } from './fixtures.ts';

let root: string;
let pair: string;
const method = methodMarkdown();
const okGit = (args: readonly string[]): string => (args[0] !== 'log' ? '' : args.includes('--diff-filter=A') ? 'b\n' : 'a\n');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'r99-records-'));
  const files: Record<string, string> = {};
  for (const unit of ['R1', 'R2', 'R3', 'R4', 'R5']) Object.assign(files, pairFiles(`2026-12-01-${unit}-x`));
  mkdirSync(join(root, 'docs/reviews'), { recursive: true });
  mkdirSync(join(root, RUNS_DIR), { recursive: true });
  mkdirSync(join(root, TRIAGE_DIR), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'docs/reviews', name), text);
  writeFileSync(join(root, 'docs/proof/r99/method.md'), method);
  const sample = buildSample(listPopulation(memoryDir(files), { codex: CODEX_MODEL, gemini: GEMINI_MODEL }), parseMethod(method), methodSha256(method));
  writeFileSync(join(root, 'docs/proof/r99/sample.json'), sampleJson(sample));
  pair = sample.pairs[0]?.pair ?? '';
  const reply = 'reply';
  writeFileSync(join(root, RUNS_DIR, `${pair}-run1.md`), reply);
  writeFileSync(join(root, RUNS_DIR, `${pair}-run1.run.json`), JSON.stringify({
    pair, outcome: 'counted', methodSha256: methodSha256(method), payloadSha256: sample.pairs[0]?.payloadSha256, replySha256: sha256(reply),
    invocation: { kind: 'agent', toolSteps: 0, streamFaults: [], modelRequested: 'm' }, modelReported: 'm', exitCode: 0, timedOut: false,
    recordedApprovalPolicy: null, ingestion: { kind: 'complete', inputTokens: 9, floor: 1 }, integrity: { kind: 'verified' },
  }));
  writeFileSync(join(root, TRIAGE_DIR, `${pair}-run1.md`), '| Finding | Restatement | One with | Verdict | Still on v2 |\n|---|---|---|---|---|\n| f1 | x | codex-1 | holds | no |\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function edit(name: string, change: (manifest: Record<string, unknown>) => void): void {
  const path = join(root, RUNS_DIR, name);
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  change(manifest);
  writeFileSync(path, JSON.stringify(manifest));
}

describe('the check of the committed records', () => {
  it('passes on records the scripts made', () => {
    expect(check(root, okGit)).toEqual([]);
  });

  it.each([
    ['an outcome that is not what outcomeOf gives', (m: Record<string, unknown>) => { m.outcome = 'FAILED'; }, /outcome is not what outcomeOf gives/],
    ['a method hash that is not the method\'s', (m: Record<string, unknown>) => { m.methodSha256 = 'x'; }, /method hash/],
    ['a payload hash that is not the sample\'s', (m: Record<string, unknown>) => { m.payloadSha256 = 'x'; }, /payload hash/],
    ['a reply hash that is not the reply\'s', (m: Record<string, unknown>) => { m.replySha256 = 'x'; }, /reply's SHA-256/],
  ])('fails on %s', (_why, change, message) => {
    edit(`${pair}-run1.run.json`, change);
    expect(check(root, okGit).join('\n')).toMatch(message);
  });

  it('fails on a counted run with no triage file', () => {
    rmSync(join(root, TRIAGE_DIR, `${pair}-run1.md`));
    expect(check(root, okGit).join('\n')).toMatch(/has no triage file/);
  });

  it('fails on more manifests than the bound', () => {
    for (let i = 0; i < 12; i += 1) writeFileSync(join(root, RUNS_DIR, `z-${String(i)}.run.json`), JSON.stringify({ outcome: 'FAILED', invocation: { kind: 'agent' }, exitCode: 1, timedOut: false }));
    expect(check(root, okGit).join('\n')).toMatch(/over the bound of 12/);
  });

  it('fails on a sample that is not what the method gives', () => {
    writeFileSync(join(root, 'docs/proof/r99/sample.json'), '{}\n');
    expect(check(root, okGit).join('\n')).toMatch(/sample\.json is not what the method gives/);
  });

  it('fails where the method changed after the first manifest, or came with it', () => {
    expect(check(root, (args) => { if (args[0] === 'merge-base') throw new Error('no'); return 'a\n'; }).join('\n')).toMatch(/changed after the first manifest/);
    expect(check(root, (args) => (args[0] === 'log' ? 'same\n' : '')).join('\n')).toMatch(/committed with the first manifest/);
  });
});

describe('the findings and figures scripts', () => {
  it('write the same files when run again', () => {
    expect(main(['findings'], root)).toBe(0);
    expect(main(['figures'], root)).toBe(0);
    const first = ['findings.json', 'figures.json'].map((name) => readFileSync(join(root, 'docs/proof/r99', name), 'utf8'));
    main(['findings'], root);
    main(['figures'], root);
    expect(['findings.json', 'figures.json'].map((name) => readFileSync(join(root, 'docs/proof/r99', name), 'utf8'))).toEqual(first);
    expect(readdirSync(join(root, 'docs/proof/r99')).sort()).toEqual(['figures.json', 'findings.json', 'method.md', 'runs', 'sample.json', 'triage']);
  });
});
