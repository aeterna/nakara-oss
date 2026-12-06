# aeterna_thai

Thai fonts and a Thai word breaker for NUI pages in the AETERNA Starter Kit 0.3 ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) · [spec](../../docs/specs/aeterna_thai.md)). The package serves the IBM Plex Sans Thai faces from one resource, so a server owner's own pages and the kit's pages (through the owner's theme override) can draw Thai without copying font files into every resource.

**Pilot:** this package is part of Starter Kit 0.3, released as a pilot (pre-release `0.1.0-pilot.1`) without a full live test ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 11). What was tested and what was not: [the kit's pilot table](../../kits/starter/README.md#pilot). Report breakage with the [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) template; vulnerabilities go through [SECURITY.md](../../SECURITY.md).

ฟอนต์ไทยและตัวแบ่งคำไทยสำหรับหน้า NUI ใน AETERNA Starter Kit 0.3 ให้ resource เดียวเสิร์ฟฟอนต์ IBM Plex Sans Thai หน้าเว็บของผู้ดูแลเซิร์ฟเวอร์และหน้าของชุดคิทจึงใช้ฟอนต์ไทยได้โดยไม่ต้องคัดลอกไฟล์ฟอนต์ไปทุก resource

---

## What it does / การทำงาน

- **Thai fonts (ฟอนต์ไทย):** `html/thai.css` declares the six unmodified IBM Plex Sans Thai `.woff2` faces (weights 400, 500, 600; `thai` and `latin` subsets) with `font-display: swap` and a `unicode-range` per subset, so a page downloads only the subsets it draws. It exposes `--font-thai-ui` and `--font-thai-text`; it sets nothing on elements.
- **A Thai word breaker (ตัวแบ่งคำไทย):** `html/thai/break.js` exposes the global `AeternaThai` (`engine`, `words`, `wrap`, `cut`, `len`, `addWords`). It picks `Intl.Segmenter` when it works, otherwise a bundled dictionary (`html/thai/words.js`), and never inserts a zero-width space into a string. The API and limits are in the [spec § Word breaker](../../docs/specs/aeterna_thai.md#word-breaker).

## Install / การติดตั้ง

```cfg
ensure aeterna_thai          # anywhere; before the resources whose pages use it is enough
```

`aeterna_thai` has no dependencies and does not need `aeterna_core`. A server owner's own resource links the files by `nui://` path; nothing else is required.

## Use from a page / การเรียกใช้จากหน้าเว็บ

Add these three lines to the page, in this order:

```html
<link rel="stylesheet" href="nui://aeterna_thai/html/thai.css">
<script src="nui://aeterna_thai/html/thai/words.js"></script>
<script src="nui://aeterna_thai/html/thai/break.js"></script>
```

Then use the custom properties in the page's stylesheet:

```css
.thai-text {
    font-family: var(--font-thai-text);
    line-height: 1.6;
}
```

The two scripts are plain browser scripts; they define `AeternaThai` and run no code until the page calls it. A page that only needs the fonts can link `thai.css` and skip the scripts.

## Kit pages: theme `@import` / หน้าของชุดคิท

No `aeterna_*` package has an edge to `aeterna_thai`, so no kit package links these files directly. Apply the Thai fonts to the kit's pages through the existing theme override: the owner's own theme file (set with `setr aeterna_theme`) may import the stylesheet and point the kit tokens at the Thai family:

```css
@import url("nui://aeterna_thai/html/thai.css");

:root {
    --font: var(--font-thai-text);
    --font-thai-ui: "IBM Plex Sans Thai", system-ui, sans-serif;
}
```

## Thai line height / ความสูงบรรทัด

The stylesheet sets nothing on elements. For Thai text the README recommends `line-height: 1.6` or more: at lower values the stacked marks (a tone mark over an upper vowel) can be clipped. This value was not measured on the in-game renderer yet.

## Out of scope / ขอบเขตที่ไม่อยู่ในรุ่นนี้

- **In-game GTA text:** `.gfx` scaleform, the pause menu, the key settings menu, native notifications and 3D text drawn with natives. Nothing here changes how the game itself draws Thai.
- Fonts for languages other than Thai and Latin; icon fonts; variable fonts.
- Server-side (Lua) word breaking. The breaker runs in the NUI page; `AeternaCore.text` stays the server-side helper for length and cutting by visible characters.
- Spell checking, transliteration, Thai numeral conversion and Buddhist-era dates (core's `time.format` owns dates).

## Engines / เอนจิน

The breaker has two engines: `segmenter` (Chromium's ICU Thai dictionary, through `Intl.Segmenter`) and `dictionary` (longest matching with the bundled word list). **Whether FiveM's CEF 103 build has `Intl.Segmenter` with Thai word data, and whether it already wraps Thai text at word boundaries with plain CSS, is not yet measured** (the lane H′ spike); both engines are acceptable and the dictionary engine is the fallback. `AeternaThai.engine()` reports which one a page picked.

The bundled word list is ICU 79.1's Thai dictionary: 26,383 words, 625 KB (`html/thai/words.js`, Unicode License v3 in `html/thai/LICENSE-words.txt`). A page that only uses the `segmenter` engine can skip loading `words.js`.

## Capabilities / สิทธิ์การใช้งาน

From [`oss.json`](oss.json). Keep this table in sync with it; widening a capability needs maintainer review.

| Capability | Declared |
|---|---|
| HTTP requests | none |
| `ExecuteCommand` | none |
| Registered commands | none |
| Convars read | none |
| Convars written | none |
| Server net events (accepted from clients) | none |
| Client net events (accepted from the server) | none |
| NUI | yes (the hidden self-test page, added with the self-tests; it never takes focus and draws nothing unless an eye test asks it to) |
| Database tables | none (no DDL) |
| Files written | none |

## Tests / การทดสอบ

From the repository root:

```sh
busted --config-file=.busted packages/thai/spec
```

The busted spec pins the manifest's `files` block and checks that `html/thai.css` names all six `.woff2` files that exist on disk and declares both custom properties. `fivem-devkit safety` checks the fonts under `font-assets`: OFL-licensed `.woff2` only, inside `html/fonts/`, with `html/fonts/OFL.txt` beside them, at most 1 MB.

Self-tests: 0.3 ships `aeterna_thai.files` only; the `fonts_load`, `breaker` and `render` rows are not in this package yet.

## License / สัญญาอนุญาต

MIT. See [LICENSE](../../LICENSE). The bundled IBM Plex Sans Thai fonts are SIL Open Font License 1.1; see [NOTICE](NOTICE) and [html/fonts/OFL.txt](html/fonts/OFL.txt).
