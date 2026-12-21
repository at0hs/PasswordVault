import assert from 'node:assert/strict';
import { startServer, launch, createVault, mk } from './helpers.js';

const server = await startServer();
const b = await launch();
try {
  const page = await b.newPage();
  await page.clock.install();
  await page.context().route('https://github.com/**', (r) => r.fulfill({ body: 'ok', contentType: 'text/html' }));
  await createVault(page, `${server.url}/?test=1`);

  await page.evaluate((items) => window.__test.seed(items), [
    mk({ id: '1', title: 'GitHub', url: 'https://github.com/login', username: 'tanaka.s', password: 'Kx9#mP2vLq8w',
      tags: ['開発', '仕事'], favorite: true, notes: '2段階認証' }),
    mk({ id: '2', title: '社内VPN', url: 'https://vpn.example.co.jp', username: 'E012345', password: 'pw2', tags: ['社内'] }),
    mk({ id: '3', title: '共有サーバー（メモ）', notes: 'アクセス権は情シスへ', tags: ['社内'] }),
    mk({ id: '4', title: 'JS', url: 'javascript:alert(1)', username: 'u4', password: 'p4' }),
    mk({ id: '5', title: '<img src=x onerror=window.__pwned=1>', username: 'u5', password: 'p5', notes: '<b>bold</b>' }),
  ]);
  const rows = page.locator('#list li');
  assert.equal(await rows.count(), 5);

  // --- 検索 ---
  await page.fill('#q', 'vpn');
  assert.equal(await rows.count(), 1);
  await page.fill('#q', '');
  assert.equal(await rows.count(), 5);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'q');
  await page.keyboard.type('a/b'); // 入力中の / は文字として入る
  assert.equal(await page.inputValue('#q'), 'a/b');
  await page.fill('#q', '');

  // --- チップ ---
  assert.deepEqual(await page.locator('#chips button').allInnerTexts(),
    ['すべて', '★', 'パスワード', 'メモ', '開発', '仕事', '社内']);
  await page.click('#chips button:has-text("★")');
  assert.deepEqual(await page.locator('#list li .title').allInnerTexts(), ['GitHub']);
  await page.click('#chips button:has-text("社内")');
  assert.equal(await rows.count(), 2);
  assert.equal(await page.locator('#chips button[aria-pressed="true"]').innerText(), '社内');
  await page.click('#chips button:has-text("すべて")');
  assert.equal(await rows.count(), 5);

  // --- 種類での絞り込み（ユーザーID・パスワードが空なら「メモ」）。検索と組み合わせられる ---
  await page.click('#chips button:has-text("メモ")');
  assert.deepEqual(await page.locator('#list li .title').allInnerTexts(), ['共有サーバー（メモ）']);
  await page.fill('#q', 'サーバー');
  assert.equal(await rows.count(), 1);
  await page.fill('#q', 'vpn');
  assert.equal(await rows.count(), 0);
  await page.fill('#q', '');
  await page.click('#chips button:has-text("パスワード")');
  assert.equal(await rows.count(), 4);
  await page.click('#chips button:has-text("すべて")');
  assert.equal(await rows.count(), 5);

  // --- 詳細・パスワード表示・コピー ---
  await page.click('#list li[data-id="1"]');
  assert.equal(await page.locator('#list li[data-id="1"]').getAttribute('aria-selected'), 'true');
  assert.match(await page.locator('#detail').innerText(), /GitHub/);
  const pass = page.locator('#detail [data-field="password"]');
  assert.doesNotMatch(await pass.innerText(), /Kx9/);
  await page.click('#detail [data-act="toggle-pass"]');
  assert.equal(await pass.innerText(), 'Kx9#mP2vLq8w');
  await page.click('#detail [data-act="toggle-pass"]');
  assert.doesNotMatch(await pass.innerText(), /Kx9/);

  await page.click('#detail [data-act="copy-pass"]');
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  assert.equal(await clip(), 'Kx9#mP2vLq8w');
  await page.clock.fastForward(29_000);
  assert.equal(await clip(), 'Kx9#mP2vLq8w');
  await page.clock.fastForward(2_000);
  assert.equal(await clip(), '');

  await page.click('#detail [data-act="copy-user"]');
  assert.equal(await clip(), 'tanaka.s');

  // --- サイトを開く: https の URL だけ。新しいページで開き、IDをコピーする ---
  const open = page.locator('#detail [data-act="open"]');
  assert.match(await open.getAttribute('rel'), /noopener/);
  assert.equal(await open.getAttribute('target'), '_blank');
  await page.evaluate(() => navigator.clipboard.writeText('x'));
  const [popup] = await Promise.all([page.context().waitForEvent('page'), open.click()]);
  assert.match(popup.url(), /^https:\/\/github\.com\/login/);
  assert.equal(await clip(), 'tanaka.s');
  await popup.close();

  // --- メモだけの項目: パスワード欄・コピーボタンが無い ---
  await page.click('#list li[data-id="3"]');
  assert.match(await page.locator('#detail').innerText(), /アクセス権は情シスへ/);
  assert.equal(await page.locator('#detail [data-field="password"]').count(), 0);
  assert.equal(await page.locator('#detail [data-act="open"]').count(), 0);

  // --- 危険な URL: 開くボタンを出さない ---
  await page.click('#list li[data-id="4"]');
  assert.equal(await page.locator('#detail [data-act="open"]').count(), 0);
  assert.equal(await page.locator('#detail a[href^="javascript"]').count(), 0);

  // --- HTML タグは文字として表示する ---
  await page.click('#list li[data-id="5"]');
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.match(await page.locator('#list').innerText(), /<img src=x onerror=window\.__pwned=1>/);
  assert.match(await page.locator('#detail').innerText(), /<b>bold<\/b>/);
  assert.equal(await page.locator('#detail b').count(), 0);
  assert.equal(await page.locator('#list img').count(), 0);

  console.log('02-browse: OK');
} finally {
  await b.close();
  server.stop();
}
