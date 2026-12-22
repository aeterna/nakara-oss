# aeterna_firsthour · ชั่วโมงแรกของผู้เล่นใหม่

ผู้เล่นใหม่ได้ทำขั้นตอนตามลำดับ เห็นคำใบ้บนจอ และได้รางวัลเล็ก ๆ เมื่อทำครบ

New players follow ordered steps with on-screen hints and get a small reward at the end.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_firsthour` ใน `resources/` · Put the `aeterna_firsthour` folder in `resources/`.
2. ต้องเริ่ม `aeterna_core` และ `aeterna_uikit` ก่อน · Start them first. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_firsthour
   add_ace group.admin aeterna.firsthour.admin allow
   ```

3. เข้าเกมแล้วให้แอดมินพิมพ์ `aeterna_firsthour_start <serverId>` จะเห็นตัวติดตามมุมจอ
   Join, then run `aeterna_firsthour_start <serverId>`. The corner tracker shows.

ของเสริม: framework (`qbx_core` หรือ `es_extended`) จำเป็นสำหรับขั้น `item`, `job` และการจ่ายรางวัล · Optional: a framework is needed for `item` and `job` steps and for rewards.

ผู้เล่นเปิดรายการขั้นตอนจากเมนู F5 (First hour) หรือตั้งปุ่มเองใน Settings → Key Bindings → FiveM · Players open the checklist from the F5 menu, or bind a key; there is no default key.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.enabled` | `true` | `false` = ไม่เริ่มหรือเรียกต่อเมื่อผู้เล่นโหลด · No path starts or resumes on load |
| `Config.startFor` | `'new'` | `new` = ตัวละครใหม่เริ่มเอง, `none` = แอดมินเริ่มให้ · Who starts automatically |
| `Config.existingGraceHours` | `72` | ชั่วโมงหลังติดตั้งที่ยังนับเป็นตัวละครเก่า (เซิร์ฟใหม่ใส่ `0`) · Set `0` on a fresh server |
| `Config.expireDays` | `7` | ไม่จบในกี่วันจึงปิด ไม่มีรางวัล (ตรวจตอนโหลดตัวละคร) · Days before an unfinished path closes, checked on character load |
| `Config.allowSkip` | `true` | ผู้เล่นข้ามได้ (ไม่มีรางวัล) · Players may skip |
| `Config.tracker` | `'corner'` | `corner` หรือ `off` · Corner tracker |
| `Config.steps` | 5 ขั้นตัวอย่าง · 5 samples | ขั้นตอน 1–12 · The ordered steps |
| `Config.reward` | `cash 500` | เงิน `cash`/`bank` และไอเทมไม่เกิน 4 · Final reward |
| `Config.maxRewardMoney` | `5000` | เพดานเงินรางวัล · Money cap |
| `Config.checkSeconds` | `5` | ตรวจขั้นตอนทุกกี่วินาที (2–30) · Check interval |

ขั้นตอนมี `id`, `title`, `hint?`, `kind`, `args`, `reward?` ดูตัวอย่างใน [config.lua](../../../packages/firsthour/config.lua) · See `config.lua` for the format.

| kind | args |
| --- | --- |
| `time` | `seconds` (10–3600) |
| `near` | `x, y, z, radius` (2–200) |
| `item` | `name, count` |
| `job` | `names` |
| `command` | `command = 'aeterna_firsthour_open'` (ค่าเดียวที่ใช้ได้ · only value) |
| `event` | `name` (สำเร็จเมื่อสคริปต์เรียก · completed by your script) |

ขั้น `command` สำเร็จเมื่อผู้เล่นเปิดรายการด้วยคำสั่งหรือปุ่มของ resource นี้ การเปิดจากเมนู F5 ไม่นับ
A `command` step completes when the player opens the checklist with this package's own command or key; the F5 menu does not count.

เซิร์ฟที่ไม่มี framework (standalone) จะข้ามขั้น `item` และ `job` โดยไม่มีรางวัลของขั้นนั้นและไม่มี event `stepDone`
On a standalone server `item` and `job` steps are skipped, with no step reward and no `stepDone`.

### รางวัล · Rewards

จ่ายครั้งเดียวต่อตัวละคร ถ้าจ่ายไม่สำเร็จ ผู้เล่นเห็น `The reward is not available on this server.` และจะไม่ลองใหม่
Rewards are paid once per character; a failed payment is not retried.

ข้อยกเว้น: บันทึกที่ล้มเพราะ bridge ของ `aeterna_core` รุ่นก่อน 0.3.0-pilot.3 จะจ่าย **เฉพาะเงิน** อีกครั้งเดียว เมื่อผู้เล่นโหลดตัวละครและพร้อมรับ console จะมี `aeterna_firsthour: reward repaired` ส่วนไอเทมไม่จ่ายซ้ำ
Exception: a `framework` failure recorded with `aeterna_core` older than 0.3.0-pilot.3 has its **money only** paid once when the player is loaded and ready. Items are not given again. อัปเดต `aeterna_core` กับ `aeterna_firsthour` พร้อมกัน · Update both together.

## เรียกใช้จากสคริปต์อื่น · Exports and events

| Export | Side | Arguments | Returns |
| --- | --- | --- | --- |
| `complete` | server | `src, stepId` (ขั้น `event` ปัจจุบัน · current `event` step) | `true` หรือ · or `false, 'not_on_path'/'not_current'/'wrong_kind'/'rate'` |
| `state` | server | `src` | `{ state, step, total, stepId }` หรือ · or `nil` |
| `reset` | server | `src` | boolean |
| `skip` | client | none (ถามยืนยันก่อน · asks to confirm) | boolean |

Events (server): `aeterna_firsthour:stepDone` `({ src, step, index, total, at })`, `aeterna_firsthour:finished` `({ src, at, seconds })` · ส่งเข้า · incoming: `aeterna_firsthour:complete` `(src, stepId)`.

```lua
-- server: your step { id = 'licence', kind = 'event', args = { name = 'licence' }, ... }
local ok, err = exports.aeterna_firsthour:complete(src, 'licence')
if not ok then print(err) end
local state = exports.aeterna_firsthour:state(src)
exports.aeterna_firsthour:reset(src)

