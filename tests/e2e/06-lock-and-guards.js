// 最終レビューで見つかった問題の再現テスト。
import assert from 'node:assert/strict';
import { startServer, launch, createVault, mk } from './helpers.js';

const server = await startServer();
const b = await launch();
try {
  const page = await b.newPage();
  await createVault(page, `${server.url}/?test=1`);
  await page.evaluate((items) => window.__test.seed(items), [
    mk({ id: '1', title: 'GitHub', username: 'tanaka.s', password: 'Kx9#mP2vLq8w', notes: '秘密のメモ' }),
  ]);
  const visible = (sel) => page.locator(sel).waitFor({ state: 'visible' });

  // --- ロックしたら、非表示の画面にも平文を残さない ---
  await page.click('#list li');
  await page.click('#detail [data-act="toggle-pass"]');
  await page.click('#detail [data-act="edit"]');
  await visible('#item-form');
  await page.click('#btn-cancel'); // 入力欄に値が残ったまま閉じる
  await page.click('#btn-lock');
  await visible('#screen-lock');
  const leftovers = await page.evaluate(() => ({
    list: document.querySelector('#list').children.length,
    detail: document.querySelector('#detail').textContent,
    chips: document.querySelector('#chips').children.length,
    title: document.querySelector('#f-title').value,
    pass: document.querySelector('#f-pass').value,
    notes: document.querySelector('#f-notes').value,
    query: document.querySelector('#q').value,
    body: document.body.textContent,
  }));
  assert.deepEqual([leftovers.list, leftovers.detail, leftovers.chips], [0, '', 0]);
  assert.deepEqual([leftovers.title, leftovers.pass, leftovers.notes, leftovers.query], ['', '', '', '']);
  assert.ok(!leftovers.body.includes('Kx9#mP2vLq8w') && !leftovers.body.includes('秘密のメモ'));

  // --- 保存ボタンの二重送信で、項目が重複しない ---
  await page.fill('#master-password', 'correct horse battery');
  await page.press('#master-password', 'Enter');
  await visible('#screen-main');
  await page.click('#btn-new');
  await page.fill('#f-title', '二重送信');
  await page.evaluate(() => { // 保存が終わる前に 2 回送信される状況
    const form = document.querySelector('#item-form');
    form.requestSubmit();
    form.requestSubmit();
  });
  await page.locator('#item-form').waitFor({ state: 'hidden' });
  await page.waitForTimeout(300);
  const titles = (await page.evaluate(() => window.__test.items())).map((i) => i.title);
  assert.equal(titles.filter((t) => t === '二重送信').length, 1);
  // 2 回目の送信が「別の画面で更新されました」という誤った通知を出さない
  assert.doesNotMatch(await page.locator('#toast').innerText(), /再読み込み/);
  assert.equal(await page.locator('#form-error').innerText(), '');

  console.log('06-lock-and-guards: OK');
} finally {
  await b.close();
  server.stop();
}
