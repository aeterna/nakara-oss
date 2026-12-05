// node --test packages/thai/spec/break.test.js
// Tests for html/thai/break.js against docs/specs/aeterna_thai.md section "Tests".
// The fixture list stands in for html/thai/words.js, which ships separately.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

await import('../html/thai/break.js');
const T = globalThis.AeternaThai;

const FIXTURE = ['ภาษา', 'ไทย', 'ง่าย', 'นิด', 'เดียว', 'ไป', 'ที่', 'แล้ว', 'รอ'];
T._forceEngine('dictionary');
assert.equal(T.addWords(FIXTURE), FIXTURE.length);

const isCombining = (cp) => cp === 0x0e31 || (cp >= 0x0e34 && cp <= 0x0e3a) || (cp >= 0x0e47 && cp <= 0x0e4e);
const isFollowing = (cp) => cp === 0x0e30 || cp === 0x0e32 || cp === 0x0e33 || cp === 0x0e45;
const isLeading = (cp) => cp >= 0x0e40 && cp <= 0x0e44;

const BASES = ['ก', 'ข', 'ค', 'ง', 'จ'];
const MARKS = ['ั', 'ิ', 'ี', 'ุ', '้', '็'];
const FOLLOWING = ['ะ', 'า', 'ำ', 'ๅ'];
const LEADING = ['เ', 'แ', 'โ', 'ใ', 'ไ'];

function clusterCases() {
  const cases = [];
  for (const base of BASES) {
    for (const mark of MARKS) cases.push(base + mark);
    for (const vowel of FOLLOWING) cases.push(base + vowel);
    cases.push(base + base, base + base + base);
    for (const vowel of LEADING) cases.push(vowel + base, vowel + base + MARKS[1], vowel + base + FOLLOWING[0]);
  }
  return cases;
}

describe('1. words() round trip', () => {
  const sentences = [
    'ภาษาไทยง่ายนิดเดียว',
    'ไปที่ Legion Square แล้วรอ',
    'ไป 12.5% ที่',
    'ภาษา ไทย',
    'ABCภาษา123',
    'ง่ายนิดเดียว!',
    'แล้วรอ...',
    'ภาษา\nไทย\tง่าย',
    'ไปที่ร้านกาแฟ',
    'ราคา 1,250 บาท',
    'emoji 😀 ภาษา',
  ];

  test('joining the segments gives back the input exactly', () => {
    for (const sentence of sentences) {
      assert.equal(T.words(sentence).join(''), sentence, sentence);
    }
  });

  test('returns no segments for an empty or non-string input', () => {
    assert.deepEqual(T.words(''), []);
    assert.deepEqual(T.words(null), []);
    assert.deepEqual(T.words(42), []);
  });
});

describe('2. Known segmentations (dictionary engine)', () => {
  test('reports the forced dictionary engine', () => {
    assert.equal(T.engine(), 'dictionary');
  });

  test('splits the fixed sample into fixture words', () => {
    assert.deepEqual(T.words('ภาษาไทยง่ายนิดเดียว'), ['ภาษา', 'ไทย', 'ง่าย', 'นิด', 'เดียว']);
  });

  test('keeps Latin words whole and spaces separate in mixed text', () => {
    assert.deepEqual(T.words('ไปที่ Legion Square แล้วรอ'), ['ไป', 'ที่', ' ', 'Legion', ' ', 'Square', ' ', 'แล้ว', 'รอ']);
  });

  test('makes digits and punctuation their own segments', () => {
    assert.deepEqual(T.words('ไป 12.5% ที่'), ['ไป', ' ', '12', '.', '5', '%', ' ', 'ที่']);
  });

  test('does not add U+200B to any segment', () => {
    for (const sentence of ['ภาษาไทย', 'ไปที่ Legion แล้วรอ', 'ง่ายนิดเดียว']) {
      for (const part of T.words(sentence)) {
        assert.equal(part.includes(String.fromCharCode(0x200b)), false, sentence);
      }
    }
  });
});

