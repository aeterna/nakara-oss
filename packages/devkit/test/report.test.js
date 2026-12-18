import assert from 'node:assert/strict';
import test from 'node:test';
import { format } from '../src/report.js';

const CWD = '/repo';
const base = { check: 'scan-http', file: '/repo/client.lua', line: 12, message: 'http call' };

test('text format uses ✗ for error severity', () => {
  const out = format([{ ...base, severity: 'error' }], 'text', CWD);
  assert.equal(out, '✗ [scan-http] client.lua:12\n    http call');
});

test('text format uses ⚠ for warn severity', () => {
  const out = format([{ ...base, severity: 'warn' }], 'text', CWD);
  assert.equal(out, '⚠ [scan-http] client.lua:12\n    http call');
});

test('text format uses · for info severity', () => {
  const out = format([{ ...base, severity: 'info' }], 'text', CWD);
  assert.equal(out, '· [scan-http] client.lua:12\n    http call');
});

test('github format uses ::error for error severity', () => {
  const out = format([{ ...base, severity: 'error' }], 'github', CWD);
  assert.equal(out, '::error file=client.lua,line=12,title=scan-http::http call');
});

test('github format uses ::warning for warn severity', () => {
  const out = format([{ ...base, severity: 'warn' }], 'github', CWD);
  assert.equal(out, '::warning file=client.lua,line=12,title=scan-http::http call');
});

test('github format uses ::notice for info severity', () => {
  const out = format([{ ...base, severity: 'info' }], 'github', CWD);
  assert.equal(out, '::notice file=client.lua,line=12,title=scan-http::http call');
});

test('missing severity defaults to error in text and github formats', () => {
  assert.equal(format([base], 'text', CWD), '✗ [scan-http] client.lua:12\n    http call');
  assert.equal(format([base], 'github', CWD), '::error file=client.lua,line=12,title=scan-http::http call');
});

test('json format keeps severity: info', () => {
  const parsed = JSON.parse(format([{ ...base, severity: 'info' }], 'json', CWD));
  assert.deepEqual(parsed, [{ check: 'scan-http', file: 'client.lua', line: 12, message: 'http call', severity: 'info' }]);
});
