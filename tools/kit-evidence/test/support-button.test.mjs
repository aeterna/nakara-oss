import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../site');
const SCRIPT = readFileSync(join(SITE, 'support-fx.js'), 'utf8');
const PAGES = readdirSync(SITE, { recursive: true }).map(String).filter((name) => name.endsWith('index.html')).sort();
const read = (name) => readFileSync(join(SITE, name), 'utf8');
const isEnglish = (name) => name.startsWith('en/');
const supportOf = (name) => join(SITE, isEnglish(name) ? 'en/support/index.html' : 'support/index.html');

/** Every rule with its selector and the at-rules around it. */
function rules(css) {
  const out = [], stack = [];
  let text = '';
  for (const char of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (char === '{') { stack.push(text.trim()); text = ''; }
    else if (char === '}') { const selector = stack.pop(); out.push({ selector, body: text, around: [...stack] }); text = ''; }
    else text += char;
  }
  return out;
}

/** Selectors of repeating motion that is not the support button's, or that ignores reduced motion. The older
    scan lane (.anim, flow.js) has its own rules and is left out. */
const badLoops = (css) => rules(css).filter(({ selector, body, around }) => /\binfinite\b/.test(body)
  && !/^\.anim /.test(selector) && !(selector.split(/,(?![^(]*\))/).every((part) => /^(?:\.sup-btn|\.btn\[data-pack\])/.test(part.trim()))
    && around.some((rule) => /prefers-reduced-motion:\s*no-preference/.test(rule)))).map(({ selector }) => selector);

test('every page has one support button in its header, in its own language', () => {
  assert.ok(PAGES.length >= 20, `only ${PAGES.length} pages found`);
  for (const name of PAGES) {
    const html = read(name);
    const found = [...html.matchAll(/<a class="sup-btn"([^>]*)>([\s\S]*?)<\/a>/g)];
    assert.equal(found.length, 1, `${name}: ${found.length} support buttons`);
    assert.ok(html.match(/<header[\s\S]*?<\/header>/)[0].includes(found[0][0]), `${name}: the button is outside the header`);
    assert.equal(found[0][2].replace(/<[^>]*>/g, '').trim(), isEnglish(name) ? 'Support' : 'สนับสนุน', `${name}: label`);
    const target = resolve(SITE, dirname(name), found[0][1].match(/href="([^"]*)"/)[1], 'index.html');
    assert.equal(relative(SITE, target), relative(SITE, supportOf(name)), `${name}: link`);
    assert.equal(/aria-current="page"/.test(found[0][1]), join(SITE, name) === supportOf(name), `${name}: aria-current`);
  }
});

test('every page loads support-fx.js once, deferred', () => {
  for (const name of PAGES) {
    const tags = read(name).match(/<script[^>]*support-fx\.js[^>]*>/g) ?? [];
    assert.equal(tags.length, 1, `${name}: ${tags.length} script tags`);
    assert.match(tags[0], /\sdefer\b/, `${name}: not deferred`);
    const file = resolve(SITE, dirname(name), tags[0].match(/src="([^"]*)"/)[1]);
    assert.ok(file === join(SITE, 'support-fx.js') && existsSync(file), `${name}: ${tags[0]}`);
  }
});

test('of the support styles only the buttons repeat, and never with reduced motion', () => {
  const css = read('styles.css');
  assert.ok(rules(css).some(({ body }) => /\binfinite\b/.test(body)), 'no repeating rule found: the check reads nothing');
  assert.deepEqual(badLoops(css), []);
  const ok = '@media(prefers-reduced-motion:no-preference){.sup-btn .lid{animation:a 1s infinite}}';
  assert.deepEqual(badLoops(ok), []);
  assert.deepEqual(badLoops(ok.replace('.sup-btn .lid', '.lane')), ['.lane']);
  assert.deepEqual(badLoops(ok.replace('.sup-btn .lid', '.sup-btn,.lane')), ['.sup-btn,.lane']);
  assert.deepEqual(badLoops('.sup-btn{animation:a 1s infinite}'), ['.sup-btn']);
});

