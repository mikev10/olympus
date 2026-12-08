BASE: reviewed/R85  
HEAD: 3c28028  
packages/conformance/test/kit/git.test.ts  
0855156623c989554b589e973f6631fb

I had no prior project context and performed no external lookups. This review uses the complete inline bundle. A local directory-listing attempt was blocked; no tests were executed.

1. **packages/api/src/run.ts:77 — unclear — medium — The walk’s version-control exclusions narrow the advertised “any depth” guarantee.**  
   A concrete candidate is a Git commit containing `.hg/node_modules/payload.js`, assuming `.hg` is among the walker’s excluded directories. Git can track that path, but the described walk would never reach its `node_modules`.

   This establishes a potential admission blind spot, not a demonstrated route to shipping unchecked content: the bundle does not show whether snapshotting preserves that path or whether subsequent checks also exclude it. Resolve this by inspecting those boundaries and testing a committed dependency tree beneath each excluded directory. Admission should inspect repository content without exclusions intended for working-copy metadata. **Confidence: conditional on the omitted implementations.**

2. **packages/conformance/src/registry/committed-trees.ts:45 — factually wrong — medium — Every hostile test path is committed, so moving the check before artifact overlay leaves this assertion passing.**  
   The assertion writes its hostile files and then commits them at line 52. A realistic regression that moves the dependency-tree walk immediately before `overlayArtifacts` therefore preserves every tested refusal.

   With that regression, a clean commit plus an uncommitted, requested artifact at `node_modules/acceptance.test.js` introduces a dependency directory after the walk. Admission no longer catches that directory before installation removes it, assuming artifact validation permits the path—as the new admission comment explicitly anticipates.

   Add a case whose explicit base commit lacks the directory and whose requested artifact creates it through overlay. Assert the same refusal and cleanup. This is a missing executable assertion for the ordering requirement, not a bypass in the ordering currently shown.

3. **packages/conformance/src/registry/line.ts:332; packages/api/test/harness.ts:308; packages/conformance/src/registry/install.ts:291 — a tradeoff I would have made differently — medium — Fixture sanitization removes coverage of dependency cleanup.**  
   The helpers now erase committed dependency-directory contents before admission sees them. Consequently, tests using those helpers cannot distinguish an installer that removes pre-existing dependency contents from one that merely adds its own files.

   The older linked-tree case also stops at admission now; its former assertion that the link disappeared from the tree used by checks is gone. That replacement correctly tests the new admission behavior, but no longer exercises cleanup.

   Keep ordinary fixtures admissible, and retain a separate installer-level test seeded with a stale directory and link. Verify that installation removes their contents before checks execute. The bundle demonstrates this coverage loss; it does not establish whether another existing test compensates for it.

4. **packages/conformance/src/registry/committed-trees.ts:55 — factually wrong — low — The positive control accepts refusals that do not prove admission.**  
   Lines 55–57 reject only `invalid-request`. A clean control refused as `cost-unapproved`, `policy-refused`, or another admission refusal passes. Thus the assertion’s claim that the control “is admitted” is stronger than its executable check.

   Require a known outcome reached after admission, or inspect the recorded admission state. The existing assertion in `i5.ts` provides a stronger example by requiring the expected integrate-approval outcome.

5. **packages/conformance/src/registry/committed-trees.ts:69 — factually wrong — low — Any filesystem error satisfies the cleanup assertion.**  
   `stat(...).catch(() => null)` treats `EACCES`, `EIO`, and other errors as proof that the base is absent. Moreover, `stat` follows links, so a dangling link at the base path also passes. The replacement linked-tree test at `packages/conformance/src/registry/install.ts:299` uses `lstat`, but still swallows every error.

   Use `lstat` and accept only `ENOENT`; propagate other errors.

The shown admission ordering is sound for entries the walker reports: it examines the materialized base after overlay, refuses on any hit, and awaits cleanup before returning. Ordinary files sharing these names are deliberately allowed, consistently with the supplied deletion semantics. The negative tests require a specific refusal rather than accepting any error, and deleting the refusal entirely would fail them.

I found no wholly tautological new assertion and no demonstrated TypeScript-specific escape. Casts, declaration merging, or replacing trusted components would require powers outside the stated attacker model. A rejected walk promise does not visibly become admission success, although this function lacks local cleanup around that failure.

The adversarial framing is appropriate. The key unresolved question is whether admission’s inspected paths cover **every path subsequently removed or excluded from judgment**. The bundle supports the test gaps above; it does not establish a complete, current end-to-end shipping bypass.