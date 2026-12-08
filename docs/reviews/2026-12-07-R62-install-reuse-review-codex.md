# External review of R62, codex, 2026-12-07

A review of R62, the store that lets a later run reuse an install an earlier
run made, and the four registry assertions that claim to prove it. What was
done with each finding is in `2026-12-07-R62-install-reuse-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex.
  A headless `codex exec` run under a read-only sandbox, with recorded
  approval policy `never`, in an empty scratch working directory and a
  scratch config home holding only `auth.json`, with an environment of
  `CODEX_HOME` alone. The pre-run listing of both is the manifest's
  `cleanRoom`.
- **Cross-family agreement:** codex-2 is a table of four gaps in the
  assertions. Gemini raised three of them too: the base-relative fields are
  never checked (gemini-1), a hard link in place of a copy would pass the
  store assertion (gemini-2), and the key assertion varies only the lockfile
  (gemini-3). Its fourth row overlaps gemini-5 in part. codex-1, the record
  and the trees read from one path in two steps, was raised by codex alone.
- **Date:** 2026-12-07
- **Bundle:** `2026-12-07-R62-install-reuse-review-bundle.txt`, SHA-256
  `f8b5eb913925204c712ee5c05cc2881a98644758ab5dc7de1e5b8b55f2c61f9b`, base
  `reviewed/R43`, head `c12b318` (the unit as shipped, before any review
  fix). Twelve changed files: new files in full, modified files as diffs
  showing each changed function whole. `docs/decisions/`, `docs/plan/`,
  `docs/reviews/` and `pnpm-lock.yaml` were excluded. Prompt:
  `2026-12-07-R62-install-reuse-review-prompt.txt`.
- **Prior context and lookups:** it said it had no prior project context and
  performed no external lookups, and that a local filesystem command it tried
  was blocked. That is its own report and cannot be checked from here.
- **Coverage, and any gap:** items 1, 2, 3, 4, 6 and 7 were answered. Item 5,
  configuration satisfied without doing what it appears to, has no finding
  and no statement that none was found. It named five functions the bundle
  did not show and declined to conclude about them.
- **Citations:** line numbers are positions in the bundle's diffs, not in the
  repository. Each finding was located by the function it describes.

---

BASE: reviewed/R43  
HEAD: c12b318  
packages/vault/test/local.test.ts  
cc81d374a784abf0e6bab9fd8a4c72d9

I had no prior project context and performed no external lookups. I reviewed the inline bundle. A local filesystem command was blocked; no tests were executed.

1. **packages/api/src/install.ts:230 — factually wrong — medium — The record and copied trees can come from different publications.**

   `adopt` reads the record through the shared pathname, then independently copies `stored/root` at line 233. `discard` can rename whichever publication occupies that pathname at line 271; it does not establish that this is the publication the caller rejected.

   A concrete overlapping execution:

   - A reader rejects an entry and pauses before `discard`.
   - Another run removes that entry and publishes a valid install made by run B.
   - Reader C reads B’s record and pauses before copying.
   - The delayed discard removes B’s publication.
   - Run D publishes a fresh install with identical dependency bytes.
   - C copies D’s trees. Their digest matches B’s record, so C records `madeInRun: B`.

   C has adopted D’s publication while attributing its production to B. The source permits this interleaving after an invalid entry or transient adoption failure—the very conditions its recovery path handles.

   **This does not demonstrate acceptance of different dependency bytes:** the digest comparison prevents that, assuming the omitted digest implementation covers everything loaded. It does demonstrate incorrect production provenance and can associate the install with the wrong sandbox and egress history.

   **Resolve:** synchronize record reading, copying, and removal per key, or use immutable publication generations with reader protection. Removal must target the rejected generation. Add a deterministic overlapping-run test that pauses between record reading and copying and distinguishes publishers even when their bytes match.

   Confidence: high in the interleaving; its occurrence depends on an adoption failure initiating removal.

2. **packages/conformance/src/registry/install-reuse.ts:73 — factually wrong — medium — The four assertions do not establish the full capabilities their names and titles claim.**

   These are meaningful tests, but each admits realistic regressions:

   | Assertion and location | Broken implementation that can still pass | Harmless change that can fail it | What would resolve the gap |
   |---|---|---|---|
   | Reuse, **line 73** | Record `baseLockfileSha256` and `lockfileDiff` from the publisher and reuse them unchanged. These runs use the same base, and the assertion checks neither field. | Change the stand-in installer’s sandbox image without changing the image-based counting convention at line 46: installations cease to be counted correctly. | Reuse identical install inputs over two different bases; assert both base-relative fields. Count actual installer invocations through an explicit test hook. |
   | Store isolation, **line 93** | Replace the adoption copy with hard links to stored files. Reading alone leaves the store unchanged, and mount source paths remain outside it, so this test does not detect shared writable file identities. | Add a harmless housekeeping entry under the store: `storedInstall` at line 64 requires exactly one directory entry. | Modify a dependency file through the consumer’s writable tree, verify the stored bytes remain unchanged, then run another consumer. Locate entries by key rather than directory cardinality. |
   | Key mismatch, **line 116** | Remove image, steps, environment, or manifest contents from key construction. Only the lockfile changes here. Indeed, removing lockfile contents from the key alone can also pass: `storedFor` independently rejects the different lockfile hash and forces installation. | Refactor the stand-in installer’s image as above; a real fresh installation can be counted as zero. | Vary each key input independently, holding the others fixed. Assert distinct cache entries and subsequent reuse of each, not merely a fresh-install count. |
   | Damaged entry, **line 153** | Delete installer identity validation in `storedFor`, retaining only the lockfile-hash check and tree-digest check. Both corruption cases still fail adoption as expected, while an entry describing another installer can be accepted. | Change the valid stand-in package’s formatting or implementation: line 149 hard-codes its exact JavaScript text. | Independently damage each validated record field, remove the record or trees, and inject copy/read failures. Compare replacement output with a fresh-install control. Add the overlapping-publication case above. |

   The hard-link mutation concerns a regression in runtime copying, not an attacker supplying a trusted sandbox provider. It is precisely the kind of loss of isolation this assertion should detect.

   None of these four assertions is wholly tautological. They exercise observable behavior and reject some broken implementations. The narrower issue is that deleting important parts of the claimed protections need not make them fail.

   Confidence: high for the explicit field and key omissions. The hard-link regression’s ultimate reach into a task depends on the omitted `placeDependencyTrees` implementation; the assertion itself does not test that reach or independent file identity.

**Mechanisms that appear sound within the supplied source**

- **packages/api/src/install.ts:235:** adoption hashes the private copy before accepting it. Replacing the shared entry with different bytes during copying should produce a mismatch or an exception, followed by a fresh install.
- **packages/api/src/install.ts:247:** adoption exceptions clear the candidate record. They do not directly turn an unverifiable copy into success.
- **packages/api/src/install.ts:238:** successful adoption recomputes base-relative facts against the consuming run’s base.
- **packages/api/src/install.ts:257:** the consumer directory becomes visible through rename after its record is written. Publication similarly stages its copy and record before renaming.
- **packages/vault/src/local/vault.ts:603:** `madeInRun` receives runtime string and run-ID validation. The added tests reject omission and traversal-shaped values.

The directory-enumeration catch in the test helper is also fail-closed: its empty fallback subsequently throws. Publication failure is intentionally best-effort; keeping the already-made local install is not acceptance of an unverified cached install.

**Language and configuration boundaries**

`JSON.parse(...) as Partial<StoredInstall>` at **install.ts:201** supplies no runtime validation. Here, explicit comparisons perform the substantive validation. JSON `null` causes destructuring to throw, but the surrounding adoption catch rejects it.

The cast in `ownRecord` at **install.ts:180** is weaker: it trusts a local record without validating its shape or rehashing its trees. Under the stated threat model, I cannot call that an attacker bypass without demonstrating that a task can write that directory. Likewise, casts, declaration merging, or module augmentation in task source do not modify the trusted runtime merely by existing.

**Framing and limits**

The adversarial framing is appropriate: cross-run reuse turns a producer’s install into another run’s trusted input. Provenance requires publication identity as well as matching bytes.

However, this bundle does not include `inputFiles`, `runInstall`, `installedDigest`, `dependencyTrees`, or `placeDependencyTrees`. Consequently, I cannot establish that every install-affecting input is keyed, that symlink targets are safely handled, or that the final placed trees match the recorded digest. Those implementations are the next evidence needed—not grounds to invent a demonstrated cache-poisoning exploit.