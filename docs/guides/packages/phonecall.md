# aeterna_phonecall · โทรและข้อความ

ผู้เล่นได้เบอร์โทร ส่งข้อความ และโทรคุยกันด้วยเสียง เป็นแอปในโทรศัพท์

Players get a number, text messages and voice calls as apps on the phone.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_phonecall` ใน `resources/` · Put the `aeterna_phonecall` folder in `resources/`.
2. ใส่ใน `server.cfg` หลัง `aeterna_phonekit` · Add after phonekit:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_notify
   ensure aeterna_phonekit
   ensure pma-voice           # FiveM Legacy only, for calls
   ensure aeterna_phonecall
   add_ace group.admin aeterna.phonecall.admin allow
   ```

3. เปิดโทรศัพท์ ต้องเห็นแอป Phone และ Messages และเบอร์ของคุณที่หัวจอ
   Open the phone: you see the Phone and Messages apps and your number at the top.

### เสียง · Voice

| เซิร์ฟ · Server | ต้องมี · Needs |
| --- | --- |
| FiveM Enhanced | ไม่ต้องลงอะไรเพิ่ม ใช้ voice channel ของ FXServer และไม่เรียก `pma-voice` · Nothing extra; uses FXServer's voice channels and never calls `pma-voice` |
| FiveM Legacy | `pma-voice` ต้องทำงานอยู่ · `pma-voice` must be started |

ถ้าไม่มีเสียง ข้อความยังส่งได้ แต่หน้าโทรขึ้น `Calls are not available on this server` · Without voice, messages still work but calls are off.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.number.format` | `'555-####'` | `#` = เลขสุ่ม อย่างน้อย 4 ตัว ยาวไม่เกิน 20 · Number pattern |
| `Config.number.reserved` | `555-0000`, `555-0911` | เบอร์ที่ไม่แจก · Never assigned |
| `Config.number.assign` | `'first_open'` | แจกตอนเปิดแอปครั้งแรก หรือ `on_load` · When a number is given |
| `Config.sms.maxLen` | `160` | ความยาวข้อความ (1–300) · Message length |
| `Config.sms.keep` | `100` | ข้อความที่เก็บต่อตัวละคร (10–100) · Messages kept |
| `Config.call.ringSeconds` | `30` | ดังนานเท่าไรก่อนเป็นไม่ได้รับ (5–60) · Ring time |
| `Config.call.maxMinutes` | `60` | คุยได้นานสุด · Longest call |
| `Config.call.channelBase` | `20000` | Legacy: ช่อง call แรกของ `pma-voice` ที่ใช้ · First call channel |
| `Config.recentCalls` | `30` | ประวัติการโทรที่เก็บ · Call log size |

ไฟล์: [config.lua](../../../packages/phonecall/config.lua) ปุ่มตั้งต้น PageUp รับสาย PageDown วางสาย · PageUp answers, PageDown hangs up.

คำสั่ง · Commands (console หรือ ACE): `aeterna_phonecall_number <serverId>`, `aeterna_phonecall_setnumber <serverId> <number>`.

## เรียกใช้จากสคริปต์อื่น · Exports and events

ฝั่ง server ทั้งหมด · All server side.

| Export | Arguments | Returns |
| --- | --- | --- |
| `getNumber` | `src` | เบอร์ หรือ · number or `nil` |
| `findByNumber` | `number` | `src` ที่ออนไลน์ หรือ · online src or `nil` |
| `sendSms` | `fromLabel` (≤ 24), `toNumber`, `body` | `true` หรือ · or `false, err` (30 ครั้งต่อ 60 วินาทีต่อ resource) |
| `callState` | `src` | `{ state, peerNumber, since }` หรือ · or `nil` |
| `endCall` | `src, reason?` | boolean |

Events (server): `aeterna_phonecall:sms` `(from, toNumber, { id, ts })` ไม่มีเนื้อความ · no body; `aeterna_phonecall:call` `(callId, state, { from, to, reason? })` `state` = `dialing`, `active`, `ended`.
`reason`: `hangup`, `declined`, `missed`, `busy`, `unavailable`, `dropped`, `limit`, `voice_off`.

```lua
-- server
local number = exports.aeterna_phonecall:getNumber(src)
if number then
    local ok, err = exports.aeterna_phonecall:sendSms('Bank', number, 'Your salary arrived')
    if not ok then print(err) end
end
local state = exports.aeterna_phonecall:callState(src)
if state then exports.aeterna_phonecall:endCall(src) end

AddEventHandler('aeterna_phonecall:call', function(callId, callState, info)
    print(callId, callState, info.from, info.to)
end)
```

## ปัญหาที่พบบ่อย · Common problems

**หน้าโทรขึ้น `Calls are not available on this server` · Calls are off.**
สาเหตุ: Legacy ที่ `pma-voice` ไม่ทำงาน หรือ Enhanced ที่ไม่มี voice channel (console มี `phonecall voice-channel natives are missing on this server; calls are off`)
Cause: no `pma-voice` on Legacy, or no voice channels on Enhanced. แก้: เริ่ม `pma-voice` บน Legacy หรืออัปเดต FXServer บน Enhanced · Start it, or update FXServer.

**console มี `phonecall calls are off: update aeterna_core`**
สาเหตุ: `aeterna_core` เก่า · Cause: old core. แก้: อัปเดต · Update it.

**โทรแล้วได้ `Number not available` · Number not available.**
สาเหตุ: เบอร์ไม่มี เจ้าของออฟไลน์ โทรหาตัวเอง หรือฝ่ายใดใช้โทรไม่ได้ (เครื่อง `pad` หรือแบตหมด) · Cause: unknown or offline number, yourself, or a phone that cannot call.

**`Line busy` / `Voice is off, call ended`**
สาเหตุ: ปลายทางคุยอยู่ / ต่อเสียงไม่ได้ (ดู `phonecall voice channel not created` หรือ `phonecall pma-voice setPlayerCall failed`) · Cause: busy, or voice failed to connect.

**`Too fast, wait a moment` / `No phone has this number`**
สาเหตุ: ส่งถี่เกิน (1 ครั้งต่อ 2 วินาที, 15 ต่อนาที, 6 ต่อนาทีต่อคนรับ) / ไม่มีเบอร์นี้ · Cause: rate limit, or no such number.

**มี `number pool exhausted`**
สาเหตุ: รูปแบบเบอร์ให้เบอร์ว่างไม่พอ · Cause: the format has too few free numbers. แก้: เพิ่ม `#` · Add more `#`.

**`That number is taken` / `That number does not match the format ...`**
สาเหตุ: `setnumber` ใช้เบอร์ซ้ำหรือสงวน หรือผิดรูปแบบ · Cause: taken or reserved, or wrong shape.

## รองรับอะไร · Supported

เบอร์และข้อความผูกกับตัวละคร (Qbox หรือ ESX) หรือ license เมื่อเป็น standalone สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Data is keyed by Qbox or ESX character, or by license in standalone. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
