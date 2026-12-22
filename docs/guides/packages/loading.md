# aeterna_loading · หน้าจอโหลด

ผู้เล่นเห็นขั้นตอนโหลดจริง ได้แก่ แผนที่ สคริปต์ และตัวละคร พร้อมชื่อเซิร์ฟ ภาพ และเคล็ดลับของคุณ

Players see the real loading stages (map, scripts, character) with your server name, background and tips.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_loading` ใน `resources/` · Put the `aeterna_loading` folder in `resources/`.
2. ถอดหรือหยุดหน้าจอโหลดตัวอื่น เซิร์ฟหนึ่งควรมีตัวเดียว · Remove other loading screens; keep only one.
3. ใส่ใน `server.cfg` (ลำดับไม่สำคัญ ไม่ต้องมี resource อื่น) · Add to `server.cfg` (any order, needs nothing):

   ```cfg
   ensure aeterna_loading
   ```

4. แก้ `aeterna_loading/html/config.json` แล้วรีสตาร์ต จากนั้นเข้าเกมใหม่ จะเห็นชื่อเซิร์ฟ แล้ว Map, Scripts (มีเปอร์เซ็นต์) และ Character ก่อนหน้าปิดเอง
   Edit `html/config.json`, restart and rejoin. You see your server name, then Map, Scripts with a percentage and Character, and the page closes.

ของเสริม: `aeterna_core` ลงทะเบียน self-test ของหน้านี้ (รันได้จาก `aeterna_testkit`) · Optional: `aeterna_core` registers this package's self-tests.

## ตั้งค่า · Config

ทุกค่าอยู่ใน [html/config.json](../../../packages/loading/html/config.json) หน้านี้อ่าน convar ไม่ได้ · All settings are in this file; the page cannot read convars.

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `serverName` | `My Server` | ชื่อตัวใหญ่ (1–40) · Big title |
| `tagline` | ว่าง · empty | บรรทัดใต้ชื่อ (≤ 80) · Line under the title |
| `lang` | `en` | ภาษาบนหน้า `th`/`en` · Page language |
| `preset` | `asphalt` | ชุดสี `asphalt`, `paper`, `night-market` · Colours |
| `background` | ว่าง · empty | ภาพใน `html/` เช่น `custom/bg.jpg` (`.jpg`, `.png`, `.webp`) · Background image |
| `tips` | 1 ข้อ · one tip | เคล็ดลับหมุนเวียน สูงสุด 30 ข้อ ข้อละ ≤ 160 · Rotating tips |
| `tipSeconds` | `8` | วินาทีต่อข้อ (4–30) · Seconds per tip |
| `audio.src` | ว่าง · empty | เพลงใน `html/` (`.ogg`, `.mp3`) · Music file |
| `audio.autoplay` | `false` | เล่นเองทันที · Play without a button press |
| `audio.volume` | `0.3` | ความดัง (0–1) · Volume |
| `shutdown.fallbackSeconds` | `30` | ปิดหน้าเองเมื่อไม่มีใครปิด (10–120) · Close by itself after this long |

ปรับสีและฟอนต์ที่ [html/custom.css](../../../packages/loading/html/custom.css) ข้อความขั้นตอนที่ [html/locale.json](../../../packages/loading/html/locale.json) · Colours and fonts in `custom.css`, stage wording in `locale.json`.

ตอนอัปเกรดเก็บ `html/config.json`, `html/custom.css` และ `html/custom/` ไว้ · Keep these when you upgrade.

## เรียกใช้จากสคริปต์อื่น · Exports and events

ไม่มี export หรือ event ให้สคริปต์อื่นเรียก · No exports or events for other scripts.

## ปัญหาที่พบบ่อย · Common problems

**console มี `[aeterna_loading] WARN html/config.json: <field> is not valid; using the default`**
สาเหตุ: ค่านั้นผิดช่วงหรือผิดชนิด · Cause: that field is outside its limits.
แก้: แก้ field ตามชื่อ แล้วรีสตาร์ต resource · Fix the named field and restart. (ข้อความเป็นภาษาไทยถ้า `lang` เป็น `th` · printed in Thai when `lang` is `th`.)

**ข้อความบอกว่า field คือ `config` และทุกอย่างเป็นค่าตั้งต้น · The field is `config` and everything is default.**
สาเหตุ: อ่าน `config.json` เป็น JSON ไม่ได้ · Cause: the file is not valid JSON.
แก้: ตรวจลูกน้ำและเครื่องหมายคำพูด · Check commas and quotes.

**ภาพหรือเพลงไม่ขึ้น · The image or music is missing.**
สาเหตุ: path ต้องอยู่ใน `html/` ห้ามขึ้นต้น `/` ห้ามมี `..`, `:`, `//` หรือเป็นลิงก์ภายนอก · Cause: only relative paths inside `html/` are accepted.
แก้: วางไฟล์ใน `html/custom/` แล้วรีสตาร์ต · Put the file in `html/custom/` and restart.

**เพลงไม่ดัง · No music.**
สาเหตุ: `audio.autoplay` เป็น `false` ต้องกดปุ่มเสียงบนหน้า · Cause: autoplay is off; the player presses the audio button.
แก้: ตั้ง `true` ถ้าต้องการให้เล่นเอง · Set `true` to autoplay.

**หน้าโหลดปิดเร็วหรือช้าเกินไป · The page closes too early or too late.**
สาเหตุ: ถ้า framework ไม่ปิด หน้านี้ปิดเมื่อผู้เล่น spawn หรือครบ `shutdown.fallbackSeconds` · Cause: if no framework closes it, it closes on spawn or after the fallback time.
แก้: ปรับ `shutdown.fallbackSeconds` · Adjust it.

**เห็น `Still loading` · The page says Still loading.**
สาเหตุ: ไม่มีข้อความโหลดใหม่จาก FiveM เกิน 20 วินาที · Cause: FiveM sent no loading message for 20 s.
แก้: ดู console ฝั่งผู้เล่นและเซิร์ฟว่า resource ใดค้าง · Check which resource is slow to start.

## รองรับอะไร · Supported

ใช้ได้โดยไม่ต้องมี framework หรือ `aeterna_core` ข้อความบนหน้าเป็นไทยหรืออังกฤษ สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Needs no framework and no `aeterna_core`; page text is Thai or English. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
