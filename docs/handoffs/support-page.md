# Handoff · Support page and support button (`site/support/`)

Written by: Claude Code - Claude Opus 5.6 · 2026-12-27
Approved mockup of the button and the ticket (owner's page): https://claude.ai/artifact/Fx9es2nAabwATz716ES27Y

## Status now

Live since 2026-12-27: #206 (page, closed), #207 (open, role chosen before paying), #209 (button on every page, ticket). Promoted with #208 and #210. A full test purchase with the role, one without it and a refund passed in the shop's test mode. No purchase with real money has been seen yet.

## How it fits together

| File | What it does |
|---|---|
| `site/support/`, `site/en/support/` | the pages; `data-support-open="false"` on `<main>` closes the shop |
| `site/support.js` | the purchase: dialog, Discord login on our bot, Tebex basket |
| `site/support-fx.js` | motion only: the pieces that fly out, the tilt and the pack ticket. It makes no request |
| end of `site/styles.css` | the button, the ticket and their motion |
| `tools/kit-evidence/test/support-page.test.mjs`, `support-button.test.mjs` | the tests |

## Rules for other sessions

- **This repo holds the master of both scripts.** aeterna-rongroi carries copies with its own header lines (4 on `support.js`, 3 on `support-fx.js`). Change them here first, then copy. Nothing checks that they stay equal.
- **A new page needs the button.** Copy the `.sup-btn` link and the `support-fx.js` tag from a page at the same depth. A test fails without them.
- **Change a pack in two places:** the card and the ticket's tab. A test compares names, prices and what each pack includes.
- **Do not hide the button on phones.** Below 420 px the GitHub button gives way to it.
- **Only the two kinds of support buttons may repeat their motion.** The owner chose a repeat every 7 seconds for the header button. All of it stops for a reader who asks for reduced motion.
- **Say "support", never "donate".** The shop does not allow donations.
- **The site deploys from `main`.** A change on `dev` is not live until the next promotion.

## Not verified

- A real phone and older browsers. Every page was measured in an emulated window at 12 widths from 320 to 1280 px.

## Going back

On both support pages set `data-support-open="false"` and take `hidden` off the `data-support-closed` notice, then promote. The buy buttons stay off and the page says that sales are closed. A test pins the open state, so change it in the same commit.
