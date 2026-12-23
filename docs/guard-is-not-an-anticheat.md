# Guard is not an anticheat

> **สรุปภาษาไทย:** `aeterna_guard` ตรวจเฉพาะสิ่งที่มาถึงเซิร์ฟเวอร์ (net event · ระเบิด · การสร้าง entity · เงินที่ผ่าน
> kit · คำสั่ง) ไม่ได้จับโปรแกรมโกงฝั่ง client (ช่วยเล็ง · มองทะลุ · วิ่งเร็ว · เมนู) ใช้คู่กับระบบกันโกงแบบ runtime
> ที่ทำงานฝั่ง client ได้ · Guard ฟรีและเปิดโค้ด ไม่ต้องใช้ cloud หรือ license key ไม่แก้ resource อื่นเอง
> และทุกการตรวจเริ่มที่โหมดบันทึกอย่างเดียว (`observe`)

`aeterna_guard` is a set of standard server-side protection patterns ([README](../packages/guard/README.md) ·
[spec](specs/aeterna_guard.md)). This page says what it covers, what it does not, and what to run beside it.

## What Guard checks

Guard looks only at what reaches the server:

| Area | What Guard does |
| --- | --- |
| Net events | Events registered through `AeternaGuard.event` get a source check, a schema, an optional ACE, a rate limit, and optional distance and routing bucket checks |
| Explosions | A per-player count in a time window, and a list of explosion types the server refuses |
| Entity creation | A per-player count of networked entities, and an optional per-model list |
| Money | Caps per call and per window for money moved through `AeternaCore.fw.money`, with a ledger |
| Commands | Tiers by ACE and a rate limit for commands registered through `AeternaGuard.command` |
| Resources | A watchdog that records when a listed resource stops or its file list changes |

Every check starts in `observe`: it records and changes nothing for players until the owner turns `enforce` on for that
check. Every record has a code that staff can explain with `aeterna_guard_why <code>`.

## What Guard does not do

- **It does not detect client-side cheats.** Aim assistance, wall views, speed changes, injected menus and similar
  tools run on the player's PC. Guard never sees the PC; it sees only the events and entities that arrive.
- **It does not judge players.** There is no score, no heuristic, no tuned threshold and no automatic ban. The limits
  in `config.lua` are neutral defaults that the owner sets.
- **It does not check accounts or identities.** No hardware ids, no ban list, no shared list between servers.
- **It does not protect what bypasses it.** Events registered with `RegisterNetEvent` directly, and money moved by
  calling the framework directly, are outside Guard. `fivem-devkit safety` lists the events
  that have no rate limit (rule `net-event-rate-limit`).

## What to run beside it

| Need | Use |
| --- | --- |
| Catch cheats that run on the player's PC | A runtime anticheat that runs on the client. Many are paid services; pick one that fits your server and its rules |
| Find events that are not guarded | `fivem-devkit safety` (rule `net-event-rate-limit`: events with no rate limit; a resource without `oss.json` also gets capability errors) and `fivem-devkit guard-migrate`, which prints a diff you review |
| Decide what to do about a player | Your staff and your server's own tools. Guard gives them a record code and its explanation, not a verdict |
| Watch counts and get alerts | Nakara Tickets: the Guard page counts records per check, and a Discord digest can post them |

Guard and a client-side anticheat do not overlap: one checks what the server receives, the other checks what runs on
the PC. Running both is the expected setup.

## Why Guard is free and open

- **No cloud and no licence key.** Everything runs on your server. Nothing calls home.
- **No automatic changes to other resources.** Guard protects what you register through it. `guard-migrate` only
  prints a diff for you to read and apply.
- **Observe before enforce.** You see what a check would do on your own traffic before it blocks anyone.
- **Open code under MIT.** You can read every check, and every release is built in CI with a provenance attestation.
