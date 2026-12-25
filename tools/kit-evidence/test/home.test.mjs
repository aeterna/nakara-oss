import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const SITE = join(REPO, 'site');
const PAGES = {
  th: {
    lang: 'th',
    page: join(SITE, 'index.html'),
    kit: join(SITE, 'starter-kit/index.html'),
    consoleText: 'ทดสอบจากคอนโซล',
    waitsText: 'รออัปสตรีม',
    homeConsoleText: 'ทดสอบจากคอนโซล',
    homeWaitsText: 'รอ ESX รุ่นใหม่',
    partlyUntestedText: 'บางส่วนยังไม่ทดสอบ',
    rewardsUntestedText: 'เงินและรางวัลยังไม่ได้ทดสอบ',
  },
  en: {
    lang: 'en',
    page: join(SITE, 'en/index.html'),
    kit: join(SITE, 'en/starter-kit/index.html'),
    consoleText: 'Console test',
    waitsText: 'Waits for upstream',
    homeConsoleText: 'Tested from the console',
    homeWaitsText: 'Waits for a new ESX release',
    partlyUntestedText: 'partly untested',
    rewardsUntestedText: 'Money and rewards are not tested yet',
  },
};
const TOKENS = new Set(['{{devkit.version}}', '{{cargen.version}}', '{{site.date}}']);
const REQUIRED_IDS = ['guard', 'packages', 'scan', 'support', 'lab', 'faq'];
const REMOVED_IDS = ['trust', 'limits'];

const stripTags = (html) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const idsOf = (html) => [...html.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]);
const classesOf = (attrs) => {
  const m = /class\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attrs);
  return (m?.[1] ?? m?.[2] ?? '').split(/\s+/);
};

function parseRows(tableHtml) {
  return [...tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...row[1].matchAll(/<t[hd]\b([^>]*)>([\s\S]*?)<\/t[hd]>/g)].map((cell) => ({
      attrs: cell[1],
      text: stripTags(cell[2]),
    })));
}

function evidenceColumns(t) {
  const { kit: kitFile, consoleText, waitsText } = t;
  const kit = readFileSync(kitFile, 'utf8');
  const table = kit.match(/<table class="kit-support">([\s\S]*?)<\/table>/);
  assert.ok(table, `missing kit-support table in ${kitFile}`);
  const rows = parseRows(table[1]);
  assert.ok(rows.length > 1, 'kit-support table has no package rows');
  const cols = rows[0].slice(1).map((cell) => {
    const m = /^(Qbox|ESX)\s*·\s*(Enhanced|Legacy)$/.exec(cell.text);
    assert.ok(m, `unexpected kit-support column: ${cell.text}`);
    return `${m[1]} ${m[2]}`;
  });
  assert.deepEqual(cols, ['Qbox Enhanced', 'ESX Enhanced', 'Qbox Legacy', 'ESX Legacy']);
  const counts = Object.fromEntries(cols.map((key) => [key, { console: 0, waits: 0 }]));
  let partlyUntested = false;
  for (const row of rows.slice(1)) {
    assert.equal(row.length, cols.length + 1, 'kit-support row width');
    cols.forEach((key, i) => {
      if (row[i + 1].text.includes(consoleText)) counts[key].console += 1;
      if (row[i + 1].text.includes(waitsText)) counts[key].waits += 1;
    });
    if (row.some((cell) => cell.text.includes(t.partlyUntestedText))) partlyUntested = true;
  }
  return { counts, packages: rows.length - 1, partlyUntested };
}

function homeSupport(html, lang) {
  const at = html.indexOf('id="support"');
  assert.notEqual(at, -1, `${lang}: missing id="support"`);
  const end = html.indexOf('</section>', at);
  assert.notEqual(end, -1, `${lang}: unclosed #support section`);
  const section = html.slice(at, end);
  const table = section.match(/<table\b[^>]*>([\s\S]*?)<\/table>/);
  assert.ok(table, `${lang}: missing support table`);
  const rows = parseRows(table[1]);
  const platforms = rows[0].slice(1).map((cell) => {
    const m = /^(?:FiveM\s+)?(Enhanced|Legacy)$/.exec(cell.text);
    assert.ok(m, `${lang}: unexpected support column: ${cell.text}`);
    return m[1];
  });
  const cells = new Map();
  for (const row of rows.slice(1)) {
    const framework = /^(ESX|Qbox)$/.exec(row[0].text)?.[1];
    assert.ok(framework, `${lang}: unexpected support row: ${row[0].text}`);
    assert.equal(row.length, platforms.length + 1, `${lang}: support row width`);
    platforms.forEach((platform, i) => {
      cells.set(`${framework} ${platform}`, {
        ok: classesOf(row[i + 1].attrs).includes('ok'),
        text: row[i + 1].text,
      });
    });
  }
  const sectionText = stripTags(section);
  const sentence = lang === 'th'
    ? /ทดสอบแล้ว\s+(\d+)\s+จาก\s+(\d+)\s+แพ็กเกจ เงินและรางวัลยังไม่ได้ทดสอบ และยังไม่มีผลจากผู้เล่นจริง/.exec(sectionText)
    : /(\d+)\s+of\s+(\d+)\s+packages tested\. Money and rewards are not tested yet, and there are no results from real players\./.exec(sectionText);
  assert.ok(sentence, `${lang}: missing support summary sentence`);
  return { cells, passed: Number(sentence[1]), packages: Number(sentence[2]), sectionText };
}

