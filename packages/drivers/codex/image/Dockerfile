# The image a task runs in: Node, the Codex CLI by content, and the model
# catalogs the driver hands it.
#
# Built by this package rather than pulled, because no published image carries
# the CLI. Every input is pinned: the base by digest, and the CLI and each of
# its platform packages by sha512 in cli-lock.json (R53). The build runs
# on the host, where the network is the developer's own; the container this
# produces reaches only what the sandbox's egress allowlist and relay grant it.
#
# Nothing from the project is copied in but this directory's manifest,
# lockfile, install check, and catalog generator. The workspace arrives at run
# time as the sandbox's one writable mount.
ARG BASE
ARG PYTHON
# The interpreter every Python check runs in, by digest (R69). The runtime's
# install of a Python tree is a virtualenv whose interpreter is a copy that
# reads this image's standard library, so the same files go into this image at
# the same paths, and the builder can run that install's tests here. Both
# images are Debian 12, so the copy links against the same glibc.
FROM ${PYTHON} AS python
FROM ${BASE}
COPY --from=python /usr/local/lib/python3.13 /usr/local/lib/python3.13
COPY --from=python /usr/local/lib/libpython3.13.so.1.0 /usr/local/lib/
COPY --from=python /usr/local/bin/python3.13 /usr/local/bin/
# The shared libraries the standard library's extension modules link against
# that the Node image lacks, from the same image, so `ssl`, `hashlib`,
# `sqlite3`, `readline`, `curses` and `dbm.gnu` import here as they do in a
# check (gemini-2). `tkinter` is left out: no test run here has a display.
COPY --from=python /usr/lib/x86_64-linux-gnu/libssl.so.3 /usr/lib/x86_64-linux-gnu/libcrypto.so.3 /usr/lib/x86_64-linux-gnu/libsqlite3.so.0.8.6 /usr/lib/x86_64-linux-gnu/libreadline.so.8.2 /usr/lib/x86_64-linux-gnu/libncursesw.so.6.4 /usr/lib/x86_64-linux-gnu/libpanelw.so.6.4 /usr/lib/x86_64-linux-gnu/libgdbm.so.6.0.0 /usr/local/lib/
RUN ldconfig && python3.13 -I -c "import sys; assert sys.version_info[:2] == (3, 13); import ssl, hashlib, sqlite3, readline, curses, curses.panel, dbm.gnu, ctypes, bz2, lzma, zlib, pyexpat, decimal, uuid"

# From the lockfile and never by name: `npm ci` installs exactly what it pins
# and checks each tarball against its sha512. It skips an optional platform
# package whose tarball fails that check, so check-install.js then fails the
# build unless every package pinned for this platform is installed as locked.
# Root owns all of it, so a task's user cannot rewrite the CLI or the check.
# The lockfile is committed as cli-lock.json because a packed package never
# carries a file named package-lock.json, and a driver installed from the
# registry would then have none to build from. npm reads it under its own name.
COPY package.json check-install.js /opt/cli/
COPY cli-lock.json /opt/cli/package-lock.json
RUN cd /opt/cli \
    && npm ci --no-fund --no-audit \
    && node check-install.js /opt/cli \
    && npm cache clean --force \
    && ln -s /opt/cli/node_modules/.bin/codex /usr/local/bin/codex

# The catalogs (D-R26-04), written from the catalog the pinned CLI ships and
# owned by root: a task's commands run as another user and cannot rewrite what
# configures a later task's session. The CLI's home for this one command is a
# directory removed afterwards, so the image keeps no state of the build's.
COPY catalog.js /opt/codex/catalog.js
RUN set -eu; \
    home="$(mktemp -d)"; \
    CODEX_HOME="$home" codex debug models --bundled > /opt/codex/bundled.json; \
    node /opt/codex/catalog.js /opt/codex/bundled.json /opt/codex; \
    rm -rf "$home" /opt/codex/bundled.json; \
    chmod 0755 /opt/codex; chmod 0644 /opt/codex/*.json /opt/codex/catalog.js

# Where each invocation makes its own home (D-R26-09). Sticky and writable by
# every uid, because the sandbox runs as the runtime's uid, which on a GitHub
# runner is not the image's. Outside /tmp, where the CLI refuses to put its
# helper binaries.
RUN mkdir -m 1777 /codex-homes

# A task's commands run as a user that does not own the CLI it runs, so a model
# that rewrites its own binary is refused by the filesystem rather than by
# trust. The base image's own `node` user, uid 1000, for the reason the Claude
# Code driver's image gives.
USER node
ENV HOME=/home/node
# Python and pytest write their caches outside the working copy, so a builder
# that runs its tests leaves no `__pycache__`, which is a dependency tree and
# would be recorded on every build, and no `.pytest_cache`, which would be
# carried as part of the change (R69, D-R69-05). Nothing here is on PATH from
# the workspace: a builder could otherwise plant a `node` the CLI would run.
ENV PYTHONPYCACHEPREFIX=/tmp/pycache PYTEST_ADDOPTS="-p no:cacheprovider"

# No ENTRYPOINT: the provider starts the container with its own keep-alive and
# every command arrives through `docker exec`.
