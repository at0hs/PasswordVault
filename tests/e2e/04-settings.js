import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, launch, createVault, vaultFile, PW } from './helpers.js';
import { parseImport } from '../../public/js/importer.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, 'fixtures', 'legacy-export.json');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-fixtures-'));
const write = (name, content) => { const f = path.join(tmp, name); fs.writeFileSync(f, content); return f; };

const server = await startServer();
const b = await launch();
try {
  const page = await b.newPage();
  await createVault(page, `${server.url}/?test=1`);
  const visible = (sel) => page.locator(sel).waitFor({ state: 'visible' });
  const hidden = (sel) => page.locator(sel).waitFor({ state: 'hidden' });
  const items = () => page.evaluate(() => window.__test.items());
  const rowCount = () => page.evaluate(() => document.querySelectorAll('#list li').length);

  await page.click('#btn-settings');
  await visible('#settings');

  // --- 現行形式の取り込み: 確認 → OK ---
  await page.setInputFiles('#import-file', FIXTURE);
  await visible('#import-confirm');
  assert.match(await page.locator('#import-confirm').innerText(), /3 件を取り込み \/ うち 0 件は上書き/);
  await page.click('#import-ok');
  await hidden('#import-confirm');
  await page.waitForFunction(() => window.__test.items().length === 3);
  const got = await items();
  assert.equal(got.find((i) => i.title === '勤怠システム').password, 'ぱすわーど😀');
  assert.equal(got.find((i) => i.title === '共有サーバー（メモ）').notes, '\\\\fs01\\share\\team\nアクセス権の申請は情シスへ。');
  assert.equal(await rowCount(), 3);

  // --- もう一度: 上書き件数が出る。キャンセルすると何も変わらない ---
  await page.setInputFiles('#import-file', FIXTURE);
  await visible('#import-confirm');
  assert.match(await page.locator('#import-confirm').innerText(), /3 件を取り込み \/ うち 3 件は上書き/);
  await page.click('#import-cancel');
  await hidden('#import-confirm');
  assert.equal((await items()).length, 3);

  // --- BOM 付き（Windows のメモ帳で保存したもの）も読める ---
  const bom = write('bom.json', '\uFEFF' + fs.readFileSync(FIXTURE, 'utf8'));
  await page.setInputFiles('#import-file', bom);
  await visible('#import-confirm');
  assert.match(await page.locator('#import-confirm').innerText(), /3 件を取り込み/);
  await page.click('#import-cancel');
  await hidden('#import-confirm');

  // --- 取り込めないファイル: 落ちずにメッセージを出す ---
  const bad = {
    'empty.json': ['[]', /取り込める項目がありません/],
    'invalid-rows.json': ['[{"foo":1},{"bar":2}]', /取り込める項目がありません/],
    'garbage.json': ['これはJSONではありません', /形式が正しくありません/],
    'object.json': ['{"a":1}', /形式が正しくありません/],
  };
  for (const [name, [content, re]] of Object.entries(bad)) {
    await page.setInputFiles('#import-file', write(name, content));
    await page.waitForFunction((r) => new RegExp(r).test(document.querySelector('#import-message').textContent), re.source);
    assert.equal(await page.locator('#import-confirm').isVisible(), false, name);
  }
  assert.equal((await items()).length, 3);

  // --- エクスポート: 平文の警告が出ていて、出力を取り込み直すと同じ ---
  assert.match(await page.locator('#settings').innerText(), /平文/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-btn')]);
  assert.match(download.suggestedFilename(), /^passwordvault-export-\d{8}-\d{6}\.json$/);
  const exported = fs.readFileSync(await download.path(), 'utf8');
  assert.deepEqual(parseImport(exported, new Date()).items, await items());

  // --- マスターパスワード変更 ---
  const NEW = 'a brand new passphrase';
  const change = async (cur, n1, n2) => {
    await page.fill('#pw-current', cur); await page.fill('#pw-new', n1); await page.fill('#pw-new2', n2);
    await page.click('#pw-change');
  };
  await change('wrong current', NEW, NEW);
  await page.waitForFunction(() => /現在/.test(document.querySelector('#pw-status').textContent));
  await change(PW, 'short', 'short');
  await page.waitForFunction(() => /8文字/.test(document.querySelector('#pw-status').textContent));
  await change(PW, NEW, NEW + 'x');
  await page.waitForFunction(() => /一致/.test(document.querySelector('#pw-status').textContent));

  const saltBefore = JSON.parse(fs.readFileSync(vaultFile(server.dataDir), 'utf8')).kdf.salt;
  await change(PW, NEW, NEW);
  await page.waitForFunction(() => /変更しました/.test(document.querySelector('#pw-status').textContent));
  assert.notEqual(JSON.parse(fs.readFileSync(vaultFile(server.dataDir), 'utf8')).kdf.salt, saltBefore);
  assert.equal(await page.inputValue('#pw-new'), '');

  await page.click('#settings-close');
  await hidden('#settings');
  await page.click('#btn-lock');
  await visible('#screen-lock');
  await page.fill('#master-password', PW);
  await page.press('#master-password', 'Enter');
  await visible('#unlock-error'); // 古いパスワードでは開けない
  await page.fill('#master-password', NEW);
  await page.press('#master-password', 'Enter');
  await visible('#screen-main');
  assert.equal((await items()).length, 3);

  console.log('04-settings: OK');
} finally {
  await b.close();
  server.stop();
}
