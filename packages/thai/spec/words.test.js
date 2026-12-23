// node --test packages/thai/spec/words.test.js
// Tests for the real ICU Thai word list (html/thai/words.js) through html/thai/break.js.
// docs/specs/aeterna_thai.md section "Dictionary" and "Tests".
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

await import('../html/thai/words.js');
await import('../html/thai/break.js');

const T = globalThis.AeternaThai;
const WORDS = globalThis.AeternaThaiWords;

T._forceEngine('dictionary');

const THAI_RANGE = /^[฀-๿]{1,40}$/;

const CASES = [
  ['ภาษาไทยง่ายนิดเดียว', ['ภาษา', 'ไทย', 'ง่าย', 'นิด', 'เดียว']],
  ['ไปที่ Legion Square แล้วรอ', ['ไป', 'ที่', ' ', 'Legion', ' ', 'Square', ' ', 'แล้ว', 'รอ']],
  ['ตำรวจจับโจรที่ธนาคาร', ['ตำรวจ', 'จับ', 'โจร', 'ที่', 'ธนาคาร']],
  ['ร้านอาหารเปิดตอนเที่ยงคืน', ['ร้าน', 'อาหาร', 'เปิด', 'ตอน', 'เที่ยง', 'คืน']],
];

describe('1. word list shape', () => {
  test('is an array of more than 20,000 Thai words', () => {
    assert.ok(Array.isArray(WORDS));
    assert.ok(WORDS.length > 20000, `length ${WORDS.length}`);
    for (const word of WORDS) assert.match(word, THAI_RANGE, word);
  });

  test('has no duplicates', () => {
    assert.equal(new Set(WORDS).size, WORDS.length);
  });

  test('is sorted by code point', () => {
    for (let i = 1; i < WORDS.length; i += 1) {
      assert.ok(WORDS[i - 1] < WORDS[i], `${WORDS[i - 1]} !< ${WORDS[i]}`);
    }
  });
});

describe('2. known segmentations with the real list', () => {
  test('reports the forced dictionary engine', () => {
    assert.equal(T.engine(), 'dictionary');
  });

  for (const [sentence, expected] of CASES) {
    test(`segments ${sentence}`, () => {
      assert.deepEqual(T.words(sentence), expected);
    });
  }
});

describe('3. round trip', () => {
  test('joining the segments gives back each sentence exactly', () => {
    for (const [sentence] of CASES) {
      assert.equal(T.words(sentence).join(''), sentence);
    }
  });
});

describe('4. speed', () => {
  test('segments 10,000 copies of ฬ under 200 ms', () => {
    const input = 'ฬ'.repeat(10000);
    const started = performance.now();
    const parts = T.words(input);
    const elapsed = performance.now() - started;
    assert.ok(parts.length > 0);
    assert.equal(parts.join(''), input);
    assert.ok(elapsed < 200, `took ${elapsed.toFixed(1)} ms`);
  });

  test("segments 'ภาษาไทยง่ายนิดเดียว' repeated 200 times under 500 ms", () => {
    const input = 'ภาษาไทยง่ายนิดเดียว'.repeat(200);
    const started = performance.now();
    const parts = T.words(input);
    const elapsed = performance.now() - started;
    assert.ok(parts.length > 0);
    assert.equal(parts.join(''), input);
    assert.ok(elapsed < 500, `took ${elapsed.toFixed(1)} ms`);
  });
});
