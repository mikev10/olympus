import { bundleMarkers } from '../review-runner/integrity.ts';
import { composePayload, sha256 } from '../review-runner/payload.ts';
import type { Method } from './method.ts';
import { parseTriageTable } from './triage-table.ts';

/** What the population is read from: `docs/reviews/`, or a fixture of it. */
export interface ReviewsDir {
  readonly list: () => readonly string[];
  /** The file's text, or null where it does not exist. */
  readonly read: (name: string) => string | null;
}

export interface PopulationEntry {
  /** The pair's stem: `<date>-<unit>-<slug>`. */
  readonly pair: string;
  readonly unit: string;
  readonly payloadSha256: string;
  readonly payloadBytes: number;
  /** The bundle's `HEAD:`, the commit the code was cut from. */
  readonly head: string;
}

export interface Excluded {
  readonly pair: string;
  readonly reason: string;
}

export interface Population {
  readonly included: readonly PopulationEntry[];
  readonly excluded: readonly Excluded[];
}

const PROMPT_SUFFIX = '-review-prompt.txt';

/** A unit's id at the head of a pair's slug. A small fix (`issue-385`) or an amendment (`A-R40-02`) has none. */
const UNIT_STEM = /^\d{4}-\d{2}-\d{2}-((?:F|S|P|R|I)\d+[a-z]?)-.+$/;

interface ManifestFacts {
  readonly outcome: unknown;
  readonly modelReported: unknown;
  readonly payloadSha256: unknown;
}

function readManifest(dir: ReviewsDir, name: string): ManifestFacts | null | 'unreadable' {
  const text = dir.read(name);
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'unreadable';
    // JSON boundary: narrowed to a non-null, non-array object above.
    return parsed as ManifestFacts;
  } catch {
    return 'unreadable';
  }
}

/** The payload the runner sent for a pair, rebuilt by its own function from the two committed files. */
export function rebuildPayload(promptText: string, bundleFile: string, bundleText: string): string | null {
  let markers: ReturnType<typeof bundleMarkers>;
  try {
    markers = bundleMarkers(bundleText);
  } catch {
    return null;
  }
  if (markers.endNonce === null) return null;
  return composePayload(promptText, bundleFile, bundleText, markers.endNonce);
}

/**
 * Every pair with a counted review from both families by the method's pair of
 * models, a triage whose table the parser reads, a payload rebuilt to the
 * hash both manifests record, and a unit's id. Each pair left out is listed
 * with the first rule it failed.
 */
export function listPopulation(dir: ReviewsDir, models: Method['models']): Population {
  const included: PopulationEntry[] = [];
  const excluded: Excluded[] = [];
  const stems = dir
    .list()
    .filter((name) => name.endsWith(PROMPT_SUFFIX))
    .map((name) => name.slice(0, -PROMPT_SUFFIX.length))
    .sort();

  for (const pair of stems) {
    const out = (reason: string): void => {
      excluded.push({ pair, reason });
    };
    const unit = UNIT_STEM.exec(pair)?.[1];
    if (unit === undefined) {
      out('its name carries no unit id');
      continue;
    }
    const manifests = { codex: readManifest(dir, `${pair}-review-codex.run.json`), gemini: readManifest(dir, `${pair}-review-gemini.run.json`) };
    let refused: string | null = null;
    for (const family of ['codex', 'gemini'] as const) {
      const manifest = manifests[family];
      if (refused !== null) break;
      if (manifest === null) refused = `no ${family} manifest`;
      else if (manifest === 'unreadable') refused = `the ${family} manifest is not a JSON object`;
      else if (manifest.outcome !== 'counted') refused = `the ${family} review did not count`;
      else if (manifest.modelReported !== models[family]) refused = `the ${family} review reports another model (${String(manifest.modelReported)})`;
    }
    if (refused !== null) {
      out(refused);
      continue;
    }
    const triage = dir.read(`${pair}-triage.md`);
    if (triage === null) {
      out('no triage');
      continue;
    }
    if (parseTriageTable(triage) === null) {
      out('its triage has no table with a "Raised by" and a "Verdict" column');
      continue;
    }
    const bundleFile = `${pair}-review-bundle.txt`;
    const promptText = dir.read(`${pair}${PROMPT_SUFFIX}`);
    const bundleText = dir.read(bundleFile);
    if (promptText === null || bundleText === null) {
      out('no bundle');
      continue;
    }
    const payload = rebuildPayload(promptText, bundleFile, bundleText);
    const recorded = [manifests.codex, manifests.gemini].map((manifest) =>
      manifest !== null && manifest !== 'unreadable' ? manifest.payloadSha256 : null,
    );
    if (payload === null) {
      out("its bundle's markers cannot be read, so its payload cannot be rebuilt");
      continue;
    }
    const payloadSha256 = sha256(payload);
    if (recorded.some((hash) => hash !== payloadSha256)) {
      out('the rebuilt payload is not the one both manifests record');
      continue;
    }
    included.push({
      pair,
      unit,
      payloadSha256,
      payloadBytes: Buffer.byteLength(payload, 'utf8'),
      head: bundleMarkers(bundleText).head,
    });
  }

  const units = new Set<string>();
  for (const entry of included) {
    if (units.has(entry.unit)) throw new Error(`unit ${entry.unit} has two pairs in the population, and choosing between them is not this script's to do`);
    units.add(entry.unit);
  }
  return { included, excluded };
}

