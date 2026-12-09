# External review of R69, gemini, 2026-12-08

The external review of R69 (a Python build runs its tests in its own sandbox) by the Gemini family. The triage is `2026-12-08-R69-python-builder-tests-triage.md`.

## Source

- **Reviewer:** gemini-4-neon-medium. Family: gemini. It ran through Google's Antigravity CLI, signed in to the maintainer's subscription, with `gemini-4-neon-medium` as an agent with no tools and every action denied. The scratch home was empty, and the scratch work folder held only the agent definition. The pre-run listing is the manifest's `cleanRoom`. `invocation.toolSteps` is 0 and `invocation.streamFaults` is empty. `modelReported` is the name the CLI's own stream gave, checked against the model asked for. Google's API service did not report it.
- **Cross-family agreement:** Codex also raised gemini-1 (codex-1), gemini-3 (codex-2, and codex-4 for its brittleness half) and gemini-4 (codex-3). Gemini alone raised gemini-2 and gemini-5.
- **Date:** 2026-12-08
- **Bundle:** `2026-12-08-R69-python-builder-tests-review-bundle.txt`, SHA-256 `7e469d23f0abbeccd00d070d607180e1962d82b9bcdb26f7ed03d431d9fc921c`, base `a776f30` (`reviewed/R97`), head `1992640` (the R69 branch after v2 was merged in and STATUS.md marked). It held the 13 changed files: the changeset, both builder roles, `line.ts`, the conformance registry files, and both drivers' Dockerfiles, `image.ts` and image tests. `docs/decisions/`, `docs/reviews/` and `docs/plan/` were excluded by construction. Prompt: `2026-12-08-R69-python-builder-tests-review-prompt.txt`.
- **Prior context and lookups:** the reviewer said it had none of either. That is its own report and cannot be checked from here.
- **Coverage, and any gap:** items 1, 3, 4, 5, 6 and 7 were answered. Item 2 (tautological checks) got no section of its own.
- **Citations:** line numbers are positions in the bundle's new-side hunks, not the repository. They are hints, and each was located in the code before a verdict was given.

---

reviewed/R97
1992640
packages/drivers/codex/test/image.test.ts
8edac1edac5652c124bd05f8f2218b30

Prior context: none. Lookups performed: none.

---

### Findings

1. **`packages/drivers/claude-code/image/Dockerfile:59`, `packages/drivers/codex/image/Dockerfile:72` — factually wrong / a tradeoff I would have made differently — medium**
   - **Issue / bypass:** `ENV PYTHONPYCACHEPREFIX=/tmp/pycache PYTEST_ADDOPTS="-p no:cacheprovider"` is an in-container environment variable, not an enforcement boundary. Because `.pytest_cache` is not treated as a dependency tree or excluded by the runtime, a builder can carry `.pytest_cache/` into the diff either deliberately (`PYTEST_ADDOPTS="" .venv/bin/python -m pytest`) or unintentionally via the easiest path: `-p no:cacheprovider` completely disables pytest's `cacheprovider` plugin, which breaks any test suite or plugin that uses pytest's built-in `cache` fixture, `config.cache` (e.g., `pytest-xdist`), or `--lf`/`--ff`. A model-driven builder hitting `fixture 'cache' not found` or `AttributeError: 'Config' object has no attribute 'cache'` will inspect `env`, unset `PYTEST_ADDOPTS`, and run pytest—writing `.pytest_cache/` into `/workspace`, where it is carried into the change. Similarly, any Python repo with `pytest-cov` configured in `pyproject.toml` `addopts` will write `.coverage` into `/workspace` unless `COVERAGE_FILE` is redirected, and that file will also be carried.
   - **Resolution:** Use `PYTEST_ADDOPTS="-o cache_dir=/tmp/pytest_cache"` instead of `-p no:cacheprovider` so `config.cache` and the `cache` fixture continue to work while keeping `.pytest_cache` out of `/workspace` (and consider `COVERAGE_FILE=/tmp/.coverage`). If `.pytest_cache` must never be carried regardless of what the builder runs, enforce that outside the container at the runtime's diff/carry boundary rather than trusting an env var the builder controls.

