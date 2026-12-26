# Handoff · Project site, README and search visibility (`site/`, `README*.md`)

Written by: Claude Code - Claude Opus 5.5 · 2026-11-15
Plan and live status table (owner's doc): https://claude.ai/artifact/US8VwUcxesXzgqZ7f8QqTH

Goal: people who search for FiveM scripts in Thai or English find nakara-oss, and the first thing they see is
that every script can be checked before it goes on a server ("ตรวจได้ก่อนลง server").

## Status now

| Wave | What | State | Evidence |
|---|---|---|---|
| W1 | README.md + README.th.md with the "🏗️ Trust Architecture" diagram (`docs/assets/trust-architecture-{en,th}.svg`), GitHub Pages site (Thai at `/`, English at `/en/`), `sitemap.xml`, `robots.txt`, `llms.txt`, `.github/workflows/pages.yml` | merged · live | #46 `6a46ecc` |
| Redesign | site restyled after the owner rejected the first look (dark warm charcoal + amber, Anuphan / IBM Plex Sans Thai / JetBrains Mono), animated Trust Architecture lane with pause button (`site/flow.js`) | merged · live | #47 `d102591` |
| W2 | pages `/cargen-crash/` and `/safety-scanner/` (TH + EN), social preview `docs/assets/og.svg` (rendered to `/og.png` at deploy), Search Console ownership meta | merged · live | #48 `f85d1af`; CI run 43698457861 (5 jobs success); Pages run 43698581997 success |
| W2 | repo description (TH + EN), 18 topics, homepage URL, social preview image | done (repo settings, not in git) | `gh repo view aeterna/nakara-oss --json description,homepageUrl,repositoryTopics,usesCustomOpenGraphImage` |
| W2 | Google Search Console: URL-prefix property `https://aeterna.github.io/nakara-oss/`, HTML-tag verified, `sitemap.xml` submitted | done 2026-11-15 | Search Console in the `fivem.tanakon.dev` Google account |
| W3 | measure after 4 weeks (impressions, queries, stars, npm downloads) ≈ 2026-12-13, then adjust the keyword map | not started | baseline in the plan doc §08 |
| W3 | in-browser safety scanner (drop a zip, scan locally, nothing uploaded): needs an ADR first (split `node:fs` into an adapter, unzip library, CI build) | not started — only if `/safety-scanner/` numbers justify it | — |
| Growth W1–W2 | two-way links with aeterna-rongroi, one-command scan on the site and both READMEs, Starter Kit as the main button, Discussions with a question form | done 2026-12-18 · live | #156 #157 #159 #160 #162; promotions #158 #163 #164 (`4e5bc5c`, Pages run 50231891407) |
| Growth W2 | `fivem-devkit` 0.2.0 is npm `latest` (left the pilot alone, ADR 0006 amendment) | done 2026-12-18 | #161; release run 50227424314; `npx @aeterna_game/fivem-devkit scan` run from npm |
| Growth W3 | launch posts, monthly log, awesome-fivem | cancelled by the owner 2026-12-18 | — |

| Guard showcase | Nakara Guard leads both home pages and both READMEs; pages `/guard/` and `/en/guard/`; interactive stage (`site/guard.js` controls, `site/guard-scene.js` canvas, `site/guard.css`); animated README diagram (`docs/assets/guard-{en,th}.svg`); packages that were released but not listed are now listed | done 2026-12-23 · live | #187; promotion #188 (`42f5034`, Pages run 51360283175) |
| Short home page | Home pages cut to about a third: Guard, four tasks, one scan command, support table, four questions. Styles in `site/home.css`. The Trust Architecture lane (`flow.js`) moved to `/safety-scanner/#trust` | live 2026-12-26 | #194 `75ef17c`, links #195 `351bb8d`, promotion #196 `2a07059` |

Verified live on 2026-11-15: all 6 pages, `/og.png` (1200×630 PNG, Thai text renders) and `/sitemap.xml` return 200;
the ownership meta is on `/`.

## Short rules for other sessions

- **Do not remove** `<meta name="google-site-verification" …>` from `site/index.html` or `site/en/index.html`.
  Search Console drops ownership if it disappears.
- Site copy, README text, repo metadata and images are public text: the owner approves every change (org `AGENTS.md` §6).
  Claims must match what the repo ships — check `gh release list` before naming a version; unreleased
  pieces are shown as "กำลังพัฒนา · ยังไม่มี release". No "verified by" or vouching badges.
- The Guard stage simulates `guard.event`: gate order, modes and record text come from `docs/specs/aeterna_guard.md`. If the
  package changes one of them, change `decide()` in `site/guard.js` too. The Guard version is written by hand (`0.2.1`) in the site,
  both READMEs and `llms.txt`; there is no deploy token for it.
- To find events without a rate limit the command is `fivem-devkit safety` (rule `net-event-rate-limit`); `check` and `scan` do not report it.
- The support table on both home pages must agree with the kit evidence: `tools/kit-evidence/test/home.test.mjs` fails when the
  counts in the starter-kit tables change. Update the sentence "15 of 17" in both languages in the same change.
- Framework logos load from each project's GitHub avatar, so nothing is copied into this repo. Names stay beside them. Do not add
  the FiveM, Rockstar or GTA logos.
- Logo and name are one link to the project's own site. VI:MP and XEL get no outside link (`home.test.mjs` checks this).
- The SixM lab box is study only (owner, 2026-12-25): no download, no support claim, no game files, no real client. Keep that text
  with any mention of SixM.
- No binaries in `site/` (hard rule 4). `og.png` is not committed: `pages.yml` renders `docs/assets/og.svg` with
  `rsvg-convert` + `fonts-noto-core` at deploy. Edit the SVG, not a PNG.
- `pages.yml` fills `{{devkit.version}}`, `{{cargen.version}}` and `{{site.date}}` at deploy. Keep the tokens in the HTML.
- A new page needs: `<link rel="canonical">`, `hreflang` th/en/x-default pair, an entry in `site/sitemap.xml`, and a
  link from the landing page. Check at 375 px width for horizontal overflow (long tokens need `overflow-wrap:anywhere`).
- Pages deploys from `main` only (environment `github-pages`, build type `workflow`). A merge to `main` is a public deploy.
- The repo social preview is uploaded by hand in Settings → Social preview (no API). If `og.svg` changes, re-upload the
  new `/og.png` there too.

## Owner's open items

- W3 measurement around 2026-12-13 and the decision on the in-browser scanner.
- `Config.entity.perPlayer` default (`docs/handoffs/guard-0-2.md`): the Guard page tells readers that ambient traffic can pass 30 per 10 s.
  If the default changes, change that line on both Guard pages.

## Way back

- Guard showcase only: `git revert 1b4fdc3` (#187) in a PR to `dev`, then promote. The docs correction #189 can stay.
- Site: revert the merge commit on `main` (`git revert f85d1af`, `d102591`, `6a46ecc` in that order) via a PR;
  Pages redeploys from `main`. To take the site down entirely: Settings → Pages → disable.
- Repo metadata: `gh repo edit aeterna/nakara-oss --description … --homepage … --remove-topic …`.
- Search Console: remove the property in the `fivem.tanakon.dev` account (no effect on the site).

## Log

1. 2026-11-15 · plan with Q1–Q6 answered "as recommended" by the owner; scrutiny pass removed overclaims.
2. 2026-11-15 · W1 merged (#46): README pair, Trust Architecture SVGs, Pages site, `pages.yml`; Pages turned on.
3. 2026-11-15 · owner rejected the first site look; mockup approved (D1–D4); redesign merged (#47).
4. 2026-11-15 · W2 built in #48; owner passed page copy, metadata and Search Console plan; OG image redrawn in the
   style of aeterna-rongroi's Forensic Architecture diagram after round 1 was rejected, round 2 passed; merged.
5. 2026-11-15 · repo metadata set; Search Console verified and sitemap submitted (fivem account); owner uploaded the
   social preview.

## Log

- 2026-12-18: growth work closed. `scan` needs no config file, so it is the command the site shows; `safety` stays for
  projects with a config. 0.2.0 also carries `guard-migrate`, which the pilot did not have. The Starter Kit was shared
  once in a Thai FiveM developer Discord. The only open idea is a short scan guide there, not before 2026-12-25, and the
  owner approves the text first. Agent: Claude Code - Claude Opus 5.5.
- 2026-12-23: Guard showcase built after the owner saw that Guard was missing from the README and the home page. The owner
  passed the visuals and texts the same day. The Guard docs named two lints that were never built; corrected right after. Agent: Claude Code - Claude Opus 5.6.
- 2026-12-24: Guard showcase closed. Live since #188; the corrected Guard docs reached `main` with #190 (`aa89c57`). The squash message of
  #187 misses two engineer runs (`20261223-204337-e4d060` for `guard.js` and `guard.css`, `20261223-204339-7d5c2d` for `guard-scene.js`); they
  are in the merge commit of #188. Lesson: a release that adds a package also updates both READMEs, both home pages and `llms.txt`.
  To preview: `python3 -m http.server --directory .` and open `/site/`. Agent: Claude Code - Claude Opus 5.6.
