# Changelog

All notable changes to `aeterna_thai` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0-pilot.2] - 2026-12-22

- No code change. Released again so that every package of Starter Kit 0.4 comes from one commit.

## [0.1.0-pilot.1] - 2026-12-06

- `html/fonts/OFL.txt` and `NOTICE` now carry the upstream IBM Plex copyright line with Reserved Font Name "Plex". Font files unchanged.
- First `aeterna_thai` package files for Starter Kit 0.3 (pilot): manifest, capability manifest, the six IBM Plex Sans Thai `.woff2` faces with `html/thai.css`, README and a manifest spec.
- Thai word list `html/thai/words.js` from ICU 79.1 `thaidict.txt` (26,383 words, Unicode License v3 in `html/thai/LICENSE-words.txt`).
- Self-test `aeterna_thai.files` (headless): `LoadResourceFile` checks that `html/thai.css`, `html/fonts/OFL.txt`, `html/thai/words.js` and `html/thai/break.js` exist and are not empty.

