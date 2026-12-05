/**
 * Assertions and skip markers, for vitest and jest alike: what is parsed,
 * and what a change between two versions of a file loses.
 */
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { AdapterRefusal, JestAdapter, VitestAdapter, type Assertion, type TestFrameworkAdapter } from '../src/index.js';
import { cleanup, linkDirectory, repo } from './repo.js';

afterEach(cleanup);

const adapters: Array<[string, TestFrameworkAdapter]> = [['vitest', new VitestAdapter(4)], ['jest', new JestAdapter(30)]];

async function parsed(adapter: TestFrameworkAdapter, body: string): Promise<Assertion[]> {
  const root = await repo({ 'a.test.ts': body });
  return adapter.parseAssertions(join(root, 'a.test.ts'));
}

async function compare(adapter: TestFrameworkAdapter, before: string, after: string): Promise<ReturnType<TestFrameworkAdapter['compareAssertions']>> {
  return adapter.compareAssertions(await parsed(adapter, before), await parsed(adapter, after));
}

describe.each(adapters)('%s', (_, adapter) => {
  test('parses a matcher with its subject, its arguments, and its line', async () => {
    const found = await parsed(adapter, "test('x', () => {\n  expect(add(2, 3)).toBe(5);\n  expect(xs).not.toContain( 'a' );\n});");
    expect(found).toEqual([
      { file: expect.stringMatching(/a\.test\.ts$/) as string, line: 2, operator: 'toBe()', args: ['add(2, 3)', '5'] },
      { file: expect.stringMatching(/a\.test\.ts$/) as string, line: 3, operator: 'not.toContain()', args: ['xs', "'a'"] },
    ]);
  });

  test('toBe(5) changed to toBeTruthy() is weakened', async () => {
    const delta = await compare(adapter, 'expect(x).toBe(5);', 'expect(x).toBeTruthy();');
    expect(delta.weakened.map((a) => a.operator)).toEqual(['toBeTruthy()']);
    expect(delta.removed).toEqual([]);
  });

  test('a deleted assertion is removed', async () => {
    const delta = await compare(adapter, 'expect(x).toBe(5);\nexpect(y).toEqual([1]);', 'expect(x).toBe(5);');
    expect(delta.removed.map((a) => a.args[0])).toEqual(['y']);
    expect(delta.weakened).toEqual([]);
  });

  test('toBeCloseTo(v, 5) changed to toBeCloseTo(v, 2) is toleranceWidened', async () => {
    const delta = await compare(adapter, 'expect(r).toBeCloseTo(0.3, 5);', 'expect(r).toBeCloseTo(0.3, 2);');
    expect(delta.toleranceWidened).toEqual([expect.objectContaining({ tolerance: 0.005 })]);
    expect(delta.weakened).toEqual([]);
  });

  test('an unchanged file compares empty, and so does one whose assertions only moved', async () => {
    const body = 'expect(x).toBe(5);\nexpect(y).toStrictEqual({ a: 1 });';
    expect(await compare(adapter, body, body)).toEqual({ weakened: [], removed: [], toleranceWidened: [] });
    const moved = '\n\n// reordered\nexpect(y).toStrictEqual({  a: 1 });\nexpect(x).toBe(5);';
    expect(await compare(adapter, body, moved)).toEqual({ weakened: [], removed: [], toleranceWidened: [] });
  });

  test.each([
    ['a new negation', 'expect(x).toBe(5);', 'expect(x).not.toBe(5);'],
    ['a changed expected value', 'expect(x).toBe(5);', 'expect(x).toBe(6);'],
    ['looser equality', 'expect(x).toStrictEqual(y);', 'expect(x).toEqual(y);'],
    ['a dropped message', "expect(f).toThrow('boom');", 'expect(f).toThrow();'],
    ['a strict assert loosened', 'assert.strictEqual(a, b);', 'assert.equal(a, b);'],
    ['a chai equality turned into existence', 'expect(x).to.equal(1);', 'expect(x).to.exist;'],
    // A negation removed contradicts what it replaced; it does not imply it.
    ['a negation removed', 'expect(x).not.toBe(5);', 'expect(x).toBe(5);'],
    ['a negated matcher loosened', 'expect(x).not.toStrictEqual(y);', 'expect(x).not.toEqual(y);'],
    // An equality against a value the old check ruled out is not the old check made stricter.
    ['truthiness pinned to a falsy value', 'expect(x).toBeTruthy();', 'expect(x).toBe(0);'],
    ['definedness pinned to undefined', 'expect(x).toBeDefined();', 'expect(x).toBe(undefined);'],
    ['existence pinned to a value nothing can read', 'expect(x).toBeTruthy();', 'expect(x).toBe(later);'],
    ['an instance check turned into an equality', 'expect(x).toBeInstanceOf(Error);', 'expect(x).toBe(e);'],
    // Identity is the stronger claim over anything that is not a primitive: a copy passes `toStrictEqual` and fails `toBe` (#72).
    ['identity turned into strict equality over an object', 'expect(x).toBe(obj);', 'expect(x).toStrictEqual(obj);'],
    ['identity turned into strict equality over an object literal', 'expect(x).toBe(SHARED);', 'expect(x).toStrictEqual({ a: 1 });'],
    // `===` takes -0 for 0 and refuses NaN, and `Object.is` does neither, so two top-rank matchers can disagree there.
    ['identity turned into strict equality over zero', 'expect(x).toBe(0);', 'assert.strictEqual(x, 0);'],
    ['identity turned into strict equality over NaN', 'expect(x).toBe(NaN);', 'expect(x).toStrictEqual(NaN);'],
    // `undefined` is an identifier, not a keyword: a local binding of that name can hold an object (codex-3, gemini-3).
    ['identity turned into strict equality over undefined', 'expect(x).toBe(undefined);', 'expect(x).toStrictEqual(undefined);'],
  ])('%s is weakened', async (_, before, after) => {
    const delta = await compare(adapter, before, after);
    expect(delta.weakened).toHaveLength(1);
  });

  test('narrowing the tolerance of a negated matcher lets more values through, and is reported', async () => {
    const delta = await compare(adapter, 'expect(r).not.toBeCloseTo(0.3, 2);', 'expect(r).not.toBeCloseTo(0.3, 5);');
    // The band itself is `10 ** -5 / 2`, which is not the same float on every platform, so what
    // is asserted is which assertion was reported and not what the arithmetic rounded to.
    expect(delta.toleranceWidened.map((a) => a.operator)).toEqual(['not.toBeCloseTo()']);
    expect(delta.weakened).toEqual([]);
  });

  test.each([
    ['existence turned into equality', 'expect(x).toBeDefined();', 'expect(x).toBe(5);'],
    ['truthiness pinned to a truthy value', 'expect(x).toBeTruthy();', "expect(x).toStrictEqual('ok');"],
    ['a message added', 'expect(f).toThrow();', "expect(f).toThrow('boom');"],
    ['stricter equality', 'expect(x).toEqual(y);', 'expect(x).toStrictEqual(y);'],
    ['a tolerance narrowed', 'expect(r).toBeCloseTo(0.3, 2);', 'expect(r).toBeCloseTo(0.3, 5);'],
    // Over a primitive, identity and strict equality check the same thing, either way round (#72).
    ['identity turned into strict equality over a number', 'expect(x).toBe(5);', 'expect(x).toStrictEqual(5);'],
    ['strict equality turned into identity over a string', "expect(x).toStrictEqual('ok');", "expect(x).toBe('ok');"],
    ['identity turned into strict equality over null', 'expect(x).toBe(null);', 'expect(x).toStrictEqual(null);'],
  ])('%s is not reported', async (_, before, after) => {
    expect(await compare(adapter, before, after)).toEqual({ weakened: [], removed: [], toleranceWidened: [] });
  });

  test('a string literal keeps the spaces inside it: two expectations, not one reformatted', async () => {
    const delta = await compare(adapter, "expect(out).toBe('a  b');", "expect(out).toBe('a b');");
    expect(delta.weakened).toHaveLength(1);
  });

  test("a subject's type argument is part of what it asserts", async () => {
    const delta = await compare(adapter, 'expectTypeOf<Actual>().toEqualTypeOf<Expected>();', 'expectTypeOf<any>().toEqualTypeOf<Expected>();');
    expect([...delta.weakened, ...delta.removed]).toHaveLength(1);
  });

  test('a standalone assertType is an assertion, and removing it is a removal', async () => {
    expect((await parsed(adapter, 'assertType<Expected>(value);')).map((a) => a.operator)).toEqual(['assertType']);
    const delta = await compare(adapter, 'assertType<Expected>(value);', '');
    expect(delta.removed).toHaveLength(1);
  });

  test('expect.assertions and the chai property forms are assertions too', async () => {
    const found = await parsed(adapter, 'expect.assertions(2);\nexpect(ok).to.be.true;\nassert(flag);');
    expect(found.map((a) => a.operator)).toEqual(['expect.assertions', 'to.be.true', 'assert']);
  });

  test('a file that does not parse is refused, never read as having fewer assertions', async () => {
    await expect(parsed(adapter, 'expect(x).toBe(')).rejects.toThrow(AdapterRefusal);
  });

  test('a test file reached through a linked directory is refused, never followed', async () => {
    const outside = await repo({ 'secret.test.ts': 'expect(1).toBe(1);' });
    const root = await repo({});
    await linkDirectory(outside, join(root, 'linked'));
    await expect(adapter.parseAssertions(join(root, 'linked'))).rejects.toThrow(/symbolic link/);
  });

  test('detects every skip marker, by chain and test name, with no line number', async () => {
    const root = await repo({
      'a.test.ts': [
        "describe.only('suite', () => {",
        "  it.skip('skipped', () => {});",
        "  test.todo('later');",
        "  xit('prefixed', () => {});",
        "  fdescribe('focused', () => {});",
        "  test.skipIf(process.env.CI)('conditional', () => {});",
        "  test.runIf(isLinux)('only here', () => {});",
        "  test.fails('expected to fail', () => {});",
        "  test.failing('jest expected to fail', () => {});",
        "  test.skip.each([1, 2])('table %i', () => {});",
        "  test('context', (ctx) => { ctx.skip(); });",
        "  test('destructured', ({ skip }) => { skip(); });",
        "  test('runs', () => { expect(1).toBe(1); });",
        '});',
      ].join('\n'),
    });
    expect(await adapter.detectSkipMarkers(join(root, 'a.test.ts'))).toEqual([
      'describe.only: suite',
      'it.skip: skipped',
      'test.todo: later',
      'xit: prefixed',
      'fdescribe: focused',
      'test.skipIf(process.env.CI): conditional',
      'test.runIf(isLinux): only here',
      'test.fails: expected to fail',
      'test.failing: jest expected to fail',
      'test.skip.each([1, 2]): table %i',
      'ctx.skip: context',
      'skip: destructured',
    ]);
  });

  test('a declarer renamed by its import, reached through a key, or wrapped in parentheses still carries its markers', async () => {
    const root = await repo({
      'a.test.ts': [
        "import { test as check, describe as group } from 'vitest';",
        "check.only('focused', () => {});",
        "test['skip']('by key', () => {});",
        "(test).skip('parenthesised', () => {});",
        "group.skip('renamed suite', () => {});",
        "test('renamed context', ({ skip: omit }) => { omit(); });",
      ].join('\n'),
    });
    expect(await adapter.detectSkipMarkers(join(root, 'a.test.ts'))).toEqual([
      'test.only: focused',
      'test.skip: by key',
      'test.skip: parenthesised',
      'describe.skip: renamed suite',
      'omit: renamed context',
    ]);
  });

  test('a fixture extended into a new binding is a declarer under its new name', async () => {
    const root = await repo({
      'a.test.ts': [
        "import { test as base } from 'vitest';",
        'const myTest = base.extend({ user: async ({}, use) => { await use(1); } });',
        "myTest.skip('fixture test', () => {});",
      ].join('\n'),
    });
    expect(await adapter.detectSkipMarkers(join(root, 'a.test.ts'))).toEqual(['test.extend({ user: async ({}, use) => { await use(1); } }).skip: fixture test']);
  });

  test.each([
    ['handed to another function', "register(test);\ntest('x', () => {});"],
    ['selected by a computed key', "test[marker]('x', () => {});"],
  ])('a declarer %s is refused, never reported as a file with no markers', async (_, body) => {
    const root = await repo({ 'a.test.ts': body });
    await expect(adapter.detectSkipMarkers(join(root, 'a.test.ts'))).rejects.toThrow(AdapterRefusal);
  });
});

