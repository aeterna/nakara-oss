# aeterna_layout · จัดวางหน้าจอ

ผู้เล่นลาก ย่อขยาย และซ่อน UI ของชุดได้เอง ค่าที่บันทึกอยู่ในเครื่องผู้เล่น

Players move, scale and hide the kit's UI themselves; their layout is saved on their own machine.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_layout` ใน `resources/` · Put the `aeterna_layout` folder in `resources/`.
2. ต้องเริ่ม `aeterna_core` และ `aeterna_uikit` ก่อน · Start them first. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_layout
   ```

3. พิมพ์ `aeterna_layout` ใน F8 หรือเปิดเมนู F5 แล้วเลือก Edit HUD layout
   Type `aeterna_layout` in F8, or open the F5 menu and pick **Edit HUD layout**.

ของเสริม: `aeterna_hudkit` และ `aeterna_notify` ส่งชิ้นส่วนของตัวเองให้ลากได้ · Optional: `aeterna_hudkit` and `aeterna_notify` add their own movable elements.

ไม่มีปุ่มตั้งต้น ตั้งให้ผู้เล่นได้ด้วย · There is no default key; you can set one:

```cfg
setr aeterna_keys "+aeterna_layout_edit=F6"
```

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.snap` | `8` | ระยะเส้นตารางตั้งต้น (px, `0` = ปิด) · Default grid step |
| `Config.snapSteps` | `{ 8, 16, 32 }` | ระยะที่ผู้เล่นเลือกได้ · Steps offered in the editor |
| `Config.scale.min` | `0.5` | ย่อได้เล็กสุด · Smallest scale |
| `Config.scale.max` | `2.0` | ขยายได้ใหญ่สุด · Largest scale |
| `Config.scale.step` | `0.05` | ขั้นการปรับขนาด · Scale step |
| `Config.maxElements` | `64` | จำนวนชิ้นส่วนสูงสุด · Most registered elements |
| `Config.menu` | `true` | เพิ่มรายการในเมนู F5 · Add the F5 menu entry |
| `Config.menuPanel` | `true` | รายการเมนูเปิดแผง แก้ไข/รีเซ็ต/ส่งออก (`false` = เปิดตัวแก้ไขเลย) · Panel first, or the editor directly |
| `Config.presets` | `default`, `compact`, `centered` | ชุดจัดวางสำเร็จรูป (สูงสุด 8) · Ready-made layouts |

รูปแบบของ preset ดู [config.lua](../../../packages/layout/config.lua) · See `config.lua` for the preset format.

ในตัวแก้ไข: ลากด้วยเมาส์ (กด Shift เพื่อไม่ติดตาราง), ลูกศรขยับทีละ 1 px, `+`/`-` ปรับขนาด, ESC ยกเลิก · In the editor: drag (Shift skips the grid), arrows nudge by 1 px, `+`/`-` scale, ESC cancels.

## เรียกใช้จากสคริปต์อื่น · Exports and events

ไม่มี export ใช้ event ภายในฝั่ง client · No exports; client-local events only.

| Event | ใครส่ง · Sent by | Arguments |
| --- | --- | --- |
| `aeterna_layout:add` | สคริปต์ของคุณ · your script | `def` |
| `aeterna_layout:remove` | สคริปต์ของคุณ · your script | `{ id, owner }` |
| `aeterna_layout:hello` | layout | none (ให้ส่ง `add` ใหม่ · send `add` again) |
| `aeterna_layout:apply` | layout | `owner, id, place` โดย · where `place = { x, y, ax, ay, scale, hidden }` |

`def`: `id`, `label` (≤ 32), `w`, `h` (8–2000 px), `x`, `y` (0–1), `ax`, `ay` (`0`, `0.5`, `1`), `scalable?`, `hideable?`, `owner`.

```lua
-- client
local function register()
    TriggerEvent('aeterna_layout:add', {
        owner = GetCurrentResourceName(), id = 'clock', label = 'Clock',
        w = 160, h = 40, x = 0.5, y = 0.02, ax = 0.5, ay = 0, hideable = true,
    })
end
AddEventHandler('aeterna_layout:hello', register)
register()

AddEventHandler('aeterna_layout:apply', function(owner, id, place)
    if owner ~= GetCurrentResourceName() or id ~= 'clock' then return end
    SendNUIMessage({ type = 'place', place = place })
end)
```

คำนวณตำแหน่งบนจอ · Screen position: `left = x * screenWidth - ax * w * scale`, `top = y * screenHeight - ay * h * scale`.

## ปัญหาที่พบบ่อย · Common problems

**ตัวแก้ไขไม่เปิด มี `aeterna_layout: editor open refused err=focus: unavailable` · The editor does not open.**
สาเหตุ: ขอ focus ของหน้าจอไม่ได้ · Cause: NUI focus could not be taken.
แก้: ปิดหน้าต่างอื่นที่เปิดอยู่ และเช็กว่า `aeterna_core` ทำงาน · Close other UI and check that `aeterna_core` is running.

**ชิ้นส่วนของคุณไม่ขึ้น มี `aeterna_layout:add refused err=owner: ...` · Your element is missing.**
สาเหตุ: ไม่มี `def.owner` หรือ resource นั้นยังไม่เริ่ม · Cause: no `owner`, or that resource is not started.
แก้: ใส่ `owner = GetCurrentResourceName()` · Set it.

**มี `invalid layout def err=...` · A definition is refused.**
สาเหตุ: ค่าใน `def` ผิดขีดจำกัด · Cause: a field is outside its limits.
แก้: ดูชื่อ field ใน `err` เช่น `w: min`, `ax: enum` · Fix the field `err` names.

**มี `layout maxElements reached` · New elements are refused.**
สาเหตุ: เกิน `Config.maxElements` · Cause: too many elements.
แก้: เพิ่มค่านี้ · Raise it.

**มี `layout preset refused` · A preset is missing.**
สาเหตุ: ชื่อหรือค่าใน `Config.presets` ผิด · Cause: a bad name or entry.
แก้: ชื่อยาว ≤ 24 ใช้ได้เฉพาะอังกฤษ ตัวเลข `_` `-` · Use letters, digits, `_` or `-`, up to 24.

**ผู้เล่นย้ายแล้วไม่ถูกบันทึก · A move was not saved.**
สาเหตุ: บันทึกเมื่อกด Done เท่านั้น ESC หรือ Cancel จะคืนค่าเดิม · Cause: only **Done** saves; ESC and Cancel restore.

## รองรับอะไร · Supported

ทำงานคู่กับ `aeterna_core` และ `aeterna_uikit` ไม่ต้องใช้ฐานข้อมูล สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Runs on top of `aeterna_core` and `aeterna_uikit`, with no database. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
