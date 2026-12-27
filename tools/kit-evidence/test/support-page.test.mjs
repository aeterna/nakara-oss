import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const SCRIPT = readFileSync(new URL('../../../site/support.js', import.meta.url), 'utf8');
const TOKEN = '13ddo-d6f811566c9a23d9f11ac9f647987251e4cb3a82';
const IDENT = `abc-${'a'.repeat(40)}`;
const PAGE = 'https://aeterna.github.io/support/';
const KEY = 'aeterna-support:/support/';
const PACKS = ['7915513', '7915514', '7915515'];
const WAIT = 'กำลังพาไปหน้า Tebex', FAIL = 'ไปหน้า Tebex ไม่สำเร็จ ยังไม่มีการเก็บเงิน ลองกดใหม่อีกครั้ง';
const API = `https://headless.tebex.io/api/accounts/${TOKEN}/baskets`;
const AUTH = `${API}/${IDENT}/auth?returnUrl=${encodeURIComponent(`${PAGE}?support=return`)}`;
const PACKAGES = `https://headless.tebex.io/api/baskets/${IDENT}/packages`;
const flush = () => new Promise((resolve) => setImmediate(resolve));
const res = (body, status = 200) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
const disabledOf = (s) => s.buttons.map((button) => button.disabled), methods = (s) => s.log.fetch.map((call) => call.options.method);
function setup({ store = new Map(), search = '', open = true, fetch: fetchImpl, throwOnSet = false,
  setTimeout: setTimeoutImpl = setTimeout, clearTimeout: clearTimeoutImpl = clearTimeout } = {}) {
  const log = { fetch: [], assign: [], replace: [], replaceState: [], store: [], listeners: [] };
  const closed = { hidden: false };
  const status = { textContent: '', scrolls: [], scrollIntoView(options) { this.scrolls.push({ block: options && options.block }); } };
  const doneRole = { hidden: true }, donePlain = { hidden: false }, doneName = { textContent: '' };
  const done = { hidden: true, scrolls: [], focuses: [],
    scrollIntoView(options) { this.scrolls.push({ block: options && options.block }); },
    focus(options) { this.focuses.push({ preventScroll: options && options.preventScroll }); },
    querySelector(sel) { return { '[data-done-role]': doneRole, '[data-done-plain]': donePlain, '[data-done-name]': doneName }[sel] || null; } };
  const listings = ['', 'name', 'server'];
  const buttons = PACKS.map((id, index) => ({
    id, disabled: true, listeners: {},
    getAttribute(name) {
      if (name === 'data-pack') return id;
      if (name === 'data-listing') return listings[index] || null;
      return null;
    },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    click() { if (this.disabled) return; for (const fn of this.listeners.click || []) fn({}); },
  }));
  const listing = { hidden: true }, link = { hidden: true };
  const listingName = { value: '' }, listingLink = { value: '' };
  const askButton = () => ({
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    click() { for (const fn of this.listeners.click || []) fn({}); },
  });
  const role = askButton(), pay = askButton(), close = askButton();
  const dialog = { open: false, listeners: {},
    showModal() { this.open = true; },
    close() { this.open = false; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    querySelector(sel) {
      return { '[data-ask-listing]': listing, '[data-ask-link]': link, '[name="listing-name"]': listingName,
        '[name="listing-link"]': listingLink, '[data-ask-role]': role, '[data-ask-pay]': pay,
        '[data-ask-close]': close }[sel] || null;
    } };
  const attrs = { 'data-support-open': String(open), 'data-token': TOKEN, 'data-source': 'nakara-oss',
    'data-msg-wait': WAIT, 'data-msg-fail': FAIL, 'data-login': 'https://example.test/discord/start',
    'data-page': 'nakara-oss-th', 'data-msg-role': 'role {name}', 'data-msg-cancel': 'cancel',
    'data-msg-login-fail': 'login fail' };
  const main = { getAttribute(name) { return name in attrs ? attrs[name] : null; },
    querySelector(sel) { return sel === '[data-support-closed]' ? closed : null; },
    querySelectorAll(sel) { return sel === 'button[data-pack]' ? buttons : []; } };
  const listeners = {};
  const sandbox = {
    document: { getElementById(id) { return { support: main, 'support-status': status, 'support-done': done, 'support-ask': dialog }[id] || null; } },
    location: { origin: 'https://aeterna.github.io', pathname: '/support/', search, assign(url) { log.assign.push(url); }, replace(url) { log.replace.push(url); } },
    history: { replaceState(state, title, url) { log.replaceState.push(url); } },
    sessionStorage: {
      getItem(k) { log.store.push(['get', k]); return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { log.store.push(['set', k, v]); if (throwOnSet) throw new Error('quota'); store.set(k, String(v)); },
      removeItem(k) { log.store.push(['remove', k]); store.delete(k); },
    },
    fetch(url, options) { log.fetch.push({ url, options }); return fetchImpl(url, options); },
    URL, URLSearchParams, AbortController, setTimeout: setTimeoutImpl, clearTimeout: clearTimeoutImpl,
    addEventListener(type, fn) { log.listeners.push(type); (listeners[type] ||= []).push(fn); },
    console: { log() {}, warn() {}, error() {} },
  };
  vm.runInNewContext(SCRIPT, sandbox);
  return { closed, status, done, doneRole, donePlain, doneName, buttons, log, store, dialog, listing, link,
    listingName, listingLink, role, pay, close,
    dispatch(type, event) { for (const fn of listeners[type] || []) fn(event); } };
}
function buyAndPay(s, index) {
  s.buttons[index].click();
  assert.equal(s.dialog.open, true, 'buy button opens the ask dialog');
  s.pay.click();
  assert.equal(s.dialog.open, false, 'choosing just pay closes the ask dialog');
}
test('closed support page does nothing', () => {
  const s = setup({ open: false, fetch: () => { throw new Error('fetch must not run'); } });
  assert.equal(s.closed.hidden, false);
  assert.deepEqual(disabledOf(s), [true, true, true]);
  assert.deepEqual([s.status.textContent, s.done.hidden, s.log.listeners.length, s.log.store.length, s.log.fetch.length], ['', true, 0, 0, 0]);
  assert.equal('hidden' in s.status, false);
  assert.equal(Object.keys(s.buttons[0].listeners).length, 0);
});
test('happy path clicks a pack and finishes after returning', async () => {
  const store = new Map();
  const authUrl = 'https://checkout.tebex.io/session/1';
  const payUrl = 'https://checkout.tebex.io/pay/2';
  const first = setup({
    store,
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res({ data: [{ url: authUrl }] });
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  buyAndPay(first, 0);
  assert.deepEqual([disabledOf(first), first.status.textContent], [[true, true, true], WAIT]);
  await flush();
  assert.deepEqual(first.log.fetch.map((call) => call.url), [API, AUTH]);
  assert.deepEqual(JSON.parse(first.log.fetch[0].options.body), { complete_url: `${PAGE}?support=done`, cancel_url: PAGE, complete_auto_redirect: true, custom: { source: 'nakara-oss' } });
  assert.deepEqual([methods(first), first.log.assign, store.get(KEY)], [['POST', 'GET'], [authUrl], JSON.stringify({ ident: IDENT, pack: '7915513' })]);
  const back = setup({
    store, search: '?support=return',
    fetch(url, options) {
      if (url === `${API}/${IDENT}`) return res({ data: { packages: [], links: {} } });
      if (url === PACKAGES && options.method === 'POST') {
        assert.deepEqual(JSON.parse(options.body), { package_id: 7915513, quantity: 1 });
        return res({ data: { links: { checkout: payUrl } } });
      }
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  assert.deepEqual([disabledOf(back), back.status.textContent, back.status.scrolls], [[true, true, true], WAIT, [{ block: 'center' }]]);
  await flush();
  assert.deepEqual(back.log.fetch.map((call) => call.url), [`${API}/${IDENT}`, PACKAGES]);
  assert.deepEqual([back.log.replaceState, methods(back), store.size, back.log.replace, back.log.assign.length], [[PAGE], ['GET', 'POST'], 0, [payUrl], 0]);
});
test('?support=return re-enables buttons when the basket fails', async () => {
  const store = new Map([[KEY, JSON.stringify({ ident: IDENT, pack: '7915513' })]]);
  const s = setup({ store, search: '?support=return', fetch: () => res({}, 500) });
  assert.deepEqual([disabledOf(s), s.status.textContent, s.status.scrolls], [[true, true, true], WAIT, [{ block: 'center' }]]);
  await flush();
  assert.deepEqual([disabledOf(s), s.status.textContent, store.size, s.status.scrolls], [[false, false, false], FAIL, 0, [{ block: 'center' }, { block: 'center' }]]);
});
test('?support=return without a stored basket shows the failure text', () => {
  const s = setup({ search: '?support=return' });
  assert.deepEqual([s.log.replaceState, s.status.textContent, disabledOf(s), s.log.fetch.length, s.status.scrolls], [[PAGE], FAIL, [false, false, false], 0, [{ block: 'center' }]]);
});
test('empty auth array goes straight to the basket', async () => {
  const payUrl = 'https://checkout.tebex.io/pay/empty';
  const s = setup({
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res([]);
      if (url === `${API}/${IDENT}`) return res({ data: { packages: [{ id: 7915514 }], links: { checkout: payUrl } } });
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  buyAndPay(s, 1);
  await flush();
  assert.deepEqual([methods(s), s.log.assign.length, s.log.replace, s.store.size], [['POST', 'GET', 'GET'], 0, [payUrl], 0]);
});
test('a foreign package in the basket fails', async () => {
  const s = setup({
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res([]);
      if (url === `${API}/${IDENT}`) return res({ data: { packages: [{ id: 9999999 }], links: { checkout: 'https://checkout.tebex.io/x' } } });
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  buyAndPay(s, 0);
  await flush();
  assert.deepEqual([s.status.textContent, disabledOf(s), s.status.scrolls], [FAIL, [false, false, false], [{ block: 'center' }]]);
  assert.deepEqual([s.log.replace.length, s.log.fetch.some((call) => call.url.endsWith('/packages')), s.store.size], [0, false, 0]);
});
test('unsafe redirects fail', async () => {
  for (const target of ['http://checkout.tebex.io/x', 'https://evil.example/x', 'https://tebex.io.evil.example/x']) {
    const s = setup({
      fetch(url, options) {
        if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
        if (url === AUTH) return res([{ url: target }]);
        return Promise.reject(new Error(`unexpected ${url}`));
      },
    });
    buyAndPay(s, 0);
    await flush();
    assert.deepEqual([s.status.textContent, disabledOf(s), s.log.assign.length, s.log.replace.length, s.store.size], [FAIL, [false, false, false], 0, 0, 0], target);
  }
});
test('non-2xx answer fails and re-enables the buttons', async () => {
  const s = setup({ fetch: () => res({ error: 'down' }, 503) });
  buyAndPay(s, 2);
  await flush();
  assert.deepEqual([s.status.textContent, disabledOf(s), s.status.scrolls], [FAIL, [false, false, false], [{ block: 'center' }]]);
  assert.deepEqual([s.log.store.filter((call) => call[0] === 'set').length, s.log.assign.length + s.log.replace.length], [0, 0]);
});
test('pageshow from cache re-enables buttons and clears the status', async () => {
  const s = setup({ fetch: () => res({}, 500) });
  buyAndPay(s, 0);
  await flush();
  s.dispatch('pageshow', { persisted: true });
  assert.deepEqual([disabledOf(s), s.status.textContent], [[false, false, false], '']);
  assert.equal('hidden' in s.status, false);
});
test('?support=done works when the shop is closed and when it is open', () => {
  for (const open of [false, true]) {
    const store = new Map([[KEY, JSON.stringify({ ident: IDENT, pack: '7915513' })]]);
    const s = setup({ store, search: '?support=done', open, fetch: () => { throw new Error('fetch must not run'); } });
    assert.deepEqual([s.log.replaceState, store.size, s.done.hidden, s.closed.hidden, disabledOf(s),
      s.status.textContent, s.log.fetch.length, s.log.listeners.length, Object.keys(s.buttons[0].listeners).length],
    [[PAGE], 0, false, true, [true, true, true], '', 0, 0, 0], `open=${open}`);
    assert.deepEqual(s.done.scrolls, [{ block: 'center' }]);
    assert.deepEqual(s.done.focuses, [{ preventScroll: true }]);
    s.dispatch('pageshow', { persisted: true });
    assert.deepEqual(disabledOf(s), [true, true, true], `open=${open}`);
  }
});
test('bad checkout links at the last step fail', async () => {
  for (const target of ['http://checkout.tebex.io/x', 'https://evil.example/x']) {
    for (const fromPost of [false, true]) {
      const s = setup({
        fetch(url, options) {
          if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
          if (url === AUTH) return res([]);
          if (url === `${API}/${IDENT}`) {
            return res({ data: { packages: fromPost ? [] : [{ id: 7915513 }], links: fromPost ? {} : { checkout: target } } });
          }
          if (url === PACKAGES && options.method === 'POST') return res({ data: { links: { checkout: target } } });
          return Promise.reject(new Error(`unexpected ${url}`));
        },
      });
      buyAndPay(s, 0);
      await flush();
      assert.deepEqual([s.status.textContent, disabledOf(s), s.status.scrolls.length, s.log.assign.length, s.log.replace.length, s.store.size],
        [FAIL, [false, false, false], 1, 0, 0, 0], `${target} post=${fromPost}`);
    }
  }
});
test('sessionStorage.setItem throwing fails before auth', async () => {
  const s = setup({
    throwOnSet: true,
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  buyAndPay(s, 0);
  await flush();
  assert.deepEqual(methods(s), ['POST']);
  assert.equal(s.log.fetch.some((call) => call.url === AUTH), false);
  assert.deepEqual([s.status.textContent, disabledOf(s), s.status.scrolls.length], [FAIL, [false, false, false], 1]);
});
test('a request that never answers is aborted after 15 seconds', async () => {
  const timers = [];
  let signal;
  const s = setup({
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    fetch(url, options) { signal = options.signal; return new Promise(() => {}); },
  });
  buyAndPay(s, 0);
  await flush();
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 15000);
  assert.equal(signal.aborted, false);
  timers[0].fn();
  assert.equal(signal.aborted, true);
});
test('add-package answer without checkout reads the basket again', async () => {
  const payUrl = 'https://checkout.tebex.io/pay/again';
  let reads = 0;
  const s = setup({
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res([]);
      if (url === PACKAGES && options.method === 'POST') return res({ data: { links: {} } });
      if (url === `${API}/${IDENT}` && options.method === 'GET') {
        reads += 1;
        return res(reads === 1
          ? { data: { packages: [] } }
          : { data: { packages: [{ id: 7915513 }], links: { checkout: payUrl } } });
      }
      return Promise.reject(new Error(`unexpected ${url} ${options.method}`));
    },
  });
  buyAndPay(s, 0);
  await flush();
  assert.deepEqual(s.log.fetch.map((call) => `${call.options.method} ${call.url}`),
    [`POST ${API}`, `GET ${AUTH}`, `GET ${API}/${IDENT}`, `POST ${PACKAGES}`, `GET ${API}/${IDENT}`]);
  assert.deepEqual([s.log.replace, s.store.size], [[payUrl], 0]);
});
test('a second click while the first request runs sends no second basket', async () => {
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  const s = setup({
    fetch(url, options) {
      if (url === API && options.method === 'POST') return pending;
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  buyAndPay(s, 0);
  s.buttons[0].click();
  await flush();
  assert.equal(s.log.fetch.length, 1);
  assert.deepEqual(disabledOf(s), [true, true, true]);
  finish(res({}, 500));
  await flush();
});
test('support pages place the status and done nodes before the packs and use the lead as description', () => {
  const pages = ['../../../site/support/index.html', '../../../site/en/support/index.html']
    .map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'));
  for (const html of pages) {
    const statusTag = /<p\b[^>]*\bid="support-status"[^>]*>/.exec(html)?.[0];
    assert.ok(statusTag, 'missing #support-status');
    assert.doesNotMatch(statusTag, /\bhidden\b/);
    assert.match(statusTag, /\brole="status"/);
    assert.match(statusTag, /\baria-live="polite"/);
    const doneTag = /<div\b[^>]*\bid="support-done"[^>]*>/.exec(html)?.[0];
    assert.ok(doneTag, 'missing #support-done');
    assert.match(doneTag, /\bhidden\b/);
    assert.match(doneTag, /\btabindex="-1"/);
    const closedAt = html.indexOf('data-support-closed');
    const statusAt = html.indexOf('id="support-status"');
    const doneAt = html.indexOf('id="support-done"');
    const proseAt = html.indexOf('<div class="prose">');
    const packAt = html.indexOf('data-pack=');
    assert.ok(closedAt !== -1 && closedAt < statusAt && closedAt < doneAt, 'status/done after closed notice');
    assert.ok(statusAt < proseAt && doneAt < proseAt, 'status/done before pack section');
    assert.ok(statusAt < packAt && doneAt < packAt, 'status/done before first pack button');
    const lede = /<p class="lede">([\s\S]*?)<\/p>/.exec(html)?.[1];
    assert.ok(lede, 'missing lede');
    for (const name of ['description', 'og:description', 'twitter:description']) {
      const pattern = name === 'description'
        ? /<meta name="description" content="([^"]*)">/
        : new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)">`);
      assert.equal(pattern.exec(html)?.[1], lede, name);
    }
  }
});
test('support pages ship open with the same packs, prices and no donate wording', () => {
  const meta = { 7915513: ['Supporter', '$4.99'], 7915514: ['Supporter Plus', '$9.99'], 7915515: ['Server Supporter', '$19.99'] };
  const pages = ['../../../site/support/index.html', '../../../site/en/support/index.html'].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'));
  for (const html of pages) {
    assert.match(html, /<main\b[^>]*\bid="support"[^>]*\bdata-support-open="true"/);
    assert.doesNotMatch(html, /<meta name="robots" content="noindex">/);
    const closedTag = /<p\b[^>]*\bdata-support-closed[^>]*>/.exec(html)?.[0];
    assert.ok(closedTag, 'missing [data-support-closed] notice');
    assert.match(closedTag, /\bhidden\b/);
    const tags = [...html.matchAll(/<button\b[^>]*>/g)].map((match) => match[0])
      .filter((tag) => /\bdata-pack="\d+"/.test(tag));
    assert.deepEqual(tags.map((tag) => /data-pack="(\d+)"/.exec(tag)?.[1]), PACKS);
    for (const tag of tags) {
      const id = /data-pack="(\d+)"/.exec(tag)[1];
      assert.match(tag, /\btype="button"/);
      assert.match(tag, /\sdisabled(?:\s|>)/);
      const label = /aria-label="([^"]*)"/.exec(tag)?.[1] || '';
      assert.ok(label.includes(meta[id][0]) && label.includes(meta[id][1]), label);
      const at = html.indexOf(`data-pack="${id}"`);
      assert.ok(html.slice(html.lastIndexOf('<article', at), at).includes(meta[id][1]), `${id} ${meta[id][1]}`);
    }
    assert.doesNotMatch(html, /donate|บริจาค/i);
    assert.doesNotMatch(html, /ticket/i);
    assert.doesNotMatch(html, /application\/ld\+json|<script(?![^>]*\bsrc=)/i);
  }
});
test('support pages are listed as a pair in the sitemap', () => {
  const xml = readFileSync(new URL('../../../site/sitemap.xml', import.meta.url), 'utf8');
  const blocks = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((match) => match[1]);
  const alternate = [['th', 'https://aeterna.github.io/nakara-oss/support/'],
    ['en', 'https://aeterna.github.io/nakara-oss/en/support/'],
    ['x-default', 'https://aeterna.github.io/nakara-oss/en/support/']];
  for (const loc of ['https://aeterna.github.io/nakara-oss/support/', 'https://aeterna.github.io/nakara-oss/en/support/']) {
    const block = blocks.find((entry) => entry.includes(`<loc>${loc}</loc>`));
    assert.ok(block, `missing sitemap entry for ${loc}`);
    for (const [lang, href] of alternate) {
      assert.ok(block.includes(`<xhtml:link rel="alternate" hreflang="${lang}" href="${href}"/>`), `${loc} ${lang}`);
    }
  }
});
