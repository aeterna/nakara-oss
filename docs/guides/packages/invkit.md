# aeterna_invkit · ตู้ส่วนตัวและการใช้ไอเทม

ผู้เล่นได้ตู้เก็บของส่วนตัว และสคริปต์อื่นทำให้ไอเทมใช้ได้พร้อมแถบ progress

Players get a personal stash; other scripts make items usable with a progress bar.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_invkit` ใน `resources/` · Put the `aeterna_invkit` folder in `resources/`.
2. ใส่ใน `server.cfg` · Add to `server.cfg`:

   ```cfg
   ensure ox_inventory
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_invkit
   ```

3. ตั้งจุดตู้ใน `config.lua` แล้วเดินไปที่จุดและกด F2 · Set a stash point, walk to it and press F2:

   ```lua
   points = { { coords = vec3(228.0, -805.0, 30.6), radius = 2.0 } },
   ```

ของเสริม · Optional: ไม่มี `ox_inventory` จะไม่มีตู้ ไม่มีปุ่ม และ `registerUsable` ใช้ไม่ได้ · Without `ox_inventory` there is no stash, no key and no usable items. โทรศัพท์แบบไอเทมต้องมี `aeterna_phonekit` · Phone items need `aeterna_phonekit`.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.stash.scope` | `'character'` | ตู้แยกต่อตัวละคร หรือ `account` ใช้ร่วมทั้งบัญชี · Per character or per account |
| `Config.stash.slots` | `40` | จำนวนช่อง · Slots |
| `Config.stash.maxWeight` | `100000` | น้ำหนักสูงสุด (กรัม) · Max weight |
| `Config.stash.label` | `'invkit.stash.label'` | ชื่อตู้ · Title |
| `Config.stash.points` | `{}` | จุดเปิดตู้ · Where it opens |
| `Config.stash.command` | `false` | เปิดคำสั่ง `aeterna_stash` · Enable the command |
| `Config.stash.anywhere` | `false` | เปิดได้ทุกที่ (ใช้ทดสอบ) · Open anywhere |
| `Config.phone.enabled` | `false` | ใช้โทรศัพท์จากไอเทม (คู่กับ `Config.devices = 'items'` ของ phonekit) · Phone items |
| `Config.phone.items` | 9 รายการ · entries | ชื่อไอเทม → รุ่น (สูงสุด 32) · Item to model |

ไฟล์: [config.lua](../../../packages/invkit/config.lua) วิธีเพิ่มไอเทมโทรศัพท์ดู [README](../../../packages/invkit/README.md) · Adding phone items: see the README.

### ตัวละคร ESX ได้ตู้ไหน · Which stash an ESX character gets

ใช้กับ ESX ที่มีหลายตัวละครและ `scope = 'character'` · For ESX multi-character with `scope = 'character'`:

- ก่อนอัปเดต ทุกตัวละครของบัญชีเดียวกันใช้ตู้เดียว (ตามชื่อ license) · Before the update, all characters of one account shared one license stash.
- หลังอัปเดต **ตัวละครแรกที่เปิดตู้** ได้ตู้เดิมพร้อมของข้างใน ไม่ใช่ตัวที่สร้างก่อน · After it, **the first character to open the stash** keeps the old stash and its contents, not the oldest character.
- ตัวละครอื่นได้ตู้ใหม่ว่างเปล่าของตัวเอง · Every other character gets its own new, empty stash.
- จำไว้ถาวร รีสตาร์ตแล้วเหมือนเดิม และไม่มีคำสั่งย้ายสิทธิ์ · The choice is saved on the server and there is no command to move it.
- จะให้ตัวละครไหนได้ของเดิม ให้ตัวนั้นเปิดตู้ก่อน · To choose, have the player open it first on the character that should keep the items.

ถ้าปิดระบบหลายตัวละครภายหลัง ผู้เล่นจะกลับไปใช้ตู้เดิมของบัญชี ของในตู้ใหม่ของแต่ละตัวละครจะเปิดไม่ได้จนกว่าจะเปิดระบบกลับ · If you later turn multi-character off, the player gets the account's old stash again; items in the per-character stashes stay out of reach until you turn it back on.

Qbox, ESX ตัวละครเดียว และ `scope = 'account'` ใช้ตู้เดิม · Qbox, single-character ESX and `account` scope keep their stash as before.

## เรียกใช้จากสคริปต์อื่น · Exports and events

ฝั่ง server ทั้งหมด · All server side.

| Export | Arguments | Returns |
| --- | --- | --- |
| `openStash` | `src, { scope? }` (ไม่เช็กระยะ · no distance check) | boolean |
| `stashId` | `src, scope?` | id หรือ · or `nil, err` (`stash: unclaimed` จนกว่าจะมีการเปิด · until someone opens) |
| `registerUsable` | `item, { label?, duration?, anim?, prop?, consume?, cancelable?, ask? }` | `true` หรือ · or `false, err` |
| `unregisterUsable` | `item` | boolean |
| `allowUse` / `denyUse` | `useId` / `useId, reasonKey` | boolean |

`duration` 300–60000 ms (ตั้งต้น · default 2000), `consume` ≥ 1 (ตั้งต้น · default 1), ห้ามส่งฟังก์ชัน · no functions in `def`.

Events: `aeterna_invkit:asking` `(src, { owner, item, slot, useId })` เมื่อ `ask = true` ต้องตอบใน 1 วินาที · answer within 1 s; `aeterna_invkit:used` `(src, { owner, item, slot, count })`.

```lua
-- server
exports.aeterna_invkit:registerUsable('bandage', { label = 'Bandaging', duration = 3000, ask = true })

AddEventHandler('aeterna_invkit:asking', function(src, data)
    if data.owner ~= GetCurrentResourceName() then return end
    exports.aeterna_invkit:allowUse(data.useId)
end)

AddEventHandler('aeterna_invkit:used', function(src, data)
    if data.owner ~= GetCurrentResourceName() then return end
    print(src, 'used', data.item)
end)

-- from a house or garage script
exports.aeterna_invkit:openStash(src)
```

## ปัญหาที่พบบ่อย · Common problems

**`Stashes are not available on this server` และ console มี `ox_inventory is not started; aeterna_invkit is inactive`**
สาเหตุ: `ox_inventory` ไม่ทำงาน · Cause: it is not started. แก้: `ensure ox_inventory`

**`Too far from a stash location`**
สาเหตุ: ไม่ได้อยู่ในจุด หรือ `points` ว่าง · Cause: outside every point, or no points. แก้: ตั้ง `points` · Add points.

**console มี `stashId failed ... err=stash: claimed`**
สาเหตุ: ตู้ license ถูกตัวละครอื่นรับไปแล้ว และระบบยังไม่เห็นตัวละครของผู้เล่น · Cause: the license stash is taken and no character is loaded. แก้: เลือกตัวละครก่อน · Load a character first.

**`registerUsable refused` พร้อม `err=`**
สาเหตุ: ค่าใน `def` ผิด เช่น `duration: range 300..60000` · Cause: a bad field. แก้: แก้ตาม `err=` · Fix it.

**ไอเทมใช้ไม่ตรงสคริปต์ · An item runs another script's action.**
สาเหตุ: สอง resource ลงชื่อไอเทมเดียวกัน ตัวหลังสุดชนะ · Cause: two resources registered it; the last one wins. แก้: ใช้ชื่อไอเทมแยกกัน · Use one owner per item.

## รองรับอะไร · Supported

ต้องใช้ `ox_inventory` ตัวละครมาจาก `aeterna_core` สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Needs `ox_inventory`; characters come from `aeterna_core`. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
