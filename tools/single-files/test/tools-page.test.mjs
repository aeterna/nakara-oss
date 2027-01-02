// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const EXPECTED_CSP = "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
const PAGES = [['th', path.join(ROOT, 'site/tools/index.html')], ['en', path.join(ROOT, 'site/en/tools/index.html')]];
const ANSWERS = JSON.parse(readFileSync(path.join(ROOT, 'docs/specs/single-pieces-answers.json'), 'utf8'));
const TOOLS_JS_PATH = path.join(ROOT, 'site/tools/tools.js');
const TOOLS_JS = readFileSync(TOOLS_JS_PATH, 'utf8');
const TOOLS_CSS = readFileSync(path.join(ROOT, 'site/tools/tools.css'), 'utf8');
const SITEMAP = readFileSync(path.join(ROOT, 'site/sitemap.xml'), 'utf8');

const fillEllipsis = (s) => s.replace(/\{[1-3]\}/g, '…');
const decodeHtml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

test('both pages have the exact CSP first after charset, no inline script, and no style attribute', () => {
  for (const [lang, filePath] of PAGES) {
    const html = readFileSync(filePath, 'utf8');
    const csp = html.match(/<meta\s+charset="UTF-8">\s*<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)">/);
    assert.ok(csp, `${lang}: CSP meta tag must appear immediately after charset`);
    assert.equal(csp[1], EXPECTED_CSP, `${lang}: CSP content mismatch`);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length >= 1, `${lang}: expected external script tags`);
    for (const [, attrs, body] of scripts) {
      assert.match(attrs, /\bsrc\s*=\s*"[^"]+"/, `${lang}: inline script without src is forbidden`);
      assert.equal(body.trim(), '', `${lang}: script element must have an empty body`);
    }
    assert.doesNotMatch(html, /\sstyle\s*=/i, `${lang}: inline style attribute is forbidden`);
    assert.doesNotMatch(html, /<style\b/i, `${lang}: inline <style> element is forbidden`);
    assert.match(html, /aria-live="polite"/, `${lang}: result area must set aria-live="polite"`);
  }
});

test('both pages include all twelve answers as <details id="..."> matching the JSON', () => {
  assert.equal(ANSWERS.length, 12);
  for (const [lang, filePath] of PAGES) {
    const html = readFileSync(filePath, 'utf8');
    const details = [...html.matchAll(/<details\s+id="([^"]+)">([\s\S]*?)<\/details>/g)];
    assert.deepEqual(details.map((m) => m[1]), ANSWERS.map((a) => a.id), `${lang}: details ids must match JSON`);
    details.forEach(([, id, body], i) => {
      const entry = ANSWERS[i];
      const expected = entry[lang];
      assert.equal(decodeHtml(body.match(/<summary>([\s\S]*?)<\/summary>/)?.[1] ?? ''), fillEllipsis(expected.title), `${lang}/${id}: title`);
      assert.equal(decodeHtml(body.match(/<p\s+class="ans-cause">([\s\S]*?)<\/p>/)?.[1] ?? ''), fillEllipsis(expected.cause), `${lang}/${id}: cause`);
      const ol = body.match(/<ol>([\s\S]*?)<\/ol>/)?.[1] ?? '';
      assert.deepEqual([...ol.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => decodeHtml(m[1])), expected.steps.map(fillEllipsis), `${lang}/${id}: steps`);
      const src = body.match(/<p\s+class="ans-src">([\s\S]*?)<\/p>/)?.[1] ?? '';
      assert.deepEqual([...src.matchAll(/<a\s+href="([^"]+)">/g)].map((m) => m[1]), entry.source, `${lang}/${id}: sources`);
    });
  }
});

test('tools.js forbids unsafe DOM/network/storage APIs and keeps the issue link free of body', async () => {
  for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'fetch', 'XMLHttpRequest', 'localStorage']) {
    assert.doesNotMatch(TOOLS_JS, new RegExp(`\\b${banned}\\b`), `tools.js must not reference ${banned}`);
  }
  const { ISSUE_URL } = await import(pathToFileURL(TOOLS_JS_PATH).href);
  const url = new URL(ISSUE_URL);
  assert.equal(`${url.origin}${url.pathname}`, 'https://github.com/aeterna/nakara-oss/issues/new');
  assert.equal(url.searchParams.get('title'), 'Console line without an answer');
  assert.equal(url.searchParams.has('body'), false);
  assert.equal(url.search, '?title=Console%20line%20without%20an%20answer');
  assert.doesNotMatch(TOOLS_JS, /ISSUE_URL\s*\+|\$\{ISSUE_URL\}/, 'ISSUE_URL must not be concatenated with user input');
});

