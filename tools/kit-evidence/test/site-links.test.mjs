import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = resolve(fileURLToPath(new URL('../../../site', import.meta.url)));
const HOME_PAGES = new Set([join(SITE, 'index.html'), join(SITE, 'en', 'index.html')]);
const SCANNER_PAGES = [join(SITE, 'safety-scanner', 'index.html'), join(SITE, 'en', 'safety-scanner', 'index.html')];
const ATTR_RE = /\s(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ID_RE = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const rel = (path) => relative(SITE, path).split(sep).join('/');

function pagesUnder(dir) {
  const pages = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) pages.push(...pagesUnder(path));
    else if (entry.name === 'index.html') pages.push(path);
  }
  return pages;
}

function refs(html) {
  return [...html.matchAll(ATTR_RE)].map((match) => match[2] ?? match[3]);
}

function ids(html) {
  return [...html.matchAll(ID_RE)].map((match) => match[1] ?? match[2]);
}

function isExternal(ref) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref);
}

function splitRef(ref) {
  const hashAt = ref.indexOf('#');
  const beforeHash = hashAt === -1 ? ref : ref.slice(0, hashAt);
  const fragment = hashAt === -1 ? '' : ref.slice(hashAt + 1);
  const queryAt = beforeHash.indexOf('?');
  const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  return { path, fragment };
}

function resolveRef(page, ref) {
  const { path, fragment } = splitRef(ref);
  let target = path ? resolve(dirname(page), path) : page;
  if (target !== SITE && !target.startsWith(SITE + sep)) return null;
  if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
  else if (path.endsWith('/')) target = join(target, 'index.html');
  return { target, fragment };
}

test('non-home pages link to local files and ids without pointing at home trust or limits', () => {
  const idsByFile = new Map();
  const failures = [];
  for (const page of pagesUnder(SITE).filter((path) => !HOME_PAGES.has(path))) {
    const html = readFileSync(page, 'utf8');
    for (const ref of refs(html)) {
      if (isExternal(ref)) continue;
      const resolved = resolveRef(page, ref);
      if (!resolved) {
        failures.push(`${rel(page)}: ${ref} escapes site/`);
        continue;
      }
      const { target, fragment } = resolved;
      if (fragment && HOME_PAGES.has(target) && (fragment === 'trust' || fragment === 'limits')) {
        failures.push(`${rel(page)}: ${ref} points at home #${fragment}`);
        continue;
      }
      if (!existsSync(target) && target !== join(SITE, 'og.png')) {
        failures.push(`${rel(page)}: ${ref} -> missing ${rel(target)}`);
        continue;
      }
      if (!fragment || !target.endsWith('.html')) continue;
      if (!idsByFile.has(target)) idsByFile.set(target, new Set(ids(readFileSync(target, 'utf8'))));
      if (!idsByFile.get(target).has(fragment)) {
        failures.push(`${rel(page)}: ${ref} -> missing #${fragment} in ${rel(target)}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('safety scanner pages carry trust, limits and flow once and load flow.js', () => {
  const failures = [];
  for (const page of SCANNER_PAGES) {
    const html = readFileSync(page, 'utf8');
    const found = ids(html);
    for (const id of ['trust', 'limits', 'flow']) {
      const count = found.filter((value) => value === id).length;
      if (count !== 1) failures.push(`${rel(page)}: id="${id}" appears ${count} times`);
    }
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi)].map((match) => match[1] ?? match[2]);
    const loadsFlow = scripts.some((src) => {
      if (isExternal(src)) return false;
      const { path } = splitRef(src);
      return Boolean(path) && resolve(dirname(page), path) === join(SITE, 'flow.js');
    });
    if (!loadsFlow) failures.push(`${rel(page)}: does not load flow.js`);
  }
  assert.deepEqual(failures, []);
});
