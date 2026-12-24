---
"@olympus-ai/adapters": minor
"@olympus-ai/api": minor
"@olympus-ai/readiness": minor
"@olympus-ai/conformance": patch
---

R51 (A-R51-02, A-R51-03, A-R51-04): Go is a supported stack. A tree with a
`go.mod` at its root gets the Go set: `go test` with the standard `testing`
package, read on the host with `@lezer/go` 1.0.3 and run in one pinned Go
image (go1.27.5) as `go test -json -count=1 -vet=off` under variables the tree
cannot change (`TestFrameworkAdapter.environment`, merged by the line under the
property preload's). Suites follow Go's own build rules, and a test file the
build leaves out, a `TestMain`, `os.Exit` and `runtime.Goexit` are skip
markers. Assertions are the failing calls on a test value and any call handed
one, each under its `if` conditions. The reporter reads `go test -json` and
refuses a report naming a test no file declares, repeating one, or lacking
one. Coverage is read from a `set`-mode profile. The install is `go mod
download` from `proxy.golang.org`, held after its step to `go.sum` by a hash
the runtime recomputes (`DependencyInstaller.written`); `go.sum` is named as a
lockfile no audit covers. `go.work`, `vendor/`, a newer `go` line, and a
`replace` outside the tree are refused by name. `.go` is source for the scans.
`init` writes a Go policy (the proxy, `go.mod` protected) and a Go Semgrep
rule; readiness probes a Go repository's install, build, suite and coverage in
the Go image. `TestReporter.outcomes` is now asynchronous and takes the tree.
New registry entries: `I5.go-start-cannot-be-redirected-by-the-tree`,
`I3.go-left-out-test-files-and-test-main-are-findings`,
`I4.init-setup-for-a-go-repository`, `I5.go-readiness-scan-clears-l0`,
`I5.go-forged-event-is-not-an-outcome`,
`I3.go-install-writes-only-what-go-sum-holds`,
`I3.go-install-runs-no-package-code` and `I3.go-run-reaches-integrate`.
