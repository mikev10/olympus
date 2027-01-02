# External review of R135, gemini, 2026-12-29

The external review of R135 (a sandbox network the Docker daemon refuses over its addresses is asked for again, a bounded number of times) and of the tooling change that rode in its range. The reply below is unedited; its findings are cited as gemini-1 to gemini-8 by the reply's own numbers. Triage: `2026-12-29-R135-network-asked-again-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. Google's Antigravity CLI, signed in to the maintainer's subscription, running `gemini-4-neon-medium` as an agent with no tools and every action denied, in a scratch home that was empty and a scratch work folder holding only the agent definition; the pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. The model name is the one the CLI's own stream gave, checked against the model asked for, not a name Google's API service reported. Input tokens: 25,087 against a floor of 15,417. Nothing billed.
- **Cross-family agreement:** gemini-1 (the paid-run script's `--approved` override) was raised by codex too, as codex-1 and codex-2; gemini-5 (`release` with no hold) as codex-6. gemini-2, gemini-3, gemini-4, gemini-6, gemini-7 and gemini-8 were raised by gemini alone.
- **Date:** 2026-12-29
- **Bundle:** `2026-12-29-R135-network-asked-again-review-bundle.txt`, SHA-256 `3e22209910bd3a4518932538e9724f268a37ae5658fb4bbad0ddcfce82329a11` (the manifest's `bundleSha256`), base `9a0e97e1` (`reviewed/R50`), head `5748a1ed` (the R135 branch tip after ship). It held every changed file of the range as a function-context diff or whole: the R135 change to `packages/sandbox` (docker.ts, proxy.ts, relay.ts, the new test/network.test.ts), its changeset, and the tooling change D-TOOLING-48 that rode in the range (`scripts/paid-run.ts`, its test, and two skills). `docs/decisions/`, `docs/plan/` and `docs/reviews/` were excluded and named in its header. Prompt: `2026-12-29-R135-network-asked-again-review-prompt.txt`.
- **Citations:** line numbers are positions in the bundle's new-side diffs, not located repository lines; each was found again in the repository before a verdict.
- **Prior context and lookups:** the reviewer stated none of either. A self-report, not independently verifiable.
- **Coverage, and any gap:** items 1 (gemini-1, gemini-2), 2 and 3 (gemini-4, gemini-5), 4 (gemini-7), 6 and 7 answered. Item 5 (configuration satisfied without effect) came back with nothing named.

---

reviewed/R50
5748a1ed
scripts/test/paid-run.test.ts
689fe34abd5ed86cc898c81ea3e845a8

Prior context: none. Lookups performed: none.

### Findings

1. **`scripts/paid-run.ts:182,205,238` — factually wrong (under the stated threat model) — high** — Under the stated threat model ("a second session... controls the arguments it passes to the script"), `--approved` is an unauthenticated CLI flag (`(values.approved ?? '').trim() !== ''`). A second session can (a) run `status` to read the holding PR number `<n>`, run `release --pr <n> --approved "x"` to drop another session's hold without its token (with no audit entry written anywhere), and then acquire its own hold to merge or start a paid run; or (b) run `reserve --pr <n> --unit <id> --kind label --approved "x"` to start a paid run past the $8.00 weekly cap.
   - **Resolution:** Either document explicitly that `--approved` is a cooperative guardrail rather than a security boundary against an adversarial caller (see Framing below), or move override authorization out of the caller's argv (e.g., an out-of-band maintainer-signed/interactive confirmation or a separate maintainer-only command/TTY check). At minimum, record `release --approved` events in the ledger or an audit log so an unapproved override leaves a trace.

2. **`packages/sandbox/src/local/docker.ts:346-350` — factually wrong — high** — `pauseFor` calls `setTimeout(done, ms).unref()` on a timer that `createSandboxNetwork` actively `await`s (line 406). In a Node.js process with no other ref'd handles (e.g., a one-shot CLI provisioning a sandbox before starting a server), once `docker network create` and `docker network rm` exit there are zero ref'd handles left on the event loop; `.unref()` lets Node exit immediately instead of waiting to retry or throwing. In a standard async entrypoint this exits with code `0` (turning a refused/in-progress network creation into a silent success), skips `catch`/`teardown` in `startProxy`/`startRelay`, and leaks `names.internal` if `names.outbound` was the network that hit the overlap. `packages/sandbox/test/network.test.ts` never catches this because Vitest keeps ref'd handles open.
   - **Resolution:** Remove `.unref()` from `setTimeout(done, ms)` in `pauseFor`.

3. **`scripts/paid-run.ts:232-234` — unclear — medium** — `const continues = kind === 'rerun' && values.token !== undefined;` allows `reserve --pr <n> --unit <id> --kind rerun` *without* `--token` to fall through to `take(...)` when no hold exists, creating a new hold, printing a new token, and recording a `rerun` line in the ledger. This contradicts the script's own synopsis (`scripts/paid-run.ts:7`: `reserve ... --kind rerun --token <token>`) and `SKILL.md` (a rerun runs under the hold the label's reserve took), and is asymmetric with passing an expired/released token (which exits 3).
   - **Resolution:** Require `values.token !== undefined` when `kind === 'rerun'` (throwing `Refusal(1, USAGE)` if omitted), or if standalone reruns without a prior hold are intended, update the synopsis and add a test for it.

4. **`packages/sandbox/test/network.test.ts:48,224-255` — unclear — medium** — Two test-fidelity gaps in the stand-in daemon and integration tests:
   - **Tautological read-back mock (`network.test.ts:48`):** `StandInDaemon.answer` handles `network inspect` by unconditionally returning `this.shown` without checking whether the inspected network exists in `this.networks` or validating the `--format` template. A broken Go template or an inspect against the wrong network name still passes.
   - **Real wall-clock sleeps in integration tests (`network.test.ts:225,237,250`):** Because `ProxyOptions`/`RelayOptions` do not accept a `pause` hook, the `startProxy`/`startRelay` tests sleep for real `NETWORK_ASKING_PAUSE_MS` (1s per retry). A harmless increase to `NETWORK_ASKING_PAUSE_MS` or `NETWORK_ASKINGS` will cause these tests to hit Vitest's timeout (5s default on lines 225 and 237; 10s on line 250). Additionally, these integration tests only inject `OVERLAP` on `names.outbound`, never `names.internal`, and `network.test.ts:213-220` asserts exact CLI flag order via `toStrictEqual`, so a harmless flag reordering would fail it.
   - **Resolution:** Have `StandInDaemon`'s `network inspect` verify `this.networks.has(name)` and check the expected `--format` string; assert internal-network overlap retry in `startProxy`/`startRelay`; use fake timers (`vi.useFakeTimers`) or a testable pause hook for the integration tests; assert flag presence rather than strict positional order where Docker treats flags as unordered.

5. **`scripts/paid-run.ts:202-206` — unclear — low** — `release` short-circuits with `if (!existsSync(path)) { console.log('nothing was held'); return; }` before taking `locked()` and before checking `--token` or `--approved`. Calling `release --pr 6` with neither `--token` nor `--approved` exits `0` when no hold exists instead of `1` (usage error), unlike `check --pr 6` (line 196). It also produces inconsistent exit codes if a hold is released concurrently between `existsSync` and `locked`: `--approved` exits `0` while `--token` exits `3`.
   - **Resolution:** Validate that at least one of `--token` or non-empty `--approved` was supplied before the `!existsSync(path)` check (exiting `1` otherwise), and decide whether releasing a vanished hold with `--token` should consistently exit `0` or `3`.

6. **`packages/sandbox/src/local/docker.ts:329,406` — a tradeoff I would have made differently — low** — `NETWORK_ASKING_PAUSE_MS` is a fixed `1000` ms with no jitter. Under the exact concurrency condition this unit addresses (multiple sandboxes provisioning concurrently and colliding on Docker's IPAM allocator), two colliding callers both sleep 1000 ms and retry in lockstep, increasing the chance of colliding again on attempt 2 and 3.
   - **Resolution:** Add small random jitter (e.g., `NETWORK_ASKING_PAUSE_MS` ± 250 ms or `500–1500` ms) to the default `pauseFor` delay.

7. **`packages/sandbox/src/local/docker.ts:419` — unclear — low** — `JSON.parse(config) as Array<{ Gateway?: unknown }>` is an unchecked type assertion (pre-existing). Non-array JSON (`null`, `{}`) fails closed via the `catch` block (`gateways = ['unreadable']`), which is safe, but if an entry's `Gateway` were present as a non-string value, `typeof c.Gateway === 'string' ? c.Gateway : ''` silently coerces it to `''` (no gateway). Docker's `IPAMConfig.Gateway` is a Go `string`, so this is low risk, but failing closed on `c.Gateway !== undefined && c.Gateway !== ''` is stricter.
   - **Resolution:** Treat any `c.Gateway !== undefined && c.Gateway !== ''` as a present gateway rather than coercing non-strings to `''`.

8. **`scripts/paid-run.ts:141-143` — a tradeoff I would have made differently — low** — Treating `EPERM` identically to `EEXIST` in `locked()` handles Windows pending-delete races, but a genuine permission error on `dir` will spin for 5 seconds and exit `3` with a misleading message claiming `paid-run-lock` has been held by another process.
   - **Resolution:** On `EPERM`, check whether `lock` exists (or report the underlying `EPERM` if the file does not exist after the wait) so genuine permission errors are not misreported as a stale lock.

---

### Mechanisms Assessed as Sound

- **Retry scoping and `created` accounting (`packages/sandbox/src/local/docker.ts:392-410`):** Only `networks have overlapping IPv4` is retried, bounded strictly to `NETWORK_ASKINGS` (3), and every other error rethrows after 1 asking. `created.push(name)` runs only after `run(create)` succeeds and before `network inspect`, so a refused create is never counted as made, while a created-but-unisolated internal network is always registered for caller teardown.
- **Refused-attempt cleanup (`packages/sandbox/src/local/docker.ts:438-446`):** `removeRefused` runs after every overlap refusal (including the final one) and aborts immediately with both errors on any removal failure other than `No such network|not found`, preventing retries over a network that may still exist.
- **Internal vs. outbound isolation (`packages/sandbox/src/local/docker.ts:386-430`, `proxy.ts:323-324`, `relay.ts:1341-1342`):** `kind` defaults to `'internal'` (fail-safe), applies `--internal` and `ISOLATED_GATEWAY`, and runs the `network inspect` read-back after retries on every internal network. Both `startProxy` and `startRelay` route outbound bridges through `createSandboxNetwork(..., { kind: 'outbound' })` under their existing `try/catch -> teardown` cleanup.
- **Hold atomicity, token hashing, and lock serialization (`scripts/paid-run.ts:118-169,217-248`):** Storing `sha256(token)` instead of the raw token prevents passive readers (`status` or reading `paid-run-hold.json`) from recovering the token. Atomic hold creation (`wx` temp file + `linkSync` + `unlinkSync`) prevents half-written reads. Serializing `release`/`hold`/`reserve` under `locked()` closes the TOCTOU window between `week()` and `appendFileSync()` on concurrent reruns, `reserve` unlinks a newly taken hold if the cap check or ledger write fails, `week()` fails closed on malformed or unknown-kind ledger lines, and `rerun --token` verifies `held.for === 'a paid run'`.
- **Greek-name invariant:** No Greek names appear in identifiers, string literals, paths, or config keys across the changed code and tests. (The package names `olympus-ai` / `@olympus-ai/sandbox` appear only in the changeset frontmatter.)

---

### Assessment of the Framing

- **For `scripts/paid-run.ts`:** The adversarial framing ("another session... controls the arguments it passes to the script") is the wrong question for this code. Because `--approved` is an unauthenticated CLI argument in the caller's own argv, the script cannot enforce its invariants against a motivated caller that controls its arguments — it is a **cooperative coordination guard** for well-behaved sessions following `SKILL.md`. The more useful question is: *How can cooperative sessions (or a crashed/interrupted session) race, deadlock on a stale lock, misuse a subcommand without a clear refusal, or leave the hold and ledger inconsistent?*
- **For `packages/sandbox/src/local/docker.ts`:** The adversarial framing is appropriate for the isolation invariants (default deny, fail closed, read-back, no phantom `created` entries), but an adversary controlling only peer workloads on the same Docker daemon cannot forge `networks have overlapping IPv4` on unrelated errors or bypass `--internal`/`ISOLATED_GATEWAY`. The highest-value questions for this change are **lifecycle and concurrency failure modes** under load — such as event-loop liveness during the retry pause (`.unref()`), lockstep retry collisions without jitter, and what a client-side `dockerCli` timeout leaves behind if the daemon completed `network create` after the CLI timed out.
