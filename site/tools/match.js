// SPDX-License-Identifier: MIT
// Pure console-line and server.cfg matcher for site/tools. No DOM, no Node, no fetch.
import { ANSWERS } from './answers.js';
import { checkCfgText, parseServerCfg, stripComment } from './cfg.js';

const MAX_INPUT = 200000;
// Cap per-line matching so unanchored patterns cannot go quadratic on huge lines.
const MAX_LINE = 1000;
const CFG_LINE = /^(?:ensure|start|endpoint_add_tcp|endpoint_add_udp|sv_\w+|set|sets|setr)[ \t]/;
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
  if (lines.some((line) => CFG_LINE.test(stripComment(line).trim()))) {
    return { kind: 'cfg', findings: checkCfgText(parseServerCfg(cleaned)) };
  }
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
  return { kind: 'none' };
}