const packsOf = (html) => [...html.matchAll(/<h3>([^<]*)<\/h3>\s*<p><strong>([^<]*)<\/strong>/g)].map((m) => [m[1], m[2]]);
const tabsOf = (html) => [...html.matchAll(/<button type="button" data-name="([^"]*)" data-price="([^"]*)" aria-pressed="([^"]*)">([^<]*)</g)];

test('the ticket names the same packs as the cards and starts on the first', () => {
  for (const name of ['support/index.html', 'en/support/index.html']) {
    const html = read(name), packs = packsOf(html), tabs = tabsOf(html);
    assert.equal(packs.length, 3, `${name}: packs`);
    assert.deepEqual(tabs.map((m) => [m[1], m[2]]), packs, name);
    assert.deepEqual(tabs.map((m) => m[4]), packs.map((pack) => pack[0]), name);
    assert.deepEqual(tabs.map((m) => m[3]), ['true', 'false', 'false'], name);
    const [, yes, no] = html.match(/<div class="tk" data-on="0" data-yes="([^"]+)" data-no="([^"]+)"/);
    assert.deepEqual([...html.matchAll(/<div class="tk-row( is-in)?"[\s\S]*?<span class="sr">([^<]*)</g)].map((m) => [Boolean(m[1]), m[2]]),
      [[true, yes], [false, no], [false, no]], name);
    const head = html.match(/<div class="tk-head"><span data-role>([^<]*)<\/span><span data-price>([^<]*)</);
    assert.deepEqual([head[1], head[2]], packs[0], name);
  }
});

test('each ticket row is something the cards of the ticked packs promise, and no other card does', () => {
  const words = { 'support/index.html': ['ยศ', 'ชื่อ', 'ลิงก์'], 'en/support/index.html': ['role', 'name', 'link'] };
  for (const [name, keys] of Object.entries(words)) {
    const html = read(name);
    const rows = [...html.matchAll(/<span class="sr">[^<]*<\/span><b>([\s\S]*?)<\/b>/g)].map((m) => m[1].replace(/<[^>]*>/g, ''));
    const cards = [...html.matchAll(/<article class="card">[\s\S]*?<ul>([\s\S]*?)<\/ul>/g)].map((m) => m[1].replace(/<[^>]*>/g, ''));
    assert.deepEqual([rows.length, cards.length], [3, 3], name);
    keys.forEach((key, row) => {
      assert.ok(rows[row].includes(key), `${name}: row ${row + 1} does not say ${key}`);
      cards.forEach((card, pack) => assert.equal(card.includes(key), row <= pack, `${name}: pack ${pack + 1}, ${key}`));
    });
    assert.match(html, /<div class="tk-tabs" hidden>/, `${name}: without the script the tabs would do nothing`);
  }
});

