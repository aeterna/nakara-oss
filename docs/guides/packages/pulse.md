# aeterna_pulse · สถิติการกลับมาเล่น

เจ้าของเซิร์ฟเห็นว่าผู้เล่นกลับมาเล่นไหม โดยส่งเหตุการณ์แบบไม่มีชื่อไปที่ Tickets ของตัวเอง

Owners see whether players come back: hashed session events are sent to their paired Tickets instance.

## ติดตั้ง · Install

1. ติดตั้งและจับคู่ [nakara_tickets](../../../packages/tickets/README.md) ก่อน (`nakara_tickets pair <code>`)
   Install and pair `nakara_tickets` first.
2. วางโฟลเดอร์ `aeterna_pulse` ใน `resources/` · Put the `aeterna_pulse` folder in `resources/`.
3. ต้องเริ่ม `aeterna_core` ก่อน ส่วน `nakara_tickets` ต้องทำงานจึงจะส่งได้ · `aeterna_core` must start first; sending needs `nakara_tickets`. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure nakara_tickets
   ensure aeterna_pulse
   set aeterna_pulse_enabled true
   add_ace group.admin aeterna.pulse.admin allow
   ```

4. พิมพ์ `aeterna_pulse_status` ใน console จะได้ `Pulse: enabled, <n> queued, last send <time> (<result>)`
   เวลาเป็นเลข Unix time ส่วนผลคือ `ok/ok` หรือ `fail/<code>` · The time is a Unix timestamp; the result is `ok/ok` or `fail/<code>`.

ของเสริม: แต่ละตัวเพิ่มข้อมูล ไม่มีก็ทำงานได้ · Optional, each adds events:
`aeterna_firsthour` (ขั้นตอนชั่วโมงแรก · first-hour steps), `aeterna_gate` (การอนุมัติ · approvals), `aeterna_guard` (จำนวนการละเมิด · violation counts).

ไม่ส่ง license จริงออกจากเซิร์ฟ ส่งค่า hash ที่ใส่ salt ของเซิร์ฟ · No raw identifier leaves the server, only a salted hash. เจ้าของเซิร์ฟยังคำนวณกลับได้ จึงไม่ใช่ข้อมูลนิรนาม · The server owner can recompute it, so it is pseudonymous, not anonymous.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `aeterna_pulse_enabled` (convar) | `false` | เปิดการบันทึกและส่ง · Record and send |
| `Config.flushSeconds` | `60` | ส่งทุกกี่วินาที · Send interval |
| `Config.batchMax` | `200` | เหตุการณ์ต่อรอบส่ง · Events per batch |
| `Config.batchBytes` | `60000` | ขนาดสูงสุดต่อรอบ · Batch size limit |
| `Config.queueMax` | `2000` | เก็บรอได้เท่าไร · Events kept while offline |
| `Config.minSessionSeconds` | `30` | ค่าที่แนบไปกับ `leave` สำหรับ session สั้น · Short-session threshold sent with `leave` |
| `Config.firsthour` | `true` | ส่งข้อมูลชั่วโมงแรก · Forward first-hour events |
| `Config.gate` | `true` | ส่งการอนุมัติ · Forward approvals |
| `Config.guardCounts` | `true` | ส่งจำนวนการละเมิด · Forward violation counts |

ไฟล์: [config.lua](../../../packages/pulse/config.lua)

## เรียกใช้จากสคริปต์อื่น · Exports and events

ฝั่ง server · Server side.

| Export | Arguments | Returns |
| --- | --- | --- |
| `queued` | none | จำนวนที่รอส่ง · events waiting |
| `lastSend` | none | `{ at, ok, code }` หรือ · or `nil` |

```lua
-- server
local last = exports.aeterna_pulse:lastSend()
print(exports.aeterna_pulse:queued(), last and last.ok, last and last.code)
```

คำสั่ง · Commands: `aeterna_pulse_status` (console หรือ ACE `aeterna.pulse.admin`), `aeterna_pulse_hash <serverId | license:...>` (console เท่านั้น ใช้ตอนลบข้อมูลผู้เล่น · console only, used to erase a player).

คิวอยู่ในหน่วยความจำ หยุด resource แล้วส่วนที่ยังไม่ส่งจะหาย · The queue is in memory; unsent events are lost when the resource stops.

## ปัญหาที่พบบ่อย · Common problems

**`Pulse is off. Pair Tickets, then set aeterna_pulse_enabled true.`**
สาเหตุ: convar ยังไม่เป็น `true` · Cause: the switch is off.
แก้: `set aeterna_pulse_enabled true`

**พิมพ์ `aeterna_pulse_status` ในเกมแล้วเงียบ · The command prints nothing for a player.**
สาเหตุ: ไม่มี ACE `aeterna.pulse.admin` · Cause: missing ACE.
แก้: เพิ่ม `add_ace` หรือรันใน console · Add it, or use the console.

**`aeterna_pulse: event send failed, retrying later code=not_paired`**
สาเหตุ: Tickets ยังไม่จับคู่ · Cause: not paired.
แก้: `nakara_tickets pair <code>`

**เหมือนกันแต่ `code=not_started`**
สาเหตุ: `nakara_tickets` ไม่ได้ทำงาน · Cause: it is not started.
แก้: `ensure nakara_tickets`

**`code=not_allowed`**
สาเหตุ: `eventsAllowlist` ใน `config.json` ของ Tickets ไม่มี `aeterna_pulse` · Cause: Pulse is not in `eventsAllowlist`.
แก้: เพิ่มชื่อแล้วรีสตาร์ต Tickets · Add it and restart Tickets.

**`aeterna_pulse: queue full, oldest events dropped`**
สาเหตุ: ส่งไม่ได้นานจนคิวเต็ม · Cause: sending has failed for a long time.
แก้: แก้ปัญหาการส่งก่อน (ดู `code=`) · Fix the send error first.

**`aeterna_pulse: event batch refused as invalid`**
สาเหตุ: Tickets ปฏิเสธข้อมูลชุดนั้น ชุดนั้นถูกทิ้ง · Cause: Tickets rejected the batch; it is dropped.
แก้: อัปเดต Tickets และ Pulse ให้รุ่นตรงกัน แล้วแจ้งปัญหาพร้อมค่า `code` และ `field` · Match the versions and report `code` and `field`.

## รองรับอะไร · Supported

รับ `join`/`leave` จาก framework ผ่าน `aeterna_core` และจาก standalone ส่งเข้า Tickets ของคุณเท่านั้น สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Records `join`/`leave` through `aeterna_core`, with or without a framework, and sends only to your Tickets. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
