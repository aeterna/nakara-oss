const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const kvpStore = new Map();
const registeredExports = new Map();

globalThis.GetResourceKvpString = (key) => (kvpStore.has(key) ? kvpStore.get(key) : null);
globalThis.SetResourceKvp = (key, value) => kvpStore.set(key, String(value));
globalThis.DeleteResourceKvp = (key) => kvpStore.delete(key);
globalThis.exports = (name, fn) => registeredExports.set(name, fn);

const actions = require('../server/js/actions.js');
const store = require('../server/js/store.js');

describe('nakara_tickets exports (isPaired, listActions)', () => {
  beforeEach(() => {
    kvpStore.clear();
  });

  it('registers isPaired and listActions as FiveM exports', () => {
    assert.equal(registeredExports.get('isPaired'), actions.isPaired);
    assert.equal(registeredExports.get('listActions'), actions.listActions);
  });

  it('isPaired is false when neither a server id nor a secret is stored', () => {
    assert.equal(actions.isPaired(), false);
  });

  it('isPaired is true only when both the server id and secret are stored', () => {
    store.setCredentials('11111111-1111-1111-1111-111111111111', 'test-secret');
    assert.equal(actions.isPaired(), true);

    kvpStore.delete('nakara_tickets_secret');
    assert.equal(actions.isPaired(), false);

    store.setCredentials('11111111-1111-1111-1111-111111111111', 'test-secret');
    kvpStore.delete('nakara_tickets_server_id');
    assert.equal(actions.isPaired(), false);
  });

  it('listActions returns the names registered with registerAction without duplicates', () => {
    const before = actions.listActions().length;

    actions.registerAction('test.first', {}, () => {});
    actions.registerAction('test.second', {}, () => {});
    actions.registerAction('test.first', {}, () => {});

    const names = actions.listActions();
    assert.equal(names.length, before + 2);
    assert.ok(names.includes('test.first'));
    assert.ok(names.includes('test.second'));
    assert.equal(names.filter((name) => name === 'test.first').length, 1);
  });
});
