/**
 * R55 (#176): the start-up key check against the real provider.
 *
 * **This file needs `ANTHROPIC_API_KEY` and is never skipped.** It spends
 * nothing: the check is one `GET` of the model list. It is in the paid suite
 * because that suite is the only place a real key exists, so this is where
 * "the provider accepts a valid key at this route" is run rather than read
 * from the provider's documentation (D-R55-04, C8).
 */
import { expect, test } from 'vitest';
import { probeCodexKey, probeModelKey } from '../../src/host/key-probe.js';

test('the real provider accepts the real key at the start-up check, and rejects a made-up one', async () => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (key === undefined || key === '') throw new Error('the key check needs ANTHROPIC_API_KEY; it is never skipped');
  expect(await probeModelKey(key)).toBeNull();
  // The key the refusal must not print is the one the check was given (review: gemini-5).
  const madeUp = `${key.slice(0, 8)}-made-up-for-the-key-check`;
  const refused = await probeModelKey(madeUp);
  expect(refused).toMatch(/^ANTHROPIC_API_KEY was rejected by api\.anthropic\.com \(401\)/u);
  expect(refused).not.toContain(madeUp);
  expect(refused).not.toContain(key.slice(0, 8));
});

/**
 * R65 (#239): the Codex key's check against the real provider. **Needs
 * `OPENAI_API_KEY`, the key CI holds for the Codex driver, and is never
 * skipped.** It spends nothing: the request names no model, and the provider
 * refuses it after accepting the key (D-R65-05).
 */
test('the real provider accepts the real Codex key at the start-up check, and rejects a made-up one', async () => {
  const key = process.env.OPENAI_API_KEY;
  if (key === undefined || key === '') throw new Error('the Codex key check needs OPENAI_API_KEY; it is never skipped');
  expect(await probeCodexKey(key)).toBeNull();
  const madeUp = `${key.slice(0, 8)}-made-up-for-the-key-check`;
  const refused = await probeCodexKey(madeUp);
  expect(refused).toMatch(/^FACTORY_CODEX_KEY was rejected by api\.openai\.com \(401\)/u);
  expect(refused).not.toContain(madeUp);
  expect(refused).not.toContain(key.slice(0, 8));
});
