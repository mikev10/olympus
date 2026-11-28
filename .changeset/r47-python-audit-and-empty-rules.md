---
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/core": minor
"@olympus-ai/vault": minor
"@olympus-ai/conformance": patch
---

The nightly sweep audits Python lockfiles, and a scanner with no rule is refused before it scans (R47, #120, #97).

- `uv.lock` and a hashed `requirements.txt` are audited by osv-scanner 2.2.2, pinned by digest, against `api.osv.dev`. `AuditStack` and the nightly record's audited stack gain `uv` and `pip`. The audit's sandbox holds the lockfile alone, so an `osv-scanner.toml` in the repository cannot suppress a finding, and a report that omits a package the lockfile pins is refused.
- `DependencyAuditor` declares `advisoryHost`. A policy's `advisoryHost` may be `registry.npmjs.org` or `api.osv.dev`, and an audit whose policy names the other auditor's host is refused before a sandbox is provisioned.
- `SecurityScanner` declares `rulesProblem`. A security check or a nightly scanner whose pinned rules hold no rule is refused: a manifest's check at admission, a policy file's nightly scanner at load, and any nightly scanner before its sandbox is provisioned. A gitleaks configuration with no rules and no `[extend] useDefault = true` used to complete with nothing found over any tree.
