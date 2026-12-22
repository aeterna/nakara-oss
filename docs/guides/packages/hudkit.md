# aeterna_hudkit · HUD ผู้เล่น

ผู้เล่นได้แถบเลือด เกราะ ความหิวกระหาย หน้าปัดรถ ชื่อถนน เข็มทิศ และมินิแมปที่ย้ายตำแหน่งได้

Players get health, armour and need bars, a vehicle panel, street and compass, and a movable minimap.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_hudkit` ใน `resources/` · Put the `aeterna_hudkit` folder in `resources/`.
2. ต้องเริ่ม `aeterna_core`, `aeterna_uikit`, `aeterna_layout` ก่อน · Start these first. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_layout
   ensure aeterna_hudkit
   ```

3. เข้าเกม จะเห็นแถบสถานะมุมซ้ายล่าง พิมพ์ `aeterna_hudkit_settings` ใน F8 เพื่อเปิดหน้าตั้งค่า
   Join: the status bars show at the bottom left. Type `aeterna_hudkit_settings` in F8 to open the settings card.

ของเสริม · Optional:

- `esx_status` (ESX เท่านั้น): ต้องเริ่มอยู่ จึงจะมีแถบหิวและกระหาย · On ESX, the hunger and thirst bars need `esx_status` started.
- `pma-voice`: เปิดตัวบอกเสียงพูด · Turns on the voice indicator.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.tick` | `200` | อ่านค่าทุกกี่ ms · How often values are read |
| `Config.low` | `20` | แถบเปลี่ยนเป็นสีเตือนเมื่อต่ำกว่าหรือเท่าค่านี้ (%) · Warning level for bars |
| `Config.needs` | `{ 'hunger', 'thirst', 'stress' }` | state bag ของผู้เล่นที่แสดงเป็นแถบ 0–100 · Player state bags shown as bars |
| `Config.speedUnit` | `'kmh'` | หน่วยความเร็วตั้งต้น `kmh`/`mph` · Default speed unit |
| `Config.minimap.mode` | `'always'` | `always`, `vehicle`, `never` · Default minimap mode |
| `Config.hideBaseBars` | `true` | ซ่อนแถบเลือดเดิมใต้มินิแมป · Hide the game's own bars |
| `Config.barStyle` | `'bar'` | `bar` หรือ `ring` · Default bar style |
| `Config.compass.enabled` | `true` | เข็มทิศแถบบนจอ · Tape compass |
| `Config.compass.span` | `120` | องศาที่เห็น (60–180) · Degrees on the tape |
| `Config.voice.enabled` | `true` | ตัวบอกเสียงพูด · Voice indicator |
| `Config.seatbelt.enabled` | `true` | ไอคอนเข็มขัด · Seatbelt icon |

ไฟล์: [config.lua](../../../packages/hudkit/config.lua) ผู้เล่นเปลี่ยนหน่วย มินิแมป ตัวเลข และรูปแบบแถบเองได้ ค่าที่บันทึกไว้ชนะค่าตั้งต้น · A player's saved choice overrides these defaults.

## เรียกใช้จากสคริปต์อื่น · Exports and events

ไม่มี export ใช้ event ภายในฝั่ง client · No exports; client-local events only.

| Event | Arguments | ผล · Effect |
| --- | --- | --- |
| `aeterna_hudkit:bar` | `{ id, label, icon, value?, order? }` | เพิ่มหรืออัปเดตแถบ (สูงสุด 8) · Add or update a bar (up to 8) |
| `aeterna_hudkit:removeBar` | `id` | ลบแถบ · Remove it |
| `aeterna_hudkit:seatbelt` | `{ on = boolean }` หรือ · or `nil` | แสดงหรือซ่อนไอคอนเข็มขัด · Show or hide the seatbelt icon |

`id` ≤ 32 (`A-Z a-z 0-9 _ -`), `label` 1–24 ตัวอักษร, `value` 0–100 (`nil` = ซ่อนชั่วคราว · hide), `icon` เช่น `activity`, `zap`, `heart`.
ห้ามใช้ `id` ว่า `health`, `armour`, `hunger`, `thirst`, `stress` · These ids are reserved.

```lua
-- client
TriggerEvent('aeterna_hudkit:bar', { id = 'stamina', label = 'Stamina', icon = 'activity', value = 85 })
TriggerEvent('aeterna_hudkit:removeBar', 'stamina')
TriggerEvent('aeterna_hudkit:seatbelt', { on = true })
```

hudkit ไม่มีระบบเข็มขัดของตัวเอง แค่แสดงค่าที่สคริปต์ของคุณส่งมา · It only shows the seatbelt state your script sends.

## ปัญหาที่พบบ่อย · Common problems

**ESX ไม่มีแถบหิว/กระหาย · No hunger or thirst bar on ESX.**
สาเหตุ: ค่าเหล่านี้มาจาก `esx_status` · Cause: the values come from `esx_status`.
แก้: `ensure esx_status`

**ไม่มีแถบ stress หรือแถบอื่นใน `Config.needs` · A need bar is missing.**
สาเหตุ: แถบแสดงเมื่อมีค่าใน player state bag ชื่อนั้น · Cause: a bar appears only when that state bag has a value.
แก้: ให้ framework หรือสคริปต์ของคุณตั้งค่า state bag · Have your framework or script set it.

**แถบเพิ่มเองไม่ขึ้น F8 มี `aeterna_hudkit: extra bar ...` · An extra bar is refused.**
สาเหตุ: เช่น `reserved id`, `invalid label`, `invalid icon`, `invalid value`, `maximum reached`, `id already owned by another resource`
Cause: the rest of the line says why. แก้: แก้ตามข้อความ · Fix what it names.

**เปลี่ยน config แล้วผู้เล่นบางคนยังเห็นแบบเดิม · A changed default does not reach some players.**
สาเหตุ: ผู้เล่นมีค่าที่บันทึกไว้ในเครื่อง · Cause: they have a saved choice.
แก้: ให้เปลี่ยนในหน้า HUD settings · They change it in the settings card.

**หน้าตั้งค่าไม่เปิด F8 มี `aeterna_hudkit: settings open refused err=focus: unavailable` · Settings do not open.**
สาเหตุ: ขอ focus ของหน้าจอไม่ได้ · Cause: NUI focus could not be taken.
แก้: ปิดหน้าต่างอื่นก่อน · Close other UI first.

**ไม่มีตัวบอกเสียง · No voice indicator.**
สาเหตุ: `pma-voice` ไม่ได้ทำงาน หรือ `Config.voice.enabled = false` · Cause: not started, or turned off.
แก้: เริ่ม `pma-voice` (รองรับเฉพาะตัวนี้ · only this voice resource).

**หน้าปัดรถไม่ขึ้น · No vehicle panel.**
สาเหตุ: แสดงเฉพาะคนขับ · Cause: only the driver sees it.

## รองรับอะไร · Supported

ทำงานคู่กับ `aeterna_core`, `aeterna_uikit`, `aeterna_layout` ภาษาไทยและอังกฤษ สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Runs on top of `aeterna_core`, `aeterna_uikit` and `aeterna_layout`, in Thai and English. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
