# Rongroi Relay — SPDX-License-Identifier: MIT
# No dependencies: only Node's standard library. Runs as the non-root `node` user and keeps no files.
# node:22-bookworm-slim, the digest tickets/Dockerfile pins (2026-12-23)
FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
WORKDIR /app
# APT_REFRESH (build-arg) = UTC build date from CI, so the first build of each day re-runs apt-get upgrade and picks up
# Debian security fixes instead of reusing a cached layer (AGENTS §11.6). npm/npx are deleted: the runtime only runs node,
# and the npm bundled in the base image carries its own vulnerable dependencies.
ARG APT_REFRESH=manual
RUN echo "apt-refresh-${APT_REFRESH}" && apt-get update && apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY package.json relay.js main.js ./
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node", "main.js"]
