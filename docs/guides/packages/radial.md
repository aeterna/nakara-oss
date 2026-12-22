# aeterna_radial · เมนูวงกลม

ผู้เล่นกดปุ่มค้างแล้วเลือกคำสั่งจากวงกลมกลางจอ สคริปต์อื่นเพิ่มช่องของตัวเองได้

Players hold a key and pick an action from a ring at the screen centre; other scripts add their own slots.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_radial` ใน `resources/` · Put the `aeterna_radial` folder in `resources/`.
2. ต้องเริ่ม `aeterna_core` และ `aeterna_uikit` ก่อน · Start them first. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_radial
   ```

3. กด F3 ค้าง หรือพิมพ์ `aeterna_radial_open` ใน F8 ถ้ายังไม่มีสคริปต์เพิ่มช่อง จะเห็น `No actions available`
   Hold F3, or type `aeterna_radial_open` in F8. With no slots added yet you see `No actions available`.

ของเสริม: framework (`qbx_core` หรือ `es_extended`) เปิดใช้เงื่อนไขอาชีพ `jobs` · Optional: a framework turns on `jobs` conditions.

ปุ่มจอยไม่มีค่าตั้งต้น ผู้เล่นตั้งเองใน Settings → Key Bindings → FiveM · The gamepad button has no default.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.mode` | `'hold'` | `hold` = ปล่อยปุ่มเพื่อเลือก, `toggle` = กดเปิดแล้วคลิกเลือก · Release to pick, or press to open |
| `Config.radius` | `150` | รัศมีวง · Ring radius |
| `Config.deadZone` | `0.35` | ระยะกลางวงที่ยังไม่เลือก (0–1) · Centre area that selects nothing |
| `Config.maxPerOwner` | `64` | ช่องสูงสุดต่อ resource · Slots per resource |
| `Config.maxTotal` | `128` | ช่องสูงสุดรวม · Slots in total |
| `Config.whileDead` | `false` | เปิดได้ตอนตายหรือล้ม · Open while dead or ragdolled |

ไฟล์เต็ม: [config.lua](../../../packages/radial/config.lua) · Full file: `config.lua`.

## เรียกใช้จากสคริปต์อื่น · Exports and events

| Export | Side | Arguments | Returns |
| --- | --- | --- | --- |
| `addSlot` | client, server | `slot` | `true` หรือ · or `false, err` |
| `removeSlot` | client, server | `id` | boolean |
| `setFlag` | client | `name, value` (boolean, สูงสุด 32 ต่อ resource · 32 per resource) | `nil` |
| `isOpen` | client | none | boolean |
| `close` | client | none | `nil` |

`slot`: `{ id, label, icon?, order?, parent?, when? }` `label` 1–20 ตัวอักษร; `parent` = id ของช่องแม่ (ลึกได้สองวง · two rings at most).
`when`: `vehicle` (`in`, `out`, `driver`), `jobs`, `grade` (ต้องมี `jobs` · needs `jobs`), `flags`, และ `ace` (เฉพาะช่อง server · server slots only).

ช่อง client ใช้กับเรื่องที่มีผลเฉพาะผู้กด ช่อง server ตรวจเงื่อนไขซ้ำที่ server ก่อนส่ง event · Use client slots for things that affect only the presser; server slots are re-checked on the server.

```lua
-- client
local function addSlots()
    exports.aeterna_radial:addSlot({ id = 'engine', label = 'Engine', icon = 'car', when = { vehicle = 'driver' } })
end
addSlots()
AddEventHandler('onClientResourceStart', function(res) if res == 'aeterna_radial' then addSlots() end end)

AddEventHandler('aeterna_radial:select', function(owner, id)
    if owner ~= GetCurrentResourceName() or id ~= 'engine' then return end
    print('toggle engine')
end)
```

```lua
-- server
exports.aeterna_radial:addSlot({ id = 'cuff', label = 'Cuff', icon = 'lock', when = { jobs = { 'police' } } })

AddEventHandler('aeterna_radial:select', function(src, pick)
    if pick.owner ~= GetCurrentResourceName() or pick.id ~= 'cuff' then return end
    print('cuff by', src)
end)
```

## ปัญหาที่พบบ่อย · Common problems

**`addSlot` คืน `false` มี `refused client slot` หรือ `refused server slot` · A slot is refused.**
สาเหตุ: ค่าใน slot ผิด เช่น `icon: unknown icon "..."`, `label: must be string 1-20 characters`, `parent: unknown`
Cause: a bad field. แก้: แก้ตามค่า `err=` และเพิ่มช่องแม่ก่อนช่องลูก · Fix what `err=` names; add the parent first.

**ช่องบางช่องไม่ขึ้น มี `Radial slots cut for owners: ...` · Slots are missing.**
สาเหตุ: วงหนึ่งแสดงได้ 8 ช่อง · Cause: a ring shows 8 slots.
แก้: จัดเป็นกลุ่มด้วย `parent` · Group them with `parent`.

**ช่องอาชีพไม่ขึ้น มี `this server needs a framework for job conditions` · Job slots never show.**
สาเหตุ: ไม่พบ framework · Cause: no framework found.
แก้: เริ่ม `qbx_core` หรือ `es_extended` ก่อนชุดนี้ · Start one before the kit.

**กดแล้วเมนูไม่เปิด · The ring does not open.**
สาเหตุ: ตัวละครตายหรือล้มอยู่ หรือขอ focus ของหน้าจอไม่ได้ · Cause: the ped is dead or ragdolled, or NUI focus is not available.
แก้: ตั้ง `Config.whileDead = true` ถ้าต้องการให้เปิดตอนตาย และปิดหน้าต่างอื่น · Allow it, or close other UI.

**กลางวงขึ้น `Action not permitted` · The pick is denied.**
สาเหตุ: เงื่อนไขเปลี่ยนก่อนเลือก เช่น ลงจากรถแล้ว · Cause: a condition no longer holds.
แก้: เปิดเมนูใหม่ · Open the ring again.

**ช่องหายหลังรีสตาร์ต `aeterna_radial` · Slots are gone after a restart.**
สาเหตุ: ช่องเก็บในหน่วยความจำ · Cause: slots live in memory.
แก้: เพิ่มใหม่เมื่อ `aeterna_radial` เริ่ม (ตัวอย่างข้างบน) · Add them again when it starts.

## รองรับอะไร · Supported

ทำงานคู่กับ `aeterna_core` และ `aeterna_uikit` ใช้เมาส์ คีย์บอร์ด หรือจอย สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Runs on top of `aeterna_core` and `aeterna_uikit`, with mouse, keyboard or gamepad. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
