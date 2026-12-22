# aeterna_notify · การแจ้งเตือน

ผู้เล่นได้ toast มีปุ่มกด ประกาศทั้งเซิร์ฟ นับถอยหลัง และข้อความต้อนรับ

Players get toasts with buttons, server-wide announcements, countdowns and a message of the day.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_notify` ใน `resources/` · Put the `aeterna_notify` folder in `resources/`.
2. ต้องเริ่ม `aeterna_core` (0.3 ขึ้นไป) ก่อน · `aeterna_core` 0.3 or newer must start first. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_notify
   add_ace group.admin aeterna.notify.announce allow
   ```

3. พิมพ์ `aeterna_announce hello` ใน console ของเซิร์ฟ ผู้เล่นในเกมต้องเห็นประกาศ
   Type `aeterna_announce hello` in the server console. Players in game see the banner.

ของเสริม: `aeterna_layout` ให้ผู้เล่นลากย้าย toast และประกาศได้ · Optional: with `aeterna_layout`, players can move toasts and announcements.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.toast.position` | `'top-left'` | มุมจอของ toast (`top-left`, `top-right`, `bottom-left`, `bottom-right`) · Toast corner |
| `Config.toast.max` | `4` | จำนวน toast ที่เห็นพร้อมกัน · Toasts visible at once |
| `Config.toast.defaultDuration` | `4000` | เวลาแสดง (ms) · How long a toast stays |
| `Config.toast.merge` | `true` | รวม toast ซ้ำเป็นอันเดียวมีตัวเลข · Merge identical toasts with a count |
| `Config.toast.lifetimeBar` | `true` | แถบเวลาที่เหลือ · Time-left bar |
| `Config.announce.queue` | `5` | ประกาศที่รอคิวได้ · Announcements that can wait |
| `Config.motd.enabled` | `true` | เปิดการ์ดต้อนรับ · Show the welcome card |
| `Config.sound.enabled` | `false` | อนุญาตให้มีเสียง · Allow sounds at all |
| `Config.sound.playerDefault` | `false` | ค่าเสียงของผู้เล่นที่ยังไม่เลือก · Default for a player who has not chosen |
| `Config.countdown.marks` | `{ 600, 300, 60, 30, 10 }` | วินาทีที่แสดงนับถอยหลังอีกครั้ง · When a countdown shows again |
| `Config.history.max` | `50` | จำนวนประวัติ (`0` = ปิด) · History size |

ที่เหลือดู [config.lua](../../../packages/notify/config.lua) · For the rest see `config.lua`. ข้อความต้อนรับแก้ที่ [config/motd.json](../../../packages/notify/config/motd.json) · The welcome card text is in `config/motd.json`.

คำสั่ง · Commands: `aeterna_announce <text>`, `aeterna_announce_countdown <minutes> <text>` (ACE `aeterna.notify.announce` หรือ console) และ `aeterna_notify_sound` (ผู้เล่นเปิดปิดเสียง · players toggle sound).

## เรียกใช้จากสคริปต์อื่น · Exports and events

| Export | Side | Arguments | Returns |
| --- | --- | --- | --- |
| `notify` | server | `src, opts` | `true, nil, clean` หรือ · or `false, err` |
| `notify` | client | `opts` | `toastId` หรือ · or `false, err` |
| `announce` | server | `{ title, body?, duration?, by? }` | boolean |
| `announceCountdown` | server | `{ title, body?, seconds, by?, marks? }` `seconds` 10–3600 | `countdownId` หรือ · or `nil, err` |
| `cancelCountdown` | server | `countdownId` (เฉพาะ resource ที่เริ่ม · starter only) | boolean |
| `clear` | client | `id?` | boolean |
| `showMotd` | client | none | boolean |
| `history` | client | `limit?` | table |
| `clearHistory` | client | none | `nil` |

`opts`: `{ id?, title, description?, type?, duration?, icon?, actions?, sound?, history?, merge? }` `type` = `info`, `success`, `warning`, `error`; `actions` มี 1–2 ปุ่ม `{ id, label, variant? }` · 1 or 2 buttons.

```lua
-- server
local ok, err, toast = exports.aeterna_notify:notify(src, {
    title = 'Delivery ready', type = 'success',
    actions = { { id = 'take', label = 'Accept', variant = 'primary' } },
})
AddEventHandler('aeterna_notify:action', function(source_, press)
    if press.owner ~= GetCurrentResourceName() then return end
    print(source_, press.toastId, press.action)
end)
```

```lua
-- client
exports.aeterna_notify:notify({ title = 'Saved', type = 'success' })
```

```lua
-- server
exports.aeterna_notify:announce({ title = 'Restart', body = 'In 10 minutes' })
local id = exports.aeterna_notify:announceCountdown({ title = 'Restart', seconds = 600 })
```

Events: `aeterna_notify:action` (server `(src, press)` สำหรับ toast จาก server export, client `(press)` สำหรับ toast จาก client export) · `aeterna_notify:countdownEnd` (server, `{ countdownId, cancelled }`) · `aeterna_notify:added` (client, รายการประวัติ · a history entry).

## ปัญหาที่พบบ่อย · Common problems

**ข้อความต้อนรับไม่ขึ้นและมี `invalid config/motd.json; MOTD disabled` · The welcome card never shows.**
สาเหตุ: JSON ผิดหรือเกินขีดจำกัด · Cause: bad JSON or a value over its limit.
แก้: ดู `path=` ในบรรทัดนั้น (`title` ≤ 80, `lines` ≤ 8 บรรทัด) · Fix what `path=` names.

**แก้ข้อความแล้วผู้เล่นเก่าไม่เห็น · Returning players do not see the new text.**
สาเหตุ: เกมจำ `version` ที่ผู้เล่นกดไม่ให้แสดงอีก · Cause: the dismissed `version` is remembered.
แก้: เปลี่ยนค่า `version` ใน `motd.json` แล้วรีสตาร์ต · Change `version` and restart.

**`You do not have permission to send announcements`**
สาเหตุ: ผู้เล่นไม่มี ACE · Cause: missing ACE.
แก้: `add_ace group.admin aeterna.notify.announce allow`

**`A countdown is already running`**
สาเหตุ: มีได้ครั้งละหนึ่ง · Cause: one countdown at a time.
แก้: รอให้จบ หรือ `cancelCountdown` จาก resource ที่เริ่ม · Wait, or cancel from the resource that started it.

**toast ไม่ขึ้น · A toast does not appear.**
สาเหตุ: console มี `notify invalid opts` (server) หรือ `notify dropped invalid toast opts` (F8) พร้อม `err=`
Cause: bad options. แก้: เช่น `title: minLen 1` ต้องมี `title`; `id: maxLen 24 with actions` ต้องย่อ `id` · Fix what `err=` names.

**ประกาศหาย มี `announce queue full; dropping announcement` · Announcements are dropped.**
สาเหตุ: คิวเต็ม · Cause: the queue is full.
แก้: ส่งให้ห่างขึ้น หรือเพิ่ม `Config.announce.queue` · Send fewer, or raise the queue.

**ไม่มีเสียง พิมพ์แล้วได้ `This server has turned notification sounds off` · No sound.**
สาเหตุ: `Config.sound.enabled = false` (ค่าตั้งต้น) · Cause: the default.
แก้: ตั้งเป็น `true` แล้วให้ผู้เล่นพิมพ์ `aeterna_notify_sound` · Set `true`, then each player runs the command.

## รองรับอะไร · Supported

ทำงานคู่กับ `aeterna_core` ภาษาไทยและอังกฤษ สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Runs on top of `aeterna_core`, in Thai and English. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
