# aeterna_gate · ไวต์ลิสต์

เจ้าของเซิร์ฟให้เข้าได้เฉพาะคนที่อนุมัติใบสมัครแล้ว คนที่ไม่มี Discord จะได้รหัสสำหรับผูกบัญชี

Only approved players can join; a player without a Discord identifier gets a code to link their account.

## ติดตั้ง · Install

1. ติดตั้งและจับคู่ [nakara_tickets](../../../packages/tickets/README.md) ก่อน (พิมพ์ `nakara_tickets pair <code>` ใน console เช็กด้วย `nakara_tickets status`)
   Install and pair `nakara_tickets` first.
2. วางโฟลเดอร์ `aeterna_gate` ใน `resources/` · Put the `aeterna_gate` folder in `resources/`.
3. ต้องเริ่ม `aeterna_core` และ `nakara_tickets` ก่อน · Start them first. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure nakara_tickets
   ensure aeterna_gate
   set aeterna_gate_enabled true
   set aeterna_gate_apply_url "https://tickets.example.com/apply/<guildId>"
   add_ace group.admin aeterna.gate.admin allow
   ```

4. อนุมัติตัวเองก่อน แล้วตรวจ · Approve yourself first, then check (console):

   ```text
   aeterna_gate_approve license:<hex>
   aeterna_gate_check license:<hex>
   ```

   ต้องเห็น `... approved by console at ...` · You see that line. บัญชีที่ยังไม่อนุมัติจะเห็นข้อความบนหน้าเชื่อมต่อ · An unapproved account sees a message on the connect screen.

ของเสริม: ไม่มี · Optional resources: none. ปิดอยู่จนกว่าจะตั้ง `aeterna_gate_enabled` เป็น `true` · Gate does nothing until enabled.

ให้บางคนข้ามได้ด้วย ACE `aeterna.gate.bypass` · The ACE `aeterna.gate.bypass` lets an account through without approval.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `aeterna_gate_enabled` (convar) | `false` | เปิดการตรวจ · Turn the check on |
| `aeterna_gate_apply_url` (convar) | ว่าง · empty | ลิงก์สมัคร ต้องขึ้นต้น `https://` · Apply link |
| `Config.identifiers` | `{ 'discord', 'license' }` | ชนิดบัญชีที่ใช้ตรวจ · Identifiers that are checked |
| `Config.linkCode.length` | `8` | ความยาวรหัส (6–12) · Code length |
| `Config.linkCode.ttlHours` | `72` | อายุรหัส (ชั่วโมง) · Code lifetime |
| `Config.deferTimeoutMs` | `5000` | เวลาตรวจสูงสุดก่อนให้ต่อใหม่ · Longest check |
| `Config.maxApproved` | `20000` | จำนวนบัญชีที่อนุมัติได้ · Most approved accounts |
| `Config.revokeDropsOnline` | `false` | เตะผู้เล่นที่ออนไลน์เมื่อถูกถอน · Drop a revoked player |
| `Config.reconnect.max` | `6` | จำนวนครั้งเชื่อมต่อที่ยอมในหนึ่งช่วง · Attempts per window |
| `Config.reconnect.windowSeconds` | `60` | ความยาวช่วง · Window length |

ไฟล์: [config.lua](../../../packages/gate/config.lua)

## เรียกใช้จากสคริปต์อื่น · Exports and events

ฝั่ง server ทั้งหมด · All server side.

| Export | Arguments | Returns |
| --- | --- | --- |
| `isApproved` | `identifier` (`discord:...` หรือ · or `license:...`) | boolean |
| `approvedFor` | `src` | identifier ที่อนุมัติแล้ว หรือ · or `nil` |

Events: `aeterna_gate:approved` `({ identifier, by, at })` และ · and `aeterna_gate:revoked` `({ identifier, at })`.

```lua
-- server
RegisterCommand('amiallowed', function(src)
    print(exports.aeterna_gate:approvedFor(src) or 'not approved')
end, false)

if exports.aeterna_gate:isApproved('discord:123456789012345678') then print('approved') end

AddEventHandler('aeterna_gate:approved', function(data)
    print('approved', data.identifier, data.by)
end)
```

คำสั่ง · Commands: `aeterna_gate_approve|revoke|check <identifier>` (console หรือ ACE `aeterna.gate.admin`).

## ปัญหาที่พบบ่อย · Common problems

**อนุมัติรหัสแล้วได้ `That identifier is not valid.` · Approving a link code fails.**
สาเหตุ: รหัสหมดอายุ หรือพิมพ์ผิด (พิมพ์แบบมีขีดหรือไม่มีขีดก็ได้) · Cause: the code expired or was mistyped; with or without the dash both work.
แก้: ให้ผู้เล่นต่อใหม่เพื่อดูรหัส แล้วพิมพ์ `aeterna_gate_approve link:XXXX-XXXX` · Have the player reconnect to see the code, then approve it.

**`That identifier is not valid.` กับ identifier ที่ถูกต้อง · A valid identifier is refused.**
สาเหตุ: อาจถึง `Config.maxApproved` แล้ว · Cause: the approved list may be full.
แก้: ถอนบัญชีที่ไม่ใช้ หรือเพิ่มค่า · Revoke unused accounts or raise it.

**คำสั่งตอบ `Usage: aeterna_gate_approve|revoke <identifier>, ...` · A command only prints its usage.**
สาเหตุ: ไม่มี ACE `aeterna.gate.admin` · Cause: missing ACE.
แก้: เพิ่ม `add_ace` ตามข้อ 3 · Add it.

**`aeterna_gate_check` ตอบ `approved by - at -`**
สาเหตุ: บัญชีนี้ยังไม่ได้อนุมัติ · This means the account is not approved.

**หน้าเชื่อมต่อไม่มีลิงก์ และ console มี `gate: aeterna_gate_apply_url must start with https://; the screen shows no link`**
สาเหตุ: convar ว่างหรือไม่ใช่ https (หรือยาวเกิน 512) · Cause: empty, not https, or too long.
แก้: ตั้งลิงก์ https · Set an https link.

**มี `gate: could not send the link code to Tickets code=...` · Tickets does not know the code.**
สาเหตุ: `nakara_tickets` ยังไม่จับคู่ ส่งไม่ได้ หรือ `eventsAllowlist` ใน `config.json` ไม่มี `aeterna_gate`
Cause: not paired, unreachable, or not in the allowlist. แก้: ดู `nakara_tickets status` และ allowlist · Check both.

**ผู้เล่นเห็น `Too many connection attempts...` หรือ `The gate could not check your application in time...`**
สาเหตุ: ต่อถี่เกิน `Config.reconnect` หรือการตรวจล้มเหลว/นานเกิน (ดู `gate: connect check failed`) · Cause: too many attempts, or the check failed or was slow.
แก้: รอหนึ่งนาที หรือดู error ใน console · Wait, or read the console error.

## รองรับอะไร · Supported

ตรวจที่ขั้นเชื่อมต่อ ไม่มี script ฝั่ง client บัญชีที่อนุมัติเก็บใน KVP ของเซิร์ฟ สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Checks at connect time with no client script; approvals are kept in server KVP. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
