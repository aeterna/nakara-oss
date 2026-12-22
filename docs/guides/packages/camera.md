# aeterna_camera · กล้องและแกลเลอรี

ผู้เล่นได้แอปกล้องและแกลเลอรีในโทรศัพท์ รูปเก็บบนดิสก์ของเซิร์ฟเวอร์คุณ

Players get Camera and Gallery apps on the phone; photos are stored on your server's disk.

## ติดตั้ง · Install

1. วางโฟลเดอร์ `aeterna_camera` ใน `resources/` · Put the `aeterna_camera` folder in `resources/`.
2. ต้องเริ่ม `aeterna_core`, `aeterna_uikit`, `aeterna_notify`, `aeterna_phonekit` ก่อน · Start these first. ใส่ใน `server.cfg`:

   ```cfg
   ensure aeterna_core
   ensure aeterna_uikit
   ensure aeterna_notify
   ensure aeterna_phonekit
   ensure screenshot-basic    # optional, for photos
   ensure aeterna_camera
   add_ace group.admin aeterna.camera.admin allow
   ```

3. เปิดโทรศัพท์ (M) แตะ Camera ถ่ายรูป ต้องเห็น `Photo saved`
   Open the phone (M), tap **Camera**, take a photo. You see `Photo saved`.

ของเสริม: `screenshot-basic` เปิดการถ่ายรูป ไม่มีก็ยังเปิดช่องมองภาพและดูรูปเก่าได้ · Optional: `screenshot-basic` turns on taking photos. Use a pre-built copy (with `dist/`), because FiveM Enhanced refuses to build it at start.

สำรองโฟลเดอร์ `aeterna_camera/photos/` ก่อนอัปเกรด และเก็บฐานข้อมูล KVP ของเซิร์ฟไว้ · Before upgrading, copy `photos/` aside and keep the server's KVP database; replacing the folder deletes the photos.

## ตั้งค่า · Config

| Key | Default | เปลี่ยนอะไร · What it changes |
| --- | --- | --- |
| `Config.perCharacter` | `60` | รูปต่อตัวละคร (1–500) · Photos per character |
| `Config.maxBytes` | `900000` | ขนาดรูปสูงสุด byte (100000–3000000) · Largest photo |
| `Config.maxTotalMB` | `1024` | พื้นที่รวมทุกรูป · Space for all photos |
| `Config.perAccountMB` | `200` | พื้นที่ต่อผู้เล่นหนึ่งคน · Space per player |
| `Config.quality` | `0.8` | คุณภาพ JPEG (0.5–0.95) · JPEG quality |
| `Config.cooldownMs` | `3000` | เวลาห่างระหว่างการถ่าย · Time between shots |

ค่าผิดช่วงจะใช้ค่าตั้งต้นและมี `invalid config value; using the default key=...` · A bad value falls back to the default with that warning. ไฟล์: [config.lua](../../../packages/camera/config.lua)

ปุ่ม `+aeterna_camera_shutter` และ `+aeterna_camera_switch` ไม่มีค่าตั้งต้น ในช่องมองภาพใช้ปุ่มโทรศัพท์ของเกมได้ · No default keys; the game's phone controls work in the viewfinder. ลบรูป · Remove a photo: `aeterna_camera_remove <id>` (console หรือ ACE `aeterna.camera.admin`)

## เรียกใช้จากสคริปต์อื่น · Exports and events

ทุกตัวอยู่ฝั่ง server · All server side.

| Export | Arguments | Returns |
| --- | --- | --- |
| `getPhoto` | `id` | `{ id, who, ts, mode, bytes, path, urlPath }` หรือ · or `nil` |
| `listPhotos` | `who` (`cid:<citizenid>` หรือ · or `lic:<license>`) | list ใหม่สุดก่อน · newest first |
| `removePhoto` | `id, reason?` | boolean |
| `available` | none | boolean (`screenshot-basic` ทำงานอยู่ · is started) |

Events (server): `aeterna_camera:saved` `(src, photo)` และ · and `aeterna_camera:removed` `(id, reason)`.

```lua
-- server
AddEventHandler('aeterna_camera:saved', function(src, photo)
    if photo.who == 'test:camera' then return end -- self-test photo
    print(('player %s saved %s'):format(src, photo.path))
    local same = exports.aeterna_camera:getPhoto(photo.id)
    local all = exports.aeterna_camera:listPhotos(photo.who)
    print(same and same.urlPath, #all)
end)
```

```lua
-- server: moderation
if exports.aeterna_camera:available() then
    exports.aeterna_camera:removePhoto(photoId, 'rule break')
end
```

รูปเปิดได้ที่ `http://<server>/aeterna_camera/p/<id>.jpg` ใครมีลิงก์ก็เปิดได้ · Anyone who holds a photo's link can open it.

## ปัญหาที่พบบ่อย · Common problems

**`Photos are not available on this server`**
สาเหตุ: `screenshot-basic` ไม่ได้ทำงาน · Cause: it is not started.
แก้: ใส่ `ensure screenshot-basic` และเช็กว่าเป็นตัวที่ build แล้ว · Start a pre-built copy.

**`Your gallery is full. Delete a photo first`**
สาเหตุ: ถึง `perCharacter` หรือ `perAccountMB` · Cause: a per-player cap.
แก้: ให้ผู้เล่นลบรูป หรือเพิ่มค่า · Delete photos or raise the cap.

**`The server has no room for more photos` และ `photo disk cap reached`**
สาเหตุ: ถึง `Config.maxTotalMB` · Cause: the total cap.
แก้: ลบรูปหรือเพิ่มค่า · Remove photos or raise it.

**มี `refused photo upload reason=too large` (หรือ `too long`) · Photos are refused.**
สาเหตุ: รูปใหญ่กว่า `Config.maxBytes` · Cause: the image is over the limit.
แก้: เพิ่ม `maxBytes` หรือลด `quality` · Raise `maxBytes` or lower `quality`.

**มี `photo file write failed` · The file is not written.**
สาเหตุ: เซิร์ฟเขียนลง `aeterna_camera/photos/` ไม่สำเร็จ · Cause: saving into `photos/` failed.
แก้: เช็กว่ามีโฟลเดอร์ `photos/` สิทธิ์เขียน และดิสก์ไม่เต็ม · Check the folder, its permissions and disk space.

**รูปย่อบางรูปว่างในแกลเลอรี · Some thumbnails stay blank.**
สาเหตุ: จำกัด 60 คำขอต่อ 10 วินาทีต่อ IP (ตอบ `429`) · Cause: the request limit.
แก้: รอแล้วเปิดแกลเลอรีใหม่ · Wait and open the gallery again.

**แตะ Camera แล้วไม่มีอะไรเกิดขึ้น · Tapping Camera does nothing.**
สาเหตุ: framework ยังไม่โหลดตัวละคร · Cause: no character is loaded yet.
แก้: เลือกตัวละครให้เสร็จก่อน · Finish character selection first.

## รองรับอะไร · Supported

ใช้ citizenid จาก Qbox หรือ ESX และใช้ license เมื่อเป็น standalone สถานะการทดสอบแต่ละ framework และ edition ดูที่[ตารางของชุด](../../../kits/starter/README.md#pilot)

Photos are keyed by citizenid on Qbox or ESX, and by license in standalone. For what has been checked on each framework and edition, see [the kit's table](../../../kits/starter/README.md#pilot).