2. **`packages/drivers/claude-code/image/Dockerfile:22-25`, `packages/drivers/codex/image/Dockerfile:22-25` — unclear — medium** *(medium confidence; verify with `ldd /usr/local/lib/python3.13/lib-dynload/*.so` and importing stdlib C extensions inside the built driver image)*
   - **Issue:** Copying only `/usr/local/lib/python3.13`, `/usr/local/lib/libpython3.13.so.1.0`, and `/usr/local/bin/python3.13` into `node:22-bookworm-slim` omits system shared libraries under `/usr/lib/<arch>-linux-gnu/` (e.g., `libssl.so.3`, `libffi.so.8`, `libsqlite3.so.0`, `libexpat.so.1`, `libbz2.so.1.0`, `liblzma.so.5`) that Python 3.13's `lib-dynload/*.so` C extensions dynamically link against. `node:22-bookworm-slim` statically links OpenSSL and is a slim base image that may lack several of these libraries. Neither the Dockerfile smoke check (`python3.13 -I -c "import sys; assert sys.version_info[:2] == (3, 13)"`) nor `I3.python-builder-runs-its-tests` (which runs a trivial `greet` fixture) imports `ssl`, `sqlite3`, `ctypes`, `bz2`, `lzma`, or `xml.etree.ElementTree`. Real Python test suites importing those modules would fail inside the builder container while passing in `verify`.
   - **Resolution:** Run `ldd /usr/local/lib/python3.13/lib-dynload/*.so` against the built driver image (or expand the Dockerfile `RUN` check to import core C-extension modules) and install/copy any missing shared libraries if present.

