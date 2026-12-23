'use strict';
const crypto = require('node:crypto');
function pulseRandomHex(bytes) { return crypto.randomBytes(Number(bytes) || 0).toString('hex'); }
function pulseSha256(value) { return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex'); }
exports('pulseRandomHex', pulseRandomHex); exports('pulseSha256', pulseSha256);
