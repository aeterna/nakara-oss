// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SITE = path.join(ROOT, 'site');
const PAGES = [
  { lang: 'th', file: path.join(SITE, 'tools/files/index.html') },
  { lang: 'en', file: path.join(SITE, 'en/tools/files/index.html') },
];
const EXPECTED_FILES = ['guard-single.lua', 'rate-limit.lua', 'thai-text.lua', 'validate.lua'];

function resolveSiteTarget(fromFile, ref) {
  const rawPath = ref.split('#')[0];
  const resolved = path.resolve(path.dirname(fromFile), rawPath);
  assert.ok(resolved === SITE || resolved.startsWith(SITE + path.sep), `${ref} resolves outside site/`);
  return rawPath.endsWith('/') || (existsSync(resolved) && statSync(resolved).isDirectory())
    ? path.join(resolved, 'index.html')
    : resolved;
}

function cspOf(html) {
  const match = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(html);
  assert.ok(match, 'missing Content-Security-Policy meta tag');
  return match[1];
}

test('every download link on both files pages points to an existing file in site/tools/files/', () => {
  for (const { lang, file } of PAGES) {
    const html = readFileSync(file, 'utf8');
    const downloads = [...html.matchAll(/<a\b([^>]*\bdownload\b[^>]*)>/gi)];
    assert.equal(downloads.length, EXPECTED_FILES.length, `${lang}: expected 4 download links`);
    const names = [];
    for (const m of downloads) {
      const href = /\bhref="([^"]+)"/.exec(m[1])?.[1];
      assert.ok(href, `${lang}: download link missing href`);
      const target = resolveSiteTarget(file, href);
      assert.ok(existsSync(target) && statSync(target).isFile(), `${lang}: missing target ${href}`);
      names.push(path.basename(target));
    }
    assert.deepEqual(names.sort(), EXPECTED_FILES, `${lang}: download links must cover all 4 Lua files`);

    for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      const value = match[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//') || value.startsWith('#')) continue;
      const target = resolveSiteTarget(file, value);
      assert.ok(existsSync(target) && statSync(target).isFile(), `${lang}: broken link ${value}`);
    }
  }
});

test('both files pages state the anticheat notice, no-attestation notice, Guard version and source link', () => {
  const guardVer = /^version\s+['"]([^'"]+)['"]/m.exec(
    readFileSync(path.join(ROOT, 'packages/guard/fxmanifest.lua'), 'utf8'),
  )?.[1];
  assert.ok(guardVer, 'missing packages/guard version');

  const th = readFileSync(PAGES[0].file, 'utf8');
  assert.ok(th.includes('ไม่ใช่ anticheat'), 'th: missing anticheat notice');
  assert.ok(th.includes('ไม่มี provenance attestation'), 'th: missing no-attestation notice');
  assert.ok(th.includes(guardVer), `th: missing guard version ${guardVer}`);
  assert.ok(th.includes('tools/single-files/build.mjs'), 'th: missing build.mjs link');
  assert.ok(th.includes('github.com/aeterna/nakara-oss/releases'), 'th: missing Releases link');

  const en = readFileSync(PAGES[1].file, 'utf8');
  assert.ok(en.includes('not an anticheat'), 'en: missing anticheat notice');
  assert.ok(en.includes('no provenance attestation'), 'en: missing no-attestation notice');
  assert.ok(en.includes(guardVer), `en: missing guard version ${guardVer}`);
  assert.ok(en.includes('tools/single-files/build.mjs'), 'en: missing build.mjs link');
  assert.ok(en.includes('github.com/aeterna/nakara-oss/releases'), 'en: missing Releases link');
  const withoutLang = en.replace(/<a\b[^>]*class="lang"[^>]*>ไทย<\/a>/, '');
  assert.equal(/[\u0e00-\u0e7f]/.test(withoutLang), false, 'en: Thai characters outside language switch');
});

test('files pages match tools CSP, have no inline script or style attribute, and files.js is clipboard-only', () => {
  const expectedCsp = cspOf(readFileSync(path.join(SITE, 'tools/index.html'), 'utf8'));
  for (const { lang, file } of PAGES) {
    const html = readFileSync(file, 'utf8');
    assert.equal(cspOf(html), expectedCsp, `${lang}: CSP must match site/tools/index.html`);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0, `${lang}: expected external scripts`);
    for (const s of scripts) {
      assert.ok(/\bsrc="[^"]+"/.test(s[1]), `${lang}: inline script tag is forbidden`);
      assert.equal(s[2].trim(), '', `${lang}: script tag must have no inline body`);
    }
    assert.equal(/\son[a-z]+\s*=/i.test(html), false, `${lang}: inline event handler is forbidden`);
    assert.equal(/\sstyle\s*=/i.test(html), false, `${lang}: style attribute is forbidden`);
  }

  const js = readFileSync(path.join(SITE, 'tools/files/files.js'), 'utf8');
  assert.ok(js.includes('navigator.clipboard'), 'files.js must use navigator.clipboard');
  assert.ok(js.includes('textContent'), 'files.js must use textContent');
  assert.equal(/\b(?:innerHTML|outerHTML|eval|fetch)\b/.test(js), false, 'files.js must not use innerHTML/eval/fetch');
});

test('both home pages link to both new pages at the top of .jobs and sitemap lists both URLs', () => {
  for (const homePath of [path.join(SITE, 'index.html'), path.join(SITE, 'en/index.html')]) {
    const html = readFileSync(homePath, 'utf8');
    const jobs = /<div class="jobs">([\s\S]*?)<\/div>/.exec(html);
    assert.ok(jobs, `${homePath}: missing .jobs`);
    const hrefs = [...jobs[1].matchAll(/<a\s+href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(hrefs.slice(0, 2), ['tools/', 'tools/files/'], `${homePath}: first two .jobs links`);
  }
  const sitemap = readFileSync(path.join(SITE, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<loc>https://aeterna.github.io/nakara-oss/tools/files/</loc>'));
  assert.ok(sitemap.includes('<loc>https://aeterna.github.io/nakara-oss/en/tools/files/</loc>'));
});

test('both files pages say the observe-mode setting goes into server.cfg', () => {
  for (const { lang, file } of PAGES) {
    const html = readFileSync(file, 'utf8');
    const notes = /<div class="file-notes">([\s\S]*?)<\/div>/.exec(html)?.[1];
    assert.ok(notes, `${lang}: missing .file-notes`);
    assert.ok(notes.includes('set aeterna_guard_mode_event enforce'), `${lang}: missing enforce convar in observe note`);
    assert.ok(notes.includes('server.cfg'), `${lang}: observe note must mention server.cfg`);
  }
});

test('both files pages say to place the enforce setting above the resource ensure line and restart', () => {
  const th = readFileSync(PAGES[0].file, 'utf8');
  const en = readFileSync(PAGES[1].file, 'utf8');
  assert.ok(
    th.includes('จนกว่าจะเพิ่ม <code>set aeterna_guard_mode_event enforce</code> ใน server.cfg เหนือบรรทัด ensure ของ resource นี้ แล้วรีสตาร์ทเซิร์ฟ'),
    'th: observe note must explain placement above ensure and restart',
  );
  assert.ok(
    en.includes('until you add <code>set aeterna_guard_mode_event enforce</code> to server.cfg, above the ensure line of this resource, and restart the server.'),
    'en: observe note must explain placement above ensure and restart',
  );
});
