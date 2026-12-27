# Upstream framework source for the bridge tests
`fetch.mjs` downloads the ESX and Qbox player class files pinned in `pins.json` from
`raw.githubusercontent.com` by tag into `.cache/` (gitignored) and checks each file's SHA-256.
A 5xx or 429 answer and a network error are tried again, up to 4 times per file (`download.mjs`). A missing
file and a wrong hash are not.
Run `node tools/fw-upstream/fetch.mjs --print-pins` to print the hashes for `pins.json`.

The upstream source is GPL. It is **only read at test time** by `spec/upstream_spec.lua`; it is
never committed and never shipped in a release zip.

```sh
node tools/fw-upstream/fetch.mjs
busted tools/fw-upstream/spec/upstream_spec.lua
npm run test:upstream   # both steps; needs the network
```

A missing cache makes the spec fail with `run node tools/fw-upstream/fetch.mjs`, never skip.
