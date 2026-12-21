import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, launch, vaultFile } from './helpers.js';

const PW = 'correct horse battery';
const visible = (page, sel) => page.locator(sel).waitFor({ state: 'visible' });

let server = await startServer();
const b1 = await launch();
try {
  const url = `${server.url}/?test=1`;

  // --- 初回セットアップ ---
  const page = await b1.newPage();
  await page.goto(url);
  await visible(page, '#screen-setup');

  await page.fill('#setup-password', '1234567');
  await page.fill('#setup-confirm', '1234567');
  await page.press('#setup-confirm', 'Enter');
  assert.match(await page.locator('#setup-error').innerText(), /8文字/);

  await page.fill('#setup-password', PW);
  await page.fill('#setup-confirm', PW + 'x');
  await page.press('#setup-confirm', 'Enter');
  assert.match(await page.locator('#setup-error').innerText(), /一致/);

  await page.fill('#setup-confirm', PW);
  await page.press('#setup-confirm', 'Enter');
  await visible(page, '#screen-main');
  assert.equal(JSON.parse(fs.readFileSync(vaultFile(server.dataDir), 'utf8')).rev, 1);

  // --- ロック → 誤ったパスワード → 正しいパスワード ---
  await page.click('#btn-lock');
  await visible(page, '#screen-lock');
  await page.fill('#master-password', 'wrong password');
  await page.press('#master-password', 'Enter');
  await visible(page, '#unlock-error');
  assert.match(await page.locator('#unlock-error').innerText(), /違/);
  await page.fill('#master-password', PW);
  await page.press('#master-password', 'Enter');
  await visible(page, '#screen-main');

  // --- 別のブラウザ（別プロファイル）でも同じ保管庫が出る ---
  const b2 = await launch();
  const other = await b2.newPage();
  await other.goto(url);
  await visible(other, '#screen-lock');
  await other.fill('#master-password', PW);
  await other.press('#master-password', 'Enter');
  await visible(other, '#screen-main');

  // --- サイトデータを消しても残る ---
  await other.evaluate(async () => {
    localStorage.clear(); sessionStorage.clear();
    for (const db of await indexedDB.databases()) indexedDB.deleteDatabase(db.name);
  });
  await other.context().clearCookies();
  await other.reload();
  await visible(other, '#screen-lock');
  await other.fill('#master-password', PW);
  await other.press('#master-password', 'Enter');
  await visible(other, '#screen-main');

  // --- 2 つの画面で保存: 後から保存した側は 409 で、上書きしない ---
  await page.reload();
  await visible(page, '#screen-lock');
  await page.fill('#master-password', PW);
  await page.press('#master-password', 'Enter');
  await visible(page, '#screen-main');
  await page.evaluate(() => window.__test.seed([{ id: 'a', title: 'A が保存', url: '', username: '', password: '',
    notes: '', tags: [], favorite: false, createdAt: 'x', updatedAt: 'x', passwordChangedAt: 'x', history: [] }]));
  const revAfterA = JSON.parse(fs.readFileSync(vaultFile(server.dataDir), 'utf8')).rev;
  const bytesAfterA = fs.readFileSync(vaultFile(server.dataDir));

  const outcome = await other.evaluate(() => window.__test.save().then(() => 'saved', (e) => e.name));
  assert.equal(outcome, 'ConflictError');
  assert.match(await other.locator('#toast').innerText(), /再読み込み/);
  assert.deepEqual(fs.readFileSync(vaultFile(server.dataDir)), bytesAfterA);
  assert.equal(JSON.parse(bytesAfterA.toString()).rev, revAfterA);
  await b2.close();

  // --- 壊れた vault.json: 上書きせず、案内を出す ---
  server.stop();
  fs.writeFileSync(vaultFile(server.dataDir), '{oops');
  server = await startServer(server.dataDir);
  const broken = await b1.newPage();
  await broken.goto(`${server.url}/?test=1`);
  await visible(broken, '#screen-fatal');
  const msg = await broken.locator('#screen-fatal').innerText();
  assert.match(msg, /読み込めません/);
  assert.match(msg, /backups/);
  assert.equal(fs.readFileSync(vaultFile(server.dataDir), 'utf8'), '{oops');

  console.log('01-setup-unlock: OK');
} finally {
  await b1.close();
  server.stop();
}
