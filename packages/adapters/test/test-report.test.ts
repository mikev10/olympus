/**
 * What each runner's own report says of a named test (R60). The reports here
 * are the shapes vitest 3 and 4, jest 29 and 30, and pytest 8.4 wrote over
 * one tree holding a passing file, a file with a failing case, a file whose
 * import does not resolve, and a file with a case that throws.
 */
import { describe, expect, test } from 'vitest';
import { JestAdapter, jsonOutcomes, junitOutcomes, PytestAdapter, PYTEST_DEFAULTS, testReporter, VitestAdapter } from '../src/index.js';

const file = (name: string, status: string, cases: string[], message = ''): unknown => ({ name, status, message, assertionResults: cases.map((s, i) => ({ status: s, title: `case ${String(i)}` })) });
const json = (...files: unknown[]): string => JSON.stringify({ numTotalTests: 0, success: false, testResults: files });

describe('a JSON report from vitest or jest', () => {
  const TESTS = ['t/pass.test.js', 't/assert.test.js', 't/noload.test.js', 't/throws.test.js'];
  const report = json(
    file('/w/t/assert.test.js', 'failed', ['failed', 'passed']),
    file('/w/t/noload.test.js', 'failed', [], "Cannot find module '../math.js' imported from '/w/t/noload.test.js'"),
    file('/w/t/pass.test.js', 'passed', ['passed']),
    file('/w/t/throws.test.js', 'failed', ['failed']),
  );

  test('gives each named test its outcome, in the order named: a file with no case did not load', () => {
    expect(jsonOutcomes(report, TESTS)).toEqual([
      { path: 't/pass.test.js', outcome: 'passed' },
      { path: 't/assert.test.js', outcome: 'assertion-failed' },
      { path: 't/noload.test.js', outcome: 'did-not-load' },
      { path: 't/throws.test.js', outcome: 'assertion-failed' },
    ]);
  });

  test('reads a named test the report leaves out as one that did not load', () => {
    expect(jsonOutcomes(json(file('/w/t/pass.test.js', 'passed', ['passed'])), ['t/pass.test.js', 't/gone.test.js'])).toEqual([
      { path: 't/pass.test.js', outcome: 'passed' }, { path: 't/gone.test.js', outcome: 'did-not-load' },
    ]);
    expect(jsonOutcomes(json(), ['t/gone.test.js'])).toEqual([{ path: 't/gone.test.js', outcome: 'did-not-load' }]);
  });

  test('reads a Windows path as the tree-relative one', () => {
    expect(jsonOutcomes(json(file('C:\\w\\t\\pass.test.js', 'passed', ['passed'])), ['t/pass.test.js'])).toEqual([{ path: 't/pass.test.js', outcome: 'passed' }]);
  });

  test('finds the root every entry shares, where one named path ends another', () => {
    const report2 = json(file('/w/a/x.test.js', 'passed', ['passed']), file('/w/x.test.js', 'failed', ['failed']));
    expect(jsonOutcomes(report2, ['x.test.js', 'a/x.test.js'])).toEqual([{ path: 'x.test.js', outcome: 'assertion-failed' }, { path: 'a/x.test.js', outcome: 'passed' }]);
  });

  test('is unreadable, never an outcome, when it does not parse, names a file nobody named, or holds a file that reached no verdict', () => {
    for (const unreadable of [
      '', 'not json', '[]', '{}', JSON.stringify({ testResults: [{ name: 1 }] }), `${report}\n${report}`,
      json(file('/w/t/pass.test.js', 'passed', ['passed']), file('/w/t/other.test.js', 'failed', ['failed'])),
      json(file('/elsewhere/pass.test.js', 'passed', ['passed'])),
      json(file('/w/t/pass.test.js', 'passed', ['passed']), file('/w/t/pass.test.js', 'failed', ['failed'])),
      json(file('/w/t/pass.test.js', 'passed', ['pending'])),
      json(file('/w/t/pass.test.js', 'failed', ['passed'], 'an error outside any case')),
    ]) {
      expect(jsonOutcomes(unreadable, ['t/pass.test.js']), unreadable.slice(0, 80)).toBeNull();
    }
  });
});

