// nakara_tickets — forward Rongroi case notices to the Tickets bot (ADR 0008 decisions 1–3).
'use strict';

// FXServer resolves a relative require() against the resource root, not against the requiring file.
function load(local, root) {
  try {
    return local();
  } catch (err) {
    if (!err || err.code !== 'MODULE_NOT_FOUND') throw err;
    return root();
  }
}

const { sendEventsInternal } = load(
  () => require('./events.js'),
  () => require('./server/js/events.js')
);

function loadConfig() {
  if (typeof LoadResourceFile === 'function' && typeof GetCurrentResourceName === 'function') {
    try {
      const raw = LoadResourceFile(GetCurrentResourceName(), 'config.json');
      if (raw) return JSON.parse(raw);
    } catch {}
  }
  return load(() => require('./config.json'), () => require('../../config.json'));
}

const config = loadConfig();
const settings = config && typeof config.rongroi === 'object' ? config.rongroi : {};
const LOG_PREFIX = config && typeof config.logPrefix === 'string' ? config.logPrefix : '[nakara_tickets]';
const RETENTION_CONVAR = 'nakara_tickets_rongroi_retention_days';
const DEFAULT_RETENTION_DAYS = 30;
const MAX_REASON = 200;
const MAX_DATE_MS = 253402300799999;
const CASE_ID = /^[0-9a-f]{32}$/;
const OPENED_BY = /^(staff:[0-9]+|resource:[A-Za-z0-9_.-]{1,64})$/;

function retentionDays() {
  const raw = typeof GetConvar === 'function' ? GetConvar(RETENTION_CONVAR, String(DEFAULT_RETENTION_DAYS)) : '';
  const days = Number(raw);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : DEFAULT_RETENTION_DAYS;
}

function isCount(value) {
  return Number.isInteger(value) && value >= 0;
}

function isTimestamp(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_DATE_MS;
}

function isDeclined(value) {
  return typeof value === 'boolean';
}

function drop(what) {
  console.warn(`${LOG_PREFIX} rongroi event dropped: ${what}`);
  return null;
}

function buildOpened(caseId, info) {
  if (typeof caseId !== 'string' || !CASE_ID.test(caseId)) return drop('invalid caseId');
  const source = info && typeof info === 'object' ? info : {};
  if (typeof source.openedBy !== 'string' || !OPENED_BY.test(source.openedBy)) return drop('invalid openedBy');
  if (!isTimestamp(source.expiresAt)) return drop('invalid expiresAt');

  const event = {
    type: 'opened',
    caseId,
    openedBy: source.openedBy,
    at: Date.now(),
    expiresAt: source.expiresAt,
    retentionDays: retentionDays(),
  };

  if (settings.sendReason === true && source.reason !== null && source.reason !== undefined) {
    if (typeof source.reason !== 'string' || source.reason.length > MAX_REASON) {
      console.warn(`${LOG_PREFIX} rongroi event sent without reason: invalid reason`);
    } else {
      event.reason = source.reason;
    }
  }

  return event;
}

function buildSubmitted(caseId, summary) {
  if (typeof caseId !== 'string' || !CASE_ID.test(caseId)) return drop('invalid caseId');
  const source = summary && typeof summary === 'object' ? summary : {};
  if (!isCount(source.found) || !isCount(source.notFound) || !isCount(source.unmeasured)) {
    return drop('invalid counts');
  }
  if (!isDeclined(source.declined)) return drop('invalid declined');
  if (!isTimestamp(source.submittedAt)) return drop('invalid submittedAt');

  return {
    type: 'submitted',
    caseId,
    at: source.submittedAt,
    found: source.found,
    notFound: source.notFound,
    unmeasured: source.unmeasured,
    declined: source.declined,
    retentionDays: retentionDays(),
  };
}

function enabled() {
  if (settings.forward !== true) return false;
  return typeof GetResourceState === 'function' && GetResourceState('nakara_rongroi') === 'started';
}

async function forward(event) {
  if (!event) return;
  try {
    const result = await sendEventsInternal('rongroi', [event]);
    if (result && result.ok === false) {
      const field = result.field ? ` ${result.field}` : '';
      console.warn(`${LOG_PREFIX} rongroi forward failed: ${result.error}${field}`);
    }
  } catch (err) {
    console.warn(`${LOG_PREFIX} rongroi forward failed: ${err && err.message ? err.message : 'unknown error'}`);
  }
}

async function onCaseOpened(caseId, info) {
  if (!enabled()) return;
  await forward(buildOpened(caseId, info));
}

async function onCaseSubmitted(caseId, summary) {
  if (!enabled()) return;
  await forward(buildSubmitted(caseId, summary));
}

if (typeof on === 'function') {
  on('nakara_rongroi:caseOpened', onCaseOpened);
  on('nakara_rongroi:caseSubmitted', onCaseSubmitted);
}

module.exports = { onCaseOpened, onCaseSubmitted };
