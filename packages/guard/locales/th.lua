Locales = Locales or {}
Locales.th = Locales.th or {}

Locales.th['guard.drop.prefix'] = 'Guard: '
Locales.th['guard.command.denied'] = 'คุณไม่มีสิทธิ์ใช้คำสั่งนี้'
Locales.th['guard.command.slow'] = 'ใช้คำสั่งนี้บ่อยเกินไป กรุณารอสักครู่แล้วลองอีกครั้ง'
Locales.th['guard.status.line'] = '{check}: {mode} มี {records} รายการในชั่วโมงที่ผ่านมา ล่าสุด {last}'
Locales.th['guard.audit.line'] = '{id} {at} {check} {action} {src} {subject} {detail}'
Locales.th['guard.audit.empty'] = 'ไม่มีบันทึกการตรวจสอบ'
Locales.th['guard.reload.done'] = 'โหลด Guard ใหม่แล้ว'
Locales.th['guard.cfg.matches'] = 'server.cfg ตรงกับบล็อก Guard ที่แนะนำ'
Locales.th['guard.cfg.differs'] = 'server.cfg ต่างจากบล็อก Guard ที่แนะนำ: {convars}'
Locales.th['guard.exempt.usage'] = 'วิธีใช้: aeterna_guard_exempt <id> [<check> <minutes> <reason> | <check> off]'
Locales.th['guard.exempt.granted'] = 'ยกเว้น {src} จาก {check} เป็นเวลา {seconds} วินาทีแล้ว'
Locales.th['guard.exempt.removed'] = 'ลบการยกเว้น {check} ของ {src} แล้ว'
Locales.th['guard.exempt.none'] = 'ไม่มีการยกเว้น {check} ที่ใช้งานอยู่สำหรับ {src}'
Locales.th['guard.exempt.empty'] = 'ไม่มีการยกเว้นที่ใช้งานอยู่สำหรับ {src}'
Locales.th['guard.exempt.line'] = '{check}: เหลือ {seconds} วินาที โดย {by} ({reason})'
Locales.th['guard.exempt.invalid'] = 'การยกเว้นล้มเหลว: {err}'

return Locales.th
