BASE: reviewed/R78  
HEAD: e49fda4  
scripts/run-external-review.ts  
16b7dde5dfc425db8deb43e74287c242

I had no prior project context and performed no lookups. This is a static review of the supplied bundle; I did not execute tests.

1. **packages/api/src/declarations.ts:69 — factually wrong — high — An existing filename can also be executable inline code.**

   `isDraftedCommand` validates spelling, not how the selected program interprets its arguments. On a POSIX repository, create an empty base file named:

   ```text
   BEGIN{exit((getline<"later")>0?0:40)}
   ```

   Draft a regular `checks/probe.txt` file and declare:

   ```json
   {
     "path": "checks/probe.txt",
     "onBase": "fails",
     "command": [
       "awk",
       "BEGIN{exit((getline<\"later\")>0?0:40)}",
       "checks/probe.txt"
     ]
   }
   ```

   Every operand satisfies the lexical restrictions and is either drafted or a regular base file, so the operand loop in `drafting.ts` accepts it. But `awk` interprets its first operand as a program. Its `BEGIN` block exits before reading the locked test. With `later` absent it exits 40; the builder creates `later` containing a line and it exits 0. The deciding path never appears as a file operand.

   **Resolution:** validate commands against explicit program-specific argument grammars, with known file positions. Merely requiring a corresponding file to exist cannot distinguish code from a filename. **Confidence: high**, conditional on `awk` being available in the selected image.

2. **packages/api/src/base.ts:65 — factually wrong — high — Exit 40 authenticates neither loading nor a behavioral failure.**

   A valid drafted Node command can run this locked file:

   ```js
   try {
     require('./missing.cjs');
   } catch {
     process.exit(40);
   }
   ```

   It passes the base rule although no behavioral assertion ran. The catch can just as easily cover a syntax error, missing dependency, or broken setup. This is particularly plausible given the shipped instruction to “catch what fails and call the exit yourself.”

   `buildManifest` choosing the number does not make its meaning runtime-derived: the untrusted script still decides when to emit it. An unconditional `process.exit(40)` also satisfies this mechanism.

   **Resolution:** describe this as a cooperative failure convention that rejects ordinary uncaught errors, rather than proof that loading and a behavioral failure occurred. Meeting the stronger invariant requires independently controlled execution evidence; that broader implementation is explicitly outside this unit’s scope. **Confidence: high.**

3. **packages/adapters/src/assertions.ts:230 — factually wrong — high — `undefined` can denote an object, making the new exemption suppress a real weakening.**

   `undefined` is an identifier and can be shadowed:

   ```js
   test('identity', () => {
     const undefined = { value: 1 };
     const actual = { value: 1 };
     expect(actual).toBe(undefined);
   });
   ```

   Change only the matcher to `toStrictEqual(undefined)`. The original assertion fails; the replacement passes. Both arguments remain textually identical, and `isUniformPrimitive('undefined')` returns true, so the new equal-rank branch at line 269 suppresses the weakening.

   This needs no cast, `any`, or modification of the runtime’s process.

   **Resolution:** exclude `undefined` from the textual exemption unless lexical binding analysis proves its meaning. Add a shadowed-`undefined` regression case. **Confidence: high.**

4. **packages/conformance/src/registry/judged-checks.ts:335 — factually wrong — medium — The base-record stop case does not test whether recovery applies the base gate to a failing record.**

   The stop case uses the normal `HELLO_CHECK` draft, whose base result satisfies its declaration. It verifies that recovery reaches approval without recording another base run.

   A recovery implementation that finds the stored record and marks the base phase complete **without evaluating its mismatches** would pass this case. The separate unloadable-check assertions exercise uninterrupted execution, so they do not close this gap. Removing mismatch enforcement specifically from recovery need not fail this registry assertion.

   **Resolution:** repeat this stop window with a stored `did-not-load` result and a stored `contrary` result. Assert that recovery sends the original attempt back, does not seat its critic, and cannot approve or lock it. Count sandbox executions as well as record writes if the claim includes “checks are not run again.” **Confidence: high about the test gap; the bundle does not show enough recovery implementation to establish an actual resume bypass.**

Several narrower mechanisms are sound:

- `propertyBaseCause` now refuses readable evidence containing zero property runs: nonzero exit becomes `did-not-load`, zero becomes `no-result`. The modified registry assertion would fail if the previous acceptance branch returned.
- Manifest validation checks `failsWith` at runtime, including its kind and exact value. A TypeScript cast in untrusted test code cannot bypass that JSON validation.
- Framework enumeration exceptions return every candidate path as a suite, thereby refusing commanded candidates rather than treating enumeration failure as success.
- The command and matcher registry assertions contain positive and negative controls; they are not globally tautological. Their coverage is narrower than their broad capability wording.

The adversarial framing is appropriate for command binding, assertion comparison, and persistence recovery. For behavioral exit codes, it demands more than this mechanism can establish. The useful distinction is between **rejecting ordinary accidental crashes** and **proving a behavioral assertion failed**. Exit 40 improves the former but cannot establish the latter under the stated attacker control.