/**
 * The judgments a script cannot make, kept in `docs/counts/judgments.json`:
 * a rejected finding read again, an overnight comment classed, a reversal
 * candidate classed, and a person's check of an escape. Every value is one of
 * a fixed set, and a file that holds anything else is refused whole.
 */

export type Holds = 'holds' | 'holds-in-part' | 'does-not-hold';

export interface Reread {
  readonly holds: Holds;
  /** Who read it, e.g. "fresh Claude session, sonnet". */
  readonly reader: string;
  /** The commit it was read against. */
  readonly commit: string;
  readonly reason: string;
}

export interface CommentClass {
  /** `question`: the comment stops on a question with a recommendation; `status`: it asks nothing. */
  readonly kind: 'question' | 'status';
  /** For a question: what the record shows the maintainer chose. */
  readonly outcome?: 'as-recommended' | 'otherwise' | 'no-answer-recorded';
  /** Where the answer is, as `path:line`, a pull request or a comment. */
  readonly evidence: string;
}

export interface ReversalClass {
  readonly by: 'maintainer-at-gate' | 'maintainer-elsewhere' | 'session' | 'not-a-reversal';
  readonly evidence: string;
  /** The key of another paragraph that records the same reversal, so the two count once (gemini-10). */
  readonly sameAs?: string;
}

export interface EscapeCheck {
  readonly verdict: 'caused' | 'not-caused';
  readonly by: string;
  readonly note: string;
}

export interface Judgments {
  /** Keyed `<triage file>#<finding>`. */
  readonly rereads: Readonly<Record<string, Reread>>;
  /** Keyed by the comment's id. */
  readonly comments: Readonly<Record<string, CommentClass>>;
  /** Keyed by the candidate's key. */
  readonly reversals: Readonly<Record<string, ReversalClass>>;
  /** Keyed `<unit>#<issue>`. */
  readonly escapeChecks: Readonly<Record<string, EscapeCheck>>;
}

export function emptyJudgments(): Judgments {
  return { rereads: {}, comments: {}, reversals: {}, escapeChecks: {} };
}

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function section(root: Obj, name: string): Obj {
  const value = root[name];
  if (!isObj(value)) throw new Error(`judgments: ${name} is not an object`);
  return value;
}

function str(value: Obj, path: string, field: string): string {
  const v = value[field];
  if (typeof v !== 'string' || v === '') throw new Error(`judgments: ${path}.${field} is not a non-empty string`);
  return v;
}

function oneOf<T extends string>(value: Obj, path: string, field: string, allowed: readonly T[]): T {
  const v = value[field];
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    throw new Error(`judgments: ${path}.${field} is not one of ${allowed.join(', ')}`);
  }
  return v as T;
}

/** Refuses a field the entry's class does not have, so a misspelt field is never dropped silently. */
function only(value: Obj, path: string, allowed: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`judgments: ${path}.${key} is not a field of this entry`);
  }
}

function each<T>(root: Obj, name: string, fields: readonly string[], read: (value: Obj, path: string) => T): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(section(root, name))) {
    const path = `${name}.${key}`;
    if (!isObj(value)) throw new Error(`judgments: ${path} is not an object`);
    only(value, path, fields);
    out[key] = read(value, path);
  }
  return out;
}

const SECTIONS = ['rereads', 'comments', 'reversals', 'escapeChecks'] as const;

export function parseJudgments(text: string): Judgments {
  const root: unknown = JSON.parse(text);
  if (!isObj(root)) throw new Error('judgments: the file is not an object');
  for (const key of Object.keys(root)) {
    if (!(SECTIONS as readonly string[]).includes(key)) throw new Error(`judgments: ${key} is not a section of the file`);
  }
  return {
    rereads: each(root, 'rereads', ['holds', 'reader', 'commit', 'reason'], (v, p) => ({
      holds: oneOf(v, p, 'holds', ['holds', 'holds-in-part', 'does-not-hold'] as const),
      reader: str(v, p, 'reader'),
      commit: str(v, p, 'commit'),
      reason: str(v, p, 'reason'),
    })),
    comments: each(root, 'comments', ['kind', 'outcome', 'evidence'], (v, p) => {
      const kind = oneOf(v, p, 'kind', ['question', 'status'] as const);
      const evidence = str(v, p, 'evidence');
      if (kind === 'status') {
        only(v, p, ['kind', 'evidence']);
        return { kind, evidence };
      }
      return { kind, outcome: oneOf(v, p, 'outcome', ['as-recommended', 'otherwise', 'no-answer-recorded'] as const), evidence };
    }),
    reversals: each(root, 'reversals', ['by', 'evidence', 'sameAs'], (v, p) => {
      const by = oneOf(v, p, 'by', ['maintainer-at-gate', 'maintainer-elsewhere', 'session', 'not-a-reversal'] as const);
      const evidence = str(v, p, 'evidence');
      return v.sameAs === undefined ? { by, evidence } : { by, evidence, sameAs: str(v, p, 'sameAs') };
    }),
    escapeChecks: each(root, 'escapeChecks', ['verdict', 'by', 'note'], (v, p) => ({
      verdict: oneOf(v, p, 'verdict', ['caused', 'not-caused'] as const),
      by: str(v, p, 'by'),
      note: str(v, p, 'note'),
    })),
  };
}
