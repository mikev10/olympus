# Triage of the external reviews of R107, 2026-12-12

Reviews: `2026-12-12-R107-audit-requests-by-path-review-codex.md` (gpt-6-astra, outcome `counted`, 34,757 input tokens against a floor of 14,887) and `2026-12-12-R107-audit-requests-by-path-review-gemini.md` (gemini-4-neon-medium through the subscription, outcome `counted`, 24,251 against 14,887). Each reply's SHA-256 matched its manifest's `replySha256` before its header was added. Neither family was rerun.

**Counts.** codex: 6 findings; 5 hold in whole or in part and were fixed (codex-1, codex-3, codex-4, codex-5, codex-6), 1 holds and is recorded as a known limit (codex-2), 0 do not hold. gemini: 7 findings; 5 hold in whole or in part and were fixed (gemini-1, gemini-2, gemini-3 second half, gemini-5, gemini-6, gemini-7), 1 does not hold (gemini-4), and gemini-3's first half does not hold. Three mechanisms were raised by both families: requests the stand-in never recorded (codex-1, gemini-1), the applied allowlist left unchecked (codex-5, gemini-3), and the seed keyed to the exact command (codex-6, gemini-5).

Every finding was checked against the cited code by a verifier given the finding and the files and nothing of the author's reasoning; its answer is cited below as evidence, and where a run could settle a finding, a run did.

| Finding | Restated | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| codex-1 | A request whose body is aborted is never recorded; an extra tunnel hides in the deduplicated proxy check | codex, gemini (gemini-1) | holds | fixed (Fix A) |
| gemini-1 | A client that does not trust the run's CA fails TLS at the stand-in unseen; the proxy allows any port | gemini, codex (codex-1) | holds | fixed (Fix A) |
| gemini-2 | Request bodies are discarded, so a malformed or exfiltrating advisory query still gets the canned answer | gemini | holds for bodies; headers not taken | fixed for bodies (Fix A) |
| codex-4 | The seeded check accepts any message naming the seed, so a second unexpected request on the same side passes | codex | holds | fixed (Fix B) |
| codex-6 | The seed is keyed to the exact command, so a harmless wrapping skips it, and the failure says nothing of why | codex, gemini (gemini-5) | holds in part: not silent, but misleading | fixed (Fix B) |
| gemini-5 | Same as codex-6; also the git seed names its CA itself | gemini, codex (codex-6) | as codex-6; the second part is fact and deliberate | fixed (Fix B); second part no change |
| codex-5 | The applied allowlist is not checked, so an unused extra host passes | codex, gemini (gemini-3) | holds | fixed (Fix C) |
| gemini-3 | (a) `.find` sees only the first dependency-audit egress entry; (b) as codex-5 | gemini | (a) does not hold; (b) holds | (a) rejected; (b) fixed (Fix C) |
| codex-3 | The wrapper overwrites any CA variable the product sets | codex | holds in part: no product variable exists today | fixed (Fix C) |
| gemini-6 | A wrong comment; the stand-in leaks on a readiness timeout; a failed network connect or disconnect leaks the sandbox | gemini | holds | fixed (Fix D) |
| gemini-7 | `provider` silently overrides `refuseEgress` in the rig | gemini | holds | fixed (Fix D) |
| codex-2 | Only the success path is exercised: requests a tool makes after an error, a rate limit or a redirect are not | codex | holds | known limit (D-R107-06) |
| gemini-4 | The trust directory is 0700, so a sandbox under another uid cannot read it | gemini | does not hold | rejected |

## codex-1 and gemini-1: what the stand-in never recorded

**Checked.** The stand-in logged a request only on `end` (`audit-requests.ts`, the old `STAND_IN_SOURCE`), handled no `tlsClientError` or `clientError`, and the proxy check compared a set of verdict-and-host pairs, so one tunnel more changed nothing. The proxy tunnels to any port on a granted host (`proxy.ts`, `portOf` and the `CONNECT` handler), and records the tunnel before connecting. All confirmed by the verifier.

**Consequence.** A request made by a client that does not trust the run's CA, or one cut short, could happen without failing the assertion, so long as its caller swallowed the error. The audit's own requests could not hide this way: a tool that failed TLS would leave the stand-in asked nothing, which already failed.

**Fix A.** The stand-in records each request when it arrives and its body when it completes, every connection it accepts, and every handshake that fails. The judgement fails on a failed handshake, on bytes the HTTP parser refused, on a request that never completed, and where the proxy's tunnels to the host and the connections the stand-in accepted differ in number, which also catches a tunnel to another port. Its readiness is read from its own log, since a probe would be a connection the proxy never tunnelled. A third seeded run per auditor makes the seeded request from the same client with no CA, after the audit: the judgement must name the failed connection, and with it set aside the rest must judge clean. The old stand-in could not pass that run: it logged nothing for a failed handshake. Run: the entry passed, all sixteen audits. Two of Node's own reports were narrowed on the way, each shown by a run: a reset is a client hanging up, and a failed handshake is also reported as a client error, so only an `HPE_` code is judged as bytes that were not a request.

## gemini-2: what the advisory request sends

**Checked.** The stand-in drained bodies with `q.resume()` and answered by host, method and path. Confirmed.

