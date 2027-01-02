# External review of R135, codex, 2026-12-29

The external review of R135 (a sandbox network the Docker daemon refuses over its addresses is asked for again, a bounded number of times) and of the tooling change that rode in its range. The reply below is unedited; its findings are cited as codex-1 to codex-7 in the order the reply lists them. Triage: `2026-12-29-R135-network-asked-again-triage.md`.

## Source

- **Reviewer:** gpt-6-sol. Family: codex. A headless `codex exec` run under a read-only sandbox, with recorded approval policy `never`, in an empty scratch working directory and a scratch config home holding only `auth.json`, with an environment of `CODEX_HOME` alone. The pre-run listing of both is the manifest's `cleanRoom`. Input tokens reported by the Codex process: 35,127 against a floor of 15,417.
- **Cross-family agreement:** codex-1 and codex-2 (the paid-run script's `--approved` override) were raised by gemini too, as gemini-1; codex-6 (`release` with no hold reports success) as gemini-5. codex-3, codex-4, codex-5 and codex-7 were raised by codex alone.
- **Date:** 2026-12-29
- **Bundle:** `2026-12-29-R135-network-asked-again-review-bundle.txt`, SHA-256 `3e22209910bd3a4518932538e9724f268a37ae5658fb4bbad0ddcfce82329a11` (the manifest's `bundleSha256`), base `9a0e97e1` (`reviewed/R50`), head `5748a1ed` (the R135 branch tip after ship). It held every changed file of the range as a function-context diff or whole: the R135 change to `packages/sandbox` (docker.ts, proxy.ts, relay.ts, the new test/network.test.ts), its changeset, and the tooling change D-TOOLING-48 that rode in the range (`scripts/paid-run.ts`, its test, and two skills). `docs/decisions/`, `docs/plan/` and `docs/reviews/` were excluded and named in its header. Prompt: `2026-12-29-R135-network-asked-again-review-prompt.txt`.
- **Citations:** line numbers are positions in the bundle's new-side diffs, not located repository lines; each was found again in the repository before a verdict.
- **Prior context and lookups:** the reviewer stated it used no prior context and made no lookups, and that a local file-presence check was blocked. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 (codex-1, codex-2), 2 (codex-5), 3 (codex-3, codex-4), 6 and 7 answered. Items 4 (language escape hatches) and 5 (configuration satisfied without effect) came back with nothing named.

---

BASE: reviewed/R50  
HEAD: 5748a1ed  
scripts/test/paid-run.test.ts  
689fe34abd5ed86cc898c81ea3e845a8

Prior context: none used. Lookups: none; a local file-presence check was blocked, so this review uses the complete bundle supplied in the prompt.

- [scripts/paid-run.ts:205](scripts/paid-run.ts:205) — **factually wrong** — **high** — A second session that knows the pull request number can run `release --pr 6 --approved "left behind"` and remove a hold whose token it lacks. The script checks only that the words are nonempty. Require authorization the other session cannot supply, or describe `--approved` as an unrestricted manual override rather than token protection.

- [scripts/paid-run.ts:238](scripts/paid-run.ts:238) — **factually wrong** — **high** — The same session can reserve past the weekly cap with any nonblank `--approved` value. The cap therefore does not hold against a party that controls script arguments. Enforce approval outside that party’s control, or narrow the cap claim to ordinary invocations.

- [packages/sandbox/src/local/docker.ts:398](packages/sandbox/src/local/docker.ts:398) — **unclear** — **medium** — A create request can reach the daemon, make a network, then lose its CLI response or time out. That error is thrown without removal; the name never enters `created`, so caller teardown cannot remove it. Confidence: medium; this depends on how `dockerCli` reports a lost response after daemon commit. Check that case and reconcile the network name after any uncertain create result.

- [packages/sandbox/src/local/docker.ts:335](packages/sandbox/src/local/docker.ts:335) — **unclear** — **medium** — `not found` need not mean the *named network* is absent. If removal fails because a bridge or endpoint is “not found” while the network object remains, the code accepts the error and asks for the network again. Confidence: medium; verify the daemon’s nested removal errors. Match a target-network absence specifically, or inspect the name before retrying.

- [packages/sandbox/test/network.test.ts:127](packages/sandbox/test/network.test.ts:127) — **factually wrong** — **low** — The pause assertion compares against the production constant it is meant to check, while substituting an instantaneous pause. Setting the production pause to zero would pass this assertion. Assert the required 1,000 ms independently and exercise the real timer in one bounded test.

- [scripts/paid-run.ts:202](scripts/paid-run.ts:202) — **a tradeoff I would have made differently** — **low** — `release` reports success when the hold file is missing, even with an invalid token. That is a successful command without proof that this session held anything. Refuse when a release was requested for an absent hold.

- [.changeset/r135-network-asked-again.md:2](.changeset/r135-network-asked-again.md:2) — **unclear** — **low** — If “Greek names never appear in config keys” is literal, the new `olympus-ai` package keys violate it. Clarify whether established package identifiers are exempt; otherwise the keys need renaming.

The internal create arguments and read-back check remain meaningful, and a recognized overlap is retried a bounded number of times with cleanup attempts. The paid-run lock serializes ledger changes, and the token hash blocks ordinary tokenless reruns. The adversarial framing fits the network question; for the paid-run script, its unrestricted `--approved` argument makes the stated adversary stronger than the hold and cap can exclude.