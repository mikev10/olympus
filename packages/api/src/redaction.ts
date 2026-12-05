/**
 * What the line's records may hold of a path (R41, A-R41-01). A file's name
 * is the agent's to choose, and every record that names a changed path would
 * carry a credential used as one into the Vault. So the Vault a line writes
 * through replaces each secret a name scan found, in every string of every
 * record written after it, with the fingerprint a finding carries in its
 * place (D-R17-08).
 *
 * It is done at the write, once, and not field by field: a list of the
 * fields that name a path is only as complete as its author's reading. The
 * values are held in memory for the drive and are never stored.
 */
import type { ScannedSecret } from '@olympus-ai/adapters';
import type { Vault } from '@olympus-ai/vault';

/**
 * A stored hash is never rewritten: a ref whose hash changed names no record.
 * A hash is known by the field that holds it, never by its shape: a file can
 * be named with 64 hex characters, and a credential can be 64 hex characters
 * (R41 review: codex-2, gemini-1). Every field the contracts name for a
 * digest is `hash` or ends in `sha256`.
 */
const DIGEST = /^[0-9a-f]{64}$/;
const DIGEST_FIELD = /^hash$|sha256$/i;

/** The records an iteration writes that can name a path. Each takes its record first. */
const REDACTED_WRITES: ReadonlySet<string> = new Set(['writeEvidence', 'recordViolation', 'recordDecision', 'recordUsage', 'commitRunState']);

const SECRETS = new WeakMap<Vault, ScannedSecret[]>();

/** `text` with each secret replaced by `[redacted:<fingerprint>]`, longest first so one secret inside another leaves no remainder. */
function redactText(text: string, secrets: readonly ScannedSecret[]): string {
  let out = text;
  for (const s of [...secrets].sort((a, b) => b.secret.length - a.secret.length)) {
    if (s.secret !== '') out = out.split(s.secret).join(`[redacted:${s.fingerprint}]`);
  }
  return out;
}

/** `value` with every string in it, key or value at any depth, redacted. Anything that is not plain data is returned as it is. */
export function redact<T>(value: T, secrets: readonly ScannedSecret[]): T {
  if (secrets.length === 0) return value;
  const visit = (v: unknown): unknown => {
    if (typeof v === 'string') return redactText(v, secrets);
    if (Array.isArray(v)) return v.map(visit);
    if (v !== null && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)) {
      return Object.fromEntries(Object.entries(v).map(([key, inner]) => [
        redactText(key, secrets),
        typeof inner === 'string' && DIGEST_FIELD.test(key) && DIGEST.test(inner) ? inner : visit(inner),
      ]));
    }
    return v;
  };
  return visit(value) as T;
}

/**
 * `inner`, writing every bundle, violation, decision, usage record, and run
 * state with the secrets named so far redacted. Every other operation, and
 * every read, reaches `inner` as itself. I1 is untouched: this is the
 * runtime's own handle on the Vault, and no agent holds it.
 */
export function redactingVault(inner: Vault): Vault {
  const secrets: ScannedSecret[] = [];
  const vault = new Proxy(inner, {
    get(target, key) {
      const value = Reflect.get(target, key, target) as unknown;
      if (typeof value !== 'function') return value;
      const call = value as (...args: unknown[]) => unknown;
      if (typeof key !== 'string' || !REDACTED_WRITES.has(key)) return call.bind(target);
      return (record: unknown, ...rest: unknown[]) => call.call(target, redact(record, secrets), ...rest);
    },
  });
  SECRETS.set(vault, secrets);
  return vault;
}

/**
 * Names secrets to a line's Vault, so nothing it writes from here on holds
 * one. Refused on a Vault that redacts nothing: a path that names a secret
 * would be recorded as it is (I5).
 */
export function nameSecrets(vault: Vault, found: readonly ScannedSecret[]): void {
  if (found.length === 0) return;
  const secrets = SECRETS.get(vault);
  if (secrets === undefined) throw new Error('line: a changed path names a secret, and the Vault this line writes through redacts nothing; nothing naming the path is recorded');
  for (const s of found) if (!secrets.some((known) => known.secret === s.secret)) secrets.push(s);
}

/** The secrets named to a line's Vault so far; none for a Vault that redacts nothing. */
export function namedSecrets(vault: Vault): readonly ScannedSecret[] {
  return SECRETS.get(vault) ?? [];
}
