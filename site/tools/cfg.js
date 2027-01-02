// Pure server.cfg parser and text-only doctor checks. Runs unchanged in a browser.
// Secret values are never stored, logged or returned: only the key name and line.

const SECRET_KEYS = ['sv_licensekey', 'mysql_connection_string'];

function finding(name, severity, message, line) {
  return { id: `doctor/${name}`, severity, message, ...(line ? { line } : {}) };
}

export function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === quote) quote = null; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '#' || (c === '/' && line[i + 1] === '/')) return line.slice(0, i);
  }
  return line;
}

function unquote(v) {
  const s = v.trim();
  return (s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")) ? s.slice(1, -1) : s;
}

function lastPart(name) {
  const parts = name.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] ?? name;
}

export function parseServerCfg(text) {
  const commands = [];
  const convars = new Map();
  const secrets = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const bare = stripComment(raw).trim();
    if (!bare) return;
    const load = /^(ensure|start)\s+(\S+)/i.exec(bare);
    if (load) { commands.push({ action: load[1].toLowerCase(), name: unquote(load[2]), line }); return; }
    const kv = /^(?:(?:set|sets|setr)\s+)?([A-Za-z_]\w*)\s*(.*)$/.exec(bare);
    if (!kv) return;
    const name = kv[1];
    const lower = name.toLowerCase();
    if (lower === 'rcon_password' || SECRET_KEYS.includes(lower)) { secrets.push({ name, lower, line }); return; }
    convars.set(lower, { name, value: unquote(kv[2]), line });
  });
  return { commands, convars, secrets };
}

export function checkCfgText(parsed) {
  const findings = [];
  const onesync = parsed.convars.get('onesync');
  if (!onesync || onesync.value.toLowerCase() !== 'on') {
    findings.push(finding('onesync-off', 'warn', 'onesync is not on; add `onesync on` to server.cfg', onesync?.line));
  }
  const hook = parsed.convars.get('sv_scripthookallowed');
  if (!hook || hook.value !== '0') {
    findings.push(finding('scripthook-allowed', 'warn', 'sv_scriptHookAllowed is not 0; set `sv_scriptHookAllowed 0` to refuse ScriptHookV clients', hook?.line));
  }
  const order = new Map();
  for (const cmd of parsed.commands) {
    const name = lastPart(cmd.name);
    if (!order.has(name)) order.set(name, { ...cmd, name });
  }
  if (order.has('qbx_core') && order.has('es_extended')) {
    const later = order.get('es_extended').line > order.get('qbx_core').line ? 'es_extended' : 'qbx_core';
    findings.push(finding('conflicting-frameworks', 'error', 'qbx_core and es_extended are both ensured; pick one framework', order.get(later).line));
  }
  for (const secret of parsed.secrets) {
    if (secret.lower === 'rcon_password') {
      findings.push(finding('rcon-password', 'warn', 'rcon_password is set in server.cfg; move it to an exec\'d file', secret.line));
    } else {
      findings.push(finding('plaintext-secret', 'error', `${secret.name} is set in plain text in server.cfg; move it to an exec'd file`, secret.line));
    }
  }
  return findings;
}