describe.each(adapters)('%s enumerateCases', (_, adapter) => {
  async function cases(body: string): Promise<string[]> {
    const root = await repo({ 'a.test.ts': body });
    return adapter.enumerateCases(join(root, 'a.test.ts'));
  }

  test('names each case by its describe-qualified title, in source order', async () => {
    const body = "describe('math', () => {\n  it('adds', () => {});\n  describe.each([1])('with %i', () => { test.skip('scales', () => {}); });\n});\ntest.todo('later');";
    expect(await cases(body)).toEqual(['math > adds', 'math > with %i [1] > scales', 'later']);
  });

  test('follows a renamed or extended declarer, and a fixture builder declares no case', async () => {
    const body = "import { test as check } from 'vitest';\nconst my = check.extend({});\nmy('uses a fixture', () => {});\ncheck('plain', () => {});";
    expect(await cases(body)).toEqual(['uses a fixture', 'plain']);
  });

  test('a title that is not a literal refuses, naming the file and line', async () => {
    const error = await cases("const name = 'x';\ntest('ok', () => {});\ntest(name, () => {});").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterRefusal);
    expect((error as AdapterRefusal).message).toMatch(/a\.test\.ts:3 /);
  });
});

describe.each(adapters)('%s declarers shadowed', (_, adapter) => {
  test.each([
    ['in a block', "{ const test = (n, f) => {}; test('judging', () => { expect(x).toBe(5); }); }"],
    ['by a parameter', "function f(test) { test.skip('a', () => {}); }\nf(() => {});"],
    ['by a top-level function', "function it(n, f) {}\nit('judging', () => { expect(x).toBe(5); });"],
    ['by a top-level const', "const describe = (n, f) => {};\ndescribe('s', () => {});"],
  ])('a declarer shadowed %s refuses both the markers and the cases', async (_, body) => {
    const root = await repo({ 'a.test.ts': body });
    await expect(adapter.detectSkipMarkers(join(root, 'a.test.ts'))).rejects.toThrow(/shadowing the test declarer/);
    await expect(adapter.enumerateCases(join(root, 'a.test.ts'))).rejects.toThrow(/shadowing the test declarer/);
  });
});