/** A small page: a menu button, three pack cards and the ticket. */
function page({ reduced = false } = {}) {
  const made = [], timers = [];
  const element = (extra = {}) => {
    const classes = new Set(), props = new Map(), listeners = {}, attrs = {};
    return Object.assign({
      attrs, props, classes, dataset: {}, textContent: '', children: [],
      classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
      style: { setProperty: (key, value) => props.set(key, value), removeProperty: (key) => props.delete(key) },
      setAttribute(key, value) { attrs[key] = value; },
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      fire(type, event = {}) { for (const fn of listeners[type] ?? []) fn(event); },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 40 }),
      matches: () => false, animate() {}, appendChild(child) { this.children.push(child); }, remove() { this.removed = true; },
      showPopover() { this.shown = true; }, querySelectorAll: () => [], querySelector: () => null,
    }, extra);
  };
  const cards = [0, 1, 2].map(() => element());
  const buys = cards.map((card) => element({ closest: () => card }));
  const link = element({ matches: (selector) => selector === 'a' });
  const tabs = [['A', '$1'], ['B', '$2'], ['C', '$3']].map(([name, price]) => element({ dataset: { name, price } }));
  const words = [0, 1, 2].map(() => element());
  const rows = words.map((word) => element({ querySelector: () => word }));
  const roles = [element(), element()], price = element();
  const ticket = element({
    dataset: { yes: 'in', no: 'out' }, querySelector: (selector) => (selector === '.tk-tabs' ? tabBar : price),
    querySelectorAll: (selector) => ({ '.tk-tabs button': tabs, '[data-role]': roles, '.tk-row': rows })[selector],
  });
  const tabBar = { hidden: true };
  const stage = element(), body = element();
  const document = {
    body, createElement: () => { const node = element({ style: {} }); made.push(node); return node; },
    querySelector: (selector) => ({ '.tk': ticket, '.tk-stage': stage })[selector],
    querySelectorAll: (selector) => (selector === '.btn[data-pack]' ? buys : [link, ...buys]),
  };
  vm.runInNewContext(SCRIPT, { document, window: { matchMedia: () => ({ matches: reduced }) }, setTimeout: (fn) => timers.push(fn), Math, String });
  const state = () => ({ on: ticket.dataset.on, role: roles[0].textContent, price: price.textContent,
    rows: rows.filter((row) => row.classes.has('is-in')).length, words: words.map((word) => word.textContent),
    card: cards.findIndex((card) => card.classes.has('is-on')), pressed: tabs.map((tab) => tab.attrs['aria-pressed']) });
  return { tabBar, cards, buys, link, tabs, stage, body, made, state, run: () => timers.splice(0).forEach((fn) => fn()) };
}

test('the ticket follows the tab, the pointer and the keyboard', () => {
  const p = page();
  assert.equal(p.tabBar.hidden, false);
  assert.deepEqual(p.state(), { on: '0', role: 'A', price: '$1', rows: 1, words: ['in', 'out', 'out'], card: 0, pressed: ['true', 'false', 'false'] });
  p.tabs[2].fire('click');
  assert.deepEqual(p.state(), { on: '2', role: 'C', price: '$3', rows: 3, words: ['in', 'in', 'in'], card: 2, pressed: ['false', 'false', 'true'] });
  p.cards[1].fire('pointerenter');
  assert.equal(p.state().rows, 2);
  p.cards[0].fire('focusin');
  assert.deepEqual([p.state().rows, p.state().role], [1, 'A']);
});

test('pieces leave the button above the dialog and are removed', () => {
  const p = page();
  p.buys[0].fire('click');
  assert.equal(p.body.children.length, 0, 'the layer must come after the dialog opens');
  p.run();
  const [layer] = p.body.children;
  assert.ok(layer.shown && layer.children.length === 16 && layer.attrs['aria-hidden'] === 'true');
  p.run();
  assert.equal(layer.removed, true);
  p.link.fire('pointerdown', { button: 2 });
  assert.equal(p.body.children.length, 1, 'only the main button counts');
  p.link.fire('pointerdown', { button: 0 });
  assert.equal(p.body.children.length, 2);
});

test('with reduced motion nothing moves, and the ticket still works', () => {
  const p = page({ reduced: true }), move = { pointerType: 'mouse', clientX: 90, clientY: 30 };
  p.buys[0].fire('click'); p.run(); p.link.fire('pointerdown', { button: 0 });
  p.link.fire('pointermove', move); p.stage.fire('pointermove', move);
  assert.deepEqual([p.made.length, p.link.props.size, p.stage.props.size], [0, 0, 0]);
  p.tabs[1].fire('click');
  assert.equal(p.state().rows, 2);
  const moving = page(); moving.link.fire('pointermove', move); moving.stage.fire('pointermove', move);
  assert.ok(moving.link.props.size > 0 && moving.stage.props.size > 0);
});
