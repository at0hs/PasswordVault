import assert from 'node:assert/strict';
import { startServer, launch, createVault, unlock } from './helpers.js';

const server = await startServer();
const b = await launch();
try {
  const page = await b.newPage();
  const url = `${server.url}/?test=1`;
  await createVault(page, url);
  const visible = (sel) => page.locator(sel).waitFor({ state: 'visible' });
  const hidden = (sel) => page.locator(sel).waitFor({ state: 'hidden' });
  const items = () => page.evaluate(() => window.__test.items());
  // コピーは非同期なので、一致するまで待つ
  const clipIs = (expected) => page.waitForFunction(
    async (text) => (await navigator.clipboard.readText()) === text, expected);

  // --- 新規作成: タイトル必須 ---
  await page.click('#btn-new');
  await visible('#item-form');
  await page.click('#btn-save');
  assert.match(await page.locator('#form-error').innerText(), /タイトル/);
  assert.equal(await page.locator('#item-form').isVisible(), true);

  // --- 日本語・絵文字・改行を保存して、再読み込み後も同じ ---
  const notes = '一行目\n二行目 😀\n\t三行目';
  await page.fill('#f-title', '銀行🏦');
  await page.fill('#f-url', 'https://bank.example/login');
  await page.fill('#f-user', 'user01');
  await page.fill('#f-pass', 'ぱすわーど😀');
  await page.fill('#f-tags', '金融, 仕事');
  await page.check('#f-fav');
  await page.fill('#f-notes', notes);
  await page.click('#btn-save');
  await hidden('#item-form');
  assert.equal(await page.locator('#list li').count(), 1);
  assert.match(await page.locator('#detail').innerText(), /銀行🏦/);

  await page.reload();
  await unlock(page);
  const [saved] = await items();
  assert.equal(saved.title, '銀行🏦');
  assert.equal(saved.password, 'ぱすわーど😀');
  assert.equal(saved.notes, notes);
  assert.deepEqual(saved.tags, ['金融', '仕事']);
  assert.equal(saved.favorite, true);

  // --- 編集: タイトルだけ変えても履歴は増えない ---
  await page.click('#list li');
  assert.equal(await page.locator('#detail [data-act="history-toggle"]').count(), 0);
  await page.click('#detail [data-act="edit"]');
  await visible('#item-form');
  assert.equal(await page.inputValue('#f-title'), '銀行🏦');
  assert.equal(await page.inputValue('#f-tags'), '金融, 仕事');
  assert.equal(await page.inputValue('#f-notes'), notes);
  await page.fill('#f-title', '銀行');
  await page.click('#btn-save');
  await hidden('#item-form');
  assert.equal(await page.locator('#detail [data-act="history-toggle"]').count(), 0);

  // --- パスワードを変えると、旧パスワードが履歴に 1 件出る ---
  await page.click('#detail [data-act="edit"]');
  await page.fill('#f-pass', 'NewPass1!');
  await page.click('#btn-save');
  await hidden('#item-form');
  await page.click('#detail [data-act="history-toggle"]');
  assert.equal(await page.locator('#detail .history li').count(), 1);
  assert.doesNotMatch(await page.locator('#detail .history').innerText(), /ぱすわーど/);
  await page.click('#detail .history [data-act="toggle-history-pass"]');
  assert.match(await page.locator('#detail .history').innerText(), /ぱすわーど😀/);
  await page.click('#detail .history [data-act="copy-history-pass"]');
  await clipIs('ぱすわーど😀');

  // --- 削除: キャンセルでは消えず、OK で消える ---
  await page.click('#detail [data-act="delete"]');
  await visible('#confirm');
  await page.click('#confirm-cancel');
  await hidden('#confirm');
  assert.equal(await page.locator('#list li').count(), 1);
  await page.click('#detail [data-act="delete"]');
  await visible('#confirm');
  await page.click('#confirm-ok');
  await hidden('#confirm');
  await page.waitForFunction(() => document.querySelectorAll('#list li').length === 0); // 保存が終わるまで待つ
  assert.equal(await page.locator('#detail [data-act="edit"]').count(), 0);
  await page.reload();
  await unlock(page);
  assert.equal((await items()).length, 0);

  // --- 生成ダイアログ ---
  const setRange = (sel, v) => page.evaluate(([s, val]) => {
    const e = document.querySelector(s); e.value = val; e.dispatchEvent(new Event('input', { bubbles: true }));
  }, [sel, String(v)]);
  await page.click('#open-gen');
  await visible('#gen');
  assert.equal(await page.locator('#gen-use').isVisible(), false);
  assert.match(await page.locator('#gen-out').innerText(), /^([A-Z][a-z]+-){4}[A-Z][a-z]+\d{2}$/);
  assert.match(await page.locator('#gen-bits').innerText(), /約 \d+ ビット/);
  await setRange('#p-words', 3);
  assert.match(await page.locator('#gen-out').innerText(), /^([A-Z][a-z]+-){2}[A-Z][a-z]+\d{2}$/);
  await page.click('[data-mode="random"]');
  await setRange('#r-len', 12);
  assert.equal((await page.locator('#gen-out').innerText()).length, 12);
  await page.click('#gen-copy');
  await clipIs(await page.locator('#gen-out').innerText());
  await page.click('#gen-close');
  await hidden('#gen');

  // --- 編集欄の「生成」→「使う」で #f-pass に入る ---
  await page.click('#btn-new');
  await visible('#item-form');
  await page.click('#btn-gen-fill');
  await visible('#gen');
  await visible('#gen-use');
  const generated = await page.locator('#gen-out').innerText();
  await page.click('#gen-use');
  await hidden('#gen');
  await page.waitForFunction((g) => document.querySelector('#f-pass').value === g, generated); // close イベントの後に入る

  console.log('03-edit: OK');
} finally {
  await b.close();
  server.stop();
}