describe('a JUnit report from pytest', () => {
  const report = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<testsuites name="pytest tests"><testsuite name="pytest" errors="1" failures="2" skipped="0" tests="5">',
    '<testcase classname="" name="tests.test_noload" file="tests/test_noload.py"><error message="collection failure">ImportError: No module named &apos;calc&apos; &lt;testcase&gt;</error></testcase>',
    '<testcase classname="tests.test_pass" name="test_ok" file="tests/test_pass.py" line="0" time="0.001" />',
    '<testcase classname="tests.test_assert" name="test_bad" file="tests/test_assert.py" line="0"><failure message="assert 1 == 2">def test_bad(): &lt;failure/&gt;</failure><system-out>printed</system-out></testcase>',
    '<testcase classname="tests.test_assert" name="test_good" file="tests/test_assert.py" line="3" />',
    '<testcase classname="tests.test_throws" name="test_typeerror" file="tests/test_throws.py" line="0"><failure message="AttributeError">x</failure></testcase>',
    '</testsuite></testsuites>',
  ].join('\n');
  const TESTS = ['tests/test_pass.py', 'tests/test_assert.py', 'tests/test_noload.py', 'tests/test_throws.py'];

  test('gives each named test its outcome: a collection failure did not load, and a failed body failed', () => {
    expect(junitOutcomes(report, TESTS)).toEqual([
      { path: 'tests/test_pass.py', outcome: 'passed' },
      { path: 'tests/test_assert.py', outcome: 'assertion-failed' },
      { path: 'tests/test_noload.py', outcome: 'did-not-load' },
      { path: 'tests/test_throws.py', outcome: 'assertion-failed' },
    ]);
    expect(junitOutcomes(report, [...TESTS, 'tests/test_gone.py'])?.at(-1)).toEqual({ path: 'tests/test_gone.py', outcome: 'did-not-load' });
  });

  test('is unreadable when it is not a report, names a file nobody named, or holds a file that reached no verdict', () => {
    const suite = (cases: string): string => `<testsuites><testsuite name="pytest">${cases}</testsuite></testsuites>`;
    for (const unreadable of [
      '', 'not xml', '<testsuites>', suite('<testcase classname="a" name="t">'), suite('<testcase classname="a" name="t" />'),
      report.replace('</testsuite></testsuites>', ''), report,
      suite('<testcase classname="t.x" name="t" file="tests/test_pass.py"><skipped message="s" /></testcase>'),
      suite('<testcase classname="t.x" name="t" file="tests/test_pass.py"><error message="failed on setup">x</error></testcase>'),
    ]) {
      expect(junitOutcomes(unreadable, ['tests/test_pass.py']), unreadable.slice(0, 80)).toBeNull();
    }
  });
});

describe('each shipped runner writes its own report where the runtime names', () => {
  test('vitest keeps its console output and writes JSON beside it; the tests stay last', () => {
    const reporter = testReporter(new VitestAdapter(4));
    expect(reporter?.invocation(['a.test.ts'], '/tmp/r.json', ['a.test.ts'])).toEqual(['node', 'node_modules/vitest/vitest.mjs', 'run', '--configLoader', 'runner', '--reporter=default', '--reporter=json', '--outputFile.json=/tmp/r.json', './a.test.ts']);
    expect(reporter?.reportName('ab')).toBe('check-report-ab.json');
  });

  test('jest writes JSON to the named file', () => {
    expect(testReporter(new JestAdapter(30))?.invocation(['a.test.js'], '/tmp/r.json', ['a.test.js'])).toEqual(['node', 'node_modules/jest/bin/jest.js', '--ci', '--runTestsByPath', '--json', '--outputFile=/tmp/r.json', './a.test.js']);
  });

  test('pytest writes JUnit XML with each case\'s file, and runs past a file it cannot collect', () => {
    const argv = testReporter(new PytestAdapter({ ...PYTEST_DEFAULTS, major: 8 } as never))?.invocation(['tests/test_a.py'], '/tmp/r.xml', ['tests/test_a.py']) ?? [];
    expect(argv.slice(-5)).toEqual(['--junitxml=/tmp/r.xml', '-o', 'junit_family=xunit1', '--continue-on-collection-errors', './tests/test_a.py']);
  });

  test('an adapter the runtime does not know has no reporter', () => {
    expect(testReporter({ stack: 'other' } as never)).toBeNull();
  });
});
