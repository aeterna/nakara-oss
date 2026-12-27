#!/usr/bin/env node
// Downloads the pinned ESX and Qbox player class files into .cache/ and checks their SHA-256.
// The upstream source is GPL: it is read by the spec only and is never committed or shipped.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { download, explain } from './download.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PINS = join(HERE, 'pins.json');
const CACHE = join(HERE, '.cache');
const printPins = process.argv.includes('--print-pins');

const pins = JSON.parse(await readFile(PINS, 'utf8'));
if (!Array.isArray(pins) || pins.length === 0) {
  console.error('pins.json must be a non-empty array');
  process.exit(1);
}

const printed = [];
let failed = false;

for (const pin of pins) {
  const { framework, repo, tag, path, sha256 } = pin;
  if (!framework || !repo || !tag || !path || !sha256) {
    console.error(`pins.json entry needs framework, repo, tag, path and sha256: ${JSON.stringify(pin)}`);
    failed = true;
    continue;
  }

  const url = `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(tag)}/${path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
  const dest = join(CACHE, framework, tag, ...path.split('/'));

  let body;
  try {
    const res = await download(url);
    if (pin.optional === true && res.status === 404) {
      console.warn(`skip (optional, not in ${tag}): ${framework} ${tag} ${path}`);
      continue;
    }
    if (!res.body) throw new Error(`HTTP ${res.status}`);
    body = res.body;
  } catch (err) {
    console.error(`fetch failed: ${framework} ${tag} ${path}\n  ${url}\n  ${explain(err)}`);
    failed = true;
    continue;
  }

  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, body);

  const hash = createHash('sha256').update(body).digest('hex');
  if (printPins) {
    printed.push({ framework, tag, path, sha256: hash });
    console.log(`${framework} ${tag} ${path}\n  ${hash}`);
  } else if (sha256 === 'TODO') {
    console.warn(`warning: ${framework} ${tag} ${path} has no pinned hash yet (TODO); run --print-pins`);
  } else if (hash !== sha256) {
    console.error(`sha256 mismatch: ${framework} ${tag} ${path}\n  pins.json ${sha256}\n  downloaded ${hash}\n  ${url}`);
    failed = true;
  } else {
    console.log(`ok ${framework} ${tag} ${path}`);
  }
}

if (printPins) console.log(`\n${JSON.stringify(printed, null, 2)}`);
if (failed) process.exitCode = 1;
