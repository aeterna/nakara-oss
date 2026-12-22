# aeterna_phonekit · โทรศัพท์

ผู้เล่นได้โทรศัพท์พร้อมเครื่องคิดเลข โน้ต รายชื่อ และตั้งค่า สคริปต์อื่นเพิ่มแอปได้

Players get a phone with calculator, notes, contacts and settings; other scripts can add apps.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_phonekit` ใน `resources/` · Put the `aeterna_phonekit` folder in `resources/`.
2. ต้องเริ่ม `aeterna_core`, `aeterna_uikit`, `aeterna_notify` ก่อน · Start these first. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_notify
   ensure aeterna_phonekit
   ```

3. กด M หรือพิมพ์ `aeterna_phonekit_open` ใน F8 · Press M, or type `aeterna_phonekit_open` in F8.

ของเสริม · Optional: `aeterna_layout` (ลากย้ายโทรศัพท์ · move the phone), `aeterna_phonecall` (โทรและข้อความ · calls and messages), `aeterna_camera` (กล้อง · camera), `aeterna_invkit` (โทรศัพท์เป็นไอเทม · phones as items).

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.position` | `'bottom-right'` | `bottom-right` หรือ `bottom-left` · Screen corner |
| `Config.devices` | `'single'` | `single` = ทุกคนมีเครื่องเดียว, `items` = เป็นไอเทม · One phone each, or inventory items |
| `Config.singleModel` | `'slab'` | `keypad`, `burner`, `qwerty`, `slab`, `fold`, `pro`, `book`, `pad` |
| `Config.names` | `'neutral'` | ชุดชื่อรุ่น `neutral`/`universe` · Model names |
| `Config.ask` | `false` | ให้สคริปต์อื่นอนุญาตก่อนเปิด · Ask other scripts before opening |
| `Config.apps` | ทั้ง 4 แอป · all four | เปิดปิดแอปพื้นฐาน · Built-in apps |
| `Config.maxApps` | `24` | จำนวนแอปจากสคริปต์อื่น · Apps from other scripts |
| `Config.animation` | `true` | ถือโทรศัพท์และเล่นท่า · Prop and animation |
| `Config.battery` | table | แบตเตอรี่ (`false` = ปิด) · Battery, `false` turns it off |
| `Config.lockScreen` | `false` | หน้าจอล็อก · Lock screen |
| `Config.cover` | `true` | `false` = เครื่องพับไม่ปิดฝา · Fold never closes |

สี ชื่อ และแอปต่อรุ่น ดู `Config.models` ใน [config.lua](../../../packages/phonekit/config.lua) · Per-model settings are in `config.lua`.

## เรียกใช้จากสคริปต์อื่น · Exports and events

### ฝั่ง server · Server

| Export | Arguments | Returns |
| --- | --- | --- |
| `addTile` | `{ id, label, icon, order?, ace?, needs?, handles? }` | `true` หรือ · or `false, err` |
| `removeTile` | `id` | boolean |
| `showApp` / `updateApp` | `src, id, spec` / `src, screenId, patch` | `screenId` หรือ · or `nil, err` / boolean |
| `badge` / `notifyApp` | `src, id, count` / `src, id, { title, body }` | |
| `device` / `canCall` | `src` | ข้อมูลเครื่อง หรือ · phone info or `nil` / boolean |
| `battery` / `setBattery` / `charge` | `src` / `src, pct` / `src, pct` | 0–100 |
| `setCharger` | `src, id, secToFull` หรือ · or `false` | |
| `ring` / `stopRing` | `src, id, { title, body }` / `src, ringId` | |
| `live` / `activity` | `src, { id, text }` หรือ · or `nil` / `src, 'call', on` | |
| `listenOpen` / `allowOpen` / `denyOpen` | none / `checkId` / `checkId, reasonKey?` | |

ฝั่ง client · Client: `isOpen()`, `getContacts()`, `addContact({ name, number })`, `activity('media', on)`.

Events (server): `aeterna_phonekit:app` `(src, { owner, id, intent? })`, `aeterna_phonekit:action` `(src, { owner, id, screenId, action, values })`, `aeterna_phonekit:asking` `(src, { checkId, devices })`, `aeterna_phonekit:hello` (ลงแอปใหม่ · register again).

`id` ≤ 32, `label` ≤ 24; `id` ของแอปพื้นฐานใช้ไม่ได้ · built-in ids are reserved. `spec` ใช้แบบเดียวกับหน้าต่างของ `aeterna_uikit` · `spec` follows the uikit panel shape.

```lua
-- server
local function register()
    exports.aeterna_phonekit:addTile({ id = 'bank', label = 'Bank', icon = 'box' })
