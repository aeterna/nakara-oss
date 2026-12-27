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
const LOGIN_KEY = `${KEY}:login`, DONE_KEY = `${KEY}:done`;
const LOGIN = 'https://example.test/discord/start';
const MSG_ROLE = 'role {name}', MSG_CANCEL = 'cancel', MSG_LOGIN_FAIL = 'login fail', MSG_LOST = 'lost pack';
const PAGE_IDS = ['nakara-oss-th', 'nakara-oss-en'];
const N = 'A'.repeat(43), OTHER_N = 'B'.repeat(43);
const CLAIM = `s1.${'1'.repeat(16)}.${'2'.repeat(10)}.${'C'.repeat(43)}`;
const hashOf = (params) => '#' + new URLSearchParams(params).toString();
const checkoutFetch = (checkout = 'https://checkout.tebex.io/pay/test') => (url, options) => {
  if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
  if (url === AUTH) return res([]);
  if (url === `${API}/${IDENT}`) return res({ data: { packages: [], links: {} } });
  if (url === PACKAGES && options.method === 'POST') return res({ data: { links: { checkout } } });
  return Promise.reject(new Error(`unexpected ${url}`));
};
const flush = () => new Promise((resolve) => setImmediate(resolve));
const res = (body, status = 200) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
const disabledOf = (s) => s.buttons.map((button) => button.disabled), methods = (s) => s.log.fetch.map((call) => call.options.method);
function setup({ store = new Map(), search = '', hash = '', open = true, login = LOGIN, fetch: fetchImpl, throwOnSet = false,
  page = 'nakara-oss-th', pathname = '/support/', crypto: cryptoImpl = globalThis.crypto,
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
  const listing = { hidden: true }, link = { hidden: true }, linkError = { hidden: true };
  const makeInput = () => {
    const inputAttrs = {};
    return { value: '', listeners: {}, focused: 0,
      addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
      dispatch(type) { for (const fn of this.listeners[type] || []) fn({}); },
      setAttribute(name, value) { inputAttrs[name] = String(value); },
      getAttribute(name) { return name in inputAttrs ? inputAttrs[name] : null; },
      removeAttribute(name) { delete inputAttrs[name]; },
      focus() { this.focused += 1; } };
  };
  const listingName = makeInput(), listingLink = makeInput();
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
      return { '[data-ask-listing]': listing, '[data-ask-link]': link, '[data-ask-link-error]': linkError,
        '[name="listing-name"]': listingName, '[name="listing-link"]': listingLink,
        '[data-ask-role]': role, '[data-ask-pay]': pay, '[data-ask-close]': close }[sel] || null;
    } };
  const attrs = { 'data-support-open': String(open), 'data-token': TOKEN, 'data-source': 'nakara-oss',
    'data-msg-wait': WAIT, 'data-msg-fail': FAIL, 'data-login': login,
    'data-page': page, 'data-msg-role': MSG_ROLE, 'data-msg-cancel': MSG_CANCEL,
    'data-msg-login-fail': MSG_LOGIN_FAIL, 'data-msg-lost': MSG_LOST };
  const main = { getAttribute(name) { return name in attrs ? attrs[name] : null; },
    querySelector(sel) { return sel === '[data-support-closed]' ? closed : null; },
    querySelectorAll(sel) { return sel === 'button[data-pack]' ? buttons : []; } };
  const listeners = {};
  const sandbox = {
    document: { getElementById(id) { return { support: main, 'support-status': status, 'support-done': done, 'support-ask': dialog }[id] || null; } },
    location: { origin: 'https://aeterna.github.io', pathname, search, hash, assign(url) { log.assign.push(url); }, replace(url) { log.replace.push(url); } },
    history: { replaceState(state, title, url) { log.replaceState.push(url); } },
    sessionStorage: {
      getItem(k) { log.store.push(['get', k]); return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { log.store.push(['set', k, v]); if (typeof throwOnSet === 'function' ? throwOnSet(k) : throwOnSet) throw new Error('quota'); store.set(k, String(v)); },
      removeItem(k) { log.store.push(['remove', k]); store.delete(k); },
    },
    fetch(url, options) { log.fetch.push({ url, options }); return fetchImpl(url, options); },
    URL, URLSearchParams, AbortController, crypto: cryptoImpl, setTimeout: setTimeoutImpl, clearTimeout: clearTimeoutImpl,
    addEventListener(type, fn) { log.listeners.push(type); (listeners[type] ||= []).push(fn); },
    console: { log() {}, warn() {}, error() {} },
  };
  vm.runInNewContext(SCRIPT, sandbox);
  return { closed, status, done, doneRole, donePlain, doneName, buttons, log, store, dialog, listing, link, linkError,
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
test('support and index.html paths share the page URL and storage keys', async () => {
  const payUrl = 'https://checkout.tebex.io/pay/index';
  for (const [base, pathname] of [['/support/', '/support/index.html'], ['/en/support/', '/en/support/index.html']]) {
    const key = `aeterna-support:${base}`, page = `https://aeterna.github.io${base}`;
    const store = new Map([[key, JSON.stringify({ ident: IDENT, pack: '7915513' })]]);
    const back = setup({ store, pathname, search: '?support=return', fetch: checkoutFetch(payUrl) });
    await flush();
    assert.deepEqual([back.log.replaceState, back.log.replace, store.size], [[page], [payUrl], 0], pathname);
    const loginPage = setup({ pathname, page: 'nakara-oss-en' });
    loginPage.buttons[0].click();
    loginPage.role.click();
    const stored = JSON.parse(loginPage.store.get(`${key}:login`));
    assert.deepEqual([loginPage.log.assign, loginPage.log.fetch.length], [[`${LOGIN}?page=nakara-oss-en&n=${stored.n}`], 0], pathname);
  }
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
  for (const target of ['http://checkout.tebex.io/x', 'https://evil.example/x', 'https://tebex.io.evil.example/x', 'https://eviltebex.io/x']) {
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
test('pageshow from cache while a request is pending re-enables the buttons', () => {
  const s = setup({ setTimeout: () => 1, clearTimeout() {}, fetch: () => new Promise(() => {}) });
  buyAndPay(s, 0);
  assert.deepEqual([disabledOf(s), s.status.textContent], [[true, true, true], WAIT]);
  s.dispatch('pageshow', { persisted: true });
  assert.deepEqual([disabledOf(s), s.status.textContent], [[false, false, false], '']);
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
  for (const target of ['http://checkout.tebex.io/x', 'https://evil.example/x', 'https://eviltebex.io/x']) {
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
test('a buy click opens the dialog, resets the inputs and makes no request; close makes none either', () => {
  const s = setup({ fetch: () => { throw new Error('fetch must not run'); } });
  for (let index = 0; index < PACKS.length; index++) {
    s.listingName.value = 'old name';
    s.listingLink.value = 'https://old.example/server';
    s.buttons[index].click();
    assert.deepEqual([s.dialog.open, s.listingName.value, s.listingLink.value, s.listing.hidden, s.link.hidden],
      [true, '', '', index === 0, index < 2], `pack ${PACKS[index]}`);
    s.listingName.value = 'old name';
    s.listingLink.value = 'https://old.example/server';
    s.close.click();
    assert.equal(s.dialog.open, false);
  }
  assert.deepEqual([s.log.fetch, s.log.store, s.log.assign, s.log.replace], [[], [], [], []]);
});
test('an invalid server link keeps the dialog open and marks the field with an alert', () => {
  for (const page of PAGE_IDS) {
    for (const action of ['role', 'pay']) {
      const s = setup({ page, fetch: () => { throw new Error('fetch must not run'); } });
      s.buttons[2].click();
      s.listingName.value = 'Ada';
      s.listingLink.value = 'http://example.test/server';
      s[action].click();
      assert.deepEqual([s.dialog.open, s.linkError.hidden, s.listingLink.getAttribute('aria-invalid'),
        s.listingLink.getAttribute('aria-describedby'), s.listingLink.focused], [true, false, 'true', 'listing-link-error', 1], `${page} ${action}`);
      assert.deepEqual([s.log.fetch, s.log.assign, s.log.replace, s.store.has(LOGIN_KEY), s.status.textContent],
        [[], [], [], false, ''], `${page} ${action}`);
    }
  }
});
test('typing in the link field or reopening the dialog clears the link error', () => {
  const s = setup({ fetch: () => { throw new Error('fetch must not run'); } });
  s.buttons[2].click();
  s.listingLink.value = 'not a link';
  s.pay.click();
  assert.equal(s.linkError.hidden, false);
  s.listingLink.value = 'https://example.test/server';
  s.listingLink.dispatch('input');
  assert.deepEqual([s.linkError.hidden, s.listingLink.getAttribute('aria-invalid'), s.listingLink.getAttribute('aria-describedby')],
    [true, null, null]);
  s.listingLink.value = 'ftp://example.test/server';
  s.pay.click();
  assert.equal(s.linkError.hidden, false);
  s.close.click();
  s.buttons[2].click();
  assert.deepEqual([s.linkError.hidden, s.listingLink.getAttribute('aria-invalid'), s.listingLink.getAttribute('aria-describedby'),
    s.listingName.value, s.listingLink.value, s.dialog.open], [true, null, null, '', '', true]);
});
test('just pay sends custom for each pack and drops blank names and links', async () => {
  const cases = [
    [0, 'Name', 'https://example.test/server', { source: 'nakara-oss' }],
    [1, '  Alice  ', 'https://example.test/server', { source: 'nakara-oss', name: 'Alice' }],
    [2, 'Server', 'https://example.test/server', { source: 'nakara-oss', name: 'Server', link: 'https://example.test/server' }],
    [2, '   ', '', { source: 'nakara-oss' }],
  ];
  for (const [index, name, link, custom] of cases) {
    const authUrl = 'https://checkout.tebex.io/auth/1';
    const s = setup({
      fetch(url, options) {
        if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
        if (url === AUTH) return res([{ url: authUrl }]);
        return Promise.reject(new Error(`unexpected ${url}`));
      },
    });
    s.buttons[index].click();
    s.listingName.value = name;
    s.listingLink.value = link;
    s.pay.click();
    await flush();
    assert.deepEqual(JSON.parse(s.log.fetch[0].options.body).custom, custom, `${PACKS[index]} ${name}`);
    assert.deepEqual([s.log.fetch.length, s.log.assign, s.store.has(LOGIN_KEY), s.store.has(DONE_KEY)],
      [2, [authUrl], false, false]);
  }
});
test('the role button stores a login token and redirects without contacting Tebex', () => {
  for (const page of PAGE_IDS) {
    const s = setup({ page, fetch: () => { throw new Error('fetch must not run'); } });
    s.buttons[2].click();
    s.listingName.value = '  Ada  ';
    s.listingLink.value = 'https://example.test/server';
    s.role.click();
    assert.equal(s.dialog.open, false);
    const stored = JSON.parse(s.store.get(LOGIN_KEY));
    assert.deepEqual(Object.keys(stored).sort(), ['link', 'n', 'name', 'pack']);
    assert.match(stored.n, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual([stored.pack, stored.name, stored.link], ['7915515', 'Ada', 'https://example.test/server']);
    assert.deepEqual(s.log.assign, [`${LOGIN}?page=${page}&n=${stored.n}`], page);
    assert.deepEqual([s.log.fetch.length, s.store.has(DONE_KEY)], [0, false], page);
  }
});
test('the role button fails without navigating when storage or data-login is bad', () => {
  const rows = [
    ['storage', { throwOnSet: true }],
    ['http login', { login: 'http://example.test/discord/start' }],
    ['bad login', { login: 'not a url' }],
  ];
  for (const [label, options] of rows) {
    const s = setup({ ...options, fetch: () => { throw new Error('fetch must not run'); } });
    s.buttons[0].click();
    s.role.click();
    assert.deepEqual([s.status.textContent, s.status.scrolls, s.log.assign, s.log.fetch],
      [MSG_LOGIN_FAIL, [{ block: 'center' }], [], []], label);
    assert.deepEqual(disabledOf(s), [false, false, false], label);
    assert.equal(s.store.has(LOGIN_KEY), false, label);
    assert.equal(s.dialog.open, false, label);
  }
});
test('a matching login fragment sends the claim and stored listing to Tebex', async () => {
  const authUrl = 'https://checkout.tebex.io/auth/2';
  const store = new Map([[LOGIN_KEY, JSON.stringify({ n: N, pack: '7915515', name: '  Ada  ', link: 'https://example.test/server' })]]);
  const s = setup({
    store,
    hash: hashOf({ support: 'ok', n: N, claim: CLAIM, name: 'Discord Ada' }),
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res([{ url: authUrl }]);
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  assert.deepEqual([s.status.textContent, s.log.replaceState], [MSG_ROLE.replace('{name}', 'Discord Ada'), [PAGE]]);
  assert.equal(store.has(LOGIN_KEY), false);
  await flush();
  const body = JSON.parse(s.log.fetch[0].options.body);
  assert.deepEqual(body.custom, { source: 'nakara-oss', claim: CLAIM, name: 'Ada', link: 'https://example.test/server' });
  assert.equal(body.complete_url, `${PAGE}?support=done`);
  assert.deepEqual(s.log.assign, [authUrl]);
});
test('bad login fragments show the right text without a request', () => {
  const rows = [
    ['wrong n', { n: N }, { support: 'ok', n: OTHER_N, claim: CLAIM, name: 'X' }, MSG_LOST, [{ block: 'center' }]],
    ['no stored entry', null, { support: 'ok', n: N, claim: CLAIM, name: 'X' }, MSG_LOST, [{ block: 'center' }]],
    ['malformed claim', { n: N }, { support: 'ok', n: N, claim: 'bad', name: 'X' }, MSG_LOGIN_FAIL, [{ block: 'center' }]],
    ['claim text before', { n: N }, { support: 'ok', n: N, claim: `x${CLAIM}`, name: 'X' }, MSG_LOGIN_FAIL, [{ block: 'center' }]],
    ['claim text after', { n: N }, { support: 'ok', n: N, claim: `${CLAIM}x`, name: 'X' }, MSG_LOGIN_FAIL, [{ block: 'center' }]],
    ['cancel matching n', { n: N }, { support: 'cancel', n: N }, MSG_CANCEL, [{ block: 'center' }]],
    ['cancel with another n', { n: N }, { support: 'cancel', n: OTHER_N }, MSG_CANCEL, [{ block: 'center' }]],
    ['cancel with no entry', null, { support: 'cancel', n: N }, MSG_CANCEL, [{ block: 'center' }]],
    ['error matching n', { n: N }, { support: 'error', n: N }, MSG_LOGIN_FAIL, [{ block: 'center' }]],
    ['error with another n', { n: N }, { support: 'error', n: OTHER_N }, MSG_LOGIN_FAIL, [{ block: 'center' }]],
    ['error with no entry', null, { support: 'error', n: N }, MSG_LOGIN_FAIL, [{ block: 'center' }]],
  ];
  for (const [label, login, fragment, text, scrolls] of rows) {
    const store = new Map();
    if (login) store.set(LOGIN_KEY, JSON.stringify({ ...login, pack: '7915515', name: 'Ada', link: '' }));
    const s = setup({ store, hash: hashOf(fragment), fetch: () => { throw new Error('fetch must not run'); } });
    assert.deepEqual([s.status.textContent, s.status.scrolls, s.log.replaceState, s.log.fetch.length, disabledOf(s), store.has(LOGIN_KEY)],
      [text, scrolls, [PAGE], 0, [false, false, false], false], label);
  }
});
test('a stored login entry with an http link drops the link and one with an unknown pack is refused', async () => {
  const authUrl = 'https://checkout.tebex.io/auth/stored';
  const store = new Map([[LOGIN_KEY, JSON.stringify({ n: N, pack: '7915515', name: 'Ada', link: 'http://example.test/server' })]]);
  const s = setup({
    store,
    hash: hashOf({ support: 'ok', n: N, claim: CLAIM, name: 'Discord Ada' }),
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res([{ url: authUrl }]);
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  await flush();
  assert.deepEqual(JSON.parse(s.log.fetch[0].options.body).custom, { source: 'nakara-oss', claim: CLAIM, name: 'Ada' });
  assert.deepEqual([s.status.textContent, s.log.assign], [MSG_ROLE.replace('{name}', 'Discord Ada'), [authUrl]]);
  const unknown = setup({
    store: new Map([[LOGIN_KEY, JSON.stringify({ n: N, pack: '9999999', name: 'Ada', link: '' })]]),
    hash: hashOf({ support: 'ok', n: N, claim: CLAIM, name: 'X' }),
    fetch: () => { throw new Error('fetch must not run'); },
  });
  assert.deepEqual([unknown.status.textContent, unknown.log.fetch, disabledOf(unknown), unknown.store.has(LOGIN_KEY)],
    [MSG_LOST, [], [false, false, false], false]);
});
test('role clicks use crypto.getRandomValues and give different n each time', () => {
  const calls = [];
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => i * 7 + 3);
  const cryptoStub = {
    getRandomValues(out) {
      calls.push(out.length);
      for (let i = 0; i < out.length; i++) out[i] = bytes[i];
      return out;
    },
  };
  const derived = setup({ crypto: cryptoStub });
  derived.buttons[0].click();
  derived.role.click();
  const n1 = JSON.parse(derived.store.get(LOGIN_KEY)).n;
  assert.deepEqual(calls, [32]);
  assert.equal(n1, Buffer.from(bytes).toString('base64url'));
  const s = setup();
  s.buttons[0].click();
  s.role.click();
  const first = JSON.parse(s.store.get(LOGIN_KEY)).n;
  s.buttons[0].click();
  s.role.click();
  const second = JSON.parse(s.store.get(LOGIN_KEY)).n;
  assert.notEqual(first, second);
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.match(second, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(s.log.assign, [`${LOGIN}?page=nakara-oss-th&n=${first}`, `${LOGIN}?page=nakara-oss-th&n=${second}`]);
});
test('a Discord name containing HTML stays plain text and is cut to 60 characters', async () => {
  const raw = `<b onmouseover="x">${'x'.repeat(80)}`;
  const expected = raw.slice(0, 60);
  const payUrl = 'https://checkout.tebex.io/pay/html';
  const store = new Map([[LOGIN_KEY, JSON.stringify({ n: N, pack: '7915513', name: '', link: '' })]]);
  const s = setup({
    store,
    hash: hashOf({ support: 'ok', n: N, claim: CLAIM, name: raw }),
    fetch: checkoutFetch(payUrl),
  });
  assert.equal(s.status.textContent, MSG_ROLE.replace('{name}', expected));
  await flush();
  assert.deepEqual([store.get(DONE_KEY), s.log.replace], [expected, [payUrl]]);
  const done = setup({ store, search: '?support=done', fetch: () => { throw new Error('fetch must not run'); } });
  assert.deepEqual([done.doneRole.hidden, done.donePlain.hidden, done.doneName.textContent], [false, true, expected]);
  assert.ok(expected.includes('<b onmouseover=') && expected.length === 60);
});
test('a Discord name is cut to 60 code points without splitting characters', async () => {
  const raw = '😀'.repeat(61), expected = '😀'.repeat(60);
  const payUrl = 'https://checkout.tebex.io/pay/points';
  const store = new Map([[LOGIN_KEY, JSON.stringify({ n: N, pack: '7915513', name: '', link: '' })]]);
  const s = setup({
    store,
    hash: hashOf({ support: 'ok', n: N, claim: CLAIM, name: raw }),
    fetch: checkoutFetch(payUrl),
  });
  assert.equal(s.status.textContent, MSG_ROLE.replace('{name}', expected));
  await flush();
  assert.deepEqual([store.get(DONE_KEY), s.log.replace], [expected, [payUrl]]);
  assert.ok(expected.length === 120 && raw.slice(0, 60) !== expected);
});
test('the whole role path shows the role name once, then plain on a second done visit', async () => {
  const store = new Map();
  const loginPage = setup({ store, fetch: () => { throw new Error('fetch must not run'); } });
  loginPage.buttons[2].click();
  loginPage.listingName.value = ' Ada ';
  loginPage.listingLink.value = 'https://example.test/server';
  loginPage.role.click();
  const n = JSON.parse(store.get(LOGIN_KEY)).n;
  assert.deepEqual([loginPage.log.fetch.length, store.has(LOGIN_KEY)], [0, true]);
  const authUrl = 'https://checkout.tebex.io/auth/role';
  const fragmentPage = setup({
    store,
    hash: hashOf({ support: 'ok', n, claim: CLAIM, name: 'Discord Ada' }),
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res([{ url: authUrl }]);
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  await flush();
  assert.deepEqual([fragmentPage.status.textContent, fragmentPage.log.fetch.map((call) => call.options.method), fragmentPage.log.assign, store.has(LOGIN_KEY)],
    [MSG_ROLE.replace('{name}', 'Discord Ada'), ['POST', 'GET'], [authUrl], false]);
  const payUrl = 'https://checkout.tebex.io/pay/role';
  const returnPage = setup({ store, search: '?support=return', fetch: checkoutFetch(payUrl) });
  await flush();
  assert.deepEqual([store.get(DONE_KEY), store.has(KEY), returnPage.log.replace], ['Discord Ada', false, [payUrl]]);
  const donePage = setup({ store, search: '?support=done', fetch: () => { throw new Error('fetch must not run'); } });
  assert.deepEqual([donePage.done.hidden, donePage.doneRole.hidden, donePage.donePlain.hidden, donePage.doneName.textContent, store.has(DONE_KEY)],
    [false, false, true, 'Discord Ada', false]);
  const secondDone = setup({ store, search: '?support=done', fetch: () => { throw new Error('fetch must not run'); } });
  assert.deepEqual([secondDone.done.hidden, secondDone.doneRole.hidden, secondDone.donePlain.hidden, store.size],
    [false, true, false, 0]);
});
test('just pay after an unfinished role path ends in the plain done text', async () => {
  const store = new Map([
    [KEY, JSON.stringify({ ident: IDENT, pack: '7915513', discord: 'Old Role' })],
    [DONE_KEY, 'Old Role'],
  ]);
  const authUrl = 'https://checkout.tebex.io/auth/old';
  const payPage = setup({
    store,
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res([{ url: authUrl }]);
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  buyAndPay(payPage, 0);
  await flush();
  assert.deepEqual([store.has(DONE_KEY), store.get(KEY), payPage.log.assign],
    [false, JSON.stringify({ ident: IDENT, pack: '7915513' }), [authUrl]]);
  const payUrl = 'https://checkout.tebex.io/pay/plain';
  const returnPage = setup({ store, search: '?support=return', fetch: checkoutFetch(payUrl) });
  await flush();
  assert.equal(store.has(DONE_KEY), false);
  const donePage = setup({ store, search: '?support=done', fetch: () => { throw new Error('fetch must not run'); } });
  assert.deepEqual([donePage.done.hidden, donePage.doneRole.hidden, donePage.donePlain.hidden, donePage.doneName.textContent, store.size],
    [false, true, false, '', 0]);
});
test('a sessionStorage failure while saving the done name does not stop the checkout', async () => {
  const payUrl = 'https://checkout.tebex.io/pay/storefail';
  const store = new Map([[LOGIN_KEY, JSON.stringify({ n: N, pack: '7915513', name: '', link: '' })]]);
  const s = setup({
    store,
    hash: hashOf({ support: 'ok', n: N, claim: CLAIM, name: 'Discord Ada' }),
    throwOnSet: (key) => key === DONE_KEY,
    fetch(url, options) {
      if (url === API && options.method === 'POST') return res({ data: { ident: IDENT } });
      if (url === AUTH) return res([]);
      if (url === `${API}/${IDENT}`) return res({ data: { packages: [{ id: 7915513 }], links: { checkout: payUrl } } });
      return Promise.reject(new Error(`unexpected ${url}`));
    },
  });
  await flush();
  assert.equal(s.log.store.some((call) => call[0] === 'set' && call[1] === DONE_KEY), true);
  assert.deepEqual([s.log.replace, s.status.textContent, store.has(KEY), store.has(DONE_KEY)],
    [[payUrl], MSG_ROLE.replace('{name}', 'Discord Ada'), false, false]);
});
test('closed shop removes the login fragment and does nothing else', () => {
  const store = new Map([[LOGIN_KEY, JSON.stringify({ n: N, pack: '7915513', name: '', link: '' })]]);
  const s = setup({
    store, open: false, hash: hashOf({ support: 'ok', n: N, claim: CLAIM, name: 'X' }),
    fetch: () => { throw new Error('fetch must not run'); },
  });
  assert.deepEqual([s.log.replaceState, s.status.textContent, s.closed.hidden, disabledOf(s), s.log.fetch.length, s.log.listeners.length, s.log.store.length, store.has(LOGIN_KEY)],
    [[PAGE], '', false, [true, true, true], 0, 0, 0, true]);
});
test('both support pages expose the login attributes, dialog fields and messages', () => {
  const meta = [
    {
      path: '../../../site/support/index.html', page: 'nakara-oss-th',
      role: 'จะให้ยศกับ {name} กำลังพาไปหน้า Tebex',
      cancel: 'ยังไม่ได้เชื่อม Discord เลือกแพ็กเพื่อลองใหม่ หรือจ่ายอย่างเดียวก็ได้',
      loginFail: 'เชื่อม Discord ไม่สำเร็จ ยังไม่มีการเก็บเงิน ลองใหม่ หรือจ่ายอย่างเดียวก็ได้',
      contact: 'หน้านี้ติดต่อ Tebex เมื่อคุณซื้อ และติดต่อบอทของเรากับ Discord เมื่อคุณเลือกรับยศ',
    },
    {
      path: '../../../site/en/support/index.html', page: 'nakara-oss-en',
      role: 'The role goes to {name}. Taking you to Tebex',
      cancel: 'Discord is not connected. Choose a pack to try again, or just pay',
      loginFail: 'We could not connect Discord. You have not been charged. Try again, or just pay',
      contact: 'This page contacts Tebex when you buy, and our bot and Discord when you choose the role',
    },
  ];
  for (const { path, page, role, cancel, loginFail, contact } of meta) {
    const html = readFileSync(new URL(path, import.meta.url), 'utf8');
    const mainTag = /<main\b[^>]*\bid="support"[^>]*>/.exec(html)?.[0];
    assert.ok(mainTag, 'missing #support');
    const attr = (tag, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
    assert.equal(attr(mainTag, 'data-login'), 'https://works-bot-edge-318165068499.us-central1.run.app/support/discord/start');
    assert.deepEqual([attr(mainTag, 'data-page'), attr(mainTag, 'data-msg-role'), attr(mainTag, 'data-msg-cancel'), attr(mainTag, 'data-msg-login-fail')],
      [page, role, cancel, loginFail]);
    assert.ok(role.includes('{name}'));
    assert.ok(html.includes(contact), 'contact line');
    const dialog = /<dialog\b[^>]*\bid="support-ask"[^>]*>[\s\S]*?<\/dialog>/.exec(html)?.[0];
    assert.ok(dialog, 'missing dialog');
    for (const marker of ['data-ask-role', 'data-ask-pay', 'data-ask-close', 'data-ask-listing', 'data-ask-link']) {
      assert.match(dialog, new RegExp(`\\b${marker}\\b`), marker);
    }
    for (const field of ['id="support-listing-name"', 'name="listing-name"', 'id="support-listing-link"', 'name="listing-link"']) {
      assert.ok(dialog.includes(field), field);
    }
    const packButtons = [...html.matchAll(/<button\b[^>]*\bdata-pack="(\d+)"[^>]*>/g)].map((match) => match[0]);
    assert.deepEqual(packButtons.map((tag) => attr(tag, 'data-listing') || ''), ['', 'name', 'server']);
  }
});
test('both support pages include the lost message, link error and role fallback sentence', () => {
  const meta = [
    { path: '../../../site/support/index.html',
      lost: 'เชื่อม Discord แล้ว แต่แท็บนี้ไม่มีแพ็กที่คุณเลือกไว้ เลือกแพ็กอีกครั้ง',
      error: 'ลิงก์ต้องขึ้นต้นด้วย https://',
      fallback: 'ถ้ายังไม่ได้ยศ เข้า <a href="https://discord.gg/eZ8CNrGe2b">Discord</a> กดปุ่ม "รับยศ" แล้วใส่เลขรายการในใบเสร็จ',
      roleHasSpan: false },
    { path: '../../../site/en/support/index.html',
      lost: 'Discord is connected, but this tab does not have the pack you chose. Choose a pack again',
      error: 'The link must start with https://',
      fallback: 'If the role has not arrived, join our <a href="https://discord.gg/eZ8CNrGe2b">Discord</a>, press the "<span lang="th">รับยศ</span>" (Get role) button and enter the transaction ID from the receipt.',
      roleHasSpan: true },
  ];
  for (const { path, lost, error, fallback, roleHasSpan } of meta) {
    const html = readFileSync(new URL(path, import.meta.url), 'utf8');
    const mainTag = /<main\b[^>]*\bid="support"[^>]*>/.exec(html)?.[0];
    assert.ok(mainTag, 'missing #support');
    assert.equal(/\bdata-msg-lost="([^"]*)"/.exec(mainTag)?.[1], lost, path);
    const dialog = /<dialog\b[^>]*\bid="support-ask"[^>]*>[\s\S]*?<\/dialog>/.exec(html)?.[0];
    assert.ok(dialog, 'missing dialog');
    const linkInputAt = dialog.indexOf('name="listing-link"');
    const errorTag = /<p\b[^>]*\bid="listing-link-error"[^>]*>([\s\S]*?)<\/p>/.exec(dialog);
    assert.ok(errorTag, 'missing link error');
    assert.ok(linkInputAt !== -1 && dialog.indexOf('id="listing-link-error"') > linkInputAt, 'link error below input');
    assert.match(errorTag[0], /\bdata-ask-link-error\b/);
    assert.match(errorTag[0], /\brole="alert"/);
    assert.match(errorTag[0], /\bhidden\b/);
    assert.equal(errorTag[1], error);
    const roleP = /<p\b[^>]*\bdata-done-role[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1];
    assert.ok(roleP, 'missing done role paragraph');
    assert.ok(roleP.endsWith(fallback), roleP);
    assert.equal(roleP.includes('<span lang="th">รับยศ</span>'), roleHasSpan);
  }
});
