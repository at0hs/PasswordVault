// 暗号モジュール: Web Crypto（PBKDF2-SHA256 + AES-256-GCM）。DOM に依存しない。
export const ITERATIONS = 600000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MAX_ITERATIONS = 10_000_000; // 改ざんされたファイルで画面が固まらないための上限
const KDF_NAME = 'PBKDF2-SHA256';

export class WrongPasswordError extends Error {
  constructor() { super('マスターパスワードが違うか、データが壊れています。'); this.name = 'WrongPasswordError'; }
}
export class UnsupportedFormatError extends Error {
  constructor(msg = '未対応の保管庫ファイルです。') { super(msg); this.name = 'UnsupportedFormatError'; }
}

const subtle = globalThis.crypto.subtle;

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}
function fromBase64(text) {
  const bin = atob(text);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function deriveKey(password, salt, iterations) {
  const material = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** 新しいソルトで鍵を作る。保管庫の新規作成とマスターパスワード変更で使う。 */
export async function createSession(password, iterations = ITERATIONS) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await deriveKey(password, salt, iterations);
  return { key, kdf: { name: KDF_NAME, iterations, salt: toBase64(salt) } };
}

/** 保存のたびに新しい IV で暗号化し、保管庫ファイルのオブジェクトを返す。 */
export async function encryptVault(session, data, rev) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, session.key, plain));
  return {
    format: 'passwordvault', version: 1, rev,
    kdf: session.kdf, iv: toBase64(iv), data: toBase64(cipher),
  };
}

/** 保管庫ファイルを開く。鍵違い・改ざんは WrongPasswordError、形式違いは UnsupportedFormatError。 */
export async function unlockVault(file, password) {
  const kdf = file?.kdf;
  if (file?.format !== 'passwordvault' || file.version !== 1
      || kdf?.name !== KDF_NAME || !Number.isInteger(kdf.iterations)
      || kdf.iterations < 1 || kdf.iterations > MAX_ITERATIONS) {
    throw new UnsupportedFormatError();
  }
  const key = await deriveKey(password, fromBase64(kdf.salt), kdf.iterations);
  let plain;
  try {
    plain = await subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(file.iv) }, key, fromBase64(file.data));
  } catch {
    throw new WrongPasswordError();
  }
  const data = JSON.parse(new TextDecoder().decode(plain));
  return { session: { key, kdf }, data };
}
