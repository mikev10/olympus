/**
 * The Go set (R51). The expectations about what `go test` runs are its own
 * output over the same files, in the pinned check image (go1.27.5), as
 * `docs/decisions/R51.md` records run by run: which files a package builds
 * (run 5), how a subtest is named (run 1), that a fuzz test's seed and an
 * example with an output comment run, and that `-run` selects by top-level
 * name (run 15).
 */
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { parseGo } from '../src/go/parse.js';
import { readGoFile } from '../src/go/tests.js';
import { AdapterRefusal } from '../src/refusal.js';
import { cleanup } from './repo.js';

afterEach(cleanup);

function read(text: string, test = true): ReturnType<typeof readGoFile> {
  return readGoFile(parseGo(text, join('pkg', test ? 'x_test.go' : 'x.go')), test);
}

function refusal(text: string): string {
  try {
    read(text);
  } catch (error) {
    if (error instanceof AdapterRefusal) return error.message;
    throw error;
  }
  return 'read';
}

/** Run 1's test file, as the check image ran it. */
export const CALC_TEST = `package calc

import "testing"

func TestAdd(t *testing.T) {
	if Add(1, 2) != 3 {
		t.Fatal("bad")
	}
}

func TestSkipped(t *testing.T) { t.Skip("later") }

func TestFails(t *testing.T) { t.Errorf("no") }

func TestTable(t *testing.T) {
	for _, c := range []struct{ name string }{{"one"}, {"two"}} {
		t.Run(c.name, func(t *testing.T) {})
	}
}
`;

