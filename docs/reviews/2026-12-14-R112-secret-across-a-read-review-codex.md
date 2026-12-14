BASE: reviewed/R31
HEAD: 4f11f0c6
packages/conformance/src/registry/scan-overlap.ts
987ec2f423a098e6b4efc6f792b568b9

I had no prior project context and performed no lookups. This review uses the supplied bundle; I did not execute tests.

1. **packages/api/src/scan.ts:451 — factually wrong — high — Deduplication can conceal an additional occurrence of an existing secret.**

   Construct a 20,000-byte file with no newlines. Let the existing secret’s complete rule match occupy offsets `[14980,15020)`. It is whole in the original second read but split by the overlap piece’s end at offset 15,000.

   Replace filler at `[9980,10020)` with another occurrence of the same secret. This occurrence crosses the original read boundary but is whole in the piece covering `[5001,15000)`.

   Both findings have the same path, line and fingerprint. The original reading finds only the existing occurrence; the second reading finds only the added occurrence. Taking the maximum count across readings reports **one occurrence before and after the addition**. A gate discounting the existing finding therefore has no additional finding to reject.

   The README acknowledges the counting limitation, but it affects the stated acceptance property, not merely presentation. Resolve this by preserving original byte spans or equivalent occurrence identities and deduplicating only findings for the same occurrence. Add a base/head regression using this construction. **High confidence in the count loss; the downstream comparison implementation is not included.**

2. **packages/api/test/scan.test.ts:629; packages/conformance/src/registry/scan-overlap.ts:55 — factually wrong — medium — The tests do not distinguish proving a piece’s bytes from proving only its path.**

   A realistic regression is to “optimize” `proof-pieces` into seed-only files at the piece paths, omitting the copied piece bytes. Every supplied overlap success case still works. The API refusal case still fails its probe as expected because its stand-in hides the *path*, independently of its contents.

   However, construct an ordinary file whose first overlap piece has application-signature bytes where the scanner recognizes a tar header—for example, its `ustar` marker at piece offset 257, corresponding to original offset 5,257. Put the secret across original offset 10,000. The original reads split the secret; the scanner stops on the piece. A seed-only probe nevertheless proves that path, allowing a clean result.

   The current byte-copying probe prevents this construction. The missing assertion means that protection can be removed while the shown tests pass. Add a byte-sensitive piece-refusal case, preferably against the pinned image, that passes its original-file proof but fails its piece proof. **High confidence in the testing gap; verify the exact tar fixture against the pinned image.**

3. **packages/api/test/scan.test.ts:610–611, 639 — a tradeoff I would have made differently — low — Tests reject harmless strengthening and restructuring.**

   The exact scan count and piece count reject implementations that add redundant coverage or reorganize proof passes while preserving detection and refusal. More concretely, the length-limit test requires the 5,001-byte `over.txt` match to remain undetected. Adding another shifted reading that catches it would fail the test despite preserving—and strengthening—the promised 5,000-byte guarantee.

   Resolve this by asserting required detections and byte-sensitive refusals. Treat detection beyond the supported limit as permissible, and reserve exact topology assertions for requirements that genuinely depend on that topology.

The following mechanisms appear sound under the supplied fixed-read model:

- `piecesOf` covers every internal first-reading boundary. The `[boundary − 4999, boundary + 5000)` interval contains every crossing match of at most 5,000 bytes. EOF itself needs no piece.
- Windowed files use the correct 9,999-byte stride, while whole files use 10,000.
- Counting original newlines before a piece and subtracting its synthetic leading newline gives the correct original line; clamping a match on that synthetic newline avoids mapping it before the represented content.
- The current piece probe copies the piece’s bytes before appending proof, and missing proof findings cause refusal.

I found no tautological check or demonstrated exception-to-pass path in the new code. Empty findings fail the positive assertion. The `CheckResult` cast supplies no runtime validation, but it does not bypass the expected-finding comparison; attacker-controlled runtime components and TypeScript execution are outside the stated threat model. The omitted helpers prevent assessing their exception or skip handling.

The adversarial framing is appropriate. It should explicitly include whether an added occurrence remains distinguishable from an existing occurrence: detecting a fingerprint somewhere is insufficient when acceptance discounts existing findings.