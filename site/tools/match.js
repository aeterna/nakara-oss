// SPDX-License-Identifier: MIT
// Pure console-line and server.cfg matcher for site/tools. No DOM, no Node, no fetch.
import { ANSWERS } from './answers.js';
import { checkCfgText, parseServerCfg, stripComment } from './cfg.js';

const MAX_INPUT = 200000;
// Cap per-line matching so unanchored patterns cannot go quadratic on huge lines.
const MAX_LINE = 500;
const VAL = String.raw`(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"']+)`;
const CFG_LINE = new RegExp(
  String.raw`^(?:(?:ensure|start|stop|exec|endpoint_add_tcp|endpoint_add_udp|rcon_password|sv_\w+|onesync)|(?:set|sets|setr)[ \t]+[A-Za-z_][\w:.-]*)[ \t]+${VAL}$`,
  'i',
);
const ENDPOINT_LINE = new RegExp(String.raw`^endpoint_add_(?:tcp|udp)[ \t]+${VAL}$`, 'i');
const PATTERNS = ANSWERS.map((entry) => ({
  id: entry.id,
  re: new RegExp(entry.pattern, (entry.flags ?? '').replace(/[gy]/g, '')),
}));

export function clean(text) {
  return String(text ?? '')
    .replace(/\x1b\[[0-9;:]*m/g, '')
    .replace(/\^[0-9]/g, '');
}

export function fill(template, groups = []) {
  return String(template ?? '').replace(/\{([1-3])\}/g, (_, n) => groups?.[Number(n) - 1] ?? '');
}

export function answer(text) {
  const cleaned = clean(String(text ?? '').slice(0, MAX_INPUT));
  if (!cleaned.trim()) return { kind: 'empty' };
  const lines = cleaned.split(/\r?\n/).map((line) => line.slice(0, MAX_LINE));
  for (const line of lines) {
    for (const entry of PATTERNS) {
      const m = entry.re.exec(line);
      if (m) {
        return {
          kind: 'line',
          id: entry.id,
          groups: m.slice(1).filter((g) => g !== undefined),
        };
      }
    }
  }
  const bare = lines.map((line) => stripComment(line).trim()).filter(Boolean);
  const cfgLines = bare.filter((line) => CFG_LINE.test(line));
  if (cfgLines.length > 0 && cfgLines.length * 2 >= bare.length) {
    const partial = !cfgLines.some((line) => ENDPOINT_LINE.test(line));
    const all = checkCfgText(parseServerCfg(cleaned));
    const findings = partial ? all.filter((f) => f.line != null) : all;
    return { kind: 'cfg', findings, ...(partial ? { partial: true } : {}) };
  }
  return { kind: 'none' };
}
