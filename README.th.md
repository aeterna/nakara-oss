# nakara-oss

## Nakara Guard: อย่าให้เซิร์ฟเชื่อทุก event ที่ client ส่งมา

[<img alt="ภาพเคลื่อนไหวของ Nakara Guard: event จาก client ผ่านห้าด่านบนเซิร์ฟเวอร์ (source, schema, ACE, rate, distance) ก่อนถึง handler ของคุณ จำนวนที่ผิดหยุดที่ด่าน schema ผู้ส่งปลอมหยุดที่ด่านแรก และการยิงรัวหยุดที่ด่าน rate ทุกครั้งที่หยุดมีบันทึกพร้อมรหัส" src="docs/assets/guard-th.svg" width="100%">](https://aeterna.github.io/nakara-oss/guard/)

[`aeterna_guard`](packages/guard) ตรวจ event บนเซิร์ฟก่อนโค้ดของคุณทำงาน: ใครส่ง ส่งอะไร มีสิทธิ์ไหม ถี่แค่ไหน และอยู่ตรงไหน
พร้อมจำกัดระเบิด การสร้าง entity และเงินที่ย้ายผ่านชุด kit

- **เริ่มจากดูก่อน** ด่าน rate, distance และเพดานต่างๆ บันทึกอย่างเดียวจนกว่าคุณจะเปิด `enforce`
- **ทุกครั้งที่หยุดมีเหตุผล** ทีมงานสั่ง `aeterna_guard_why <รหัส>` แล้วเห็นว่าเกิดอะไรขึ้น และต้องแก้ค่าไหน
- **บอกขอบเขตตรงๆ** ตรวจเฉพาะ event ที่คุณลงทะเบียนผ่าน Guard และ[ไม่ใช่ระบบกันโกง](docs/guard-is-not-an-anticheat.md)

**[ลองยิง event ใส่ในเบราว์เซอร์](https://aeterna.github.io/nakara-oss/guard/)** · [ดาวน์โหลด 0.2.1](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_guard%400.2.1) · [อ่านคู่มือ](packages/guard/README.md) · ต้องมี [`aeterna_core`](packages/core) (pilot)

---

**เซิร์ฟเด้ง Pool Full? ticket ใน Discord วุ่น? ไม่แน่ใจว่าสคริปต์มีแบ็คดอร์? ของฟรีที่แก้ทั้งสามเรื่อง และคุณตรวจเองได้ก่อนลงเซิร์ฟ**

```bash
npx @aeterna_game/fivem-devkit scan ./some_script   # สแกนสคริปต์ที่โหลดมา อ่านโค้ดอย่างเดียว ไม่รันโค้ด
```

**กำลังเปิดเซิร์ฟใหม่?** [Starter Kit 0.2.0](https://aeterna.github.io/nakara-oss/starter-kit/) รวม resource พื้นฐาน 12 ตัวในไฟล์เดียว

เด้ง Pool Full → [`nakara_cargen_fix`](https://aeterna.github.io/nakara-oss/cargen-crash/) ·
ticket ใน Discord → [Nakara Tickets](https://aeterna.github.io/nakara-oss/discord-tickets/) ·
สแกนสคริปต์ → [คู่มือ safety scanner](https://aeterna.github.io/nakara-oss/safety-scanner/) ·
[Free ยังฟรีเสมอ](https://aeterna.github.io/nakara-oss/free/)

<div align="center">

[English](README.md) · **🇹🇭 ภาษาไทย**

### สคริปต์และเครื่องมือ FiveM ฟรี ที่คุณตรวจได้ก่อนลง server

[![npm](https://img.shields.io/npm/v/@aeterna_game/fivem-devkit?style=flat-square&label=fivem-devkit&color=1f6f5c)](https://www.npmjs.com/package/@aeterna_game/fivem-devkit)
[![Releases](https://img.shields.io/badge/Releases-CI--attested-0869b0?style=flat-square)](https://github.com/aeterna/nakara-oss/releases)
[![Capabilities](https://img.shields.io/badge/oss.json-checked_on_every_PR-6a4fe0?style=flat-square)](packages/devkit/docs/safety.md)
[![License](https://img.shields.io/badge/License-MIT-2b8a3e?style=flat-square)](LICENSE)

**[เว็บไซต์](https://aeterna.github.io/nakara-oss/) · [สคริปต์ที่แจก](#สคริปต์ที่แจก) · [ตรวจสคริปต์ก่อนลง](#ตรวจสคริปต์ก่อนลง) · [Trust Architecture](#️-trust-architecture) · [สิ่งที่ scanner จับไม่ได้](#สิ่งที่-scanner-จับไม่ได้)**

</div>

resource และเครื่องมือ FiveM แบบ open-source จากทีมพัฒนา **Nakara City** ทุก resource ประกาศใน
`oss.json` ว่าจะแตะอะไรได้บ้าง ทุก PR ถูกสแกนหาโค้ดอันตราย และทุก release build ใน CI พร้อม
provenance attestation คุณจึงตรวจซ้ำได้เองทั้งหมด

## สคริปต์ที่แจก

ทุกชิ้นข้างล่างใช้ฟรี (MIT) ประกาศใน `oss.json` ว่าแตะอะไรได้บ้าง และแจกเป็นไฟล์ release ที่ CI build
พร้อม provenance attestation

### Resource สำหรับ FiveM

| สคริปต์ | ทำอะไร | release ล่าสุด |
|---|---|---|
| [`aeterna_guard`](packages/guard) | **Nakara Guard:** ตรวจ event ฝั่งเซิร์ฟก่อนถึง handler · จำกัดระเบิด entity และเงิน · บันทึกทุกครั้งที่หยุดพร้อมรหัส | [`aeterna_guard@0.2.1`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_guard%400.2.1) |
| [`nakara_tickets`](packages/tickets) + [server](tickets/deploy/README.md) | ระบบตั๋ว Discord ที่ host เอง: ตั๋วเป็น private thread · dashboard เว็บไทย/อังกฤษ · ทีมงานสั่งในเกมได้ (ดูข้อมูลผู้เล่น วาร์ป ชุบ ให้ไอเทม) ผ่าน bridge ที่ไม่เปิด port | [`nakara-tickets@0.1.2`](https://github.com/aeterna/nakara-oss/releases/tag/nakara-tickets%400.1.2) · image `ghcr.io/aeterna/nakara-tickets:0.1.2` |
| [`nakara_cargen_fix`](packages/cargen-fix) | กัน crash `CNetworkCarGenWorldStateData Pool Full` ฝั่ง client และอธิบายว่าทำไมวิธี `GAMECONFIG_FILE` ที่แชร์กันใช้ไม่ได้ ([สิ่งที่ตรวจแล้ว](packages/cargen-fix/README.md#what-we-have-verified)) | [`nakara_cargen_fix@1.0.0`](https://github.com/aeterna/nakara-oss/releases/tag/nakara_cargen_fix%401.0.0) |
| [`nakara_rongroi`](packages/rongroi) | ฝั่ง server ของ [aeterna-rongroi](https://github.com/aeterna/aeterna-rongroi) | [`nakara_rongroi@0.3.0`](https://github.com/aeterna/nakara-oss/releases/tag/nakara_rongroi%400.3.0) |

### AETERNA Starter Kit · ชุดพื้นฐาน 17 ตัว ([คู่มือ](https://aeterna.github.io/nakara-oss/starter-kit/) · [ลองธีม](https://aeterna.github.io/nakara-oss/starter-kit/theme/))

ตารางนี้แสดงรุ่น stable ล่าสุด · [Starter Kit 0.4](https://github.com/aeterna/nakara-oss/releases/tag/aeterna-starter-kit%400.4.0-pilot.2) ที่มีครบ 17 ตัวรวม `aeterna_guard`
ยังเป็น pilot (pre-release): [ทดสอบอะไรไปแล้วบ้าง](kits/starter/README.md#pilot)

| สคริปต์ | ทำอะไร | release ล่าสุด |
|---|---|---|
| [`aeterna_core`](packages/core) | ฐานร่วม: log · event bus ในเครื่อง · ตัวช่วยข้อความภาษาไทย · ค้นข้อความตามภาษา | [`0.2.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_core%400.2.0) |
| [`aeterna_uikit`](packages/uikit) | panel UI ที่ server คุม · prompt (`confirm` `input` `progress` `skillCheck`) · เมนูร่วม | [`0.2.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_uikit%400.2.0) |
| [`aeterna_notify`](packages/notify) | toast · banner ประกาศทั้งเซิร์ฟ · การ์ดข้อความประจำวัน | [`0.2.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_notify%400.2.0) |
| [`aeterna_invkit`](packages/invkit) | stash ส่วนตัว · การใช้ไอเทมที่ server ตรวจ บน `ox_inventory` | [`0.2.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_invkit%400.2.0) |
| [`aeterna_layout`](packages/layout) | ตัวจัดวาง HUD · เก็บ layout ไว้ที่เครื่องผู้เล่น | [`0.2.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_layout%400.2.0) |
| [`aeterna_phonekit`](packages/phonekit) | โทรศัพท์แบบประกอบแอปได้ มีแอปพื้นฐาน และ API สำหรับเขียนแอปเอง | [`0.2.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_phonekit%400.2.0) |
| [`aeterna_hudkit`](packages/hudkit) | HUD ผู้เล่น: แถบสถานะ · หน้าปัดรถ · ชื่อถนนและเข็มทิศ · minimap | [`0.2.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_hudkit%400.2.0) |
| [`aeterna_radial`](packages/radial) | เมนูวงกลมที่ resource อื่นเพิ่มช่องได้ · ตัวเลือกที่มีผลกับผู้เล่นอื่น server ตรวจซ้ำ | [`0.1.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_radial%400.1.0) |
| [`aeterna_loading`](packages/loading) | หน้าโหลดที่บอกขั้นตอนโหลดจริง · ชื่อเซิร์ฟ ภาพพื้นหลัง และเคล็ดลับ | [`0.1.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_loading%400.1.0) |
| [`aeterna_testkit`](packages/testkit) | ปุ่มเดียวรัน self-test ทุกตัวของชุดบนเซิร์ฟคุณ · ได้รายงานที่แนบ issue ได้ทันที | [`0.1.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_testkit%400.1.0) |
| [`aeterna_phonecall`](docs/specs/aeterna_phonecall.md) | เบอร์โทร ข้อความ และโทรด้วยเสียง เป็นสองแอปในโทรศัพท์ | [`0.1.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_phonecall%400.1.0) |
| [`aeterna_camera`](docs/specs/aeterna_camera.md) | แอปกล้องและแกลเลอรีในโทรศัพท์ · รูปเก็บบนเซิร์ฟของคุณเอง | [`0.1.0`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_camera%400.1.0) |
| [`aeterna_firsthour`](packages/firsthour) | เส้นทางชั่วโมงแรกของผู้เล่นใหม่: ขั้นตอน คำใบ้ และรางวัลเล็กๆ | [`0.2.0-pilot.1`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_firsthour%400.2.0-pilot.1) pilot |
| [`aeterna_thai`](packages/thai) | ฟอนต์ไทยสำหรับหน้า NUI และตัวตัดคำไทย | [`0.1.0-pilot.2`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_thai%400.1.0-pilot.2) pilot |
| [`aeterna_gate`](packages/gate) | ไวต์ลิสต์ด้วยใบสมัครใน Discord (ต้องมี `nakara_tickets`) | [`0.1.0-pilot.2`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_gate%400.1.0-pilot.2) pilot |
| [`aeterna_pulse`](packages/pulse) | สถิติการกลับมาเล่น ส่งเข้า Tickets (ต้องมี `nakara_tickets`) | [`0.1.0-pilot.2`](https://github.com/aeterna/nakara-oss/releases/tag/aeterna_pulse%400.1.0-pilot.2) pilot |

### เครื่องมือ

| เครื่องมือ | ทำอะไร | release ล่าสุด |
|---|---|---|
| [`fivem-devkit`](packages/devkit) · npm `@aeterna_game/fivem-devkit` | หาโค้ดอันตรายและ bug ที่ runtime ไม่เตือน ใน Lua/JS ของ FiveM ของใครก็ได้ พร้อม busted test harness · [`guard-migrate`](packages/devkit/docs/guard-migrate.md) พิมพ์ diff ช่วยย้าย event เดิมมาใช้ Guard | [npm](https://www.npmjs.com/package/@aeterna_game/fivem-devkit) · `npx @aeterna_game/fivem-devkit check` |
| [AETERNA Game Launcher](docs/adr/0002-aeterna-game-launcher.md) | launcher ของ server คุณเอง เขียนด้วย Rust · [ติดตั้ง](launcher/docs/install.md) · [สำหรับเจ้าของ server](launcher/docs/server-owners.md) | [`launcher-v0.2.0`](https://github.com/aeterna/nakara-oss/releases/tag/launcher-v0.2.0) |
| [txAdmin recipes](recipes) | ลง Qbox (FXServer b180) หรือ ESX (FiveM Legacy) พร้อมชุด kit จาก txAdmin | อยู่ใน repo นี้ ใช้ 0.4 pilot |
| [Rongroi envelope SDK](sdk/rongroi-envelope) | สำหรับเซิร์ฟที่เขียนโค้ดรับผลจาก aeterna-rongroi เอง | อยู่ใน repo นี้ |

โหลด **ไฟล์ release** ไม่ใช่ ZIP ของทั้ง repo เพราะใน repo มีเทสต์และเครื่องมือที่ server ไม่ต้องใช้ ·
release ทั้งหมด: [Releases](https://github.com/aeterna/nakara-oss/releases)

## ตรวจสคริปต์ก่อนลง

```bash
npx @aeterna_game/fivem-devkit scan ./some_script
```

ใช้ Node.js 22 ขึ้นไป ไม่ต้องสร้างไฟล์ config และสคริปต์ไม่ต้องมี `oss.json`

ผลจริงบน resource ทดสอบ:

```text
✗ [dynamic-load] some_script/server/main.lua:2
    load() of text fetched at runtime (HTTP response) — remote code was never reviewed
✗ [host-exec] some_script/server/main.lua:3
    os.execute() runs a command on the machine hosting the server

scan: 2 error(s), 0 warning(s), 0 files not scanned
```

scan ไม่รับรองว่าโฟลเดอร์ไหนปลอดภัย ไฟล์ที่เข้ารหัสไว้ (escrow) ไฟล์ binary และ bytecode จะขึ้นว่ายังไม่ได้สแกน
([ตรวจหาอะไรบ้าง](packages/devkit/docs/scan.md)) ส่วน `safety` ใช้กฎมากกว่า เช่น การอ่าน convar ลับ และเทียบโค้ดกับ
`oss.json` ([ตัวเลือก](packages/devkit/docs/safety.md))

## สิ่งที่ scanner จับไม่ได้

scanner บอกได้ว่าโค้ดใช้แค่สิ่งที่ประกาศไว้ แต่ตัดสินไม่ได้ว่าใช้อย่างสุจริตหรือเปล่า:

- logic bomb ที่ซ่อนใน API ที่ resource ได้รับอนุญาต
- การเรียก export ของ resource อื่น
- server event ที่เชื่อข้อมูลจาก client
- ค่าที่ประกอบขึ้นตอน runtime รายงานได้ แต่ไม่ได้ตามต่อ

ยังต้องมีคนอ่านโค้ด รายละเอียด: [safety.md](packages/devkit/docs/safety.md#what-it-can-not-catch--human-review-stays-required)

## 🏗️ Trust Architecture

<img alt="Trust Architecture: source และ oss.json ผ่าน PR gate (devkit safety ทำให้ PR ล้มถ้าโค้ดใช้เกินที่ oss.json ประกาศ · oss.json ที่เปลี่ยนต้องผ่าน CODEOWNERS) แล้ว release ใน CI พร้อม provenance attestation และ SHA256SUMS แล้วคุณตรวจซ้ำด้วยเครื่องมือตัวเดียวกันก่อน ensure · scanner จับไม่ได้: logic bomb ใน API ที่ประกาศไว้ · export ของ resource อื่น · server ที่เชื่อ client" src="docs/assets/trust-architecture-th.svg" width="960">

ตรวจ release ก่อนลง:

```bash
gh attestation verify nakara_cargen_fix-1.0.0.zip --repo aeterna/nakara-oss --signer-workflow aeterna/nakara-oss/.github/workflows/release.yml
# ↑ พิสูจน์ว่า zip นี้ build โดย release workflow ของเรา ไม่ใช่มีคนอัปโหลดเอง
sha256sum -c SHA256SUMS                                        # ไฟล์ไม่ถูกแก้
npx @aeterna_game/fivem-devkit safety ./nakara_cargen_fix      # สแกนเอง
```

แล้วอ่านตาราง **Capabilities** ของ package นั้น (มาจาก `oss.json`): บอกทุก HTTP host, command,
convar, net event, ตาราง database และไฟล์ที่ resource แตะได้ ถ้าโค้ดใช้อะไรที่ไม่อยู่ในตาราง
`fivem-devkit safety` ใน CI ของเราจะล้ม และการสแกนของคุณเองก็จะล้มเหมือนกัน

## ไปต่อ

- **ติดตาม release:** กด Watch → Custom → Releases บน GitHub แล้วรู้เมื่อมีเวอร์ชันใหม่
- **ถามคำถาม:** [Discussions](https://github.com/aeterna/nakara-oss/discussions) ภาษาไทยหรืออังกฤษก็ได้
- **ขอความช่วยเหลือ:** [Free ยังฟรีเสมอ · ขอบเขต support](https://aeterna.github.io/nakara-oss/free/#support)
- **ทีมนี้คือใคร:** ทีม dev ของ [Nakara City](https://nakara-city.com/) ใช้ของชุดนี้ในเมืองของตัวเอง
- **ใช้ในเซิร์ฟของคุณอยู่?** [ลงชื่อใน Built with AETERNA](https://aeterna.github.io/nakara-oss/showcase/)
- **ต้องเช็คโปรผู้เล่น?** [aeterna-rongroi](https://aeterna.github.io/aeterna-rongroi/) คือโปรแกรมเช็คเครื่อง FiveM ฟรีที่ทำงาน offline และ `nakara_rongroi` ต่อมันเข้ากับเซิร์ฟของคุณ
- **อยากได้ระบบเฉพาะของเซิร์ฟ?** ทีมเดียวกันรับงานที่ [AETERNA Works](https://aeterna.github.io/works/)

## ร่วมพัฒนา

ส่ง PR ได้เลย อ่าน [CONTRIBUTING.md](CONTRIBUTING.md) ก่อน (DCO sign-off และวิธี review)
ช่องโหว่ความปลอดภัย: [SECURITY.md](SECURITY.md) ห้ามเปิด issue สาธารณะ

## สัญญาอนุญาต

[MIT](LICENSE)
