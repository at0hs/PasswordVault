import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ITERATIONS, createSession, encryptVault, unlockVault,
  WrongPasswordError, UnsupportedFormatError,
} from '../../public/js/crypto.js';

const FAST = 1000; // 速度のため。既定値は default_iterations_is_600000 で確認する
const b64len = (s) => Buffer.from(s, 'base64').length;

test('roundtrip_unicode', async () => {
  const data = {
    schema: 1,
    items: [{ id: 'a', title: '銀行🏦\n改行', password: 'ぱすわーど😀\t', notes: 'メモ\r\n二行目' }],
  };
  const session = await createSession('correct horse', FAST);
  const file = await encryptVault(session, data, 3);
  const opened = await unlockVault(file, 'correct horse');
  assert.deepEqual(opened.data, data);
});

test('wrong_password_throws', async () => {
  const session = await createSession('correct horse', FAST);
  const file = await encryptVault(session, { schema: 1, items: [] }, 0);
  await assert.rejects(unlockVault(file, 'wrong horse'), WrongPasswordError);
});

test('tampered_ciphertext_throws', async () => {
  const session = await createSession('correct horse', FAST);
  const file = await encryptVault(session, { schema: 1, items: [] }, 0);
  const bytes = Buffer.from(file.data, 'base64');
  bytes[0] ^= 1;
  const tampered = { ...file, data: bytes.toString('base64') };
  await assert.rejects(unlockVault(tampered, 'correct horse'), WrongPasswordError);
});

test('fresh_iv_each_save', async () => {
  const session = await createSession('correct horse', FAST);
  const data = { schema: 1, items: [] };
  const a = await encryptVault(session, data, 1);
  const b = await encryptVault(session, data, 1);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.data, b.data);
});

test('default_iterations_is_600000', async () => {
  assert.equal(ITERATIONS, 600000);
  const session = await createSession('password1');
  assert.equal(session.kdf.iterations, 600000);
});

test('file_shape', async () => {
  const session = await createSession('correct horse', FAST);
  const file = await encryptVault(session, { schema: 1, items: [] }, 7);
  assert.equal(file.format, 'passwordvault');
  assert.equal(file.version, 1);
  assert.equal(file.rev, 7);
  assert.equal(file.kdf.name, 'PBKDF2-SHA256');
  assert.equal(file.kdf.iterations, FAST);
  assert.equal(b64len(file.kdf.salt), 16);
  assert.equal(b64len(file.iv), 12);
});

test('salt_is_new_for_each_session', async () => {
  const a = await createSession('correct horse', FAST);
  const b = await createSession('correct horse', FAST);
  assert.notEqual(a.kdf.salt, b.kdf.salt);
});

test('key_not_extractable', async () => {
  const session = await createSession('correct horse', FAST);
  assert.equal(session.key.extractable, false);
});

test('unsupported_version_or_format_throws', async () => {
  const session = await createSession('correct horse', FAST);
  const file = await encryptVault(session, { schema: 1, items: [] }, 0);
  await assert.rejects(unlockVault({ ...file, version: 2 }, 'correct horse'), UnsupportedFormatError);
  await assert.rejects(unlockVault({ ...file, format: 'other' }, 'correct horse'), UnsupportedFormatError);
  await assert.rejects(
    unlockVault({ ...file, kdf: { ...file.kdf, iterations: 2_000_000_000 } }, 'correct horse'),
    UnsupportedFormatError);
});

test('unlock_returns_session_usable_for_saving', async () => {
  const session = await createSession('correct horse', FAST);
  const file = await encryptVault(session, { schema: 1, items: [] }, 0);
  const opened = await unlockVault(file, 'correct horse');
  const next = await encryptVault(opened.session, { schema: 1, items: [{ id: 'x' }] }, 1);
  const again = await unlockVault(next, 'correct horse');
  assert.deepEqual(again.data.items, [{ id: 'x' }]);
});
