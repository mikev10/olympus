# Triage of R69's external reviews, 2026-12-08

Reviews: `2026-12-08-R69-python-builder-tests-review-codex.md` (gpt-6-astra, counted) and `2026-12-08-R69-python-builder-tests-review-gemini.md` (gemini-4-neon-medium, through the subscription route, counted). Each family had one run, with no reruns.

**Counts.**

| Family | Findings | Hold | Hold in part | Do not hold | Rejected as a tradeoff |
|---|---|---|---|---|---|
| codex | 4 | 0 | 2 (codex-2, codex-3) | 1 (codex-1) | 1 (codex-4) |
| gemini | 5 | 2 (gemini-2, gemini-5) | 2 (gemini-3, gemini-4) | 1 (gemini-1) | 0 |

- Four findings were raised by both families: codex-1 with gemini-1, codex-2 with gemini-3, codex-3 with gemini-4, and codex-4 with the brittleness half of gemini-3.
- The strongest finding was raised by one family alone. That is gemini-2, and running it in a container confirmed it.

**How it was verified.**

- A subagent with fresh context checked the code-reading claims against the repository. It was not told who wrote the code.
- Docker runs checked the rest: `ldd` and imports in the built images, and pytest with each cache setting.

| Finding | Claim | Raised by | Verdict | Outcome |
|---|---|---|---|---|
| gemini-2 | The copied interpreter's extension modules lack the shared libraries they link against | gemini | holds (executed) | fixed |
| codex-2 / gemini-3 | The static entry reads Dockerfile text, so a later `ENV`, another `PATH` form, or broken wiring passes | both | holds in part | fixed (built-image check); the CRLF part does not hold |
| codex-3 / gemini-4 | The Docker entry skips the Codex image, does not assert egress, and does not pin the carried diff | both | holds in part | fixed; the "failed install untested" part does not hold; Python-specific tampering is recorded |
| gemini-5 | `DRIVER_IMAGES` is hardcoded, so a new driver image is never read | gemini | holds | fixed |
| codex-1 / gemini-1 | The cache variables are defaults, not a boundary, and `no:cacheprovider` breaks the `cache` fixture | both | does not hold as a defect | no change (D-R69-05 states it) |
| codex-4 | Exact-line matching fails on harmless Dockerfile refactors | both | tradeoff | rejected |

## gemini-2: the copied interpreter's extension modules lack their libraries

**What was checked.**

- In both built driver images, `python3.13 -I -c "import ssl"` failed with `libssl.so.3: cannot open shared object file`.
- `ldd` over `/usr/local/lib/python3.13/lib-dynload/*.so` found these unlinked:
  - `_hashlib` and `_ssl` (`libcrypto.so.3`, `libssl.so.3`)
  - `_sqlite3`
  - `readline`
  - `_curses` and `_curses_panel`
  - `_gdbm`
  - `_tkinter`
- A real suite that imports `ssl` or `sqlite3` would fail in the builder's sandbox and pass in verify.

**What changed.**

- Both Dockerfiles copy the seven libraries from the same pinned Python image into `/usr/local/lib`.
- The build's `RUN` line now imports every module that uses one of them, so a missing library fails the build.
- The Docker entry runs the same imports in both built images.
- `tkinter` is left out, because it needs Tk and a display.
- D-R69-07 records the choice. It rejects `apt-get install`, which installs by name, not by content.

## codex-2 / gemini-3: the static entry reads text, not the image

**Holds:**

- A later `ENV PYTEST_ADDOPTS=""` passes the static entry.
- So does `PATH` written without `=`, with a relative entry, through a variable, in lower case, or indented.
- `ARG PYTHON` and the `RUN ldconfig` line are not checked.
- Nothing checks that `imageTag()` hashes the Python digest, or that `ensureImage()` passes it. The image tests pass `PYTHON` to `recordedImage` but never read what `ensureImage` sends.

**Does not hold:** the CRLF claim. `.gitattributes` sets `* text=auto eol=lf`, so every checkout has LF.

**What changed.** The Docker entry now builds both driver images and reads each one as built:

