# AETERNA Starter Kit

ชุดพื้นฐาน 17 ตัว (0.4) สำหรับเปิดเซิร์ฟ FiveM ของตัวเอง ใช้แยกทีละตัวหรือลงทั้งชุดก็ได้ · Seventeen base resources (0.4) for running your own FiveM server. Use one or use them all.

| Resource | Version | ไทย | English |
| --- | --- | --- | --- |
| `aeterna_core` | 0.4.0-pilot.2 | ฐานร่วม: focus, ภาษา, เวลา, ที่เก็บข้อมูล, ทะเบียน self-test | Shared base: focus, locale, time, storage, self-test registry |
| `aeterna_uikit` | 0.4.0-pilot.1 | panel, confirm, input, progress, skill check, เมนู | Panels, prompts, progress, skill check, menu |
| `aeterna_notify` | 0.4.0-pilot.1 | toast, ประกาศ, ข้อความต้อนรับ | Toasts, announcements, message of the day |
| `aeterna_layout` | 0.4.0-pilot.1 | ให้ผู้เล่นลากและย่อขยาย UI | Lets players move and scale the UI |
| `aeterna_hudkit` | 0.4.0-pilot.1 | แถบสถานะ, รถ, ถนน, มินิแมป, ตัวบอกเสียงพูด (ถ้ามี `pma-voice`) | Status bars, vehicle, street, minimap, voice indicator (with `pma-voice`) |
| `aeterna_phonekit` | 0.4.0-pilot.1 | โทรศัพท์และ API ให้เพิ่มแอป | Phone shell and an app API |
| `aeterna_invkit` | 0.4.0-pilot.1 | stash ส่วนตัวและการใช้ไอเทมบน `ox_inventory` | Personal stash and item use on `ox_inventory` |
| `aeterna_radial` | 0.4.0-pilot.1 | เมนูวงกลมที่ resource อื่นเพิ่มช่องได้ | A radial menu other resources add slots to |
| `aeterna_loading` | 0.4.0-pilot.1 | หน้าโหลดที่บอกขั้นตอนโหลดจริง | A loading screen that shows the real loading stages |
| `aeterna_testkit` | 0.4.0-pilot.1 | เมนูทดสอบในเกม รัน self-test ทุกตัวและเขียนรายงาน | In-game test menu that runs every self-test and writes a report |
| `aeterna_phonecall` | 0.4.0-pilot.1 | เบอร์โทร ข้อความ และโทรด้วยเสียง (ใช้ `pma-voice` บน Legacy) | Phone numbers, SMS and voice calls (`pma-voice` on Legacy) |
| `aeterna_camera` | 0.4.0-pilot.1 | แอปกล้องและแกลเลอรี (ถ่ายรูปเมื่อมี `screenshot-basic`) | Camera and gallery apps (photos need `screenshot-basic`) |
| `aeterna_firsthour` | 0.2.0-pilot.1 | เส้นทางชั่วโมงแรกสำหรับผู้เล่นใหม่: ขั้นตอน คำใบ้ และรางวัลเล็ก ๆ | First-hour path for new players: steps, hints and a small reward |
| `aeterna_thai` | 0.1.0-pilot.2 | ฟอนต์ไทยสำหรับหน้า NUI และตัวตัดคำไทย | Thai fonts for NUI pages and a Thai word breaker |
| `aeterna_guard` | 0.2.1 | รูปแบบป้องกันฝั่งเซิร์ฟเวอร์ เริ่มที่ observe ([ไม่ใช่ระบบกันโกง](../../docs/guard-is-not-an-anticheat.md)) | Server-side protection patterns; starts in observe ([not an anticheat](../../docs/guard-is-not-an-anticheat.md)) |
| `aeterna_gate` | 0.1.0-pilot.2 | ไวต์ลิสต์ด้วยใบสมัคร Discord (ต้องมี `nakara_tickets`) | Whitelist by Discord application (needs `nakara_tickets`) |
| `aeterna_pulse` | 0.1.0-pilot.2 | สถิติการกลับมาเล่น ส่งให้ Tickets (ต้องมี `nakara_tickets`) | Play-session retention events sent to Tickets (needs `nakara_tickets`) |

