---
"@olympus-ai/integrity": minor
"@olympus-ai/adapters": patch
"@olympus-ai/api": minor
"@olympus-ai/compiler": minor
"@olympus-ai/conformance": minor
---

What a drafted check may be judged by (R44a, A-R44-01; #286, #67, #72, #66).

**Breaking for a test drafter's role:** a drafted behavioral test reports a failed check by exiting with code 40, and only for the behavior it checks, never for a file that failed to load. Its `command` is `node`, `python`, `python3`, `sh` or `bash`, then the test's own path, then only files the repository already holds, reached through no linked directory. Any other program, a flag, inline code, a shell string, a program given as a path, another file before the test, or a file that is neither drafted nor in the repository is sent back, and so is a `command` on a file the repository's test framework runs as a suite. The shipped roles say so; a role a person edited needs the same change.

**Changes what the base accepts:** a behavioral check that carries `failsWith` and is declared `'fails'` is accepted on the base only when it exits with that code. Any other non-zero exit, which is what a file that could not load and an error nothing caught both give, is a mismatch with the cause `did-not-load`. The runtime writes `failsWith: 40` into every behavioral check it builds from a draft. A supplied manifest's behavioral check that does not carry it is judged on its exit code, as before. A property check whose file reached no property is `did-not-load` too, whatever it exited with: a property file that imports a module the change will create at the top of its file no longer counts as failing on the base.

- integrity: `BehavioralCheckSpec` gains `failsWith?: 40`, and the type `DeclaredFailureExit`.
- api: `DECLARED_FAILURE_EXIT`; `parseManifest` refuses `failsWith` on any other kind and any other value; `parseDeclarations` holds a `command` to its shape; a drafted command's files and a framework-run file with a `command` are draft problems (`unreferenced`, `unbound`).
- adapters: one matcher of the strictest rank changed for another, over a string, a boolean, `null`, or a number that is not zero, is no longer reported as weakened (`toBe(5)` to `toStrictEqual(5)`). Over anything else it still is.
- compiler: the test drafter's role, so its hash.
- conformance: five registry entries, among them a stop-injection matrix over drafting's persistence steps, each stop resumed from a runtime built anew.
