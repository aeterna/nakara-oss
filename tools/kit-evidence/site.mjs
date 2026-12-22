/** Short HTML support table for the Starter Kit site pages, one language per page. */
import { CELL_META, CELLS, pickCell } from './rules.mjs';

const TEXT = {
  th: { pkg: 'แพ็กเกจ', player: 'ทดสอบกับผู้เล่นจริง', console: 'ทดสอบจากคอนโซล', partial: 'บางส่วนยังไม่ทดสอบ', failed: 'ทดสอบแล้วล้มเหลว', none: 'ยังไม่ทดสอบ', waits: 'รออัปสตรีม', tested: 'ทดสอบบน', skipped: 'บางข้อไม่ได้รัน ดูจำนวนใน README ของชุด' },
  en: { pkg: 'Package', player: 'Tested with a real player', console: 'Tested from the console', partial: 'partly untested', failed: 'Test failed', none: 'Not tested', waits: 'Waits for upstream', tested: 'Tested on', skipped: 'Some checks were not run; the kit README has the counts' },
};
// "{" is escaped too: the pages build fails on a double brace.
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '{': '&#123;' };
const esc = (s) => String(s ?? '').replace(/[&<>"'{]/g, (c) => ENTITIES[c]);
const badge = (cls, text) => `<span class="st ${cls}">${esc(text)}</span>`;

function formatCell(picked, t) {
  if (picked.failed) return badge('st-warn', t.failed);
  if (picked.level === 'none') return esc(picked.waits ? t.waits : t.none);
  if (!picked.requiredNotPassed.length) return badge('st-ok', t[picked.level]);
  return `${badge('st-warn', t[picked.level])}<br><span class="part">${esc(t.partial)}</span>`;
}

/** Build the table and the line of tested versions, indented to sit between the page markers. */
export function buildSiteTable({ lang, packages, versions, targets, evidenceByCell }) {
  const t = TEXT[lang];
  const tested = new Map(CELLS.map((cell) => [cell, new Set()]));
  let skipped = false;
  const rows = packages.map((pkg) => {
    const cells = CELLS.map((cell) => {
      const picked = pickCell({ cell, package: pkg, versions, targets, evidence: evidenceByCell[cell] ?? [] });
      if (picked.date) {
        const fw = [picked.framework?.name, picked.framework?.version].filter(Boolean).join(' ');
        tested.get(cell).add([fw, picked.fxserver && `b${picked.fxserver}`, picked.date].filter(Boolean).join(', '));
      }
      if (picked.notRun.length) skipped = true;
      return `<td>${formatCell(picked, t)}</td>`;
    });
    return `  <tr><td><code>${esc(pkg)}</code> ${esc(versions[pkg] ?? '?')}</td>${cells.join('')}</tr>`;
  });
  const builds = CELLS.filter((cell) => tested.get(cell).size)
    .map((cell) => `${CELL_META[cell].label}: ${[...tested.get(cell)].sort().join(' / ')}`);
  const note = [builds.length && `${t.tested} ${builds.join('; ')}`, skipped && t.skipped].filter(Boolean).join(' · ');
  const head = [t.pkg, ...CELLS.map((cell) => CELL_META[cell].label)].map((h) => `<th>${esc(h)}</th>`).join('');
  const lines = ['<div class="table-scroll"><table class="kit-support">', `  <tr>${head}</tr>`, ...rows, '</table></div>'];
  if (note) lines.push(`<p><small>${esc(note)}</small></p>`);
  return lines.map((line) => `      ${line}`).join('\n');
}