describe('3. Cluster rules', () => {
  test('adds the forcing words for this check', () => {
    // These are letters, so addWords accepts them; they make the dictionary engine try to split
    // inside a cluster (ก + a mark, and a leading vowel + a base), and the final pass must repair it.
    assert.equal(T.addWords(['ก', 'เ']), 2);
  });

  test('no segment starts with a mark or following vowel, none ends with a leading vowel', () => {
    for (const text of clusterCases()) {
      const parts = T.words(text);
      assert.equal(parts.join(''), text, text);
      for (const part of parts) {
        const first = part.codePointAt(0);
        const last = Array.from(part).pop().codePointAt(0);
        assert.equal(isCombining(first) || isFollowing(first), false, `${text}: segment starts with a mark: ${part}`);
        assert.equal(isLeading(last), false, `${text}: segment ends with a leading vowel: ${part}`);
      }
    }
  });
});

describe('4. len() and cut()', () => {
  const sentence = 'ภาษาไทยง่ายนิดเดียว';

  test('len() counts combining marks as zero visible characters', () => {
    assert.equal(T.len('สวัสดี'), 4);
    assert.equal(T.len('ก้'), 1);
    assert.equal(T.len(''), 0);
    assert.equal(T.len(sentence), 16);
  });

  test('returns the text unchanged when n is at least len()', () => {
    assert.equal(T.cut(sentence, T.len(sentence)), sentence);
    assert.equal(T.cut(sentence, 1000), sentence);
    assert.equal(T.cut(sentence, 1000, '...'), sentence);
  });

  test('cuts at a word boundary in the last 40 % of the limit', () => {
    assert.equal(T.cut(sentence, 8), 'ภาษาไทย…');
    assert.equal(T.cut(sentence, 9), 'ภาษาไทย…');
    assert.equal(T.cut('ภาษาไทยง่าย', 9), 'ภาษาไทย…');
    assert.equal(T.cut(sentence, 5), 'ภาษา…');
  });

  test('falls back to a cluster boundary when no word boundary is in range', () => {
    // The first cluster is ภา (a following vowel belongs to its base), so n = 2 cannot show
    // that cluster and the ellipsis: the cut point stays at the start.
    assert.equal(T.cut('ภาษา', 2), '…');
    assert.equal(T.cut(sentence, 2), '…');
    assert.equal(T.cut('ภาษา', 3), 'ภา…');
  });

  test('never ends inside a cluster and keeps the result within n visible characters', () => {
    for (const text of clusterCases()) {
      const total = T.len(text);
      for (let n = 1; n < total; n += 1) {
        const result = T.cut(text, n, '');
        assert.equal(result, text.slice(0, result.length), `${text} n=${n}`);
        assert.ok(T.len(result) <= n, `${text} n=${n}: ${result}`);
        const end = result.length;
        if (end > 0 && end < text.length) {
          const next = text.codePointAt(end);
          const previous = text.codePointAt(end - 1);
          assert.equal(isCombining(next) || isFollowing(next) || isLeading(previous), false,
            `${text} n=${n}: cut inside a cluster`);
        }
      }
    }
  });

  test('includes the ellipsis inside the n visible characters', () => {
    assert.ok(T.len(T.cut(sentence, 5, '...')) <= 5);
    assert.equal(T.cut(sentence, 5, '...'), 'ภา...');
    assert.ok(T.len(T.cut(sentence, 2)) <= 2);
  });
});

describe('6. Hostile input and the 4,000-character guard', () => {
  test('finishes 10,000 Thai characters with no dictionary word under 200 ms', () => {
    const hostile = 'ฃ'.repeat(10000);
    const started = performance.now();
    const parts = T.words(hostile);
    const elapsed = performance.now() - started;
    assert.equal(parts.join(''), hostile);
    assert.ok(elapsed < 200, `took ${elapsed.toFixed(1)} ms`);
  });

  test('cuts a single run longer than 4,000 characters with no dictionary pass', () => {
    assert.equal(T.addWords(['ก'.repeat(40)]), 1);
    const run = 'ก'.repeat(4001);
    const parts = T.words(run);
    assert.equal(parts.length, 2);
    assert.equal(parts[0], 'ก'.repeat(4000));
    assert.equal(parts[1], 'ก');
    assert.equal(parts.join(''), run);
  });
});

