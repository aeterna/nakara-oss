# aeterna_core · ฐานร่วมของชุด

ทุก resource ในชุดใช้ตัวนี้: ภาษา เวลา สิทธิ์ focus ของหน้าจอ และสะพานไปยัง framework

Every kit resource uses it: language, time, permissions, screen focus and the framework bridge.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_core` ใน `resources/` · Put the `aeterna_core` folder in `resources/`.
2. ใส่ใน `server.cfg` หลัง framework และ **ก่อน** `aeterna_*` ตัวอื่น · Add after your framework and **before** other `aeterna_*`:

   ```cfg
   setr aeterna_locale en
   setr aeterna_timezone "+07:00"
   ensure aeterna_core
   ```

3. พิมพ์ `aeterna_core_selftest` ใน console ของเซิร์ฟ ต้องจบด้วยบรรทัด `<n>/<n> passed` หรือดูแถวที่ไม่ผ่าน
   Run `aeterna_core_selftest` in the server console; read the summary line and any failed rows.

ของเสริม · Optional:

- `qbx_core` หรือ `es_extended`: เปิดใช้ `AeternaCore.fw` (ผู้เล่น เงิน ไอเทม) · Turns on players, money and items.
- `ox_inventory`: จำเป็นสำหรับไอเทมบน Qbox · Needed for items on Qbox.
- `pma-voice`: เสียงบน FiveM Legacy · Voice on FiveM Legacy.

## ตั้งค่า · Config

ใช้ convar ใน `server.cfg` (ไม่มี `config.lua`) · Convars only.

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `aeterna_locale` | `en` | `th` หรือ `en` (ใช้ `setr`) · Language |
| `aeterna_timezone` | `+00:00` | เวลาของชุด `±HH:MM` (ใช้ `setr`) · Clock offset |
| `aeterna_theme` | ว่าง · empty | `nui://<resource>/<file>.css` (ใช้ `setr`) · Your stylesheet |
| `aeterna_theme_preset` | `asphalt` | `asphalt`, `paper`, `night-market` (ใช้ `setr`) · Ready-made look |
| `aeterna_keys` | ว่าง · empty | เปลี่ยนหรือปิดปุ่มตั้งต้น (ใช้ `setr`) · Change or turn off default keys |
| `aeterna_framework` | ว่าง · empty | บังคับ `qbx`, `esx`, `standalone` (ว่าง = หาเอง) · Force the framework |
| `aeterna_core_log_level` | `info` | `debug`, `info`, `warn`, `error` · Log detail |

## เรียกใช้จากสคริปต์อื่น · Exports and events

### โหลด import · Load the library

ใส่ใน `fxmanifest.lua` ของคุณ · In your `fxmanifest.lua`:

```lua
lua54 'yes'
dependency 'aeterna_core'
shared_script '@aeterna_core/import.lua'
```

จะได้ตัวแปร `AeternaCore` ส่วน `fw`, `env`, `session` ใช้ได้เฉพาะฝั่ง server · This gives `AeternaCore`; `fw`, `env` and `session` are server only.

### AeternaCore.fw (server)

| Function | Returns |
| --- | --- |
| `fw.name()` | `'qbx'`, `'esx'`, `'standalone'` |
| `fw.player(src)` | `{ src, citizenid, name, job = { name, label, grade, gradeLabel, onDuty } }` หรือ · or `nil` |
| `fw.ready(src)` | `true` เมื่อรับเงินและของได้ตอนนี้ · when the player can receive now |
| `fw.money.get(src, account)` | ยอดเงิน · balance, หรือ · or `nil, err` |
| `fw.money.add / remove(src, account, amount, reason)` | `true` หรือ · or `false, err` |
| `fw.item.count(src, name)` | จำนวน · count (`0, err` เมื่อล้ม · on failure) |
| `fw.item.add(src, name, count, metadata?)` / `fw.item.remove(src, name, count)` | `true` หรือ · or `false, err` |

`account` = `'cash'` หรือ `'bank'` · `amount` จำนวนเต็มบวก · positive integer.
`err`: `bad_account`, `bad_amount`, `bad_item`, `insufficient`, `full`, `no_player`, `refused`, `unsupported`, `framework`.
standalone: `citizenid` คือ license, เงินและไอเทมตอบ `unsupported`, `ready` เป็น `false` · In standalone `citizenid` is the license and there is no money or items.

### session: อ่าน รอ ตรวจ แล้วจ่าย · read, wait, check, pay

server id ถูกใช้ซ้ำได้เมื่อผู้เล่นออก ถ้าต้องรอก่อนจ่าย ให้อ่าน session ก่อน แล้วตรวจอีกครั้ง
A server id can be reused after a player leaves. If you wait before paying, read the session first and check it after.

