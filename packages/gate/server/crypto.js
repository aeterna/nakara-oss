'use strict';
const crypto = require('node:crypto');
function gateRandomHex(bytes) { return crypto.randomBytes(Number(bytes) || 0).toString('hex'); }
function gateSha256(value) { return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex'); }
function gateRandomCode(length, alphabet) {
  const chars = String(alphabet || '');
  if (!Number.isInteger(length) || length < 1 || chars.length < 1) return null;
  let out = '';
  for (let i = 0; i < length; i++) out += chars[crypto.randomInt(0, chars.length)];
  return out;
}
exports('gateRandomHex', gateRandomHex); exports('gateSha256', gateSha256); exports('gateRandomCode', gateRandomCode);
