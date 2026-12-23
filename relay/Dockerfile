# Rongroi Relay — SPDX-License-Identifier: MIT
# No dependencies: only Node's standard library. Runs as the non-root `node` user and keeps no files.
# node:22-bookworm-slim, the digest tickets/Dockerfile pins (2026-12-23)
FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
WORKDIR /app
COPY package.json relay.js main.js ./
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node", "main.js"]