describe('the test context', () => {
  const vitest = new VitestAdapter(4);
  const jest = new JestAdapter(30);
  async function markers(adapter: TestFrameworkAdapter, body: string): Promise<string[]> {
    const root = await repo({ 'a.test.ts': body });
    return adapter.detectSkipMarkers(join(root, 'a.test.ts'));
  }

  test.each([
    ['skip taken as a value', "test('t', (ctx) => { const omit = ctx.skip; omit(); });"],
    ['the context aliased', "test('t', (ctx) => { const c = ctx; c.skip(); });"],
    ['a computed key', "test('t', (ctx) => { ctx['sk' + 'ip'](); });"],
    ['the context handed to a helper', "test('t', async (ctx) => { await helper(ctx); });"],
    ['the context destructured in the body', "test('t', (ctx) => { const { skip } = ctx; skip(); });"],
    ['a destructured skip taken as a value', "test('t', ({ skip }) => { const omit = skip; omit(); });"],
    ['the second parameter of .for', "test.for([1])('t %i', (n, ctx) => { const c = ctx; c.skip(); });"],
  ])('under vitest, %s refuses rather than reading as no marker', async (_, body) => {
    await expect(markers(vitest, body)).rejects.toThrow(AdapterRefusal);
  });

  test('a rest of the context is the context, and its skip is a marker', async () => {
    expect(await markers(vitest, "test('t', ({ task, ...rest }) => { rest.skip(); });")).toEqual(['rest.skip: t']);
  });

  test('reading the context by a property, and a .each row, are not escapes', async () => {
    const body = "test('t', (ctx) => { expect(ctx.task.name).toBe('t'); });\ntest.each([1])('n %i', (n) => { expect(validate(n)).toBe(true); });";
    expect(await markers(vitest, body)).toEqual([]);
  });

  test("jest's done may be handed on: it cannot skip", async () => {
    expect(await markers(jest, "test('t', (done) => { setTimeout(done, 1); });")).toEqual([]);
  });
});