describe('a Go test file', () => {
  test("its cases are the tests, and each subtest qualified as go test names it (run 1)", () => {
    const file = read(CALC_TEST);
    expect(file.cases).toEqual(['TestAdd', 'TestSkipped', 'TestFails', 'TestTable', 'TestTable/one', 'TestTable/two']);
    expect(file.topLevel).toEqual(['TestAdd', 'TestSkipped', 'TestFails', 'TestTable']);
    expect(file.skips).toEqual(['t.Skip: TestSkipped']);
  });

  test('a fuzz test and an example with an output comment are cases; an example without one, a benchmark, and a helper are not', () => {
    const file = read(`package ex

import (
	"fmt"
	"testing"
)

func FuzzX(f *testing.F) {
	f.Add(1)
	f.Fuzz(func(t *testing.T, n int) {})
}

func ExampleHello() {
	fmt.Println("hi")
	// Output: hi
}

func ExampleUnordered() {
	fmt.Println("a")
	// unordered OUTPUT: a
}

func ExampleNoOutput() { fmt.Println("x") }

func BenchmarkX(b *testing.B) {}

func Testlower(t *testing.T) {}

func helper(t *testing.T) {}

func TestWithResult(t *testing.T) int { return 1 }
`);
    expect(file.cases).toEqual(['FuzzX', 'ExampleHello', 'ExampleUnordered']);
  });

  test('a table in the same function, keyed or by position, a map keyed by name, and a named struct type each name their rows', () => {
    const file = read(`package p

import "testing"

type row struct {
	name string
	in   int
}

func TestKeyed(t *testing.T) {
	cases := []struct {
		in   int
		name string
	}{
		{name: "first case", in: 1},
		{in: 2, name: "second"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Run("inner", func(t *testing.T) {})
		})
	}
}

func TestPositional(t *testing.T) {
	var tests = []row{{"a", 1}, {"b", 2}}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {})
	}
}

func TestMap(t *testing.T) {
	for name, tc := range map[string]struct{ in int }{"x": {1}, "y": {2}} {
		_ = tc
		t.Run(name, func(t *testing.T) {})
	}
}

func TestRepeated(t *testing.T) {
	t.Run("same", func(t *testing.T) {})
	t.Run("same", func(t *testing.T) {})
}
`);
    expect(file.cases).toEqual([
      'TestKeyed', 'TestKeyed/first_case', 'TestKeyed/first_case/inner', 'TestKeyed/second', 'TestKeyed/second/inner',
      'TestPositional', 'TestPositional/a', 'TestPositional/b',
      'TestMap', 'TestMap/x', 'TestMap/y',
      'TestRepeated', 'TestRepeated/same', 'TestRepeated/same#01',
    ]);
  });

  test('a subtest the parse cannot count is refused, naming the file and line', () => {
    expect(refusal(`package p

import "testing"

func TestBuilt(t *testing.T) {
	for _, n := range names() {
		t.Run(n, func(t *testing.T) {})
	}
}
`)).toMatch(/x_test\.go line 7: a subtest's name 'n'/u);
    expect(refusal(`package p

import "testing"

func TestLoop(t *testing.T) {
	for i := 0; i < 3; i++ {
		t.Run("x", func(t *testing.T) {})
	}
}
`)).toMatch(/line 7: a subtest named "x" inside a loop/u);
    expect(refusal(`package p

import "testing"

func TestAppended(t *testing.T) {
	cases := []struct{ name string }{{"a"}}
	cases = append(cases, struct{ name string }{"b"})
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {})
	}
}
`)).toMatch(/is not a literal or a field of a table/u);
  });

  test('an assertion is a failing call on a test value or a call handed one, each under its if conditions', () => {
    const file = read(`package p

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestA(t *testing.T) {
	got := 1
	if got != 1 {
		t.Errorf("got %d", got)
	} else if got > 5 {
		t.Fatal("big")
	}
	assert.Equal(t, 1, got)
	check(t, got)
	t.Log("not one")
	t.Helper()
}

func check(tb testing.TB, n int) {
	if n < 0 {
		tb.FailNow()
	}
}
`);
    expect(file.assertions).toEqual([
      // The first argument is the subject a weakened assertion keeps: a comparison's left side, else the first argument.
      { line: 12, operator: 'Errorf', args: ['got', 'got != 1', '"got %d"', 'got'] },
      { line: 14, operator: 'Fatal', args: ['got', '!(got != 1) && got > 5', '"big"'] },
      { line: 16, operator: 'assert.Equal', args: ['1', 'true', '1', 'got'] },
      { line: 17, operator: 'check', args: ['got', 'true', 'got'] },
      { line: 24, operator: 'FailNow', args: ['n', 'n < 0'] },
    ]);
  });

  test('a test value stored where the parse cannot follow it is refused', () => {
    expect(refusal(`package p

import "testing"

var saved *testing.T

func TestStore(t *testing.T) {
	saved = t
}
`)).toMatch(/line 8: the test value 't' is used where the parse cannot follow it/u);
  });

  test('TestMain, os.Exit and runtime.Goexit are skip markers, in a test file and in a source file', () => {
    const file = read(`package tm

import (
	"os"
	"testing"
)

func TestMain(m *testing.M) {
	os.Exit(0)
}

func TestReal(t *testing.T) { t.Fatal("never runs") }
`);
    expect(file.skips).toEqual(['os.Exit: TestMain', 'TestMain: package tm']);
    expect(file.cases).toEqual(['TestReal']);
    const source = read(`package p

import (
	goruntime "runtime"
	"testing"
)

func stop(t *testing.T) {
	t.SkipNow()
	goruntime.Goexit()
}
`, false);
    expect(source.skips).toEqual(['t.SkipNow: stop', 'goruntime.Goexit: stop']);
    expect(source.cases).toEqual([]);
  });

  test('a file that does not parse is refused whole', () => {
    expect(refusal('package p\n\nfunc TestX(t *testing.T) {\n')).toMatch(/does not parse at line/u);
  });
});

describe('line endings', () => {
  test('a file checked out with CRLF endings reads as the same file with LF', () => {
    const lf = 'package p\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tcalled := false\n\tif !called {\n\t\tt.Fatal("no")\n\t}\n}\n';
    expect(read(lf.replaceAll('\n', '\r\n'))).toEqual(read(lf));
  });
});

describe('forms the grammar misparses', () => {
  test('a line ending in true or false, and a for range with no variable, read as Go reads them', () => {
    const file = read('package p\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tcalled := false\n\tfor range 3 {\n\t\tcalled = true\n\t}\n\tif called != true {\n\t\tt.Fatal("no")\n\t}\n}\n');
    expect(file.cases).toEqual(['TestA']);
    expect(file.assertions).toEqual([{ line: 11, operator: 'Fatal', args: ['called', 'called != true', '"no"'] }]);
  });
});

describe('a field named as the test value', () => {
  test('is a field of a table, and a map keyed by the test value is still refused', () => {
    const table = 'package p\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tcases := []struct{ s, t string }{{s: "a", t: "a"}}\n\tfor _, c := range cases {\n\t\tif c.s != c.t {\n\t\t\tt.Fatal("no")\n\t\t}\n\t}\n}\n';
    expect(read(table).cases).toEqual(['TestA']);
    expect(refusal('package p\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tm := map[*testing.T]int{t: 1}\n\t_ = m\n}\n')).toMatch(/the test value 't' is used where the parse cannot follow it/u);
  });
});