- `Config.Env` must set the two cache variables exactly. This catches a later override.
- Every `PATH` entry must be absolute and outside `/workspace`. This catches any spelling of `PATH`.
- The extension modules must import.
- `python3.13` and `libpython3.13.so.1.0` must match the check image's byte for byte. A build from the wrong digest, or a stale image left by a tag that stopped hashing the digest, fails here.

The static entry now also requires `ARG PYTHON`, the library `COPY` line, and the `RUN` line.

## codex-3 / gemini-4: what the Docker entry does not exercise

**Holds, and fixed:**

- Only Claude Code's image was built. The Codex image is now built and given the image checks above.
- The title claimed "no egress", but nothing asserted it. The stub now reads `appliedControls` on the builder's sandbox and requires `deny-all` and `--network none`.
- The diff was filtered only for cache paths. It must now be exactly `hello/__init__.py`.

**Does not hold:** "a failed build install is untested". `packages/api/test/line.test.ts:1087` ("a failed install at build spends the attempt, and the builder is never asked") covers it. The bundle did not include that file.

**Holds in part, recorded and not fixed: tampering with the virtualenv.**

- These entries cover that a tampered tree is recorded and never carried, for every stack: `I3.no-stack-dependency-tree-is-carried`, `I3.dependency-trees-are-the-bases` and `I3.builder-tool-cache-is-not-a-dependency-write`.
- No Docker entry tampers with a Python `.venv` specifically.
- Verify's replacement of dependency trees is unchanged and outside R69's scope ("Changing what `verify` does" is out of scope). The recommendation is to add a Python tamper run to whichever unit next changes verify's install.

**Observation, outside R69's change.**

- `installInto` can throw as well as return `{ ok: false }`.
- A throw is not turned into a spent attempt. It propagates through `Promise.allSettled` in the build step and ends the drive.
- That is R57's code, unchanged here. An ended drive refuses rather than passing, so it fails closed.

## gemini-5: the driver list is hardcoded

**Holds.** The static entry now finds every `packages/drivers/*` directory that has an `image` directory, and fails unless that set equals `DRIVER_IMAGES`.

## codex-1 / gemini-1: the cache variables are defaults

**Does not hold as a defect.**

- That a builder can unset the variables and write `.pytest_cache` is already the design. D-R69-05 says: "A builder that overrides either writes deliberately, and the existing rules apply." The builder's own writes are its change, and they are judged as one.
- Gemini's stronger claim was tested and is true as a fact: under `-p no:cacheprovider` a test that uses the `cache` fixture errors.
- Its consequence does not follow. Verify runs pytest with the same flag (`packages/adapters/src/python/framework.ts:46`, D-R29-06), so such a suite fails in verify whatever the builder sees. Matching verify is the point.
- The suggested `-o cache_dir=/tmp/pytest-cache` would make the builder's run pass where verify's fails. It was tried, then reverted before commit.
- The `.coverage` concern needs `--cov`. Verify's discovery refuses an `addopts` holding anything but output options (D-R29-06), so in an admitted repository only a deliberate `--cov` writes it.
- D-R69-05 now names verify's flag as the reason.

## codex-4: exact-line matching is brittle

**Rejected as a tradeoff.**

- The literal lines are now wiring checks only. Behaviour is checked in the built image.
- A Dockerfile refactor that trips a literal line fails closed and names the line. That is the cheap direction to fail in.

## Commit

The fixes for gemini-2, codex-2/gemini-3, codex-3/gemini-4 and gemini-5 are one commit. They change the same Dockerfile lines and the same two entries, so they could not be split into commits that each pass on their own.

**What the new checks showed.**

- Against the images built before the fix, the new import check fails. Run in `factory-claude-code:2.1.330-a314fb9c0c5399a1` and `factory-codex:0.166.0-d1b415c8bee0dfe0`, `import ssl` failed with `libssl.so.3: cannot open shared object file`.
- After the fix, `node scripts/local-check.ts preflight I5.driver-images-hold-the-check-interpreter I3.python-builder-runs-its-tests` passed, with both images rebuilt. The Docker entry took 108 s.