const fileCache = new Map();
function idsOfFile(file) {
  if (!fileCache.has(file)) fileCache.set(file, new Set(idsOf(readFileSync(file, 'utf8'))));
  return fileCache.get(file);
}

function checkLayout({ lang, page }) {
  const html = readFileSync(page, 'utf8');
  const ids = idsOf(html);
  for (const id of REQUIRED_IDS) assert.equal(ids.filter((x) => x === id).length, 1, `${lang}: id="${id}" must exist once`);
  for (const id of REMOVED_IDS) assert.equal(ids.filter((x) => x === id).length, 0, `${lang}: id="${id}" must not exist`);

  for (const match of html.matchAll(/\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const value = match[1] ?? match[2];
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) continue;
    const hashAt = value.indexOf('#');
    const rawPath = hashAt === -1 ? value : value.slice(0, hashAt);
    const id = hashAt === -1 ? '' : value.slice(hashAt + 1);
    let target;
    if (!rawPath) {
      target = page;
    } else {
      const resolved = resolve(dirname(page), rawPath);
      assert.ok(resolved === SITE || resolved.startsWith(SITE + sep), `${lang}: ${value} resolves outside site/`);
      target = rawPath.endsWith('/') || (existsSync(resolved) && statSync(resolved).isDirectory())
        ? join(resolved, 'index.html')
        : resolved;
    }
    assert.ok(existsSync(target) && statSync(target).isFile(), `${lang}: ${value} does not resolve to a file under site/`);
    if (id && value !== 'safety-scanner/#limits') {
      assert.ok(idsOfFile(target).has(id), `${lang}: ${value} names #${id}, which is missing in ${target}`);
    }
  }

  for (const match of html.matchAll(/\{\{[^}]*\}\}/g)) {
    assert.ok(TOKENS.has(match[0]), `${lang}: unexpected token ${match[0]}`);
  }
  const stripped = html.replace(/\{\{(?:devkit\.version|cargen\.version|site\.date)\}\}/g, '');
  assert.ok(!stripped.includes('{{'), `${lang}: stray {{ in page`);
  if (lang === 'en') {
    const link = /<a\b[^>]*class="lang"[^>]*>ไทย<\/a>/.exec(html);
    assert.ok(link, 'en: missing language link to Thai');
    const rest = html.replace(link[0], '');
    assert.ok(!/[\u0e00-\u0e7f]/.test(rest), 'en: Thai letters outside the language link');
  }
}

function checkSupport(t) {
  const html = readFileSync(t.page, 'utf8');
  const ev = evidenceColumns(t);
  const home = homeSupport(html, t.lang);
  for (const key of ['ESX Legacy', 'ESX Enhanced', 'Qbox Legacy', 'Qbox Enhanced']) {
    assert.ok(home.cells.has(key), `${t.lang}: missing support cell for ${key}`);
  }
  for (const [key, cell] of home.cells) {
    const col = ev.counts[key];
    assert.ok(col, `${t.lang}: no evidence column for ${key}`);
    const expectedText = cell.ok ? t.homeConsoleText : key === 'ESX Enhanced' ? t.homeWaitsText : null;
    assert.ok(expectedText, `${t.lang}: ${key} has no expected exact text`);
    assert.equal(cell.text, expectedText, `${t.lang}: ${key} cell text must be exact`);
    const agrees = col.console === home.passed && home.packages === ev.packages && col.waits === 0;
    if (cell.ok) {
      assert.equal(col.console, home.passed, `${t.lang}: ${key} is ok but its console-tested count differs from the summary`);
      assert.equal(home.packages, ev.packages, `${t.lang}: summary total must equal the number of package rows`);
      assert.equal(col.waits, 0, `${t.lang}: ${key} is ok while the evidence column waits for upstream`);
    }
    assert.equal(cell.ok, agrees, `${t.lang}: ${key} ok class must match the evidence and summary`);
  }
  const esxEnhanced = home.cells.get('ESX Enhanced');
  assert.ok(ev.counts['ESX Enhanced'].waits > 0, `${t.lang}: ESX Enhanced evidence should wait for upstream`);
  assert.ok(!esxEnhanced.ok, `${t.lang}: ESX Enhanced must not be ok while that column waits for upstream`);
  if (ev.partlyUntested) {
    assert.ok(home.sectionText.includes(t.rewardsUntestedText), `${t.lang}: #support must say money and rewards are not tested yet`);
  }
}

test('Thai home page keeps the approved sections, links and tokens', () => checkLayout(PAGES.th));
test('Thai home support table agrees with the Starter Kit evidence', () => checkSupport(PAGES.th));
test('English home page keeps the approved sections, links and tokens', () => checkLayout(PAGES.en));
test('English home support table agrees with the Starter Kit evidence', () => checkSupport(PAGES.en));