describe('7. addWords()', () => {
  test('refuses more than 2,000 words, a 41-character word and a word with <', () => {
    assert.equal(T.addWords(Array.from({ length: 2001 }, () => 'ก')), 0);
    assert.equal(T.addWords(['ก'.repeat(41)]), 0);
    assert.equal(T.addWords(['กรุง<เทพ']), 0);
    assert.equal(T.addWords(['กรุง เทพ']), 0);
    assert.equal(T.addWords('not a list'), 0);
    assert.equal(T.addWords([]), 0);
  });

  test('makes an accepted city name one segment', () => {
    assert.equal(T.addWords(['กรุงเทพ']), 1);
    assert.deepEqual(T.words('กรุงเทพ'), ['กรุงเทพ']);
  });
});

describe('8. wrap()', () => {
  function makeDocument() {
    const created = [];
    const doc = {
      createTextNode(value) {
        const node = { nodeType: 3, textContent: String(value) };
        created.push(node);
        return node;
      },
      createElement(tag) {
        const node = { nodeType: 1, tagName: String(tag).toUpperCase(), childNodes: [] };
        created.push(node);
        return node;
      },
    };
    return { doc, created };
  }

  function makeElement() {
    const el = {
      childNodes: [{ nodeType: 3, textContent: 'old' }],
      appendChild(node) {
        this.childNodes.push(node);
        return node;
      },
      removeChild(node) {
        const index = this.childNodes.indexOf(node);
        if (index >= 0) this.childNodes.splice(index, 1);
        return node;
      },
    };
    Object.defineProperty(el, 'firstChild', {
      get() {
        return this.childNodes.length > 0 ? this.childNodes[0] : null;
      },
    });
    Object.defineProperty(el, 'textContent', {
      get() {
        return this.childNodes.filter((node) => node.nodeType === 3).map((node) => node.textContent).join('');
      },
      set(value) {
        if (value === '') this.childNodes.length = 0;
      },
    });
    return el;
  }

  function guarded(el) {
    return new Proxy(el, {
      get(target, property, receiver) {
        if (property === 'innerHTML' || property === 'outerHTML') throw new Error(`wrap touched ${String(property)}`);
        return Reflect.get(target, property, receiver);
      },
      set(target, property, value, receiver) {
        if (property === 'innerHTML' || property === 'outerHTML') throw new Error(`wrap touched ${String(property)}`);
        return Reflect.set(target, property, value, receiver);
      },
    });
  }

  test('uses only text nodes and wbr elements, and never touches innerHTML', () => {
    const { doc, created } = makeDocument();
    const previous = globalThis.document;
    globalThis.document = doc;
    try {
      const el = guarded(makeElement());
      T.wrap(el, 'ภาษาไทย Legion');
      assert.ok(created.length > 0);
      assert.ok(el.childNodes.length > 0);
      for (const node of el.childNodes) {
        assert.ok(node.nodeType === 3 || (node.nodeType === 1 && node.tagName === 'WBR'));
      }
      assert.equal(el.childNodes.filter((node) => node.nodeType === 1).length, 1);
      const text = el.childNodes.filter((node) => node.nodeType === 3).map((node) => node.textContent).join('');
      assert.equal(text, 'ภาษาไทย Legion');
    } finally {
      globalThis.document = previous;
    }
  });

  test('never inserts U+200B into the page text', () => {
    const { doc } = makeDocument();
    const previous = globalThis.document;
    globalThis.document = doc;
    try {
      const el = guarded(makeElement());
      T.wrap(el, 'ภาษาไทยง่ายนิดเดียว');
      const text = el.textContent;
      assert.equal(text.includes(String.fromCharCode(0x200b)), false);
    } finally {
      globalThis.document = previous;
    }
  });
});
