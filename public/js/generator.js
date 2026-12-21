// パスワード生成。乱数は crypto.getRandomValues。DOM に依存しない。
import { WORDS } from './wordlist.js';

export const SYMBOLS = '!@#$%^&*-_=+?';
export const AMBIGUOUS = '0O1lI';

const POOLS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: SYMBOLS,
};
const strip = (s) => [...s].filter((c) => !AMBIGUOUS.includes(c)).join('');

/** [0, n) の整数を偏りなく返す（棄却サンプリング）。fill は Uint32Array を乱数で埋める関数。 */
export function uniformInt(n, fill = (a) => globalThis.crypto.getRandomValues(a)) {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('n must be a positive integer');
  const limit = 2 ** 32 - (2 ** 32 % n);
  const buf = new Uint32Array(1);
  for (;;) {
    fill(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/** パスフレーズ。bits は強度の目安（語数 × log2(リスト長) + 数字の分）。 */
export function generatePassphrase(opts = {}, randInt = uniformInt) {
  const { words = 5, separator = '-', capitalize = true, number = true } = opts;
  if (!Number.isInteger(words) || words < 3 || words > 8) throw new RangeError('words must be 3..8');
  const picked = Array.from({ length: words }, () => WORDS[randInt(WORDS.length)])
    .map((w) => (capitalize ? w[0].toUpperCase() + w.slice(1) : w));
  let text = picked.join(separator);
  let bits = words * Math.log2(WORDS.length);
  if (number) {
    text += String(randInt(100)).padStart(2, '0');
    bits += Math.log2(100);
  }
  return { text, bits };
}

/** ランダム文字列。選んだ文字種を各 1 文字以上含み、紛らわしい文字を除く。文字種が 0 なら null。 */
export function generateRandom(opts = {}, randInt = uniformInt) {
  const { length = 20, upper = true, lower = true, digits = true, symbols = true } = opts;
  if (!Number.isInteger(length) || length < 8 || length > 64) throw new RangeError('length must be 8..64');
  const chosen = Object.entries({ upper, lower, digits, symbols })
    .filter(([, on]) => on).map(([name]) => strip(POOLS[name]));
  if (chosen.length === 0) return null;

  const all = chosen.join('');
  const chars = chosen.map((pool) => pool[randInt(pool.length)]); // 各文字種から 1 文字
  while (chars.length < length) chars.push(all[randInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) { // Fisher–Yates
    const j = randInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return { text: chars.join(''), bits: length * Math.log2(all.length) };
}