AddEventHandler('aeterna_firsthour:finished', function(data)
    print(data.src, 'finished')
end)
```

คำสั่ง · Commands: `aeterna_firsthour_start <serverId>`, `aeterna_firsthour_reset <serverId>` (console หรือ ACE), `aeterna_firsthour_open` (ผู้เล่น · player).

## ปัญหาที่พบบ่อย · Common problems

**ขั้น `Open your checklist` ไม่ผ่าน · The checklist step does not complete.**
สาเหตุ: เปิดจากเมนู F5 ซึ่งไม่นับ หรือกดถี่เกินไป (รับได้ 2 ครั้งต่อ 5 วินาที) · Cause: opened from the menu, or pressed too often.
แก้: พิมพ์ `aeterna_firsthour_open` หรือใช้ปุ่มที่ตั้งไว้ · Run the command or press the bound key.

**ขั้น `item`/`job` ขึ้น `Not available on this server` มี `aeterna_firsthour: step is not available on this server` · A step is skipped.**
สาเหตุ: ไม่มี framework จึงข้ามขั้นนั้น · Cause: there is no framework, so the step is passed over.
แก้: เริ่ม framework ก่อนชุดนี้ หรือเปลี่ยนชนิดของขั้น · Start a framework first, or change the kind.

**มี `aeterna_firsthour: locale key is missing` · A step shows a key instead of text.**
สาเหตุ: `title` หรือ `hint` ไม่มีใน `locales/` · Cause: the key has no text.
แก้: เพิ่ม key ใน `locales/en.lua` และ `locales/th.lua` · Add it to both locale files.

**เส้นทางที่เลย `expireDays` ไม่กลับมา · An expired path does not come back.**
สาเหตุ: บันทึกปิดแล้ว และจะไม่เริ่มเอง · Cause: the record is closed and never restarts by itself.
แก้: แอดมินพิมพ์ `aeterna_firsthour_reset <serverId>` แล้ว `aeterna_firsthour_start <serverId>` · Reset it, then start it.

**ไม่มีใครเริ่มเส้นทาง มี `aeterna_firsthour: config refused err=...` · Nothing starts.**
สาเหตุ: ค่าใน `Config.steps` หรือรางวัลผิด เช่นเกิน `maxRewardMoney` · Cause: a bad step or reward.
แก้: แก้ตาม `err=` แล้วรีสตาร์ต · Fix what `err=` names and restart.

**ผู้เล่นไม่เริ่มเอง · A player does not start.**
สาเหตุ: นับเป็นตัวละครเก่า หรือ `startFor = 'none'` · Cause: treated as existing, or autostart is off.
แก้: `aeterna_firsthour_start <serverId>`

**รีสตาร์ต resource แล้วคนที่ออนไลน์ไม่เดินต่อ · Online players stop progressing after a restart.**
สาเหตุ: เริ่มติดตามตอนผู้เล่นโหลดตัวละคร · Cause: tracking starts when a character loads.
แก้: ให้ผู้เล่นเชื่อมต่อใหม่ · Have them reconnect.

**คำสั่งแอดมินตอบ `Usage: aeterna_firsthour_start <serverId>` · The admin command only prints usage.**
สาเหตุ: ไม่มี ACE หรือ id ไม่ถูกต้อง · Cause: missing ACE or a bad id.
แก้: เช็ก `aeterna.firsthour.admin` และ server id · Check both.

## รองรับอะไร · Supported

ใช้ framework ผ่าน `aeterna_core` เท่านั้น ความคืบหน้าเก็บใน KVP ของเซิร์ฟ สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Uses a framework only through `aeterna_core`; progress is kept in server KVP. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