**Fix A.** The advisory request's body, decompressed where sent compressed, must equal its query for the target's one pinned package (`{"minimist":["1.2.5"]}` for npm and pnpm, the OSV batch query for uv and pip), compared as JSON with its keys in order; every request after the answer must send no body. Headers were not taken: which headers a tool sends varies with its version and platform, and a header check would fail on a harmless image update, the pressure the review itself warns of.

## codex-4: the seeded check is a match on a message

**Checked.** `judge` built one message per side holding the whole list, and the seeded check needed one message that started with the side and contained the seeded path. Confirmed: a second unexpected request on the same side would sit inside that message.

**Fix B.** The seeded check is structural: exactly one recorded request is for the seeded path, it is on the side it was seeded, the judgement names it, and with that request and its connection set aside the remainder judges clean.

## codex-6 and gemini-5: the seed keyed to the command

**Checked.** The seed runs when the command equals the auditor's declared invocation; the nightly job passes exactly that today (`api/src/nightly.ts:469`). A wrapped command would skip the seed. Not silently: the seeded check would fail. But its message would list the judgement and not say the seed was never made. The git seed passing its CA by `-c http.sslCAInfo` is a fact and deliberate: git reads neither variable the wrapper sets.

**Fix B.** The wrapper records whether the seed was made, and a seeded run whose seed was not made fails saying so, naming the command the nightly job ran. The trigger stays the declared invocation: it is how the audit's command is told from anything else run in that sandbox, and a wrapping that changes it is a change the run should stop on and name.

## codex-5 and gemini-3: the grant itself

**Checked.** The wrapper checked that the sandbox's egress was an allowlist and not which hosts it named. Confirmed. gemini-3's first half does not hold: the nightly job pushes one `dependency-audit` egress entry, from its one audit (`api/src/nightly.ts:386`), and the scanners' entries carry their own kinds.

**Fix C.** The wrapper refuses an audit sandbox whose allowlist is not exactly the auditor's advisory host, before provisioning it, and the refusal fails the run naming the hosts.

## codex-3: a CA variable the product sets

**Checked.** The wrapper's environment lets its trust variables win. Holds in part: the nightly job sets neither today, so nothing is masked now.

**Fix C.** The wrapper refuses an exec whose environment already names `npm_config_cafile` or `SSL_CERT_FILE`, rather than overwrite it, so a product that starts setting one fails this run and has to be looked at.

## gemini-6 and gemini-7: leaks, a comment, and the rig

**Checked.** All confirmed: the comment said the stand-in starts on no network, and `docker run` without `--network` joins the default bridge; the stand-in started before the `try` that removes it; a failed `network connect` left the provisioned sandbox; a failed `network disconnect` skipped `destroy`; and `withNightly` took `provider` over `refuseEgress` without a word.

**Fix D.** The comment now says what is true: the stand-in starts on Docker's default bridge, where no sandbox is. Starting it on no network was tried and refused by Docker, which will not connect a container on `none` to another network. It starts inside the `try`; a failed connect destroys the sandbox before rethrowing; destroy runs whether or not the disconnect succeeded, and a failed disconnect still fails the run; and the rig refuses `provider` together with `refuseEgress`.

## codex-2: only the success path

**Checked.** Every request the captured answers name is answered 200. Holds: what a tool asks after a 429, a 5xx or a redirect from the real host is not exercised. R87's run covers the case where the host is refused outright; nothing covers an error answer.

**Outcome.** A known limit, D-R107-06. The assertion's claim is scoped in its title to what a tool asks of the host's answers as captured. No open unit owns error answers. Recommended: an issue for the next backlog amendment to place, for a stand-in that also answers each advisory request with an error and holds each tool to what it asks then.

## gemini-4: the trust directory's mode

**Does not hold.** The real-daemon rig runs the audit's sandbox as the test runner's own uid and gid (`conformance/src/registry/nightly.ts`, `HOST_USER`, passed as `workspaces.user`; the provider runs `docker run --user uid:gid`), so the directory's owner is the sandbox's user. No change.

## Framing (item 7)

Both families said the adversarial framing asks more than a captured-answer fixture can prove: what pinned tools ask for these targets, these answers and this trust, not what any changed tool would ask of any real answer. That is right, and the assertion's title already limits its claim to the requests the stand-in answers. codex-2 is recorded on that basis. gemini's point about friction, sixteen real audits in one entry, is noted: the entry took about three minutes on this host with the third seeded run added (187 s, run alone).

## Fixes applied

- Fix A (codex-1, gemini-1, gemini-2): 71f85da
- Fix B (codex-4, codex-6, gemini-5): 4fc3bb4
- Fix C (codex-5, gemini-3, codex-3): c4ac292
- Fix D (gemini-6, gemini-7): 2426925

The unit's acceptance criteria were rerun after the last fix. The first full run, on bca72c1, failed once in this entry: one pip run saw a connection reset mid-handshake by osv-scanner's spare HTTP/1.1 connection, which the stand-in cannot tell from npm refusing the CA. The stand-in now speaks HTTP/2 as both hosts do (02b2603, D-R107-07). `node scripts/local-check.ts full` on 02b2603: nothing failed here; the 29 entries that need CI's paid suites were not run here and are not passed.
