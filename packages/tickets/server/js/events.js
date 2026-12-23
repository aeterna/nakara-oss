// nakara_tickets — upstream event channel to Tickets (ADR 0006 decision 7).
'use strict';

const http = require('http');
const https = require('https');

// FXServer resolves a relative require() against the resource root, not against the requiring file.
function load(local, root) {
  try {
    return local();
  } catch (err) {
    if (!err || err.code !== 'MODULE_NOT_FOUND') throw err;
    return root();
  }
}

const store = load(() => require('./store.js'), () => require('./server/js/store.js'));
const { buildHeaders } = load(() => require('./signer.js'), () => require('./server/js/signer.js'));
const { sendRequest } = load(() => require('./http-request.js'), () => require('./server/js/http-request.js'));
const config = load(() => require('./config.json'), () => require('../../config.json'));

const DEFAULT_EVENTS_ALLOWLIST = ['aeterna_pulse', 'aeterna_gate'];
const MAX_EVENTS = 200;
const REQUEST_TIMEOUT_MS = 35000;
const API = GetConvar('nakara_tickets_api', '');

function bridgeRequest(pathWithQuery, options) {
  const url = API + pathWithQuery;
  const start = (requestOptions, onResponse) => (url.startsWith('https:')
    ? https.request(url, requestOptions, onResponse)
    : http.request(url, requestOptions, onResponse));
  return sendRequest(start, options, REQUEST_TIMEOUT_MS);
}

// The HTTP half of the event channel, without the caller allowlist. Event sources inside this resource
// (rongroi.js, ADR 0008) call this directly; the export below keeps the allowlist for other resources.
async function sendEventsInternal(kind, events) {
  if (typeof kind !== 'string' || kind.length === 0) {
    return { ok: false, error: 'invalid_kind' };
  }
  if (!Array.isArray(events) || events.length > MAX_EVENTS) {
    return { ok: false, error: 'too_many_events' };
  }

  const serverId = store.getServerId();
  const secret = store.getSecret();
  if (!serverId || !secret) {
    return { ok: false, error: 'not_paired' };
  }

  const pathWithQuery = '/bridge/v1/events';
  const body = JSON.stringify({ kind, events });
  const headers = {
    'Content-Type': 'application/json',
    ...buildHeaders(serverId, secret, 'POST', pathWithQuery, body),
  };

  try {
    const res = await bridgeRequest(pathWithQuery, { method: 'POST', headers, body });
    let json = null;
    try {
      json = JSON.parse(await res.text());
    } catch {}
    if (res.ok && json && json.ok === true) {
      return { ok: true, data: json };
    }
    return { ok: false, status: res.status, error: (json && (json.error || json.code)) || 'events_failed' };
  } catch (err) {
    return { ok: false, error: 'network_error', message: err.message };
  }
}

async function sendEvents(kind, events) {
  const resource = typeof GetInvokingResource === 'function' ? GetInvokingResource() : null;
  const allowlist = Array.isArray(config.eventsAllowlist) ? config.eventsAllowlist : DEFAULT_EVENTS_ALLOWLIST;
  if (!resource || !allowlist.includes(resource)) {
    return { ok: false, error: 'not_allowed' };
  }
  return sendEventsInternal(kind, events);
}

if (typeof globalThis.exports !== 'undefined' && typeof globalThis.exports === 'function') {
  try {
    globalThis.exports('sendEvents', sendEvents);
  } catch {}
}

module.exports = { sendEvents, sendEventsInternal };
