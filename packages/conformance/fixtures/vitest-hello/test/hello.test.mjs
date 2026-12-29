import { expect, test } from 'vitest';
import { greet } from '../hello.mjs';

test('greets by name', () => {
  expect(greet('ada')).toBe('hello ada');
});