test('tools.css uses only design tokens and sitemap.xml lists both tool URLs', () => {
  assert.doesNotMatch(TOOLS_CSS, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, 'tools.css must not introduce new colour literals');
  assert.match(SITEMAP, /<loc>https:\/\/aeterna\.github\.io\/nakara-oss\/tools\/<\/loc>/);
  assert.match(SITEMAP, /<loc>https:\/\/aeterna\.github\.io\/nakara-oss\/en\/tools\/<\/loc>/);
});

test('tools.js includes line-specific Thai and English guidance for onesync and ScriptHook', () => {
  assert.ok(TOOLS_JS.includes('onesync ยังไม่ใช่ on แก้บรรทัดนี้เป็น onesync on'), 'tools.js missing Thai line-specific onesync-off text');
  assert.ok(TOOLS_JS.includes('แก้บรรทัดนี้เป็น sv_scriptHookAllowed 0 เพื่อไม่รับ client ที่ใช้ ScriptHookV'), 'tools.js missing Thai line-specific scripthook-allowed text');
  assert.ok(TOOLS_JS.includes('เพิ่ม sv_scriptHookAllowed 0 เพื่อไม่รับ client ที่ใช้ ScriptHookV'), 'tools.js missing Thai missing-line scripthook-allowed text');
  assert.ok(TOOLS_JS.includes('onesync is not on. Change this line to onesync on.'), 'tools.js missing English line-specific onesync-off text');
  assert.ok(TOOLS_JS.includes('Change this line to sv_scriptHookAllowed 0 to refuse clients with ScriptHookV.'), 'tools.js missing English line-specific scripthook-allowed text');
  assert.ok(TOOLS_JS.includes('Add sv_scriptHookAllowed 0 to refuse clients with ScriptHookV.'), 'tools.js missing English missing-line scripthook-allowed text');
});

test('tools.js includes updated cfgNone and partial cfg copy, and llms.txt reflects paste privacy', () => {
  assert.ok(TOOLS_JS.includes('ค่าลับ 3 ชื่อที่เขียนไว้ตรงๆ (sv_licenseKey, mysql_connection_string, rcon_password)'), 'tools.js missing updated Thai cfgNone text');
  assert.ok(TOOLS_JS.includes('3 secret settings in plain text (sv_licenseKey, mysql_connection_string, rcon_password)'), 'tools.js missing updated English cfgNone text');
  assert.ok(TOOLS_JS.includes('ที่วางมาเป็นแค่บางส่วนของ server.cfg วางทั้งไฟล์เพื่อเช็ค OneSync กับ ScriptHook ด้วย'), 'tools.js missing Thai partial cfg text');
  assert.ok(TOOLS_JS.includes('This is only part of a server.cfg. Paste the whole file to check OneSync and ScriptHook too.'), 'tools.js missing English partial cfg text');
  assert.match(TOOLS_JS, /\bres\.partial\b/, 'tools.js must branch on res.partial');
  const llms = readFileSync(path.join(ROOT, 'site/llms.txt'), 'utf8');
  assert.ok(llms.includes('runs in the browser and does not send what you paste'), 'site/llms.txt missing updated helper description');
  assert.equal(llms.includes('runs in the browser with no network requests'), false, 'site/llms.txt still has old helper description');
});
