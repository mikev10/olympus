# Decisions: backlog-after-r84 (amendment)

## Amendment: the backlog after R84

### D-A-BL-12: the audit's proof of contact becomes R87, and R87 takes #355

Confirmed by the maintainer on 2026-12-06, in R84's session. R84's triage
report recommended a unit for #355, taking the option that removes pnpm's
download from the audit's sandbox, and the maintainer asked for it as
recommended. D-A-BL-11 is the id of an amendment open at the same time (pull
request #357, which adds R85 and R86), so this one is 12 and its unit is R87.

- **Problem:** the nightly dependency audit counts a report only where the
  sandbox's proxy recorded a connection to the advisory host. For pnpm that
  host is also where corepack downloads pnpm from, so the connection is on
  record before `pnpm audit` asks for anything. The check that a clean
  report came from the advisory host is met by fetching the tool. Found by
  R84's external review (gemini-2, second part) and older than R84: pnpm
  10.18.3 was fetched from the same host.
- **Verified before deciding:** `reached` in `#audit`
  (`packages/api/src/nightly.ts`) is any connection to the advisory host
  whose verdict is not `refused`. `EgressConnection`
  (`packages/sandbox/src/types.ts`) holds a verdict, a host and a time, and
  no path. `PNPM_AUDITOR` (`packages/adapters/src/audit.ts`) runs
  `corepack <pinned pnpm> audit` in the Node image named by digest, with
  `registry.npmjs.org` as its advisory host; that image holds npm and no
  pnpm. Run during R84 in that image: corepack's download of pnpm goes to
  `registry.npmjs.org`. The npm auditor runs the npm already in the image.
- **Not verified:** whether `pnpm audit` makes any request to that host
  besides the advisory one once pnpm is already present; and which way of
  having pnpm present is strongest. Both are the unit's first step, run in
  the pinned image before anything is built.
- **Chosen:** one new unit, R87, M2, depending on R84, in the third group of
  the order to daily use. It owns #355. Its outcome is fixed here and its
  mechanism is not: the sandbox the audit runs in makes no connection to the
  advisory host except the audit's own, so a recorded connection means the
  advisory host was asked.
- **Rejected:** (a) having the proxy record the request path and requiring
  the advisory endpoint's: the proxy tunnels TLS and sees a host, not a
  path, and reading paths would mean terminating the audit's TLS. (b)
  Checking the report's package count against the lockfile's alone: it
  shows the report is about this tree, not that the host was asked; the
  unit may add it beside the fix. (c) Fixing it inside R84: it needs a
  change to an image or to how the audit's sandbox is provisioned, a gate
  path R84 did not declare. (d) After the publish: the publish says the
  nightly audit's clean report is evidence, and for pnpm one half of that
  evidence is met by something else.
- **Limit:** no construction is known that yields a clean pnpm report
  without the advisory request; the two that R84's review found are closed
  in R84. This unit closes the proof, not a known bypass.
- **Reverse:** remove R87's row and section, its mention in the third
  group, and the backlog section; #355 returns to having no unit.
