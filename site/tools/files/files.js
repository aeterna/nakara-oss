// SPDX-License-Identifier: MIT
// Copy buttons for site/tools/files/ (Thai and English).
const MSG = {
  th: { copied: 'คัดลอกแล้ว', fail: 'เบราว์เซอร์ไม่อนุญาตให้คัดลอก เลือกข้อความแล้วกด Ctrl+C แทน' },
  en: { copied: 'Copied.', fail: 'The browser blocked copying. Select the text and press Ctrl+C instead.' },
};

function init() {
  const lang = document.documentElement.lang === 'en' ? 'en' : 'th';
  const msg = MSG[lang];
  for (const btn of document.querySelectorAll('[data-copy]')) {
    btn.addEventListener('click', async () => {
      const block = btn.closest('.file-code');
      const pre = block?.querySelector('pre');
      const status = block?.querySelector('.tool-copy-status');
      if (!pre) return;
      try {
        if (!navigator.clipboard?.writeText) throw new Error('blocked');
        await navigator.clipboard.writeText(pre.textContent ?? '');
        if (status) status.textContent = msg.copied;
      } catch {
        if (status) status.textContent = msg.fail;
      }
    });
  }
}

if (typeof document !== 'undefined') init();
