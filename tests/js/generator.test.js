import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  uniformInt, generatePassphrase, generateRandom, SYMBOLS, AMBIGUOUS,
} from '../../public/js/generator.js';
import { WORDS } from '../../public/js/wordlist.js';

const cap = (w) => w[0].toUpperCase() + w.slice(1);

test('wordlist_valid', () => {
  assert.ok(WORDS.length >= 1024 && WORDS.length <= 2048, `size ${WORDS.length}`);
  assert.equal(new Set(WORDS).size, WORDS.length);
  for (const w of WORDS) assert.match(w, /^[a-z]{3,8}$/, w);
});

test('uniform_int_rejects_biased_values', () => {
  const queue = [0xFFFFFFFF, 4];
  let calls = 0;
  const fill = (a) => { a[0] = queue[calls++]; };
  assert.equal(uniformInt(3, fill), 1); // 4 % 3
  assert.equal(calls, 2);
});

test('uniform_int_stays_in_range_with_real_randomness', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const v = uniformInt(5);
    assert.ok(Number.isInteger(v) && v >= 0 && v < 5);
    seen.add(v);
  }
  assert.equal(seen.size, 5);
});

test('passphrase_defaults', () => {
  const { text } = generatePassphrase({});
  assert.match(text, /^([A-Z][a-z]+-){4}[A-Z][a-z]+\d{2}$/);
});

test('passphrase_deterministic_shape', () => {
  const zero = () => 0;
  const w = cap(WORDS[0]);
  assert.equal(generatePassphrase({ words: 3, separator: '.' }, zero).text, `${w}.${w}.${w}00`);
  assert.equal(generatePassphrase({ words: 3, separator: '', capitalize: false, number: false }, zero).text,
    WORDS[0].repeat(3));
  assert.equal(generatePassphrase({ words: 8, separator: '_', number: false }, zero).text,
    Array(8).fill(w).join('_'));
});

test('passphrase_word_count_range', () => {
  assert.throws(() => generatePassphrase({ words: 2 }), RangeError);
  assert.throws(() => generatePassphrase({ words: 9 }), RangeError);
});

test('passphrase_bits', () => {
  const { bits } = generatePassphrase({});
  assert.ok(Math.abs(bits - (5 * Math.log2(WORDS.length) + Math.log2(100))) < 1e-9);
  const noNum = generatePassphrase({ number: false });
  assert.ok(Math.abs(noNum.bits - 5 * Math.log2(WORDS.length)) < 1e-9);
});

test('random_includes_each_selected_set', () => {
  const sets = { upper: /[A-Z]/, lower: /[a-z]/, digits: /[0-9]/, symbols: /[!@#$%^&*\-_=+?]/ };
  for (let i = 0; i < 200; i++) {
    const { text } = generateRandom({ length: 8 });
    for (const re of Object.values(sets)) assert.match(text, re);
  }
});

test('random_respects_unselected_sets', () => {
  for (let i = 0; i < 100; i++) {
    const { text } = generateRandom({ length: 20, symbols: false, digits: false });
    assert.match(text, /^[A-Za-z]+$/);
  }
});

test('random_excludes_ambiguous', () => {
  for (let i = 0; i < 300; i++) {
    const { text } = generateRandom({ length: 64 });
    for (const c of AMBIGUOUS) assert.ok(!text.includes(c), `${c} in ${text}`);
  }
  assert.equal(AMBIGUOUS, '0O1lI');
  assert.equal(SYMBOLS, '!@#$%^&*-_=+?');
});

test('random_length_and_range', () => {
  for (const length of [8, 20, 64]) assert.equal(generateRandom({ length }).text.length, length);
  assert.equal(generateRandom({}).text.length, 20);
  assert.throws(() => generateRandom({ length: 7 }), RangeError);
  assert.throws(() => generateRandom({ length: 65 }), RangeError);
});

test('random_no_sets_returns_null', () => {
  assert.equal(generateRandom({ upper: false, lower: false, digits: false, symbols: false }), null);
});

test('random_bits_use_pool_size', () => {
  const { bits } = generateRandom({ length: 10, upper: false, lower: false, symbols: false });
  assert.ok(Math.abs(bits - 10 * Math.log2(8)) < 1e-9); // 数字は 2〜9 の 8 種
});
