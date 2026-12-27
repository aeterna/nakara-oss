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
function setup({ store = new Map(), search = '', open = true, fetch: fetchImpl } = {}) {
  const log = { fetch: [], assign: [], replace: [], replaceState: [], store: [], listeners: [] };
  const closed = { hidden: false }, status = { hidden: true, textContent: '' }, done = { hidden: true };
  const buttons = PACKS.map((id) => ({
    id, disabled: true, listeners: {},
    getAttribute(name) { return name === 'data-pack' ? id : null; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    click() { for (const fn of this.listeners.click || []) fn({}); },
  }));
  const attrs = { 'data-support-open': String(open), 'data-token': TOKEN, 'data-source': 'nakara-oss', 'data-msg-wait': WAIT, 'data-msg-fail': FAIL };
  const main = { getAttribute(name) { return name in attrs ? attrs[name] : null; },
    querySelector(sel) { return sel === '[data-support-closed]' ? closed : null; },
    querySelectorAll(sel) { return sel === 'button[data-pack]' ? buttons : []; } };
  const listeners = {};
  const sandbox = {
    document: { getElementById(id) { return { support: main, 'support-status': status, 'support-done': done }[id] || null; } },
    location: { origin: 'https://aeterna.github.io', pathname: '/support/', search, assign(url) { log.assign.push(url); }, replace(url) { log.replace.push(url); } },
    history: { replaceState(state, title, url) { log.replaceState.push(url); } },
    sessionStorage: {
      getItem(k) { log.store.push(['get', k]); return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { log.store.push(['set', k, v]); store.set(k, String(v)); },
      removeItem(k) { log.store.push(['remove', k]); store.delete(k); },
    },
    fetch(url, options) { log.fetch.push({ url, options }); return fetchImpl(url, options); },
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    addEventListener(type, fn) { log.listeners.push(type); (listeners[type] ||= []).push(fn); },
    console: { log() {}, warn() {}, error() {} },
  };
  vm.runInNewContext(SCRIPT, sandbox);
  return { closed, status, done, buttons, log, store,
    dispatch(type, event) { for (const fn of listeners[type] || []) fn(event); } };
}
test('closed support page does nothing', () => {
  const s = setup({ open: false, fetch: () => { throw new Error('fetch must not run'); } });
  assert.equal(s.closed.hidden, false);
  assert.deepEqual(disabledOf(s), [true, true, true]);
  assert.deepEqual([s.status.hidden, s.done.hidden, s.log.listeners.length, s.log.store.length, s.log.fetch.length], [true, true, 0, 0, 0]);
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
  first.buttons[0].click();
  assert.deepEqual([disabledOf(first), first.status.hidden, first.status.textContent], [[true, true, true], false, WAIT]);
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
  assert.deepEqual([disabledOf(back), back.status.hidden, back.status.textContent], [[true, true, true], false, WAIT]);
  await flush();
  assert.deepEqual(back.log.fetch.map((call) => call.url), [`${API}/${IDENT}`, PACKAGES]);
  assert.deepEqual([back.log.replaceState, methods(back), store.size, back.log.replace, back.log.assign.length], [[PAGE], ['GET', 'POST'], 0, [payUrl], 0]);
});
test('?support=return re-enables buttons when the basket fails', async () => {
  const store = new Map([[KEY, JSON.stringify({ ident: IDENT, pack: '7915513' })]]);
  const s = setup({ store, search: '?support=return', fetch: () => res({}, 500) });
  assert.deepEqual([disabledOf(s), s.status.hidden, s.status.textContent], [[true, true, true], false, WAIT]);
  await flush();
  assert.deepEqual([disabledOf(s), s.status.hidden, s.status.textContent, store.size], [[false, false, false], false, FAIL, 0]);
});
test('?support=return without a stored basket shows the failure text', () => {
  const s = setup({ search: '?support=return' });
  assert.deepEqual([s.log.replaceState, s.status.hidden, s.status.textContent, disabledOf(s), s.log.fetch.length], [[PAGE], false, FAIL, [false, false, false], 0]);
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
  s.buttons[1].click();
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
  s.buttons[0].click();
  await flush();
  assert.deepEqual([s.status.hidden, s.status.textContent, disabledOf(s)], [false, FAIL, [false, false, false]]);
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
    s.buttons[0].click();
    await flush();
    assert.deepEqual([s.status.textContent, disabledOf(s), s.log.assign.length, s.log.replace.length, s.store.size], [FAIL, [false, false, false], 0, 0, 0], target);
  }
});
test('non-2xx answer fails and re-enables the buttons', async () => {
  const s = setup({ fetch: () => res({ error: 'down' }, 503) });
  s.buttons[2].click();
  await flush();
  assert.deepEqual([s.status.hidden, s.status.textContent, disabledOf(s)], [false, FAIL, [false, false, false]]);
  assert.deepEqual([s.log.store.filter((call) => call[0] === 'set').length, s.log.assign.length + s.log.replace.length], [0, 0]);
});
test('pageshow from cache re-enables buttons and hides the status', async () => {
  const s = setup({ fetch: () => res({}, 500) });
  s.buttons[0].click();
  await flush();
  s.dispatch('pageshow', { persisted: true });
  assert.deepEqual([disabledOf(s), s.status.hidden], [[false, false, false], true]);
});
test('?support=done shows the done text and clears storage', () => {
  const store = new Map([[KEY, JSON.stringify({ ident: IDENT, pack: '7915513' })]]);
  const s = setup({ store, search: '?support=done' });
  assert.deepEqual([s.log.replaceState, store.size, s.done.hidden, s.status.hidden, s.closed.hidden], [[PAGE], 0, false, true, true]);
});
test('support pages ship closed with the same packs, prices, noindex and no donate wording', () => {
  const meta = { 7915513: ['Supporter', '$4.99'], 7915514: ['Supporter Plus', '$9.99'], 7915515: ['Server Supporter', '$19.99'] };
  const pages = ['../../../site/support/index.html', '../../../site/en/support/index.html'].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'));
  for (const html of pages) {
    assert.match(html, /<main\b[^>]*\bid="support"[^>]*\bdata-support-open="false"/);
    assert.match(html, /<meta name="robots" content="noindex">/);
    const tags = [...html.matchAll(/<button\b[^>]*>/g)].map((match) => match[0]);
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
    assert.doesNotMatch(html, /application\/ld\+json|<script(?![^>]*\bsrc=)/i);
  }
});
