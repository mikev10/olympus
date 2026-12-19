# External review of R120, codex, 2026-12-18

The external review of R120 (what each audit's tool asks its advisory host
after an error, a rate limit and a redirect), from the Codex family. The
triage of this review and the Gemini family's is
`2026-12-18-R120-audit-after-an-error-triage.md`.

## Source

- **Reviewer:** gpt-6-astra. Family: codex. A headless `codex exec` run
  under a read-only sandbox, with recorded approval policy `never`, in an
  empty scratch working directory and a scratch config home holding only
  `auth.json`, with an environment of `CODEX_HOME` alone; the pre-run
  listing of both is the manifest's `cleanRoom`.
- **Cross-family agreement:** codex-3 pairs with gemini-5. Raised by codex
  alone: codex-1, codex-2.
- **Date:** 2026-12-18
- **Bundle:** `2026-12-18-R120-audit-after-an-error-review-bundle.txt`, SHA-256
  `083981145937fdee7bb64fc27a30df8b0ef878259564f46ab1918849480f03c9` (the
  manifest's `bundleSha256`), base `7ae930cf` (`reviewed/R116`), head
  `1cca211b` (the unit branch when the review was requested). It held every
  changed file outside `docs/decisions/`, `docs/reviews/` and `docs/plan/`:
  new files whole, modified files as function-context diffs. Prompt:
  `2026-12-18-R120-audit-after-an-error-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had no prior project
  context and made no external lookups, that an attempt to list local files
  was blocked, and that it did not check the bundle's hash or run a test. A
  self-report, not independently verifiable.
- **Coverage, and any gap:** findings answer items 1 and 5; item 2 is
  answered for the clean-answer control alone; items 3, 4 and 6 are answered
  with what it found sound; item 7 called the framing useful and too strong
  if read as covering more than the listed targets and faults.
- **Citations:** line numbers are positions in the bundle, hints and not
  repository locations; each was located in the code at triage.

---

BASE: reviewed/R116  
HEAD: 1cca211b  
packages/conformance/src/registry/i5.ts  
8fef22fddc260b27d68cba73430da3d6

I had no prior project context and performed no external lookups. I reviewed the bundle supplied in the prompt. A local file-listing attempt was blocked; I did not independently verify the file’s SHA-256 or execute tests.

1. **packages/conformance/src/registry/audit-requests.ts:403 — factually wrong — high — JSON normalization can conceal additional transmitted repository data.**  
   `canonical` parses bodies before comparing them, discarding duplicate object keys. After the initial fault, npm’s quick request could contain `"name":"private repository contents","name":"target"` alongside all the expected fields. The stand-in receives both values, but `JSON.parse` retains only `"target"`, so `judgeAsked` accepts the request. `blindSpots` does not exercise this: its replacement body changes the parsed value.

   **Resolve:** Reject duplicate JSON keys before normalization, and add an altered-observation check containing an extra, shadowed value. If the intended guarantee covers transmitted bytes rather than JSON values, define and check that stronger boundary explicitly. Confidence: high.

2. **packages/conformance/src/registry/audit-errors.ts:143 — factually wrong — medium — The tree-bearing npm fallback is never itself faulted.**  
   All three version-2 cases fault only the initial bulk request; the quick endpoint always returns a successful report. The exhaustive cases use the other target, whose fallback body lacks the dependency tree.

   A tool change that, **when a tree-bearing quick request fails**, retries at another path or adds repository contents to its next body would pass this matrix. The same applies to parsing a failed tree-bearing fallback as clean. None of those branches executes here.

   **Resolve:** Exercise faults at the quick endpoint for the tree-bearing target, including redirects and repeated failures. A per-endpoint fault selector would also let bulk fail first and quick subsequently receive a different fault. Confidence: high.

3. **packages/conformance/src/registry/audit-errors.ts:96 — a tradeoff I would have made differently — low — Expected container metadata depends on the test runner’s architecture.**  
   The expected quick-request body uses `process.arch`, which describes the process running conformance, not necessarily the Docker container. An ARM runner using an AMD64 Docker daemon or emulated image can fail despite the tool transmitting the correct architecture.

   **Resolve:** Derive architecture from the selected container platform through the trusted provider, while retaining an independent check of the actual request body. Confidence: high about the mismatch mechanism; whether supported execution environments permit it is not shown.

Several mechanisms are sound within their stated scope:

- `judgeAsked` checks unexpected rows and exact multiplicities, with bounded exceptions for raced requests. Removing an ordinary expected request does not silently pass.
- The runtime stack comparison catches removed, added, or duplicate auditor stacks. It does not rely solely on TypeScript’s `Record` declaration.
- Worker exceptions become failures through `Promise.allSettled`; missing observations are explicitly rejected. I found no exception-to-pass path in that execution loop.
- The existing successful-response assertion retains its previous checks after extraction into `nightlyAudit` and `unseen`. I found no demonstrated weakening from that extraction.
- The clean-answer control exercises the product and rejects a parser that simply invents the known finding for every response. It is not tautological.

I found no concrete bypass attributable solely to casts, `unknown`, declaration merging, or generic erasure in the reviewed mechanism. The `blindSpots` checks test the judges, rather than independently proving product behavior; that is useful but limited.

The adversarial framing is useful for testing the observation boundary—especially the duplicate-key construction. It is too strong if interpreted as proving arbitrary controlled images behave correctly outside these fixtures. This is a finite behavioral regression assertion. Its defensible claim should identify the targets, fault sequences, and representation of request bodies it actually covers.