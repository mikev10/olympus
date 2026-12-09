# The image a task runs in: Node, and the Claude Code CLI by content.
#
# Built by this package rather than pulled, because no published image carries
# the CLI. Every input is pinned: the base by digest, and the CLI and each of
# its platform packages by sha512 in cli-lock.json (R53). The build
# happens on the host, where the network is the developer's own; the container
# this produces reaches only what the sandbox's egress allowlist grants it.
#
# Nothing is copied in from the repository but this directory's manifest,
# lockfile, and install check. The workspace arrives at run time as the
# sandbox's one writable mount, so the image holds no project code and a
# stale image cannot serve a task an old copy of the tree.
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
    && ln -s /opt/cli/node_modules/.bin/claude /usr/local/bin/claude

# A task's commands run as a user that does not own the CLI it runs, so a model
# that rewrites its own binary is refused by the filesystem rather than by
# trust. The workspace mount is the one thing it may write.
#
# The base image's own `node` user rather than a new one: it is uid 1000, which
# is the uid a checkout on an ordinary Linux host and on CI already belongs to,
# so the bind-mounted workspace is writable without the image having to guess.
# A user created here would land on 1001 and be unable to write its own
# workspace on exactly the hosts that matter.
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
