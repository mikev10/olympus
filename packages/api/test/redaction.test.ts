/**
 * R41: what the line's Vault redacts. The registry's
 * `I5.credential-in-a-file-name-reaches-no-record` runs it through a line;
 * these hold the cases a line cannot easily reach, among them the one both
 * external reviewers of R41 raised: a credential that looks like a digest.
 */
import { describe, expect, test } from 'vitest';
import { redact } from '../src/redaction.js';

const HEX = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const OTHER = 'f'.repeat(64);
const FINGERPRINT = '0'.repeat(64);
const secrets = [{ rule: 'hex-token', secret: HEX, fingerprint: FINGERPRINT }];
const REDACTED = `[redacted:${FINGERPRINT}]`;

describe('redact', () => {
  test('a path that is exactly 64 hex characters is redacted, wherever a record names it (codex-2, gemini-1)', () => {
    const record = {
      diff: [{ path: HEX, change: 'added', sha256: OTHER }],
      detail: { outsideGrant: [HEX, `dir/${HEX}`], tampered: [{ path: HEX, expected: OTHER, actual: 'missing' }] },
      message: `task changed ${HEX}`,
      [HEX]: 'a key',
    };
    const out = redact(record, secrets);
    expect(JSON.stringify(out)).not.toContain(HEX);
    expect(out.diff[0]?.path).toBe(REDACTED);
    expect(out.detail.outsideGrant).toEqual([REDACTED, `dir/${REDACTED}`]);
    expect(Object.keys(out)).toContain(REDACTED);
  });

  test('a bare string is redacted even when it is shaped like a digest', () => {
    expect(redact(HEX, secrets)).toBe(REDACTED);
  });

  test('a stored hash is never rewritten: a ref hash and a sha256 field keep their value, even one equal to a secret', () => {
    const record = { ref: { runId: 'r', kind: 'evidence', hash: HEX }, diffSha256: HEX, baseTreeSha256: HEX, entry: { path: 'a.txt', sha256: HEX } };
    expect(redact(record, secrets)).toEqual(record);
  });

  test('a digest-shaped value under any other key is not exempt', () => {
    expect(redact({ expected: HEX, fingerprint: HEX, hash: 'not-a-digest', sha256: `x${HEX}` }, secrets)).toEqual({ expected: REDACTED, fingerprint: REDACTED, hash: 'not-a-digest', sha256: `x${REDACTED}` });
  });

  test('with no secret named, the value is returned as it is', () => {
    const record = { path: HEX };
    expect(redact(record, [])).toBe(record);
  });
});
