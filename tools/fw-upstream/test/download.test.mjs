import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ATTEMPT_TIMEOUT_MS, download, explain } from '../download.mjs';

const TOOL = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = 'https://example.invalid/file.lua';
const answer = (status, body = 'x') => () => new Response(body, { status });
const reject = (message) => () => { throw new Error(message); };
const broken = () => new Response(new ReadableStream({ start(c) { c.error(new Error('cut off')); } }), { status: 200 });

/** Runs download() against a list of answers; the last one repeats. No network and no real waiting. */
function run(...answers) {
  const seen = { signals: [], waits: [], lines: [], waiting: false };
  const fetch = async (_url, options) => {
    assert.equal(seen.waiting, false, 'the next try did not wait');
    assert.ok(seen.signals.length < 10, 'it never gives up');
    seen.signals.push(options?.signal);
    return answers[Math.min(seen.signals.length, answers.length) - 1]();
  };
  const wait = async (ms) => {
    seen.waits.push(ms);
    seen.waiting = true;
    await new Promise((resolve) => setImmediate(resolve));
    seen.waiting = false;
  };
  seen.result = download(URL_, { fetch, wait, log: (line) => seen.lines.push(line) });
  return seen;
}

test('a 5xx, a 429, a failed request and a broken body are tried again', async () => {
  for (const first of [answer(503), answer(500), answer(429), reject('ECONNRESET'), broken]) {
    const seen = run(first, answer(200, 'class file'));
    const { status, body } = await seen.result;
    assert.deepEqual([status, body.toString()], [200, 'class file']);
    assert.deepEqual([seen.signals.length, seen.waits, seen.lines.length], [2, [1000], 1]);
    assert.ok(seen.lines[0].includes(URL_));
  }
});

test('it gives up after four tries, with the last answer or the last error', async () => {
  const down = run(answer(503));
  assert.deepEqual(await down.result, { status: 503, body: null });
  assert.deepEqual([down.signals.length, down.waits], [4, [1000, 3000, 9000]]);

  const cut = run(reject('first'), reject('second'), reject('third'), reject('last'));
  await assert.rejects(cut.result, /last/);
  assert.equal(cut.signals.length, 4);
});

test('any other answer is final', async () => {
  for (const status of [404, 403, 400]) {
    const seen = run(answer(status), answer(200));
    assert.deepEqual(await seen.result, { status, body: null });
    assert.deepEqual([seen.signals.length, seen.waits], [1, []]);
  }
});

test('every try has its own time limit', async () => {
  const seen = run(answer(503));
  await seen.result;
  assert.equal(new Set(seen.signals).size, 4);
  assert.equal(ATTEMPT_TIMEOUT_MS, 10000);
  for (const signal of seen.signals) assert.ok(signal instanceof AbortSignal);
});

test('a network error says why', () => {
  const cause = Object.assign(new Error('read'), { code: 'ECONNRESET' });
  assert.equal(explain(new TypeError('fetch failed', { cause })), 'fetch failed: ECONNRESET');
  assert.equal(explain(new Error('cut off')), 'cut off');
});

/** Runs a copy of the script with every request answered the same way, and counts the requests. */
function runScript(status) {
  const dir = mkdtempSync(join(tmpdir(), 'fw-upstream-'));
  try {
    for (const file of ['fetch.mjs', 'download.mjs', 'pins.json']) cpSync(join(TOOL, file), join(dir, file));
    const preload = `let n = 0; const later = globalThis.setTimeout; const waits = new Set();
globalThis.setTimeout = (f, ms, ...rest) => { waits.add(ms); return later(f, 0, ...rest); };
globalThis.fetch = async () => { n += 1; return new Response('not the pinned file', { status: ${status} }); };
process.on('exit', () => console.log('requests=' + n + ' waits=' + [...waits]));`;
    const args = ['--import', `data:text/javascript,${encodeURIComponent(preload)}`, join(dir, 'fetch.mjs')];
    const { status: code, stdout, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 30000 });
    const [, requests, waits] = /requests=(\d+) waits=(.*)/.exec(stdout) ?? [];
    return { code, stderr, waits, requests: Number(requests) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const pins = JSON.parse(readFileSync(join(TOOL, 'pins.json'), 'utf8'));

test('the script still fails when the server stays down', () => {
  const { code, stderr, requests, waits } = runScript(503);
  assert.equal(code, 1);
  assert.match(stderr, /fetch failed: [\s\S]*HTTP 503/);
  assert.equal(requests, pins.length * 4);
  assert.equal(waits, '1000,3000,9000');
});

test('a file with the wrong hash fails and is not downloaded again', () => {
  const { code, stderr, requests } = runScript(200);
  assert.equal(code, 1);
  assert.match(stderr, /sha256 mismatch/);
  assert.equal(requests, pins.length);
});

test('a missing file fails at once, unless its pin is optional', () => {
  const { code, stderr, requests } = runScript(404);
  assert.equal(requests, pins.length);
  assert.equal((stderr.match(/skip \(optional/g) ?? []).length, pins.filter((pin) => pin.optional === true).length);
  assert.equal((stderr.match(/HTTP 404/g) ?? []).length, pins.filter((pin) => pin.optional !== true).length);
  assert.equal(code, 1);
});
