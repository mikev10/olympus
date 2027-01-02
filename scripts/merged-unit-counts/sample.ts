/**
 * A pick that never moves: a record is in the sample when the first 32 bits
 * of `sha256(salt:key)` fall under `rate`. A record added later is drawn on
 * its own key, so it never changes whether an earlier one was picked, and a
 * rerun on a later `v2` adds picks at the same rate (D-R124-01, choice 3).
 */
import { createHash } from 'node:crypto';

/** Fixed, so a rerun draws the same picks. Changing it redraws every sample. */
export const SALT = 'merged-unit-counts/1';

export const RATES = {
  /** Escape attributions a person checks. */
  escapes: 1 / 4,
  /** Rejected findings read again. */
  rejected: 1 / 8,
} as const;

export function picked(salt: string, key: string, rate: number): boolean {
  const word = createHash('sha256').update(`${salt}:${key}`).digest().readUInt32BE(0);
  return word < rate * 2 ** 32;
}