/**
 * A generator of numbers in [0, 1) from a seed: SHA-256 of the seed and a
 * counter, its first six bytes. The same on every platform and Node version.
 */
export function seededRandom(seed: string): () => number {
  let counter = 0;
  return () => {
    const digest = sha256(`${seed}:${String(counter)}`);
    counter += 1;
    return parseInt(digest.slice(0, 12), 16) / 2 ** 48;
  };
}

/** The population sorted by pair, shuffled by the seed, the first `size` taken, sorted by pair again. */
export function drawSample<T extends { readonly pair: string }>(population: readonly T[], seed: string, size: number): readonly T[] {
  if (population.length < size) {
    throw new Error(`the population holds ${String(population.length)} pairs, fewer than the ${String(size)} the method draws`);
  }
  const pool = [...population].sort((a, b) => a.pair.localeCompare(b.pair));
  const random = seededRandom(seed);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const held = pool[i];
    const other = pool[j];
    if (held === undefined || other === undefined) throw new Error('unreachable: both indices are inside the pool');
    pool[i] = other;
    pool[j] = held;
  }
  return pool.slice(0, size).sort((a, b) => a.pair.localeCompare(b.pair));
}

export interface Sample {
  readonly methodSha256: string;
  readonly seed: string;
  readonly models: Method['models'];
  readonly reviewerModel: string;
  readonly population: number;
  readonly pairs: readonly PopulationEntry[];
}

/**
 * The sample the method gives. Refused where the maintainer's statement of
 * authors leaves a unit of the population out, or where the reviewer's model
 * wrote a sampled unit: the reviewer must be a different model from the author.
 */
export function buildSample(population: Population, method: Method, methodHash: string): Sample {
  const unstated = population.included.filter((entry) => method.authors[entry.unit] === undefined).map((entry) => entry.unit);
  if (unstated.length > 0) throw new Error(`the method states no author model for ${unstated.join(', ')}`);
  const pairs = drawSample(population.included, method.seed, method.sampleSize);
  const same = pairs.filter((entry) => method.authors[entry.unit] === method.reviewer.model).map((entry) => entry.unit);
  if (same.length > 0) throw new Error(`the reviewer's model, ${method.reviewer.model}, wrote ${same.join(', ')}`);
  return {
    methodSha256: methodHash,
    seed: method.seed,
    models: method.models,
    reviewerModel: method.reviewer.model,
    population: population.included.length,
    pairs,
  };
}

export function sampleJson(sample: Sample): string {
  return `${JSON.stringify(sample, null, 2)}\n`;
}