ตัวเสริมที่ไม่บังคับ · Optional: `ox_inventory` (`aeterna_invkit`), `pma-voice` (`aeterna_phonecall`, ตัวบอกเสียงของ `aeterna_hudkit`), `screenshot-basic` (`aeterna_camera`), `nakara_tickets` (`aeterna_gate`, `aeterna_pulse`; pair it first). ถ้าไม่มี ฟีเจอร์ที่ต้องใช้จะบอกว่าใช้ไม่ได้ · Without them, the feature that needs them reports itself unavailable.

## Pilot

0.4 ออกเป็น pilot (pre-release) โดยยังไม่ได้ทดสอบสดครบทุกแบบ ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) ข้อ 11) · 0.4 is released as a pilot (pre-release) without a full live test ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 11).

- แจ้งปัญหาด้วยแบบฟอร์ม [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) · ช่องโหว่แจ้งผ่าน [SECURITY.md](../../SECURITY.md) เท่านั้น · Report breakage with the [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) template; report a vulnerability only through [SECURITY.md](../../SECURITY.md).
- ปัญหาที่ทำให้เซิร์ฟเปิดไม่ขึ้นหรือข้อมูลหาย แก้ในวันเดียวกัน ที่เหลือเข้า `pilot.N` ถัดไป · A report that stops a server from starting or loses data is fixed the same day; other breakage goes into the next `pilot.N`.
- รุ่น 0.2 ยังอยู่ใน Releases และ recipe ปักรุ่นไว้ จึงถอยกลับได้ · The 0.2 releases stay published and the recipes pin versions, so a server can go back.

### ทดสอบแล้วและยังไม่ได้ทดสอบ · Tested and not tested

