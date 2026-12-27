/**
 * A unit's registry entries, in a file of its own (R121): what the gather
 * refuses, that every file under `src/registry/units/` is gathered, and that
 * each invariant asserts its share of them.
 */
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { external } from '../../src/kit/assert.js';
import { INVARIANT_IDS, type AssertionId } from '../../src/kit/types.js';
import { gatherUnitEntries } from '../../src/kit/units.js';
import { REGISTRY } from '../../src/registry/index.js';
import { UNIT_ENTRIES } from '../../src/registry/units.js';

const HERE = dirname(fileURLToPath(import.meta.url));

const entry = (id: AssertionId) =>
  external({ id, title: id, level: 'runtime', package: '@olympus-ai/conformance', file: 'test/x.test.ts' });

describe('a unit file under src/registry/units/', () => {
  test('its entries are gathered under the invariant each names, in file-name order', () => {
    const gathered = gatherUnitEntries({
      './units/R9.ts': { ENTRIES: { I5: [entry('I5.nine')] } },
      './units/R10.ts': { ENTRIES: { I5: [entry('I5.ten')], I1: [entry('I1.ten')] } },
    });
    expect(gathered.I5.map((a) => a.id)).toEqual(['I5.ten', 'I5.nine']);
    expect(gathered.I1.map((a) => a.id)).toEqual(['I1.ten']);
    expect(gathered.I2).toEqual([]);
  });

  test('a file that is not what the gather expects is refused, never skipped', () => {
    const refused = (modules: Record<string, unknown>): string => {
      try {
        gatherUnitEntries(modules);
      } catch (error) {
        return (error as Error).message;
      }
      throw new Error('gathered');
    };
    expect(refused({ './units/helpers.ts': { ENTRIES: { I5: [entry('I5.x')] } } })).toContain('a file here is named for the unit that adds it');
    expect(refused({ './units/R9.ts': { ENTRIES: { I5: [entry('I5.x')] }, OTHER: 1 } })).toContain('exports ENTRIES, OTHER');
    expect(refused({ './units/R9.ts': { R9_I5: [entry('I5.x')] } })).toContain('exports R9_I5');
    expect(refused({ './units/R9.ts': { ENTRIES: { I11: [entry('I5.x')] } } })).toContain('names I11, which is not an invariant');
    expect(refused({ './units/R9.ts': { ENTRIES: { I5: [] } } })).toContain('ENTRIES.I5 is not a list of one or more assertions');
    expect(refused({ './units/R9.ts': { ENTRIES: {} } })).toContain('ENTRIES names no invariant');
    expect(refused({ './units/R9.ts': { ENTRIES: { I5: [{ id: 'I5.x' }] } } })).toContain('holds something that is not an assertion');
    expect(refused({ './units/R9.ts': { ENTRIES: { I5: [entry('I3.x')] } } })).toContain('I3.x is listed under I5');
  });

  test('every file in the directory is gathered, so the glob and the directory cannot drift apart', () => {
    const files = readdirSync(join(HERE, '..', '..', 'src', 'registry', 'units')).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    const globbed = Object.keys(import.meta.glob('../../src/registry/units/*.ts', { eager: true })).map((path) => path.split('/').pop());
    expect(globbed.sort()).toEqual(files.sort());
  });

  test('each invariant asserts every entry gathered for it', () => {
    for (const id of INVARIANT_IDS) {
      const ids = new Set(REGISTRY.invariants[id].assertions.map((a) => a.id));
      for (const gathered of UNIT_ENTRIES[id]) expect(ids.has(gathered.id), `${gathered.id} under ${id}`).toBe(true);
    }
    expect(UNIT_ENTRIES.I5.map((a) => a.id)).toContain('I5.nightly-audit-after-an-error-asks-only-its-expected-requests');
  });
});
