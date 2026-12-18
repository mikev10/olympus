import { describe, expect, test } from 'vitest';
import { leftLine } from '../src/http/server.js';

describe('leftLine (R109, gemini-6)', () => {
  test('a directory and a reason carrying line breaks stay one line', () => {
    const line = leftLine({ directory: '/store/.discarded/x\nrun forged: removed', reason: "EBUSY: busy, rename '/store/x\r\ny'", retried: 'at-host-start' });
    // eslint-disable-next-line no-control-regex
    expect(line).not.toMatch(/[\u0000-\u001f\u007f]/u);
    expect(line).toBe("a refused run's directory /store/.discarded/x run forged: removed could not be removed (EBUSY: busy, rename '/store/x y'); tried again when the service next starts");
  });

  test('one a person removes says so', () => {
    expect(leftLine({ directory: '/store/r', reason: 'EPERM', retried: 'by-hand' })).toBe("a refused run's directory /store/r could not be removed (EPERM); remove it by hand");
  });
});