3. **`packages/conformance/src/registry/stacks.ts:403-415` — factually wrong — medium**
   - **Issue / bypasses (passes while broken):** `I5.driver-images-hold-the-check-interpreter` only checks that `PYTHON_INTERPRETER_IMAGE === PYTHON_IMAGE` and that five literal lines appear somewhere in each `Dockerfile`. It passes even if:
     - `imageTag()` stops hashing `PYTHON_INTERPRETER_IMAGE` (leaving stale cached images running after a digest bump), or `ensureImage()` omits/changes `buildArgs.PYTHON` (the constant is never verified to be wired into the build).
     - `ARG PYTHON` or `RUN ldconfig` is removed.
     - `ENV PYTHONPYCACHEPREFIX=...` is placed before `FROM ${BASE}` (in the discarded `python` stage) or overridden by a later `ENV`.
     - A workspace directory is added to `PATH` using any valid Dockerfile syntax that evades `/^ENV\b.*\bPATH=.*\/workspace/mu`: legacy `ENV PATH /workspace/.venv/bin:$PATH` (no `=`), relative paths like `ENV PATH=".venv/bin:$PATH"` (which resolve to `/workspace/.venv/bin` at runtime), multiline `ENV` continuations (`\`), lowercase `env`, or leading whitespace.
   - **Issue (fails on harmless changes):** `dockerfile.split('\n').includes(line)` (line 412) fails on any Windows checkout with CRLF (`\r\n`) line endings because each split line retains a trailing `\r`. Exact-line matching also breaks on harmless Dockerfile edits such as splitting `ENV` into two lines, reordering variables, or adding flags to `COPY`.
   - **Resolution:** Split lines with `/\r?\n/u`; verify `image.ts` wiring (e.g., assert `imageTag()` changes or inspect `buildArgs`); and validate `PATH` (checking for `/workspace` and relative entries like `.` / `.venv`), `PYTHONPYCACHEPREFIX`, and `PYTEST_ADDOPTS` against the built image's `Config.Env` rather than regexing Dockerfile text.

4. **`packages/conformance/src/registry/stacks.ts:421-493` — factually wrong / unclear — medium**
   - **Issue:** `I3.python-builder-runs-its-tests` only imports and builds `@olympus-ai/driver-claude-code`'s image (lines 428, 467). `@olympus-ai/driver-codex`'s image is never exercised in Docker with a Python virtualenv or checked for `PYTHONPYCACHEPREFIX`/`PYTEST_ADDOPTS` at runtime, so a Codex-specific Dockerfile or `image.ts` regression passes both new conformance entries. Additionally, while the assertion is registered under `I3` and its title states `"with no egress"`, it does not assert `egress.mode === 'deny-all'` on the builder's sandbox, does not test adversarial `.venv` tampering (relying on other `I3` entries not shown in this bundle), and only filters `bundle.diff` for `__pycache__` and `.pytest_cache` (line 489) rather than asserting the carried diff is strictly `['hello/__init__.py']`.
   - **Resolution:** Exercise both driver images (or add a Codex container check running `.venv/bin/python -m pytest` and inspecting env), assert `sandbox.appliedControls(req.sandbox).egress.mode === 'deny-all'`, and assert `bundle.diff.map(e => e.path)` equals `['hello/__init__.py']`.

5. **`packages/conformance/src/registry/stacks.ts:392` — a tradeoff I would have made differently — low**
   - **Issue:** `DRIVER_IMAGES = ['claude-code', 'codex'] as const` is hardcoded. Adding a new driver package with its own `image/Dockerfile` under `packages/drivers/` would leave `I5.driver-images-hold-the-check-interpreter` passing without checking the new image.
   - **Resolution:** Discover `packages/drivers/*/image/Dockerfile` dynamically (or fail if the discovered set does not match `DRIVER_IMAGES`).

---

### TypeScript Escape Hatches

No problematic TypeScript escape hatches were introduced in production code (`packages/api/src/line.ts`, `packages/drivers/*/src/image.ts`). The only casts added are `as unknown` and `as RoleId` in the conformance test's `Proxy` stub (`packages/conformance/src/registry/stacks.ts:449,451`), which are benign test-harness plumbing.

---

### Mechanisms Assessed as Sound

- **`installForBuild` (`packages/api/src/line.ts:1724-1732`):** Sound for I3 and I5. It installs into `start` (materialized from `base.tree` + accepted `base.diff`, before the builder runs) before copying to `work`, fails closed via `spendRetry` without invoking the builder on any install error, and remains non-authoritative because `verify` replaces every dependency tree.
- **Root-owned interpreter copy (`packages/drivers/*/image/Dockerfile:22-25` before `USER node`):** Sound. The builder runs as `node` and cannot modify `/usr/local/bin/python3.13` or `/usr/local/lib/python3.13`.
- **`PYTHONPYCACHEPREFIX=/tmp/pycache` as an ergonomic default:** Sound. Because `__pycache__` is enforced as a dependency tree at the runtime boundary (recorded in `notCarried` and never carried), unsetting this variable fails safe rather than leaking bytecode into the carried change.
- **Digest pinning and tag hashing in `packages/drivers/*/src/image.ts:38,71-72,115-116`:** Sound in the current implementation—both drivers pin `PYTHON_INTERPRETER_IMAGE` by digest, include it in `imageTag()`, and pass it to `recordedImage` (the gap is only that the static conformance check does not verify this wiring).

---

### Assessment of the Framing (Question 7)

The adversarial framing is **partially the wrong primary lens** for this change:

- For **I3 (judged by something it wrote)** and **I4 (capability escalation)**, the builder already has `node`, shell execution, and full write access to `/workspace` inside an isolated `--network none` container, and `verify` already discards `.venv` and runs in a separate image. Copying a root-owned `python3.13` binary and pre-installing `.venv` does not materially widen the builder's attack surface against `verify` or host isolation.
- Where the adversarial framing *does* pay off is **carried-change hygiene**: it immediately shows that `ENV PYTEST_ADDOPTS` is a cooperative hint inside an untrusted container, not a boundary, so `.pytest_cache` can still enter the carried diff.
- **What to ask instead:** The main risks of R69 are *operational fidelity and conformance drift*: (1) whether the partial copy of Python 3.13 into `node:22-bookworm-slim` has all shared libraries needed by stdlib C extensions (`ssl`, `sqlite3`, `ctypes`, `bz2`, `lzma`, `pyexpat`) used by real Python test suites; (2) whether `-p no:cacheprovider` breaks real pytest suites/plugins and drives the builder to unset `PYTEST_ADDOPTS`; and (3) whether the conformance entries actually test both driver images and their `image.ts` wiring rather than brittle exact-line matching in Dockerfiles.
