// aeterna_thai word breaker for NUI pages (docs/specs/aeterna_thai.md section "Word breaker").
// A plain script: it sets globalThis.AeternaThai, and module.exports when module exists so node --test
// can load it. Only wrap() touches the DOM, and it builds text nodes and <wbr> elements, never HTML.
// The breaker never inserts U+200B; keep it that way.
(function () {
  'use strict';

  const MAX_TEXT = 4000;
  const MAX_WORD = 40;
  const MAX_ADD = 2000;
  const PROBE = 'ภาษาไทยง่ายนิดเดียว';

  const THAI_FIRST = 0x0e00;
  const THAI_LAST = 0x0e7f;

  const dictionary = new Set();
  let globalWordsRef = null;
  let globalWordsLen = -1;
  let segmenter = null;
  let forcedEngine = null;
  let currentEngine = null;

  function isThai(cp) {
    return cp >= THAI_FIRST && cp <= THAI_LAST;
  }

  // Thai combining marks count as 0 visible characters in AeternaCore.text.len.
  function isCombining(cp) {
    return cp === 0x0e31 || (cp >= 0x0e34 && cp <= 0x0e3a) || (cp >= 0x0e47 && cp <= 0x0e4e);
  }

  function isFollowingVowel(cp) {
    return cp === 0x0e30 || cp === 0x0e32 || cp === 0x0e33 || cp === 0x0e45;
  }

  function isLeadingVowel(cp) {
    return cp >= 0x0e40 && cp <= 0x0e44;
  }

  function lastCodePoint(text) {
    if (text.length === 0) return -1;
    const chars = Array.from(text);
    return chars[chars.length - 1].codePointAt(0);
  }

  // ---- Engine selection -------------------------------------------------------------------------

  function probeSegmenter() {
    if (typeof Intl !== 'object' || Intl === null || typeof Intl.Segmenter !== 'function') return null;
    try {
      const candidate = new Intl.Segmenter('th', { granularity: 'word' });
      let count = 0;
      for (const part of candidate.segment(PROBE)) {
        count += 1;
        if (count > 1) break;
      }
      return count > 1 ? candidate : null;
    } catch {
      return null;
    }
  }

  function pickEngine() {
    if (forcedEngine) return forcedEngine;
    segmenter = probeSegmenter();
    return segmenter ? 'segmenter' : 'dictionary';
  }

  function getSegmenter() {
    if (!segmenter) segmenter = probeSegmenter();
    return segmenter;
  }

  function forceEngine(name) {
    if (name === 'dictionary' || name === 'segmenter') {
      forcedEngine = name;
      currentEngine = name;
    } else if (name === null || name === undefined) {
      forcedEngine = null;
      currentEngine = pickEngine();
    }
    return currentEngine;
  }

  // ---- Dictionary -------------------------------------------------------------------------------

  // Words from html/thai/words.js, when that file is loaded before or after this one. The bare
  // identifier also finds a top-level const in that script; the globalThis form finds var and
  // implicit globals.
  function globalWordList() {
    if (typeof AeternaThaiWords !== 'undefined') return AeternaThaiWords;
    return globalThis.AeternaThaiWords;
  }

  function syncGlobalWords() {
    const words = globalWordList();
    if (!Array.isArray(words)) return;
    if (words === globalWordsRef && words.length === globalWordsLen) return;
    globalWordsRef = words;
    globalWordsLen = words.length;
    for (const word of words) {
      if (typeof word !== 'string') continue;
      const length = Array.from(word).length;
      if (length >= 1 && length <= MAX_WORD) dictionary.add(word);
    }
  }

  function allowedWord(word) {
    if (typeof word !== 'string') return false;
    const chars = Array.from(word);
    if (chars.length < 1 || chars.length > MAX_WORD) return false;
    for (const ch of chars) {
      const cp = ch.codePointAt(0);
      const latin = (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
      if (!latin && !(cp >= 0x0e01 && cp <= 0x0e4e)) return false;
    }
    return true;
  }

  function addWords(list) {
    if (!Array.isArray(list) || list.length > MAX_ADD) return 0;
    let accepted = 0;
    for (const word of list) {
      if (!allowedWord(word) || dictionary.has(word)) continue;
      dictionary.add(word);
      accepted += 1;
    }
    return accepted;
  }

  // ---- Dictionary engine ------------------------------------------------------------------------

  // A Thai cluster: a base plus its combining marks and following vowel, with a leading vowel
  // attached to the consonant that follows it.
  function splitClusters(run) {
    const out = [];
    let current = '';
    let prevLeading = false;
    for (const ch of run) {
      const cp = ch.codePointAt(0);
      if (current === '') {
        current = ch;
      } else if (isCombining(cp) || isFollowingVowel(cp) || (prevLeading && !isLeadingVowel(cp))) {
        current += ch;
      } else {
        out.push(current);
        current = ch;
      }
      prevLeading = isLeadingVowel(cp);
    }
    if (current !== '') out.push(current);
    return out;
  }

  // Fewest unknown characters, then fewest dictionary words. Unknown stretches stay whole until
  // the next position where a dictionary word starts. With no dictionary at all, clusters remain.
  function dictionarySegment(run) {
    if (dictionary.size === 0) return splitClusters(run);

    const n = run.length;
    const unknown = new Array(n + 1).fill(Infinity);
    const wordCount = new Array(n + 1).fill(Infinity);
    const prev = new Array(n + 1).fill(-1);
    const viaWord = new Array(n + 1).fill(false);
    unknown[0] = 0;
    wordCount[0] = 0;

    for (let i = 0; i < n; i += 1) {
      if (unknown[i] === Infinity) continue;
      const maxLen = Math.min(MAX_WORD, n - i);
      for (let len = maxLen; len >= 1; len -= 1) {
        const piece = run.slice(i, i + len);
        if (!dictionary.has(piece)) continue;
        const j = i + len;
        const u = unknown[i];
        const w = wordCount[i] + 1;
        if (u < unknown[j] || (u === unknown[j] && w < wordCount[j])) {
          unknown[j] = u;
          wordCount[j] = w;
          prev[j] = i;
          viaWord[j] = true;
        }
      }
      const j = i + 1;
      const u = unknown[i] + 1;
      const w = wordCount[i];
      if (u < unknown[j] || (u === unknown[j] && w < wordCount[j])) {
        unknown[j] = u;
        wordCount[j] = w;
        prev[j] = i;
        viaWord[j] = false;
      }
    }

    const parts = [];
    let i = n;
    while (i > 0) {
      if (viaWord[i]) {
        parts.push(run.slice(prev[i], i));
        i = prev[i];
      } else {
        let start = i;
        while (start > 0 && !viaWord[start]) start -= 1;
        parts.push(run.slice(start, i));
        i = start;
      }
    }
    parts.reverse();
    return parts;
  }

  // ---- Input splitting and the guard for hostile input -----------------------------------------

  function pushCapped(out, token) {
    if (token.length <= MAX_TEXT) {
      out.push(token);
      return;
    }
    for (let i = 0; i < token.length; i += MAX_TEXT) out.push(token.slice(i, i + MAX_TEXT));
  }

  function appendThaiRun(run, out) {
    if (run.length > MAX_TEXT) {
      // A single long run is cut with no dictionary pass, so a hostile page stays responsive.
      pushCapped(out, run);
      return;
    }
    if (currentEngine === 'segmenter') {
      const candidate = getSegmenter();
      if (candidate) {
        try {
          const pieces = [];
          for (const part of candidate.segment(run)) pieces.push(part.segment);
          if (pieces.length > 0 && pieces.join('') === run) {
            for (const piece of pieces) out.push(piece);
            return;
          }
        } catch {
          // Fall through to the dictionary when this browser's ICU cannot segment the run.
        }
      }
    }
    for (const piece of dictionarySegment(run)) out.push(piece);
  }

  function otherClass(ch) {
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\f' || ch === '\v') return 'space';
    if (ch >= '0' && ch <= '9') return 'digit';
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) return 'letter';
    return 'other';
  }

  function segmentChunk(text) {
    const out = [];
    let i = 0;
    while (i < text.length) {
      if (isThai(text.charCodeAt(i))) {
        let j = i + 1;
        while (j < text.length && isThai(text.charCodeAt(j))) j += 1;
        appendThaiRun(text.slice(i, j), out);
        i = j;
        continue;
      }
      const cls = otherClass(text[i]);
      let j = i + 1;
      if (cls !== 'other') {
        while (j < text.length) {
          if (isThai(text.charCodeAt(j))) break;
          if (otherClass(text[j]) !== cls) break;
          j += 1;
        }
      }
      pushCapped(out, text.slice(i, j));
      i = j;
    }
    return out;
  }

  // The final pass for both engines: never start a segment with a combining mark or a following
  // vowel, and never end one with a leading vowel.
  function applyClusterRules(parts) {
    const out = [];
    for (const part of parts) {
      if (part === '') continue;
      if (out.length === 0) {
        out.push(part);
        continue;
      }
      const previous = out[out.length - 1];
      const first = part.codePointAt(0);
      const previousLast = lastCodePoint(previous);
      const joins = isThai(previousLast)
        && (isCombining(first) || isFollowingVowel(first) || isLeadingVowel(previousLast));
      if (joins) {
        out[out.length - 1] = previous + part;
      } else {
        out.push(part);
      }
    }
    return out;
  }

  function words(text) {
    if (typeof text !== 'string' || text.length === 0) return [];
    syncGlobalWords();
    const raw = [];
    if (text.length > MAX_TEXT) {
      // Split at spaces and newlines first, then apply the per-run guard above.
      const tokens = text.match(/\s+|[^\s]+/g) || [];
      for (const token of tokens) {
        for (const part of segmentChunk(token)) raw.push(part);
      }
    } else {
      for (const part of segmentChunk(text)) raw.push(part);
    }
    return applyClusterRules(raw);
  }

  // ---- Visible length and cutting ---------------------------------------------------------------

  function len(text) {
    if (typeof text !== 'string') {
      if (text === null || text === undefined) return 0;
      text = String(text);
    }
    let count = 0;
    for (const ch of text) {
      if (!isCombining(ch.codePointAt(0))) count += 1;
    }
    return count;
  }

  function clusterRanges(text) {
    const ranges = [];
    let start = 0;
    let index = 0;
    let prevLeading = false;
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (index > start) {
        const extendsCluster = isCombining(cp) || isFollowingVowel(cp) || (prevLeading && !isLeadingVowel(cp));
        if (!extendsCluster) {
          ranges.push({ start, end: index, visible: len(text.slice(start, index)) });
          start = index;
        }
      }
      prevLeading = isLeadingVowel(cp);
      index += ch.length;
    }
    if (index > start) ranges.push({ start, end: index, visible: len(text.slice(start, index)) });
    return ranges;
  }

  function cut(text, n, ellipsis = '…') {
    if (typeof text !== 'string') text = text === null || text === undefined ? '' : String(text);
    if (typeof ellipsis !== 'string') ellipsis = '…';
    n = Number(n);
    if (!Number.isFinite(n)) return text;
    const total = len(text);
    if (n >= total) return text;
    if (n <= 0) return '';

    const ellipsisLength = len(ellipsis);
    const useEllipsis = ellipsisLength > 0 && ellipsisLength < n;
    const limit = useEllipsis ? n - ellipsisLength : n;
    const ranges = clusterRanges(text);
    const clusterEnds = new Set();
    let end = 0;
    let clusterVisible = 0;
    for (const range of ranges) {
      clusterEnds.add(range.end);
      clusterVisible += range.visible;
      if (clusterVisible <= limit) end = range.end;
    }

    // Prefer a word boundary in the last 40 % of the limit; otherwise keep the cluster boundary.
    const tailStart = Math.floor(limit * 0.6);
    let visible = 0;
    let index = 0;
    for (const part of words(text)) {
      visible += len(part);
      index += part.length;
      if (visible > limit) break;
      if (visible >= tailStart && visible > 0 && clusterEnds.has(index)) end = index;
    }

    return text.slice(0, end) + (useEllipsis ? ellipsis : '');
  }

  // ---- DOM --------------------------------------------------------------------------------------

  function isThaiPart(part) {
    return part.length > 0 && isThai(part.codePointAt(0));
  }

  function wrap(el, text) {
    if (!el) return;
    const doc = globalThis.document;
    if (!doc || typeof doc.createTextNode !== 'function' || typeof doc.createElement !== 'function') return;
    const source = typeof text === 'string' ? text : text === null || text === undefined ? '' : String(text);
    el.textContent = '';
    const parts = words(source);
    let previousThai = false;
    for (let i = 0; i < parts.length; i += 1) {
      const thai = isThaiPart(parts[i]);
      if (i > 0 && previousThai && thai) el.appendChild(doc.createElement('wbr'));
      el.appendChild(doc.createTextNode(parts[i]));
      previousThai = thai;
    }
  }

  const AeternaThai = {
    engine: () => currentEngine,
    words,
    wrap,
    cut,
    len,
    addWords,
    _forceEngine: forceEngine,
  };

  currentEngine = pickEngine();
  globalThis.AeternaThai = AeternaThai;
  if (typeof module !== 'undefined' && module.exports) module.exports = AeternaThai;
})();