end
AddEventHandler('aeterna_phonekit:hello', register)
if GetResourceState('aeterna_phonekit') == 'started' then register() end

AddEventHandler('aeterna_phonekit:app', function(src, data)
    if data.owner ~= GetCurrentResourceName() then return end
    exports.aeterna_phonekit:showApp(src, data.id, { title = 'Bank', blocks = {
        { id = 'info', type = 'text', label = 'Welcome' },
        { id = 'act', type = 'buttons', items = { { id = 'ok', label = 'OK' } } },
    } })
end)

AddEventHandler('aeterna_phonekit:action', function(src, data)
    if data.owner ~= GetCurrentResourceName() or data.action ~= 'ok' then return end
    exports.aeterna_phonekit:badge(src, data.id, 0)
end)
```

## ปัญหาที่พบบ่อย · Common problems

**`You have no phone`**
สาเหตุ: โหมด `items` แต่ไม่มีใครตอบว่าผู้เล่นมีโทรศัพท์ · Cause: `items` mode and no phone item was answered.
แก้: ใช้ `aeterna_invkit` พร้อม `Config.phone.enabled = true` และให้ไอเทม หรือกลับไป `single` · Turn on invkit phone items, or use `single`.

**`You cannot open the phone right now`**
สาเหตุ: `Config.ask = true` แล้วสคริปต์ที่ฟังอยู่ปฏิเสธหรือไม่ตอบใน 1 วินาที · Cause: a listener denied, or did not answer within 1 s.
แก้: เช็กสคริปต์ที่เรียก `listenOpen` · Check the listening script.

**`The phone battery is empty`**
สาเหตุ: แบตเป็น 0 · Cause: battery at 0 %.
แก้: ชาร์จในรถ หรือ `setBattery` · Charge in a vehicle, or set it.

**แอปของคุณไม่ขึ้น console มี `addTile rejected tile` หรือ `phonekit maximum custom apps reached` · Your app is missing.**
สาเหตุ: `err=` เช่น `id: reserved`, `icon: invalid` หรือเกิน `maxApps` · Cause: bad fields or too many apps.
แก้: แก้ตาม `err=` หรือเพิ่ม `Config.maxApps` · Fix the field or raise the limit.

**`showApp rejected phone closed` / `showApp rejected unknown app or unowned tile`**
สาเหตุ: โทรศัพท์ปิดอยู่ หรือเรียกจาก resource ที่ไม่ได้ลงแอปนั้น · Cause: phone closed, or another resource owns the tile.
แก้: เรียกหลัง event `aeterna_phonekit:app` จาก resource เดิม · Call it from the owner after the app event.

**โทรศัพท์ปิดเอง · The phone closes by itself.**
สาเหตุ: ตาย ล้ม หรืออยู่ในน้ำ · Cause: dead, ragdolled or in water.

**มี `phonekit Config.singleModel is not a model id, using slab` หรือ `Config.battery value out of range`**
สาเหตุ: ค่าใน config ผิด · Cause: a bad value. แก้: แก้ตามรายการด้านบน · Fix it.

## รองรับอะไร · Supported

ตัวละครจาก Qbox หรือ ESX ผ่าน `aeterna_core` หรือ license เมื่อเป็น standalone สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Keyed by Qbox or ESX character through `aeterna_core`, or by license in standalone. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
