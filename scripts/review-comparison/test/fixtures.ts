import { composePayload, sha256 } from '../../review-runner/payload.ts';
import type { ReviewsDir } from '../population.ts';

export const CODEX_MODEL = 'gpt-test-a';
export const GEMINI_MODEL = 'gemini-test-b';

export function nonceFor(pair: string): string {
  return sha256(pair).slice(0, 32);
}

export function bundleText(pair: string): string {
  return [`BASE: reviewed/X`, `HEAD: ${sha256(`head ${pair}`).slice(0, 8)}`, '===== a.ts =====', 'export const a = 1;', '', `=== BUNDLE END === ${nonceFor(pair)}`, ''].join('\n');
}

export const PROMPT = 'Review the bundle.\n';

export const TRIAGE = ['# Triage', '', '| Finding | Restated | Raised by | Verdict | Outcome |', '|---|---|---|---|---|', '| codex-1 | x | codex | holds | fixed |', ''].join('\n');

export interface PairOptions {
  readonly codexModel?: string;
  readonly geminiModel?: string;
  readonly codexOutcome?: string;
  readonly omit?: ReadonlyArray<'codex' | 'gemini' | 'triage' | 'bundle'>;
  readonly triage?: string;
  readonly recordedHash?: string;
}

/** The files of one reviewed pair, as `docs/reviews/` holds them. */
export function pairFiles(pair: string, options: PairOptions = {}): Record<string, string> {
  const bundleFile = `${pair}-review-bundle.txt`;
  const bundle = bundleText(pair);
  const payloadHash = options.recordedHash ?? sha256(composePayload(PROMPT, bundleFile, bundle, nonceFor(pair)));
  const manifest = (model: string, outcome: string): string => JSON.stringify({ outcome, modelReported: model, payloadSha256: payloadHash });
  const files: Record<string, string> = { [`${pair}-review-prompt.txt`]: PROMPT };
  const omit = options.omit ?? [];
  if (!omit.includes('bundle')) files[bundleFile] = bundle;
  if (!omit.includes('codex')) files[`${pair}-review-codex.run.json`] = manifest(options.codexModel ?? CODEX_MODEL, options.codexOutcome ?? 'counted');
  if (!omit.includes('gemini')) files[`${pair}-review-gemini.run.json`] = manifest(options.geminiModel ?? GEMINI_MODEL, 'counted');
  if (!omit.includes('triage')) files[`${pair}-triage.md`] = options.triage ?? TRIAGE;
  return files;
}

export function memoryDir(files: Readonly<Record<string, string>>): ReviewsDir {
  return {
    list: () => Object.keys(files),
    read: (name) => files[name] ?? null,
  };
}

export function methodMarkdown(overrides: Readonly<Record<string, unknown>> = {}): string {
  const block = {
    seed: 'test-seed',
    models: { codex: CODEX_MODEL, gemini: GEMINI_MODEL },
    sampleSize: 3,
    reviewer: { vendor: 'anthropic', model: 'claude-test-c' },
    authors: { R1: 'claude-test-a', R2: 'claude-test-a', R3: 'claude-test-a', R4: 'claude-test-a', R5: 'claude-test-a' },
    runsPerBundle: 3,
    requestBound: 12,
    resamples: 200,
    ...overrides,
  };
  return ['# Method', '', 'Prose.', '', '```json', JSON.stringify(block, null, 2), '```', ''].join('\n');
}
