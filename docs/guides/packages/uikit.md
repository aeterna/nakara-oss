# aeterna_uikit · ชุดหน้าต่าง UI

ผู้เล่นได้เมนูกลาง หน้าต่างกดเลือก กล่องยืนยัน ช่องกรอก แถบ progress และ skill check หน้าตาเดียวกันทั้งเซิร์ฟ

Players get one shared menu, panels, confirm and input dialogs, a progress bar and a skill check that all look the same.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_uikit` ใน `resources/` (จาก kit หรือ [Releases](https://github.com/aeterna/nakara-oss/releases))
   Put the `aeterna_uikit` folder in `resources/` (from the kit or from Releases).
2. ต้องเริ่ม `aeterna_core` ก่อน · `aeterna_core` must start first. ใส่ใน `server.cfg` · Add to `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ```

3. เข้าเกมแล้วกด F5 หรือพิมพ์ `aeterna_uikit_menu` ใน F8 เมนูกลางต้องเปิดขึ้น
   Join, press F5 or type `aeterna_uikit_menu` in F8. The shared menu opens.

ของเสริม: ไม่มี · Optional resources: none.

## ตั้งค่า · Config

ไม่มี `config.lua` ใช้ convar ใน `server.cfg` · There is no `config.lua`; use convars.

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `aeterna_uikit_menu_title` | ว่าง · empty | ชื่อหัวเมนูกลาง · Title of the shared menu |
| `aeterna_locale` | `en` | ภาษา `th` หรือ `en` (ใช้ `setr`) · Language (use `setr`) |
| `aeterna_theme` | ว่าง · empty | ไฟล์ CSS ของคุณ `nui://<resource>/<file>.css` (ใช้ `setr`) · Your own stylesheet |
| `aeterna_theme_preset` | `asphalt` | `asphalt`, `paper`, `night-market` (ใช้ `setr`) · Ready-made look |
| `aeterna_keys` | ว่าง · empty | เปลี่ยนหรือปิดปุ่มตั้งต้น เช่น `+aeterna_uikit_menu=F6` หรือ `off` (ใช้ `setr`) · Change or turn off default keys |

## เรียกใช้จากสคริปต์อื่น · Exports and events

### ฝั่ง server · Server

| Export | Arguments | Returns |
| --- | --- | --- |
| `open` | `src, spec` | `panelId` หรือ · or `nil, err` |
| `update` | `src, panelId, patch` | boolean |
| `close` | `src, panelId?` | boolean |
| `isOpen` | `src` | `panelId` หรือ · or `nil` |
| `addMenuEntry` | `{ id, label, icon?, order?, group?, ace? }` | `true` หรือ · or `false, err` |
| `removeMenuEntry` | `id` | boolean |
| `showMenu` | `src` | boolean |

Events (server): `aeterna_uikit:action` `(src, { owner, panelId, action, values })` และ · and `aeterna_uikit:menu` `(src, { owner, id })`. เช็ก `owner` ทุกครั้ง · Always check `owner`.

```lua
-- server
exports.aeterna_uikit:addMenuEntry({ id = 'shop', label = 'Shop', icon = 'box' })

AddEventHandler('aeterna_uikit:menu', function(src, data)
    if data.owner ~= GetCurrentResourceName() or data.id ~= 'shop' then return end
    exports.aeterna_uikit:open(src, { title = 'Shop', size = 'sm', blocks = {
        { id = 'info', type = 'text', label = 'Buy a bandage?' },
        { id = 'act', type = 'buttons', items = { { id = 'buy', label = 'Buy', variant = 'primary' } } },
    } })
end)

AddEventHandler('aeterna_uikit:action', function(src, data)
    if data.owner ~= GetCurrentResourceName() then return end
    if data.action == 'buy' then exports.aeterna_uikit:close(src, data.panelId) end
end)
```

### ฝั่ง client · Client

| Export | Arguments | Returns |
| --- | --- | --- |
| `confirm` | `{ title, body?, confirm?, cancel?, danger? }` | boolean |
| `input` | `{ title, fields }` สูงสุด 6 ช่อง · up to 6 fields | table หรือ · or `nil` |
| `progress` | `{ label, duration, cancelable?, disable? }` `duration` 300–60000 ms | boolean |
| `skillCheck` | `{ difficulty?, rounds? }` `easy`/`medium`/`hard`, 1–5 | boolean |
| `keyHints` | `{ { key, label } }` สูงสุด 4 · up to 4 | `nil` |
| `clearKeyHints` | none | `nil` |

```lua
-- client
RegisterCommand('repair', function()
    if not exports.aeterna_uikit:confirm({ title = 'Repair the car?' }) then return end
    if exports.aeterna_uikit:progress({ label = 'Repairing', duration = 5000, disable = { move = true } }) then
        print('done')
    end
end, false)
```

## ปัญหาที่พบบ่อย · Common problems

**หน้าต่างไม่เปิด `open` คืน `nil` · A panel does not open.**
สาเหตุ: `spec` ผิดกฎ console จะมี `[aeterna_uikit] WARN open failed err=... owner=...`
Cause: the `spec` breaks a rule. แก้: อ่านค่า `err` (เช่น `blocks: maxItems 40`) แล้วแก้ spec · Fix what `err` names.

**รายการไม่ขึ้นในเมนูกลาง · A menu entry is missing.**
สาเหตุ: ถูกปฏิเสธ (`WARN addMenuEntry refused err=... owner=...`) หรือใส่ `ace` ที่ผู้เล่นไม่มี
Cause: the entry was refused, or it has an `ace` the player lacks. แก้: `ace` ต้องขึ้นต้น `aeterna.` และ `icon` ต้องเป็นชื่อที่ชุดนี้รู้จัก · `ace` must start with `aeterna.`; `icon` must be a known name.

**รายการเมนูหายหลังรีสตาร์ต `aeterna_uikit` · Entries are gone after restarting uikit.**
สาเหตุ: รายการเก็บในหน่วยความจำ · Cause: entries are kept in memory.
แก้: รีสตาร์ต resource ที่เพิ่มรายการ หรือเรียก `addMenuEntry` ใหม่ใน `onResourceStart` · Restart the resource that adds them, or add again on `onResourceStart`.

**กด F5 แล้วไม่มีอะไร · F5 does nothing.**
สาเหตุ: ตั้ง `aeterna_keys` เป็น `off` หรือผู้เล่นตั้งปุ่มเองไว้แล้ว
Cause: defaults are off, or the player has their own binding. แก้: ตั้งปุ่มใน Settings → Key Bindings → FiveM · Bind it there.

**`confirm` / `input` คืนค่า false หรือ nil ทันที · A prompt returns at once.**
สาเหตุ: ค่าที่ส่งผิด F8 จะมี `WARN confirm invalid opts err=...` (หรือ `input`, `progress`, `skillCheck`)
Cause: bad options; see the F8 console. แก้: แก้ตามค่า `err` · Fix what `err` names.

## รองรับอะไร · Supported

ทำงานคู่กับ `aeterna_core` ภาษาไทยและอังกฤษ สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Runs on top of `aeterna_core`, in Thai and English. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