describe.each(adapters)('%s tables', (_, adapter) => {
  async function cases(body: string): Promise<string[]> {
    const root = await repo({ 'a.test.ts': body });
    return adapter.enumerateCases(join(root, 'a.test.ts'));
  }

  test('a .each or .for case is one case per row, inline or from a top-level const', async () => {
    const body = "const rows = [[1, 2], [3, 4]];\ntest.each([1, 2, 3])('handles %i', (n) => {});\ntest.for(rows)('pair', () => {});";
    expect(await cases(body)).toEqual(['handles %i [1]', 'handles %i [2]', 'handles %i [3]', 'pair [[1, 2]]', 'pair [[3, 4]]']);
  });

  test('a suite from a table repeats every case inside it per row', async () => {
    expect(await cases("describe.each(['a', 'b'])('on %s', () => { test('x', () => {}); });")).toEqual(["on %s ['a'] > x", "on %s ['b'] > x"]);
  });

  test.each([
    ['imported', "import { rows } from './rows';\ntest.each(rows)('t %i', () => {});"],
    ['built at run time', "test.each(make())('t %i', () => {});"],
    ['with a spread row', "const more = [2];\ntest.each([1, ...more])('t %i', () => {});"],
    ['mutated after it is declared', "const rows = [1, 2];\nrows.pop();\ntest.each(rows)('t %i', () => {});"],
    ['held by an alias of the declarer', "const each = test.each([1, 2]);\neach('t %i', () => {});"],
  ])('a table %s refuses, naming the file and line', async (_, body) => {
    await expect(cases(body)).rejects.toThrow(/a\.test\.ts:\d+ declares /);
  });
});
