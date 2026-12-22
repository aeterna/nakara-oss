# aeterna_testkit · เมนูทดสอบ

เจ้าของเซิร์ฟกดครั้งเดียวเพื่อรันการทดสอบของชุดทั้งหมด แล้วได้รายงานที่แนบแจ้งปัญหาได้

Owners run every kit self-test with one button and get a report that can be attached to a bug report.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_testkit` ใน `resources/` เก็บโฟลเดอร์ `reports/` ไว้ · Put the folder in `resources/` and keep its `reports/` folder.
2. ต้องเริ่ม `aeterna_core` และ `aeterna_uikit` ก่อน และวางบรรทัดนี้หลังทุก resource ที่จะทดสอบ
   Start core and uikit first, and put this line after every package you want tested:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_testkit
   add_ace group.admin aeterna.testkit.run allow
   ```

3. เข้าเกม กด F9 แล้วเลือก Run all หรือพิมพ์ `aeterna_testkit_run` ใน console
   In game press F9 and choose **Run all**, or type `aeterna_testkit_run` in the server console.

ของเสริม: resource อื่นของชุดเพิ่มการทดสอบของตัวเอง · Optional: each other kit package adds its own tests.

การทดสอบที่แก้ข้อมูลจริง (ให้ของ หรือเขียนข้อมูลผู้เล่น) รันเมื่อเปิดสองค่านี้เท่านั้น ใช้กับเซิร์ฟทดสอบ · Tests that change real player data run only with both of these, on a private test server:

```cfg
set aeterna_core_allow_destructive true
set sv_master1 ""
```

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.inviteSeconds` | `30` | เวลารอผู้เล่น B ตอบ (10–120) · Time for player B to accept |
| `Config.eye.watchSeconds` | `6` | การ์ดตรวจด้วยตาไปต่อเองหลังกี่วินาที (2–30) · Eye card auto-advance |
| `Config.menuEntry` | `true` | เพิ่มรายการในเมนู F5 · Add an entry to the F5 menu |
| `Config.printReport` | `'md'` | รันจากเมนูแล้วพิมพ์อะไรใน console: `md`, `json`, `none` · What a menu run prints |

ไฟล์: [config.lua](../../../packages/testkit/config.lua) ปุ่ม F9 เปลี่ยนได้ด้วย `setr aeterna_keys` · Change the F9 default with `setr aeterna_keys`.

ตัวเลือกคำสั่ง · Command options: `aeterna_testkit_run [--json] [--only <name or prefix>]`

รายงานอยู่ที่ `aeterna_testkit/reports/latest.md` และ `latest.json` (ทับทุกครั้ง) ไม่มีชื่อผู้เล่น identifier หรือ IP · Reports are overwritten on each run and carry no player names, identifiers or IPs.

## เรียกใช้จากสคริปต์อื่น · Exports and events

| Export | Side | Arguments | Returns |
| --- | --- | --- | --- |
| `lastReport` | server | none | รายงานล่าสุดเป็น table หรือ · last report table or `nil` |
| `isOpen` | client | none | boolean (การ์ดตรวจเปิดอยู่ · a check card is showing) |

```lua
-- server
local report = exports.aeterna_testkit:lastReport()
if report then print(json.encode(report)) end
```

```lua
-- client: do not open your own UI over a check card
if not exports.aeterna_testkit:isOpen() then
    -- open your UI
end
```

การเพิ่มการทดสอบของคุณเอง ดู [aeterna_testkit spec](../../specs/aeterna_testkit.md) · To register your own tests, see the spec.

## ปัญหาที่พบบ่อย · Common problems

**กด F9 แล้วเห็น `You do not have permission to run the Starter Kit tests.`**
สาเหตุ: ไม่มี ACE `aeterna.testkit.run` · Cause: missing ACE.
แก้: `add_ace group.admin aeterna.testkit.run allow`

**พิมพ์คำสั่งในเกมแล้วไม่เกิดอะไร มี `aeterna_testkit_run is console only`**
สาเหตุ: คำสั่งนี้ใช้จาก console, txAdmin หรือ rcon · Cause: console only.
แก้: ในเกมใช้ F9 · Use F9 in game.

**`Another test run is going: <phase>, <n> s`**
สาเหตุ: รันได้ครั้งละหนึ่ง · Cause: one run at a time.
แก้: รอให้จบ หรือให้คนที่เริ่มกด Cancel run · Wait, or the starter cancels it.

**หลายแถวเป็น GAP เมื่อรันจาก console · Many rows are GAP from the console.**
สาเหตุ: ไม่มีผู้เล่น จึงทดสอบแบบ `ped`, `eye` และสองคนไม่ได้ · Cause: there is no player.
แก้: รันจาก F9 ส่วนแบบสองคนให้ Invite player B ก่อน · Run from F9; invite a second player for two-player rows.

**แถวเป็น SKIP ทั้งที่ควรรัน · Destructive rows are SKIP.**
สาเหตุ: ยังไม่เปิดด่านทดสอบแก้ข้อมูลจริง · Cause: the destructive gate is off.
แก้: ตั้งสองบรรทัดด้านบน เฉพาะเซิร์ฟทดสอบ · Set both lines, on a test server only.

**`That player cannot be invited now.` หรือ · or `Player B declined or did not answer.`**
สาเหตุ: server id ไม่ถูกต้อง ผู้เล่นนั้นอยู่ในรอบทดสอบอยู่ หรือไม่ตอบภายใน `Config.inviteSeconds`
Cause: a bad id, a busy player, or no answer in time. แก้: เช็ก id แล้วเชิญใหม่ · Check the id and invite again.

**`report not saved json=false md=false`**
สาเหตุ: เขียนไฟล์ลง `reports/` ไม่สำเร็จ · Cause: the files could not be written.
แก้: สร้างโฟลเดอร์ `reports/` และเช็กสิทธิ์เขียน · Make sure `reports/` exists and is writable.

## รองรับอะไร · Supported

ทำงานคู่กับ `aeterna_core` และ `aeterna_uikit` ผลในรายงานบอกเฉพาะรอบที่รันบนเซิร์ฟของคุณ สถานะของแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Runs on top of `aeterna_core` and `aeterna_uikit`; a report describes only that run on your server. For each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
