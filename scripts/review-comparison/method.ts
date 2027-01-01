import { sha256 } from '../review-runner/payload.ts';

/**
 * The values every script of this comparison obeys, read from the one fenced
 * `json` block in `docs/proof/r99/method.md`. They sit in the file the method's
 * hash covers, so the prose and the numbers cannot drift apart unseen.
 *
 * Every field is checked here and a method that fails any check is refused
 * whole: a script never runs on a default it filled in (I5).
 */
export interface Method {
  /** The seed of the draw and of the resampling. */
  readonly seed: string;
  /** The pair of models whose reviews the sample is drawn from. */
  readonly models: { readonly codex: string; readonly gemini: string };
  readonly sampleSize: number;
  /** The new reviewer: of the author's family, on a model that wrote none of the sampled units. */
  readonly reviewer: { readonly vendor: string; readonly model: string };
  /** The maintainer's statement of which model wrote each unit of the population. */
  readonly authors: Readonly<Record<string, string>>;
  readonly runsPerBundle: number;
  /** The most requests that may be sent, reruns included. */
  readonly requestBound: number;
  /** Resamples for each interval. */
  readonly resamples: number;
}

export const METHOD_PATH = 'docs/proof/r99/method.md';

const BLOCK = /^```json\r?\n([\s\S]*?)\r?\n```/m;

function fail(why: string): never {
  throw new Error(`the method is refused: ${why}`);
}

function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(`${name} must be a non-empty string`);
  return value;
}

function count(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) fail(`${name} must be a whole number above 0`);
  return value;
}

function record(value: unknown, name: string): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${name} must be an object`);
  // JSON boundary: narrowed to a non-null, non-array object above.
  return value as Record<string, unknown>;
}

const FIELDS: readonly string[] = [
  'seed', 'models', 'sampleSize', 'reviewer', 'authors', 'runsPerBundle', 'requestBound', 'resamples',
];

export function parseMethod(markdown: string): Method {
  const match = BLOCK.exec(markdown);
  if (match === null) fail('it holds no fenced json block');
  if (BLOCK.exec(markdown.slice((match.index) + match[0].length)) !== null) fail('it holds more than one fenced json block');
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[1] ?? '');
  } catch {
    fail('its json block does not parse');
  }
  const raw = record(parsed, 'the block');
  const unknown = Object.keys(raw).filter((key) => !FIELDS.includes(key));
  if (unknown.length > 0) fail(`it names fields no script reads (${unknown.sort().join(', ')})`);

  const models = record(raw.models, 'models');
  const reviewer = record(raw.reviewer, 'reviewer');
  const authorsRaw = record(raw.authors, 'authors');
  const authors: Record<string, string> = {};
  for (const [unit, model] of Object.entries(authorsRaw)) authors[unit] = text(model, `authors.${unit}`);
  if (Object.keys(authors).length === 0) fail('authors names no unit');

  const method: Method = {
    seed: text(raw.seed, 'seed'),
    models: { codex: text(models.codex, 'models.codex'), gemini: text(models.gemini, 'models.gemini') },
    sampleSize: count(raw.sampleSize, 'sampleSize'),
    reviewer: { vendor: text(reviewer.vendor, 'reviewer.vendor'), model: text(reviewer.model, 'reviewer.model') },
    authors,
    runsPerBundle: count(raw.runsPerBundle, 'runsPerBundle'),
    requestBound: count(raw.requestBound, 'requestBound'),
    resamples: count(raw.resamples, 'resamples'),
  };
  if (method.runsPerBundle < 2) fail('runsPerBundle must be at least 2, or no run can be compared with another');
  if (method.requestBound < method.sampleSize * method.runsPerBundle) {
    fail('requestBound is below one request for each run of each sampled bundle');
  }
  return method;
}

/** The method's hash, as every manifest records it. */
export function methodSha256(markdown: string): string {
  return sha256(markdown);
}
