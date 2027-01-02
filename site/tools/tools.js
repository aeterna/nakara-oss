// SPDX-License-Identifier: MIT
// Client-side console line and server.cfg helper. Reads input locally; sends no network request.
import { ANSWERS } from './answers.js';
import { answer, fill } from './match.js';

export const ISSUE_URL = 'https://github.com/aeterna/nakara-oss/issues/new?title=Console%20line%20without%20an%20answer';
const DOCTOR_CMD = 'npx @aeterna_game/fivem-devkit doctor';
const BY_ID = new Map(ANSWERS.map((entry) => [entry.id, entry]));
const SAMPLES = {
  fs: "Filesystem write permission check from 'my_builder' for permission FileSystemWrite on resource '@other/data.json' - write not allowed",
  cfg: 'endpoint_add_udp "0.0.0.0:30120"\nsv_scriptHookAllowed 1\nensure qbx_core\nensure es_extended\nsv_licenseKey "REPLACE_ME"',
};

const TEXT = {
  th: {
    empty: 'วางข้อความก่อน',
    none: 'ยังไม่มีคำตอบสำหรับข้อความนี้ และเราจะไม่เดาให้',
    askLink: 'ขอให้เพิ่มคำตอบ',
    askNote: 'คัดลอกบรรทัดนั้นไปวางใน issue เอง และลบข้อมูลส่วนตัวออกก่อน',
    copy: 'คัดลอกคำตอบ', copied: 'คัดลอกแล้ว',
    copyFail: 'เบราว์เซอร์ไม่อนุญาตให้คัดลอกอัตโนมัติ เลือกข้อความแล้วกด Ctrl+C แทน',
    sources: 'ที่มา:', folder: 'ตรวจทั้งโฟลเดอร์เซิร์ฟทีเดียว:',
    cfgCount: (n) => `เจอ ${n} จุดที่ควรดู`,
    cfgNone: 'ไม่เจอปัญหาใน 4 เรื่องที่ตรวจ: OneSync, ScriptHook, framework ชนกัน และค่าลับ 3 ชื่อที่เขียนไว้ตรงๆ (sv_licenseKey, mysql_connection_string, rcon_password) เรื่องอื่นยังอาจมีปัญหาได้',
    cfgPartial: 'ที่วางมาเป็นแค่บางส่วนของ server.cfg วางทั้งไฟล์เพื่อเช็ค OneSync กับ ScriptHook ด้วย',
    line: (n) => `บรรทัด ${n}`,
    cfg: {
      'onesync-off': 'ไม่เจอ onesync on ให้เพิ่มบรรทัดนี้',
      'scripthook-allowed': 'เพิ่ม sv_scriptHookAllowed 0 เพื่อไม่รับ client ที่ใช้ ScriptHookV',
      'conflicting-frameworks': 'เปิดทั้ง qbx_core และ es_extended ให้เลือกตัวเดียว',
      'rcon-password': 'เขียน rcon_password ไว้ในไฟล์นี้ ควรย้ายไปไฟล์แยกที่เรียกด้วย exec',
      'plaintext-secret': 'เขียน key หรือรหัสไว้ตรงๆ ควรย้ายไปไฟล์แยกที่เรียกด้วย exec และอย่าส่งไฟล์นี้ให้ใคร',
    },
    cfgLine: {
      'onesync-off': 'onesync ยังไม่ใช่ on แก้บรรทัดนี้เป็น onesync on',
      'scripthook-allowed': 'แก้บรรทัดนี้เป็น sv_scriptHookAllowed 0 เพื่อไม่รับ client ที่ใช้ ScriptHookV',
    },
  },
  en: {
    empty: 'Paste something first.',
    none: 'No answer for this line yet, and we will not guess.',
    askLink: 'Ask for this answer',
    askNote: 'Paste the line into the issue yourself, and remove anything private first.',
    copy: 'Copy the answer', copied: 'Copied.',
    copyFail: 'The browser blocked copying. Select the text and press Ctrl+C instead.',
    sources: 'Sources:', folder: 'Check the whole server folder at once:',
    cfgCount: (n) => (n === 1 ? '1 thing to look at' : `${n} things to look at`),
    cfgNone: 'No problem in the 4 things checked: OneSync, ScriptHook, two frameworks at once, and 3 secret settings in plain text (sv_licenseKey, mysql_connection_string, rcon_password). Other problems can remain.',
    cfgPartial: 'This is only part of a server.cfg. Paste the whole file to check OneSync and ScriptHook too.',
    line: (n) => `Line ${n}`,
    cfg: {
      'onesync-off': 'onesync on is missing. Add it.',
      'scripthook-allowed': 'Add sv_scriptHookAllowed 0 to refuse clients with ScriptHookV.',
      'conflicting-frameworks': 'qbx_core and es_extended are both started. Keep one.',
      'rcon-password': 'rcon_password is in this file. Move it to a separate file loaded with exec.',
      'plaintext-secret': 'A key or password is in plain text. Move it to a separate file loaded with exec, and do not share this file.',
    },
    cfgLine: {
      'onesync-off': 'onesync is not on. Change this line to onesync on.',
      'scripthook-allowed': 'Change this line to sv_scriptHookAllowed 0 to refuse clients with ScriptHookV.',
    },
  },
};

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function sourceLabel(url) {
  const gh = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/[^/]+\/(?:.*\/)?([^/#]+)(#.*)?$/.exec(url);
  if (gh) return `${gh[1]}: ${gh[2]}${gh[3] ?? ''}`;
  const disc = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/discussions\/(\d+)$/.exec(url);
  return disc ? `${disc[1]}#${disc[2]}` : url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function renderLine(card, res, lang, t) {
  const entry = BY_ID.get(res.id);
  if (!entry) return;
  const copy = entry[lang] ?? entry.en;
  const title = fill(copy.title, res.groups);
  const steps = copy.steps.map((step) => fill(step, res.groups));
  const ol = el('ol');
  for (const step of steps) ol.append(el('li', '', step));
  const src = el('div', 'tool-sources');
  src.append(el('span', '', t.sources));
  for (const url of entry.source) {
    const a = el('a', '', sourceLabel(url));
    a.href = url;
    src.append(a);
  }
  const btn = el('button', 'btn btn-s', t.copy);
  btn.type = 'button';
  const status = el('span', 'tool-copy-status');
  status.setAttribute('role', 'status');
  btn.addEventListener('click', async () => {
    const plain = [title, ...steps.map((s, i) => `${i + 1}. ${s}`), new URL(`#${entry.id}`, location.href).href].join('\n');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('blocked');
      await navigator.clipboard.writeText(plain);
      status.textContent = t.copied;
    } catch { status.textContent = t.copyFail; }
  });
  const row = el('div', 'tool-copy-row');
  row.append(btn, status);
  card.append(el('h2', '', title), el('p', '', fill(copy.cause, res.groups)), ol, src, row);
  if (entry.folder) {
    const line = el('p', 'tool-folder');
    line.append(el('span', '', t.folder), el('code', '', DOCTOR_CMD));
    card.append(line);
  }
}

function renderCfg(card, res, t) {
  if (!res.findings.length) {
    card.append(el('p', res.partial ? 'tool-note' : 'cfg-ok', res.partial ? t.cfgPartial : t.cfgNone));
    return;
  }
  const ul = el('ul', 'cfg-list');
  for (const f of res.findings) {
    const key = String(f.id ?? '').replace(/^doctor\//, '');
    const li = el('li', f.severity === 'error' ? 'cfg-item cfg-err' : 'cfg-item');
    const secretName = key === 'plaintext-secret' ? /^([A-Za-z_]\w*)\s+is set in plain text/.exec(f.message ?? '')?.[1] : null;
    if (f.line || secretName) {
      const meta = el('div', 'cfg-meta');
      if (f.line) meta.append(el('span', '', t.line(f.line)));
      if (secretName) meta.append(el('code', '', secretName));
      li.append(meta);
    }
    li.append(el('p', '', (f.line ? t.cfgLine[key] : undefined) ?? t.cfg[key] ?? f.message));
    ul.append(li);
  }
  card.append(el('h2', '', t.cfgCount(res.findings.length)), ul);
  if (res.partial) card.append(el('p', 'tool-note', t.cfgPartial));
}

function renderNone(card, t) {
  const a = el('a', 'btn btn-s', t.askLink);
  a.href = ISSUE_URL;
  const row = el('div', 'tool-copy-row');
  row.append(a);
  card.append(el('p', '', t.none), row, el('p', 'tool-note', t.askNote));
}

function openFromHash() {
  try {
    const id = decodeURIComponent(location.hash.slice(1));
    const target = id ? document.getElementById(id) : null;
    if (target?.tagName === 'DETAILS') target.open = true;
  } catch { /* ignore malformed hash */ }
}

function init() {
  const lang = document.documentElement.lang === 'en' ? 'en' : 'th';
  const t = TEXT[lang];
  const input = document.getElementById('tool-input');
  const runBtn = document.getElementById('tool-run');
  const out = document.getElementById('tool-result');
  if (!input || !runBtn || !out) return;
  const run = () => {
    const res = answer(input.value);
    const card = el('div', 'tool-card');
    if (res.kind === 'empty') card.append(el('p', '', t.empty));
    else if (res.kind === 'line') renderLine(card, res, lang, t);
    else if (res.kind === 'cfg') renderCfg(card, res, t);
    else renderNone(card, t);
    out.replaceChildren(card);
  };
  runBtn.addEventListener('click', run);
  input.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
  });
  for (const btn of document.querySelectorAll('[data-sample]')) {
    btn.addEventListener('click', () => {
      const sample = SAMPLES[btn.getAttribute('data-sample')];
      if (sample) { input.value = sample; run(); }
    });
  }
  openFromHash();
  window.addEventListener('hashchange', openFromHash);
}

if (typeof document !== 'undefined') init();
