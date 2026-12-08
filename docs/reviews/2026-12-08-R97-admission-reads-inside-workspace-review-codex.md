BASE: reviewed/R85
HEAD: 85623ff
packages/conformance/src/registry/i5.ts
aa7f4b2f77bafedf95e5292f32416519

I have no prior project context. I performed no lookups or execution; this review uses the supplied bundle.

1. **`packages/conformance/src/registry/admission-reads.ts:176` — factually wrong — medium — The parity assertion does not protect the pre-check against blocking on a FIFO.**

   Restore the previous `readManifest` implementation shown in the diff: it resolves and checks containment, opens with `'r'`, then checks the handle’s type and size. All three assertions still pass: the FIFO case at line 140 exercises admission, and the parity cases contain no FIFO.

   On POSIX, a manifest path naming a FIFO without a writer then blocks the pre-check before it reaches `stat`. This is a concrete surviving regression, not an exploit of the current shared reader.

   **Resolution:** exercise the FIFO through `securityPrecheck` too, in a subprocess with a deadline and termination. The assertion itself needs to finish when the blocking-open regression occurs.

2. **`packages/conformance/src/registry/admission-reads.ts:131` — factually wrong — medium — The size assertions cannot establish the advertised fixed 1 MiB limit.**

   Change `WORKSPACE_FILE_MAX_BYTES` in `packages/api/src/workspace-file.ts:17` from 1 MiB to 8 MiB. All three assertions still pass: oversized inputs, boundary controls, and expected size messages derive from the changed production constant, including the parity fixture at line 175.

   An artifact of 2 MiB is now admitted despite the documented 1 MiB contract. The tests establish a boundary relative to whatever value production supplies, not the promised boundary.

   **Resolution:** independently assert that the exported limit equals `1024 * 1024`, and test that fixed boundary. This is a coupled oracle; the entire assertion is not tautological, because deleting the size comparison would still fail it.

3. **`packages/api/src/run.ts:542` — a tradeoff I would have made differently — medium — The per-file limit does not bound admission’s aggregate memory use.**

   Supply thousands of distinct spec paths to the same 1 MiB file: `spec.md`, `./spec.md`, `././spec.md`, and so on, or many committed internal symlinks. These avoid the raw-string duplicate check in `packages/api/src/validate.ts:260` and pass containment.

   `Promise.all` starts every read, and the returned `ReadArtifact[]` retains their separate byte arrays. Thousands of aliases therefore require gigabytes of allocations despite every file meeting the limit. The three assertions contain no multi-file resource-budget case.

   **Resolution:** impose an artifact-count and aggregate admitted-byte budget, with bounded read concurrency. Canonical-path deduplication helps with aliases but cannot replace an aggregate budget for distinct files.

   This is an availability concern, **not** a violation of the literal per-file 1 MiB rule. No aggregate protection is visible in the supplied admission code.

4. **`packages/conformance/src/registry/admission-reads.ts:75` — factually wrong — medium — Any failure to inspect the base counts as proof that no base exists.**

   `stat(...).catch(() => null)` turns permission errors and I/O errors into the same result as an absent base. If a regression leaves a base whose parent cannot be searched, this check passes without establishing absence.

   The adjacent state check handles this correctly: `recorded` accepts only the designated “no run state” error and rethrows everything else.

   **Resolution:** accept only an error establishing nonexistence; propagate other failures. This is a fail-open test oracle, not a demonstrated production admission bypass.

5. **`packages/conformance/src/registry/admission-reads.ts:135` — factually wrong — low — Harmless diagnostic changes fail the conformance assertions.**

   Change the reader’s explanation from `it is not a regular file` to `expected a regular file`, retaining the same refusal code, timing, and behavior. The directory and FIFO checks at lines 135 and 142 fail. Likewise, expressing sizes in units instead of raw decimal bytes fails line 148.

   **Resolution:** assert structured refusal reasons and numeric size fields. Keep exact prose expectations in presentation tests if wording is itself a contract.

The central production mechanism appears sound under the stated threat model. `workspace-file.ts:40` resolves both paths; lines 46–49 use a component-aware relative-path check, avoiding a naive sibling-prefix escape. Lines 51–65 inspect and read the same handle, reject nonregular and oversized files before allocation, and bound both allocation and reads by the inspected size. With concurrent workspace modification excluded, I found no concrete static symlink escape through this sequence.

`validate.ts:223` rejects both platforms’ absolute spellings, drive-relative spellings, and parent segments. Admission accumulates reader failures and refuses at `run.ts:562`; the shown pre-check wrapper translates reader failure into failure rather than success. The positive controls also mean these assertions are not satisfied by simply refusing everything.

I found no applicable TypeScript escape hatch. The casts shown do not let request data replace filesystem operations or trusted runtime components. Declaration merging, module augmentation, and forged in-process values would require authority expressly excluded here. The optional `O_NONBLOCK` lookup is not itself proof of a bypass on a supported host.

The framing is appropriate for filesystem containment, but it should distinguish **current exploits**, **surviving regressions**, and **aggregate resource limits**. Reverting only `overlayArtifacts` to its old unguarded read would also survive these assertions; under the expressly static-workspace assumption, however, that alone supplies no new escape after successful admission. Testing that second read’s independent protection would require a controlled mutation fixture, not an allegation that the excluded attacker can perform one.

Finally, the bundle omits the conformance runner and parts of the entry-point orchestration. I therefore cannot establish whether runner-level exceptions or skips become passes, or independently verify every claimed “before anything is recorded” ordering. The explicit error-swallowing case above is visible; broader claims would require that source.