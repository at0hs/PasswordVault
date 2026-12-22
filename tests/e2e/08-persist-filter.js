// 選んだ絞り込みチップは、再読み込み・再ロック解除の後も残る。
import assert from 'node:assert/strict';
import { startServer, launch, createVault, unlock, mk } from './helpers.js';

const server = await startServer();
const b = await launch();
try {
  const page = await b.newPage();
  await createVault(page, `${server.url}/?test=1`);
  await page.evaluate((items) => window.__test.seed(items), [
    mk({ id: '1', title: 'A', username: 'u', password: 'p', tags: ['仕事'] }),
    mk({ id: '2', title: 'B', notes: 'memo' }),
  ]);
  const pressed = () => page.locator('#chips button[aria-pressed="true"]').innerText();
  const titles = () => page.locator('#list li .title').allInnerTexts();
  const reload = async () => { await page.reload(); await unlock(page); };

  await page.click('#chips button:has-text("仕事")');
  await page.fill('#q', 'A');
  await reload();
  assert.equal(await pressed(), '仕事');
  assert.deepEqual(await titles(), ['A']);
  assert.equal(await page.inputValue('#q'), ''); // 検索文字列は保存しない

  await page.click('#btn-lock');
  await unlock(page);
  assert.equal(await pressed(), '仕事');

  await page.click('#chips button:has-text("メモ")');
  await reload();
  assert.equal(await pressed(), 'メモ');
  assert.deepEqual(await titles(), ['B']);

  // 選んでいたタグが無くなったら「すべて」に戻る
  await page.click('#chips button:has-text("仕事")');
  await page.click('#list li');
  await page.click('#detail [data-act="edit"]');
  await page.fill('#f-tags', '');
  await page.click('#btn-save');
  await page.locator('#item-form').waitFor({ state: 'hidden' });
  assert.equal(await pressed(), 'すべて');
  assert.equal((await titles()).length, 2);
  await reload();
  assert.equal(await pressed(), 'すべて');

  console.log('08-persist-filter: OK');
} finally {
  await b.close();
  server.stop();
}
