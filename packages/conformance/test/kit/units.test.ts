/**
 * A unit's registry entries, in a file of its own (R121): what the gather
 * refuses, that every file under `src/registry/units/` is gathered, and that
 * each invariant asserts its share of them.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { external } from '../../src/kit/assert.js';
import { INVARIANT_IDS, type AssertionId } from '../../src/kit/types.js';
import { gatherUnitEntries } from '../../src/kit/units.js';
import { REGISTRY } from '../../src/registry/index.js';
import { UNIT_ENTRIES, UNIT_FILES } from '../../src/registry/units.js';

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
    // An entry the gate would only refuse later, when it runs or reconciles it, is refused here by name (codex-3, gemini-6).
    expect(refused({ './units/R9.ts': { ENTRIES: { I5: [{ id: 'I5.x', kind: 'local' }] } } })).toContain('holds something that is not an assertion');
    expect(refused({ './units/R9.ts': { ENTRIES: { I5: [{ id: 'I5.x', kind: 'local', title: 't', level: 'runtime' }] } } })).toContain('holds something that is not an assertion');
    expect(refused({ './units/R9.ts': { ENTRIES: { I5: [{ id: 'I5.x', kind: 'external', title: 't', level: 'runtime', package: '@olympus-ai/x' }] } } })).toContain('holds something that is not an assertion');
    expect(refused({ './units/R9.ts': { ENTRIES: { I5: [entry('I3.x')] } } })).toContain('I3.x is listed under I5');
  });

  test('everything in the directory is a unit file the registry gathered, so nothing there goes unloaded (codex-1, gemini-2)', () => {
    const listed = readdirSync(join(HERE, '..', '..', 'src', 'registry', 'units'), { withFileTypes: true });
    expect(listed.filter((entry) => !(entry.isFile() && /^[A-Z]\d+[ab]?\.ts$/u.test(entry.name))).map((entry) => entry.name)).toEqual([]);
    expect([...UNIT_FILES]).toEqual(listed.map((entry) => entry.name).sort());
    expect(UNIT_FILES.length).toBeGreaterThan(0);
  });

  test('each invariant\'s file spreads its gathered entries in a line of code, not a comment (codex-5, gemini-3)', () => {
    for (const id of INVARIANT_IDS) {
      const source = readFileSync(join(HERE, '..', '..', 'src', 'registry', `${id.toLowerCase()}.ts`), 'utf8');
      expect(new RegExp(`^[ \\t]*\\.\\.\\.UNIT_ENTRIES\\.${id}[ \\t]*,?[ \\t]*\\r?$`, 'mu').test(source), id).toBe(true);
    }
  });

  test('each invariant asserts every entry gathered for it', () => {
    for (const id of INVARIANT_IDS) {
      const ids = new Set(REGISTRY.invariants[id].assertions.map((a) => a.id));
      for (const gathered of UNIT_ENTRIES[id]) expect(ids.has(gathered.id), `${gathered.id} under ${id}`).toBe(true);
    }
    expect(UNIT_ENTRIES.I5.map((a) => a.id)).toContain('I5.nightly-audit-after-an-error-asks-only-its-expected-requests');
  });
});
