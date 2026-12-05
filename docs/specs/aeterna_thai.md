# aeterna_thai

Written by: Claude Code subagent (general-purpose) for Claude Code - Claude Opus 5.5 · status: draft, 2026-12-05

- Package: `packages/thai` · resource `aeterna_thai` · version 0.1.0 (pilot tag `0.1.0-pilot.1`) · Starter Kit 0.3 ·
  status spec
- Depends on: nothing. `aeterna_core` optional, local events only (self-test registration) —
  [ADR 0006](../adr/0006-kit-0-3-framework-bridge-and-pilot.md) decisions 4 and 5. Registers its tests the way
  `aeterna_loading` does ([aeterna_core § Self-test fields](aeterna_core.md#self-test-fields), "Registering without an
  export").

## Purpose and limits

Two things a Thai server needs in its own NUI pages:

1. **Thai fonts** served from one resource, so a server owner's pages (and the kit's pages, through the owner's theme
   override) can use a Thai family without copying font files into every resource.
2. **A Thai word breaker** for UI text. Thai is written without spaces between words, so a browser that cannot find
   word boundaries wraps lines in the middle of a word, and "cut to N characters" cuts mid-word. The breaker finds
   word boundaries so a page can mark break points and cut at a word.

Out of scope for 0.1:

- **In-game GTA text** (`.gfx` scaleform, the pause menu, the key settings menu, native notifications, 3D text drawn
  with natives). That needs a separate spike; nothing here changes how the game itself draws Thai.
- Fonts for languages other than Thai and Latin; icon fonts; variable fonts.
- Server-side (Lua) word breaking. The breaker runs in the NUI page (JavaScript). `AeternaCore.text` stays the
  server-side helper for length and cutting by visible characters.
- Spell checking, transliteration, Thai numerals conversion, Buddhist-era dates (core's `time.format` owns dates).

## Install

```cfg
ensure aeterna_thai          # anywhere; before the resources whose pages use it is enough
```

Nothing else is needed for a server owner's own resource; it links the files by `nui://` path (§ Use from a page).

## Fonts

### What ships

ADR 0004 decision 7 limits apply to every package under `packages/*`, and `fivem-devkit safety` rule `font-assets`
enforces them: OFL-licensed `.woff2` only, inside `html/fonts/`, with `html/fonts/OFL.txt` beside them, at most 1 MB
of fonts in the resource, no `.svg`, `.ttf`, `.otf`, `.woff` or `.eot` files.

| Family (CSS name) | Source family | Weights | Subsets | Use |
| --- | --- | --- | --- | --- |
| `Aeterna Thai Sans` | IBM Plex Sans Thai (the kit's default family, ADR 0004 decision 7) | 400, 500, 600 | `thai`, `latin` | UI labels, buttons, short text |
| `Aeterna Thai Text` | Sarabun (open question: the second family is a proposal; Noto Sans Thai and Anuphan are the alternatives) | 400, 600 | `thai`, `latin` | Longer reading text (rules, news, messages) |

Estimated size: the six IBM Plex Sans Thai files already shipped in `aeterna_phonekit` total about 90 KB; a second
family of two weights in two subsets adds an estimated 60–120 KB (not measured). The package stays well under 1 MB.
The build step that produces the subset files is a documented script run by the maintainer, outside the resource; only
the resulting `.woff2` files and their licence are committed.

### Licence and Reserved Font Names

- One `html/fonts/OFL.txt` holds the full SIL Open Font License 1.1 text with the copyright line of **each** family
  shipped (the scanner checks for one file named `OFL.txt`; it does not check its content).
- The CSS family names above are this package's own names, not the upstream names. Reason: the OFL forbids using a
  **Reserved Font Name** for a Modified Version, and subsetting a font and converting it to `.woff2` produce a
  modified file under most readings of the OFL FAQ. Using our own names keeps the package valid whether or not a
  family declares a Reserved Font Name. File names are renamed the same way
  (`aeterna-thai-sans-thai-400.woff2`, …).
- Before a family is added the maintainer records, in `NOTICE`: the upstream source and version, the copyright line,
  whether the licence declares a Reserved Font Name (and which), and the subset command used.
- Open question: the `OFL.txt` shipped today with IBM Plex Sans Thai in `aeterna_phonekit` and `aeterna_notify` carries
  only "Copyright 2019 IBM Corp." lines and no Reserved Font Name. The upstream IBM Plex repository's licence has been
  published with the Reserved Font Name "Plex" in some versions. This was not checked against upstream for this
  spec. If upstream reserves "Plex", the renaming above is required for this package, and the existing kit packages
  that ship the files under the name "IBM Plex Sans Thai" need the same review.

### CSS

`html/thai.css` declares every face with `@font-face` (`font-display: swap`, `unicode-range` per subset so a page
downloads only the subsets it draws) and two custom properties:

```css
:root {
  --font-thai-ui:   "Aeterna Thai Sans", system-ui, sans-serif;
  --font-thai-text: "Aeterna Thai Text", "Aeterna Thai Sans", system-ui, sans-serif;
}
```

Thai line height: the file sets nothing on elements. The README recommends `line-height: 1.6` or more for Thai text,
because stacked marks (tone mark over an upper vowel) are clipped at lower values. Measured on CEF 103 in game: not
yet (W0 spike, below).

## Word breaker

### Engines

The breaker has two engines and picks one per page load:

| Engine | When | Notes |
| --- | --- | --- |
| `segmenter` | `Intl.Segmenter` exists, and a probe segments the fixed string `ภาษาไทยง่ายนิดเดียว` into more than one word | Chromium's ICU data includes a Thai dictionary. Costs nothing to ship |
| `dictionary` | otherwise | Longest-matching with a bundled word list (§ Dictionary) |

Open question (W0 spike): whether FiveM's CEF 103 build has `Intl.Segmenter` with Thai word data, and whether it
already wraps Thai text at word boundaries with plain CSS. If CEF wraps Thai correctly on its own, the breaker is still
needed for cutting text at a word and for marking break points in narrow layouts, but `wrap()` stops being the
default advice in the README.

### Dictionary

- File: `html/thai/words.js`, a plain JavaScript file that assigns one array of strings, **one word per line**, sorted,
  UTF-8 Thai characters written as themselves (no `\u` escapes, no base64, no packed trie). This keeps it readable
  and clear of the scanner's `obfuscation` rule (escape runs, base64 literals, lines over 1000 characters) and its
  `opaque-file` rule (average line length over 300).
- Source: ICU's Thai break-iterator dictionary word list (`thaidict.txt` in the ICU source tree), under the Unicode
  License v3, a permissive licence compatible with MIT redistribution. The licence text goes into
  `html/thai/LICENSE-words.txt` and the source and version into `NOTICE`. Open question: the exact ICU release to pin,
  and whether the owner prefers a smaller list (the full list is in the order of 24,000 words, estimated 400–500 KB as
  UTF-8 JavaScript; not measured). A list derived from LGPL or GPL sources (for example libthai's dictionary) is not
  accepted: the package is MIT and bundles no copyleft data (ADR 0006 decision 3 applies in spirit).
- Words added by the owner: `AeternaThai.addWords(list)` at runtime (≤ 2,000 words, each 1–40 characters, Thai and
  Latin letters only), for names of places, jobs and brands in their city.

### Algorithm (`dictionary` engine)

Maximal matching over Thai runs only; Latin, digits, spaces and punctuation are split as they are.

1. Split the text into runs: Thai (U+0E00–U+0E7F) and everything else.
2. For a Thai run, find the segmentation with the fewest unknown characters, then the fewest words (dynamic
   programming over positions, dictionary lookups through a `Set` and a maximum word length of 40).
3. Unknown stretches are kept whole up to the next position where a dictionary word starts.
4. Never split between a base consonant and a following combining mark (U+0E31, U+0E34–U+0E3A, U+0E47–U+0E4E), and
   never before a following vowel (U+0E30, U+0E32, U+0E33, U+0E45) or after a leading vowel (U+0E40–U+0E44); these
   cluster rules apply to both engines' output as a final pass.
5. Input longer than 4,000 characters is split at spaces and newlines first; a single run longer than 4,000 Thai
   characters is cut there with no dictionary pass (keeps a page responsive on hostile input).

### API (JavaScript, global `AeternaThai` from `html/thai/break.js`)

| Call | Returns | Notes |
| --- | --- | --- |
| `AeternaThai.engine()` | `'segmenter'` · `'dictionary'` | The engine picked for this page |
| `AeternaThai.words(text)` | `string[]` | Segments in order; joining them gives back `text` exactly |
| `AeternaThai.wrap(el, text)` | `void` | Empties `el`, then appends text nodes with a `<wbr>` element between Thai words. Built with `document.createTextNode` and `document.createElement('wbr')`; never `innerHTML` (AGENTS.md rule 4) |
| `AeternaThai.cut(text, n, ellipsis = '…')` | `string` | At most `n` visible characters (combining marks count 0, as `AeternaCore.text.len`), ending at a word boundary when one exists in the last 40 % of the limit, else at a cluster boundary |
| `AeternaThai.len(text)` | `number` | Visible characters, same rule as `AeternaCore.text.len` |
| `AeternaThai.addWords(list)` | `number` | Count of words accepted |

The breaker never inserts U+200B (zero-width space) into strings. Reason: `AeternaCore.text.clean` removes
U+200B–U+200F on the server, so a string that went through the server would lose them, and a ZWSP copied by a player
into chat would travel. `wrap()` uses `<wbr>` elements, which exist only in the page.

## Use from a page

A server owner's own resource:

```html
<link rel="stylesheet" href="nui://aeterna_thai/html/thai.css">
<script src="nui://aeterna_thai/html/thai/words.js"></script>
<script src="nui://aeterna_thai/html/thai/break.js"></script>
```

ADR 0004 decision 6 measured (spike S2, 2026-11-17) that a page can use a stylesheet and an `@font-face` font served by
another resource. Loading a **script** from another resource by `nui://` was not part of S2 (open question, W0 spike).

Kit packages: no `aeterna_*` package has an edge to `aeterna_thai` (ADR 0006 decision 5), so no kit package links its
files, and `check-kit-graph` would refuse a `nui://aeterna_thai/` path in one. A server owner applies the Thai fonts to
the kit's pages through the existing theme override: their own theme file (set with `setr aeterna_theme`) may
`@import url("nui://aeterna_thai/html/thai.css");` and set `--font-*` tokens. Open question: whether kit packages
should get an optional edge to `aeterna_thai` so they can use `wrap()` and `cut()`; that is an ADR 0006 change.

`fxmanifest.lua` lists every file under `files { 'html/thai.css', 'html/fonts/*.woff2', 'html/thai/*.js' }` so other
resources' pages can load them.

## Configuration

None in 0.1. No convars.

## Events (network)

None.

## NUI messages

`aeterna_thai` has a hidden `ui_page` (`html/selftest.html`) used only by its self-tests. It never takes focus and
draws nothing unless an eye test asks it to.

Lua → NUI: `selftest:run { runId, name }`, `selftest:show { runId }`, `selftest:hide`.
NUI → Lua callbacks: `selftestResult { runId: string ≤ 24, name: string ≤ 96, ok: boolean, detail: string ≤ 300 }`,
validated (schema and the run/test being in flight on this client) before it is passed to core's client-local event
`aeterna_core:selftest:report`. Text is set with `textContent` only.

## Commands and keys

None.

## Storage

None.

## Locale keys

None in the resource (it shows no player-facing text). The self-test eye card text is English and Thai inline in
`html/selftest.html`, because the resource has no hard edge to core's `t()` (open question: whether to ship
`locales/*.lua` anyway for consistency with ADR 0004's per-package checklist).

## `oss.json` capabilities

```json
{ "http": [], "commands": [], "registeredCommands": [],
  "convars": { "read": [], "write": [] },
  "netEvents": { "server": [], "client": [] },
  "nui": true, "db": { "tables": [], "ddl": false }, "files": { "write": [] } }
```

`nui` is `true` only because of the hidden self-test page. No HTTP, no commands, no convars, no net events, no file
writes. `fivem-devkit safety` `font-assets` checks the fonts; `NOTICE` lists both font families and the word list.

## Tests

`node --test` (the breaker is plain JavaScript; `break.js` exports for Node when `module` exists):

1. `words()` round trip: joining the segments of 50 sample sentences gives back the input exactly.
2. Known segmentations (dictionary engine, 30 fixed cases): `ภาษาไทยง่ายนิดเดียว` → `ภาษา|ไทย|ง่าย|นิด|เดียว`;
   mixed `ไปที่ Legion Square แล้วรอ` keeps the Latin words whole; digits and punctuation are their own segments.
3. Cluster rules: no segment starts with a combining mark or a following vowel, none ends with a leading vowel
   (generated check over every case).
4. `cut()`: `n` counts visible characters; the result never ends inside a cluster; it ends at a word boundary when
   one is in range; `n` larger than the text returns the text unchanged.
5. `len()` equals `AeternaCore.text.len` on the same 50 sentences (the Lua function is run through the busted spec
   with the same fixture file).
6. Hostile input: 10,000 Thai characters with no dictionary word finish in under 200 ms on CI; 4,001-character runs
   are cut without a dictionary pass.
7. `addWords`: over 2,000 words, a 41-character word and a word with `<` are refused; a city name added becomes one
   segment.
8. `wrap()` (jsdom or a minimal DOM stub): produces only text nodes and `wbr` elements; `innerHTML` is never touched.

Static checks: `fivem-devkit safety` passes `font-assets` (every `.woff2` in `html/fonts/`, `OFL.txt` present, total
≤ 1 MB); no line in `words.js` is over 1000 characters.

Smoke (kit-test server):

1. A test resource page links the three files; the Thai sample renders in both families at 400/500/600 with marks
   stacked correctly (no boxes, no floating marks).
2. `AeternaThai.engine()` is logged; both engines produce the same segments on the fixed sample (the `dictionary`
   engine forced by a test flag).
3. A narrow box with `wrap()` breaks lines between words; the same box without it is screenshotted for comparison.
4. A kit page with the owner's theme importing `thai.css` shows the Thai family.

## Self-tests (0.3)

Registered through core's local events (optional edge), and again on `aeterna_core:hello`.

| name | kind | players | destructive | expect (eye) | skip-when |
| --- | --- | --- | --- | --- | --- |
| `aeterna_thai.files` | headless | 1 | n | — | — |
| `aeterna_thai.fonts_load` | headless (`side = 'client'`) | 1 | n | — | — |
| `aeterna_thai.breaker` | headless (`side = 'client'`) | 1 | n | — | — |
| `aeterna_thai.render` | eye | 1 | n | A card shows one Thai paragraph twice in a narrow box, in "Aeterna Thai Sans" and "Aeterna Thai Text". No square boxes, tone marks sit above their vowels, and lines break between words, not inside them | — |

`files` checks with `LoadResourceFile` that `html/thai.css`, `html/fonts/OFL.txt`, `html/thai/words.js` and
`html/thai/break.js` exist and are not empty. `fonts_load` runs in the hidden page: `document.fonts.load()` for each
family and weight resolves and `document.fonts.check()` is true. `breaker` runs 10 fixed cases and reports the engine
in its detail (`segmenter` or `dictionary`; both are PASS).

## Support scope

- Tested on (pilot): FXServer Enhanced, CEF as shipped with it. Legacy is expected to behave the same (the files are
  static) but is listed as untested in the pilot table until run.
- Not supported: in-game GTA text, pages that load the files through anything but `nui://aeterna_thai/…`, modified
  copies of the word list.
- The package is MIT; the fonts are OFL 1.1 and the word list is under the Unicode License v3, each with its own
  licence file.

## Done when

All `node --test` and busted cases pass, `fivem-devkit safety` reports 0 errors (including `font-assets`) and 0
over-declared items, `check-kit-graph` accepts the optional core edge and no other edge, `NOTICE` names both families
and the word list with their versions and Reserved Font Name status, the smoke steps pass, the self-tests report
PASS, and the owner has passed the render screenshots.