```lua
-- server
local function payLater(src)
    local session = AeternaCore.session(src)          -- 1. read
    if not session then return end
    Wait(10000)                                       -- 2. wait (database, timer, progress)
    if not AeternaCore.sessionValid(src, session) then return end -- 3. check
    if not AeternaCore.fw.ready(src) then return end
    local ok, err = AeternaCore.fw.money.add(src, 'cash', 500, 'job') -- 4. pay
    if not ok then print('pay failed', err) end
end
```

### AeternaCore.env (server)

| Function | Returns |
| --- | --- |
| `env.edition()` | `'enhanced'`, `'legacy'`, `'unknown'` |
| `env.gamename()` | ค่า convar `gamename` · the `gamename` value |
| `env.voice()` | `'channels'` (Enhanced), `'pma'` (`pma-voice` ทำงาน · started), `'none'` |

### Events และ hook (server)

- `aeterna_core:fw:playerLoaded` `(src)` และ · and `aeterna_core:fw:playerUnloaded` `(src)`
- `aeterna_core:fw:moneyChanged` `({ src, account, delta, reason, balance })` เมื่อเปลี่ยนเงินผ่าน core สำเร็จ · after a move made through core
- ตรวจก่อนเปลี่ยนเงิน · Money pre-check: export `aeterna_money_check(src, account, delta, reason)` แล้วเรียก · then call `exports.aeterna_core:fw_set_money_check(GetCurrentResourceName())` คืน `false` เพื่อปฏิเสธ · return `false` to refuse (ได้ทีละหนึ่ง resource · one resource at a time)

```lua
AddEventHandler('aeterna_core:fw:playerLoaded', function(src)
    local player = AeternaCore.fw.player(src)
    if player then print(player.citizenid, player.job.name) end
end)
```

ตัวช่วยอื่น (log, ภาษา, เวลา, ตรวจข้อมูล, rate limit, สิทธิ์, KVP, ปุ่ม, focus) ดู [README](../../../packages/core/README.md) · Other helpers are in the README.

## ปัญหาที่พบบ่อย · Common problems

**สคริปต์ของคุณ error ว่า `AeternaCore` เป็น nil หรือไม่มี `fw` · `AeternaCore` or `fw` is missing.**
สาเหตุ: ไม่ได้โหลด import, core ยังไม่เริ่ม หรือเรียก `fw` จาก client · Cause: no import, core not started, or `fw` used on the client.
แก้: ใส่บรรทัดใน manifest และ `ensure aeterna_core` ก่อน · Add the lines and start core first.

**เงินหรือไอเทมตอบ `unsupported` · Money or items answer `unsupported`.**
สาเหตุ: เป็น standalone หรือ Qbox ไม่มี `ox_inventory` (ไอเทม) · Cause: standalone, or Qbox without `ox_inventory` for items.
แก้: เช็ก `AeternaCore.fw.name()` และเริ่ม framework ก่อน core · Start the framework before core.

**บน ESX จ่าย cash ได้ `no_player` ตอนเพิ่งเข้า · ESX cash answers `no_player` right after joining.**
สาเหตุ: `ox_inventory` ยังไม่สร้างช่องเก็บของ · Cause: the inventory does not exist yet.
แก้: เช็ก `fw.ready(src)` แล้วลองใหม่ภายหลัง · Check `ready` and try later.

**ได้ `framework` และ console มี `esx adapter call failed`, `qbx_core AddMoney failed` หรือ `framework call failed`**
สาเหตุ: framework ปฏิเสธหรือ error · Cause: the framework refused or raised.
แก้: อ่าน `err=` ในบรรทัดนั้น · Read `err=` on that line.

**มี `invalid aeterna_framework; detecting the framework` หรือ `aeterna_framework is not started; using it anyway`**
สาเหตุ: ค่า convar ผิด หรือ framework นั้นยังไม่เริ่ม · Cause: a bad value, or that framework is not running.
แก้: แก้หรือลบ `aeterna_framework` · Fix or remove it.

**มี `unknown gamename; expected gta5enhanced or gta5`** (FiveM Legacy ที่ไม่ได้ตั้งค่านี้เป็นปกติและไม่เตือน · unset on FiveM Legacy is normal and does not warn)
สาเหตุ: อ่าน edition ของเซิร์ฟไม่ได้ เสียงจะใช้ทางของ `pma-voice` · Cause: unknown edition; voice then follows the `pma-voice` rule.
แก้: เช็ก `gamename` ของเซิร์ฟ · Check the server's `gamename`.

## รองรับอะไร · Supported

สะพานรองรับ `qbx_core`, `es_extended` และ standalone สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

The bridge covers `qbx_core`, `es_extended` and standalone. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