<!-- kit-evidence:start -->
| Resource | Qbox · Enhanced (`qbox-gta5enhanced`) | ESX · Enhanced (`esx-gta5enhanced`) | Qbox · Legacy (`qbox-gta5`) | ESX · Legacy (`esx-gta5`) |
| --- | --- | --- | --- | --- |
| `aeterna_core` 0.4.0-pilot.1 | ทดสอบจากคอนโซล (ยังไม่ทดสอบ fw player, fw money roundtrip) · Tested from the console; fw player, fw money roundtrip not tested (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 2 · 2 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล (ยังไม่ทดสอบ fw player, fw money roundtrip) · Tested from the console; fw player, fw money roundtrip not tested (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 2 · 2 not run | ทดสอบจากคอนโซล (ยังไม่ทดสอบ fw player, fw money roundtrip) · Tested from the console; fw player, fw money roundtrip not tested (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 2 · 2 not run |
| `aeterna_uikit` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 6 · 6 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 6 · 6 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 6 · 6 not run |
| `aeterna_notify` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 7 · 7 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 7 · 7 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 7 · 7 not run |
| `aeterna_layout` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 6 · 6 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 6 · 6 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 6 · 6 not run |
| `aeterna_hudkit` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 6 · 6 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 6 · 6 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 6 · 6 not run |
| `aeterna_phonekit` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 22 · 22 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 22 · 22 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 22 · 22 not run |
| `aeterna_invkit` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 7 · 7 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 7 · 7 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 7 · 7 not run |
| `aeterna_radial` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 4 · 4 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 4 · 4 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 4 · 4 not run |
| `aeterna_phonecall` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 6 · 6 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 7 · 7 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 7 · 7 not run |
| `aeterna_camera` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 5 · 5 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 5 · 5 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 5 · 5 not run |
| `aeterna_loading` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 2 · 2 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 2 · 2 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 2 · 2 not run |
| `aeterna_firsthour` 0.2.0-pilot.1 | ทดสอบจากคอนโซล (ยังไม่ทดสอบ reward give) · Tested from the console; reward give not tested (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 3 · 3 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล (ยังไม่ทดสอบ reward give) · Tested from the console; reward give not tested (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 3 · 3 not run | ทดสอบจากคอนโซล (ยังไม่ทดสอบ reward give) · Tested from the console; reward give not tested (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 3 · 3 not run |
| `aeterna_guard` 0.2.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 2 · 2 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 2 · 2 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 2 · 2 not run |
| `aeterna_thai` 0.1.0-pilot.2 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) |
| `aeterna_testkit` 0.4.0-pilot.1 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b180) · ข้าม 4 · 4 not run | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, qbx_core 1.24.1, b38435) · ข้าม 4 · 4 not run | ทดสอบจากคอนโซล · Tested from the console (2026-12-22, es_extended 1.16.3, b38435) · ข้าม 4 · 4 not run |
| `aeterna_gate` 0.1.0-pilot.2 | ยังไม่ทดสอบ · Not tested | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ยังไม่ทดสอบ · Not tested | ยังไม่ทดสอบ · Not tested |
| `aeterna_pulse` 0.1.0-pilot.2 | ยังไม่ทดสอบ · Not tested | รออัปสตรีม (an ESX release that runs on Lua 5.5) · Waits: an ESX release that runs on Lua 5.5 | ยังไม่ทดสอบ · Not tested | ยังไม่ทดสอบ · Not tested |
<!-- kit-evidence:end -->

#### บันทึกการทดสอบ 2026-12-06 · 2026-12-06 record

ทดสอบ 2026-12-06 บนเซิร์ฟทดสอบที่ลงใหม่ด้วย [recipe](../../recipes/) ของ repo นี้ · Tested on 2026-12-06 on test servers freshly installed with this repository's [recipes](../../recipes/):

- **Qbox:** `qbx_core` 1.24.1 บน FXServer b180 (Lua 5.5) · resource ทุกตัวเริ่มได้ ไม่มี `[fatal]` หรือ script error · console self-test FAIL 0 · ผู้เล่นหนึ่งคนเข้าเกม กด F9 → Run all แล้ว FAIL 0 · `qbx_core` 1.24.1 on FXServer b180 (Lua 5.5): every resource started, no `[fatal]` or script error, console self-test FAIL 0, one player joined and F9 → Run all gave FAIL 0.
- **ESX:** ESX Legacy 1.16.4 บน FXServer b177 · resource ทุกตัวเริ่มได้ · console self-test FAIL 0 · ยังไม่มีผู้เล่นเข้าเกม · ESX Legacy 1.16.4 on FXServer b177: every resource started, console self-test FAIL 0; no player has joined yet.
- ยังไม่ได้ทดสอบกับทุกแพ็กเกจ: FXServer Legacy, QBCore, และแถวที่ต้องมีผู้เล่นคนที่สอง (ขึ้นเป็น GAP) · Not tested for any package: FXServer Legacy, QBCore, and the rows that need a second player (reported as GAP).

| Resource | Qbox · b180 | ESX · b177 | ยังไม่ได้ทดสอบ · Not tested yet |
| --- | --- | --- | --- |
| `aeterna_core` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_uikit` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_notify` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_layout` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_hudkit` | F9 FAIL 0 | console FAIL 0 | voice indicator (no `pma-voice` on the test servers) |
| `aeterna_phonekit` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_invkit` | F9 FAIL 0 | console FAIL 0 | ESX with `ox_inventory` (the ESX recipe has none) |
| `aeterna_radial` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_phonecall` | F9 FAIL 0 | console FAIL 0 | voice calls (no `pma-voice` on the test servers) |
| `aeterna_camera` | F9 FAIL 0 | console FAIL 0 | photos (no `screenshot-basic` on the test servers) |
| `aeterna_loading` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_firsthour` | F9 FAIL 0 | console FAIL 0 | checklist panel refresh when a step changes |
| `aeterna_thai` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_guard` | F9 FAIL 0 | console FAIL 0 | entity limits under `sv_entityLockdown relaxed`; `near` with real coordinates; the red-team script in `tools/guard-redteam/` |
| `aeterna_testkit` | F9 FAIL 0 | console FAIL 0 | — |
| `aeterna_gate` | not started | not started | live test: needs a paired `nakara_tickets` |
| `aeterna_pulse` | not started | not started | live test: needs a paired `nakara_tickets` |
| `nakara_tickets` 0.2.0-pilot.1 | not started | not started | live test with gate and pulse, including `sendEvents` called from Lua |
| `@aeterna_game/fivem-devkit` 0.2.0-pilot.1 (npm dist-tag `pilot`) | — | — | not a resource: tested by its unit tests only |

"F9 FAIL 0" คือ F9 → Run all โดยผู้เล่นหนึ่งคน · "console FAIL 0" คือ `aeterna_testkit_run` จาก console (ไม่มีแถวที่ต้องดูด้วยตา) · "F9 FAIL 0" = F9 → Run all by one player; "console FAIL 0" = `aeterna_testkit_run` from the console (no rows that need a player's eyes).

Runs: Qbox F9 `r1-maum` and console `r1-le4g`, ESX console `r1-bg5n`, all on `dev` commits of 2026-12-06 before the pilot.1 release commit; the log is in [docs/handoffs/kit-0-3.md](../../docs/handoffs/kit-0-3.md).

> **แก้ 2026-12-22 · Fixed 2026-12-22:** การทดสอบข้างบนไม่ได้ลองเปลี่ยนเงินจริง และ `aeterna_core` ก่อน 0.3.0-pilot.3 เปลี่ยนเงินผ่าน ESX หรือ Qbox ไม่ได้ บน ESX ยังหาผู้เล่นไม่เจอด้วย zip ของชุด 0.3.0-pilot.1 ยังเป็นตัวเก่า ให้แทนที่ `aeterna_core` และ `aeterna_firsthour` ด้วยรุ่นในตารางบนสุด พร้อมกันทั้งสองตัว · The tests above did not change real money, and `aeterna_core` before 0.3.0-pilot.3 cannot change money through ESX or Qbox; on ESX it also cannot find the player. The 0.3.0-pilot.1 kit zip still holds the old versions: replace `aeterna_core` and `aeterna_firsthour` with the versions in the first table, both together. The fix was tested on FXServer b180 with simulated players and stub frameworks, not yet with a real player or on FXServer Legacy.

## ติดตั้ง · Install

> **แก้ 2026-12-26 · Fixed 2026-12-26:** `aeterna_core` 0.4.0-pilot.2 ไม่จ่ายหรือหักเงินและไอเทมของผู้เล่นที่ออกไปแล้ว แต่ zip ของชุด 0.4.0-pilot.1 ยังมี `aeterna_core` ตัวเก่า หลังแตก zip ให้แทนที่ด้วย [aeterna_core 0.4.0-pilot.2](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_core%400.4.0-pilot.2) ส่วน txAdmin recipe ใช้รุ่นใหม่แล้ว · `aeterna_core` 0.4.0-pilot.2 no longer adds or removes money and items for a player who has left. The 0.4.0-pilot.1 kit zip still holds the old `aeterna_core`: after unpacking, replace it with [aeterna_core 0.4.0-pilot.2](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_core%400.4.0-pilot.2). The txAdmin recipes already use the new version.

1. ดาวน์โหลด `aeterna-starter-kit-0.4.0-pilot.1.zip` จาก [Releases](https://github.com/aeterna/nakara-oss/releases/tag/aeterna-starter-kit%400.4.0-pilot.1) แล้วแตกลง `resources/` (ได้โฟลเดอร์ `resources/[aeterna_kit]/` ที่มี resource ทั้ง 17 ตัวกับ `resources.cfg`) · Download `aeterna-starter-kit-0.4.0-pilot.1.zip` from [Releases](https://github.com/aeterna/nakara-oss/releases/tag/aeterna-starter-kit%400.4.0-pilot.1) and unpack it into `resources/` (you get `resources/[aeterna_kit]/` with all 17 resources plus `resources.cfg`). หรือโหลดทีละตัวจาก [Releases](https://github.com/aeterna/nakara-oss/releases?q=aeterna_) แล้วแตกลง `resources/[aeterna_kit]/` · Or download the packages one by one and unpack them into `resources/[aeterna_kit]/`.
2. คัดลอกเนื้อหา [`resources.cfg`](resources.cfg) ลง `server.cfg` ต่อจาก framework · Copy the contents of [`resources.cfg`](resources.cfg) into `server.cfg`, after your framework.
3. รีสตาร์ตเซิร์ฟ เข้าเกมด้วยบัญชีที่มี ACE `aeterna.testkit.run` กด F9 แล้วเลือก Run all ทุกแถวควรผ่านหรือข้าม · Restart, join as an account with ACE `aeterna.testkit.run`, press F9 and choose Run all. Every row should pass or skip.

## เฟรมเวิร์ก · Framework support

| | FiveM Enhanced | FiveM Legacy |
| --- | --- | --- |
| Qbox (`qbx_core`) 1.24 ขึ้นไป · and later | รองรับ · Supported | รองรับ · Supported |
| ESX (`es_extended`) 1.16 ขึ้นไป · and later | รอ ESX รุ่นที่รันบน Lua 5.5 ได้ · Waits for an ESX release that runs on Lua 5.5 | รองรับ · Supported |

Qbox 1.23 และ ESX 1.3 ถึง 1.15 ใช้ได้ แต่ตรวจกับซอร์สเท่านั้น · Qbox 1.23 and ESX 1.3 to 1.15 are compatible, checked against their source only. ไม่รองรับ QBCore · QBCore is not supported. ("รองรับ" คือสิ่งที่เราตั้งใจแก้ให้ใช้ได้ ส่วนอะไรทดสอบแล้วดูในตารางข้างบน · "Supported" is what we fix; what was tested is in the table above.)

อัปเดตทุกแพ็กเกจพร้อมกัน และอ่านหัวข้อ "Read before you update" ใน [CHANGELOG](CHANGELOG.md) ก่อน · Update every package together, and read "Read before you update" in the [CHANGELOG](CHANGELOG.md) first.

## ปุ่มตั้งต้น · Default keys

F5 เมนู · M โทรศัพท์ · F3 เมนูวง (คีย์บอร์ด) · F2 แผง inventory · F9 เมนูทดสอบ · Y/U ปุ่มบน toast · PageUp/PageDown รับ/วางสาย · F5 menu, M phone, F3 radial (keyboard), F2 inventory panel, F9 test menu, Y/U toast actions, PageUp/PageDown answer/hang up.

ผู้เล่นเปลี่ยนปุ่มเองได้ที่ Settings → Key Bindings → FiveM เจ้าของเซิร์ฟเปลี่ยนหรือปิดค่าตั้งต้นด้วย `setr aeterna_keys` (ดู [`resources.cfg`](resources.cfg)) · Players rebind in Settings → Key Bindings → FiveM; owners change or turn the defaults off with `setr aeterna_keys` (see [`resources.cfg`](resources.cfg)).

ธีมสำเร็จรูป · Theme presets: `setr aeterna_theme_preset asphalt|paper|night-market`

คู่มือทีละแพ็กเกจ · One guide per package: [docs/guides/packages](../../docs/guides/packages/)

คู่มือเต็ม: [ไทย](../../docs/guides/starter-kit.th.md) · Full guide: [English](../../docs/guides/starter-kit.en.md) · [CHANGELOG](CHANGELOG.md)
