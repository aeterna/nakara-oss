# aeterna_firsthour

A first-hour path for new players, written entirely in config: an ordered list of steps, a short hint for the current step, and a small reward when the path is finished. The server decides when a step is done; the client only shows the path ([spec](../../docs/specs/aeterna_firsthour.md) · [ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md)).

**Pilot:** this package is part of Starter Kit 0.3, released as a pilot (pre-release `0.1.0-pilot.2`) without a full live test ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 11). What was tested and what was not: [the kit's pilot table](../../kits/starter/README.md#pilot). Report breakage with the [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) template; vulnerabilities go through [SECURITY.md](../../SECURITY.md).

เส้นทางชั่วโมงแรกสำหรับผู้เล่นใหม่ ตั้งค่าทั้งหมดได้ในไฟล์ config: รายการขั้นตอนตามลำดับ คำใบ้สั้น ๆ สำหรับขั้นตอนปัจจุบัน และรางวัลเล็ก ๆ เมื่อทำครบ เซิร์ฟเวอร์เป็นผู้ตัดสินว่าขั้นตอนสำเร็จเมื่อใด ฝั่งผู้เล่นมีหน้าที่แสดงผลเท่านั้น


---

## What it does / การทำงาน

- **One step at a time (ทีละขั้นตอน):** The path is an ordered list of 1–12 steps. Only the current step can complete, and every completion is checked on the server with server data, never because the client said so.
- **Visible progress (เห็นความคืบหน้า):** A small corner tracker shows the current step, its hint and the distance for a `near` step. The full checklist (done / current / later, the skip button and the reward line) opens from the uikit menu, the `aeterna_firsthour_open` command or its key mapping.
- **Short path, small reward (เส้นทางสั้น รางวัลเล็ก):** The shipped sample has five steps that work on every server: wait 2 minutes, walk to a marked point, open the checklist, walk to a second point, wait 5 minutes. The owner replaces them.
- **Server-owned progress (ข้อมูลอยู่บนเซิร์ฟเวอร์):** Progress lives in server-side resource KVP keyed by character. There are no database tables and the player cannot edit it.
- **Reward through the bridge (รางวัลผ่าน bridge):** Money and items are given only through `AeternaCore.fw.money` / `AeternaCore.fw.item`. On a standalone server the path still runs but the reward is reported as unavailable.
- **Deliberate limits (ขอบเขตที่จำกัดไว้):** No branching paths, per-job paths, world waypoints, cutscenes, voice-over, in-game editor or repeating paths in 0.1.

## Install / การติดตั้ง

1. Download `aeterna_firsthour-<version>.zip` from the [Releases](https://github.com/aeterna/nakara-oss/releases) page and verify it (see below).
2. Extract it into your `resources/` folder so you have `resources/aeterna_firsthour/fxmanifest.lua`.
3. Ensure the dependencies start first and grant the admin permission in `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_firsthour
   add_ace group.admin aeterna.firsthour.admin allow
   ```

The player opens the checklist from the uikit menu (F5 by default) or binds a key in **Settings → Key Bindings → FiveM → "First hour checklist"** (no default key). `aeterna_notify` is not required and nothing in 0.1 listens to its events.

## Config / การตั้งค่า

`config.lua` ships the defaults below.

| Key | Default | Meaning / ความหมาย |
|---|---|---|
| `Config.enabled` | `true` | `false`: nothing starts; existing progress is kept / ปิดการเริ่มเส้นทางใหม่ โดยไม่ลบความคืบหน้าเดิม |
| `Config.startFor` | `'new'` | `new`: characters first seen after install start on their first load · `none`: only an admin starts a player / เริ่มอัตโนมัติเฉพาะตัวละครใหม่ หรือให้แอดมินเริ่มเอง |
| `Config.existingGraceHours` | `72` | Hours after the install time during which an unrecorded character counts as existing (`0–336`) / ช่วงผ่อนผันสำหรับตัวละครเก่าที่ยังไม่มีบันทึก |
| `Config.expireDays` | `7` | Days after the start when an unfinished path closes with no reward (`1–30`) / จำนวนวันก่อนเส้นทางที่ยังไม่เสร็จจะปิดลง |
| `Config.allowSkip` | `true` | The player may skip the whole path from the checklist, with no reward / อนุญาตให้ผู้เล่นข้ามทั้งเส้นทางโดยไม่ได้รับรางวัล |
| `Config.tracker` | `'corner'` | `corner`: show the small current-step tracker · `off`: only the checklist panel / แสดงตัวติดตามมุมจอหรือแสดงเฉพาะแผงรายการ |
| `Config.steps` | 5 sample steps | Ordered list, `1–12` steps; schema below / รายการขั้นตอนตามลำดับ |
| `Config.reward` | `{ money = { account = 'cash', amount = 500 }, items = {} }` | Given once when the last step is done / รางวัลที่ให้ครั้งเดียวเมื่อทำขั้นตอนสุดท้ายเสร็จ |
| `Config.maxRewardMoney` | `5000` | A money reward above this is refused at start and the path does not start / เพดานเงินรางวัล |
| `Config.checkSeconds` | `5` | How often the server re-checks `near`, `item`, `job` and `time` steps (`2–30`) / ความถี่ในการตรวจขั้นตอนฝั่งเซิร์ฟเวอร์ |

A bad step logs one `error` with its path and the path does not start. Locale keys in `title` and `hint` are looked up in this resource's `locales/*.lua`; a missing key is shown as the key itself and logs one `warn` at start.

## Steps / ขั้นตอน

Each step has `id` (unique, `^[%w_%-]+$`, ≤ 32), `title` and optional `hint` (locale keys), a `kind`, per-kind `args`, and an optional small `reward`.

| Sample step | Kind | Args | Done when |
|---|---|---|---|
| `arrive` | `time` | `seconds = 120` | The player has been on the path, online, for 2 minutes |
| `phone` | `near` | `x`, `y`, `z`, `radius = 20` | The player is inside the radius at a check |
| `checklist` | `command` | `command = 'aeterna_firsthour_open'` | The player opened the checklist with this package's own command or key (the uikit menu does not count) |
| `job_centre` | `near` | `x`, `y`, `z`, `radius = 20` | The player is inside the radius at a check |
| `first_hour` | `time` | `seconds = 300` | The player has been on the path, online, for 5 minutes |

Supported kinds are `time`, `near`, `item`, `job`, `command` and `event`. `item` and `job` need a framework; on a standalone server they are skipped (no step reward, no `stepDone`) with one `warn` per step at start and shown as "not available on this server". A `command` step accepts only this package's own `aeterna_firsthour_open`. An `event` step completes only through the `complete(src, stepId)` export or the server-local `aeterna_firsthour:complete` event.

## Reward / รางวัล

```lua
Config.reward = {
    money = { account = 'cash', amount = 500 },   -- optional; 'cash' or 'bank'
    items = { { name = 'water', count = 2 } },    -- optional; at most 4 entries
}
```

A step may carry the same `reward` shape. Rewards are given once per character key; a record found mid-payment is never retried, so a crash cannot pay twice. Money goes through `AeternaCore.fw.money.add`, items through `AeternaCore.fw.item.add`. An error from the bridge (for example `unsupported` in standalone) is stored and the player sees `firsthour.reward.unavailable`; the path still finishes.

## Commands and keys / คำสั่งและปุ่มลัด

- `aeterna_firsthour_open` and `+aeterna_firsthour_open` / `-aeterna_firsthour_open` — open the checklist (key mapping, no default key)
- `aeterna_firsthour_start <serverId>` — console or ACE `aeterna.firsthour.admin`: start the path for that player
- `aeterna_firsthour_reset <serverId>` — console or ACE `aeterna.firsthour.admin`: delete that player's record

The client export `exports.aeterna_firsthour:skip()` asks the player to confirm and then asks the server to skip the path; it returns `true` when the request was sent and `false` when skipping is off or the player did not accept.

## Storage and honest limits / ที่เก็บข้อมูลและข้อจำกัด

| Key | Value |
|---|---|
| `aeterna_firsthour:progress:v1:<who>` | progress record (well under 2 KB) |
| `aeterna_firsthour:installedAt:v1` | unix seconds of the first start |

- **No character creation date (ไม่มีวันสร้างตัวละคร):** neither supported framework gives one through `AeternaCore.fw` in 0.3, so `startFor = 'new'` uses the install time plus `Config.existingGraceHours`. An old character whose first load is after the window looks new; a brand-new character created inside the window skips. Admins correct either case with `aeterna_firsthour_start` / `aeterna_firsthour_reset`. An owner who installs on a fresh server sets `Config.existingGraceHours = 0`.
- **Server KVP only (เก็บเฉพาะ KVP ฝั่งเซิร์ฟเวอร์):** no database tables, no client KVP, and nothing leaves the server except the two server-local events.
- **Rewards are small and narrow (รางวัลจำกัด):** cash or bank money and at most four item stacks. On standalone servers the path runs but the reward is unavailable.
- **Pilot scope (ขอบเขต pilot):** not yet live-tested across every supported framework; see the spec's smoke list. Not supported: QBCore, older ESX 1.x, private framework forks, and rewards outside money and items.

## Capabilities

What this resource is allowed to do to your server, from [`oss.json`](oss.json). Keep this table in sync with `oss.json`; widening a capability needs maintainer review.

| Capability | Declared |
|---|---|
| HTTP requests | none |
| `ExecuteCommand` | none |
| Registered commands | `aeterna_firsthour_open`, `+aeterna_firsthour_open`, `-aeterna_firsthour_open`, `aeterna_firsthour_start`, `aeterna_firsthour_reset` |
| Convars read | none |
| Convars written | none |
| Server net events (accepted from clients) | `aeterna_firsthour:sv:hello`, `aeterna_firsthour:sv:skip` |
| Client net events (accepted from the server) | `aeterna_firsthour:cl:state`, `aeterna_firsthour:cl:done`, `aeterna_firsthour:cl:confirmSkip`, `aeterna_firsthour:cl:selftestReward` |
| NUI | yes |
| Database tables | none (no DDL) |
| Files written | none |

Framework calls go only through `AeternaCore.fw`; this package never names `qbx_core`, `es_extended` or `ox_inventory`.

## Verify before you install

Every release zip is built in CI and carries a build-provenance attestation. Check both the attestation and the checksum before you put it on your server:

```sh
gh attestation verify aeterna_firsthour-<version>.zip --repo aeterna/nakara-oss --signer-workflow aeterna/nakara-oss/.github/workflows/release.yml
sha256sum -c SHA256SUMS --ignore-missing
```

Then read the capability table above (or `oss.json` inside the zip).

## Tests

From the repository root:

```sh
busted --config-file=.busted
```

The config spec loads `config.lua` and checks that its steps and reward pass `FirsthourLogic.validateConfig` with `Config.maxRewardMoney`.

## Self-tests / การทดสอบตัวเอง

Six rows in `aeterna_core`'s self-test runner ([spec § Self-tests](../../docs/specs/aeterna_firsthour.md#self-tests-03)):

| Name | Kind | What it checks |
| --- | --- | --- |
| `config` | headless | `Config` passes the same check the resource runs at start |
| `step_logic` | headless | A fake two-step path advances and finishes |
| `progress_store` | mock | Saves, reads and deletes a record under the fake key `test:a` |
| `fw_reachable` | headless | `AeternaCore.fw` answers (`standalone` passes) |
| `tracker` | eye | A temporary two-step card in the corner; you judge it on screen. Skipped when `Config.tracker = 'off'` |
| `reward_give` | ped, destructive | Pays you 1 cash and takes it back, only in a run that allows writes. Skipped in standalone |

None of them reads or changes your real progress record.

## Support scope / ขอบเขตการรองรับ

- **Supported / รองรับ:** FXServer Enhanced (Lua 5.4 and 5.5) with `aeterna_core` and `aeterna_uikit`; standalone for the path without rewards; Qbox and ESX Legacy 1.16.x through `AeternaCore.fw` for `item` and `job` steps and rewards.
- **Not supported / ไม่รองรับ:** QBCore, older ESX 1.x, private framework forks, rewards other than money and items, and running without `aeterna_core` or `aeterna_uikit`.

## License

MIT. See [LICENSE](../../LICENSE).
