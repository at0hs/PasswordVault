// 使ってみて見つかった点: 見た目の崩れ、favicon、サーバーの停止。
import assert from 'node:assert/strict';
import { startServer, launch, createVault } from './helpers.js';

const server = await startServer();
const b = await launch();
try {
  const page = await b.newPage();
  await page.emulateMedia({ colorScheme: 'dark' });
  await createVault(page, `${server.url}/?test=1`);
  const visible = (sel) => page.locator(sel).waitFor({ state: 'visible' });

  // favicon
  const icon = await page.evaluate(() => document.querySelector('link[rel="icon"]').href);
  assert.match(icon, /^data:image\/svg\+xml/);

  // お気に入りのチェックボックスに、入力欄用のフォーカス枠（内側にずれた枠）が付かない
  await page.click('#btn-new');
  await visible('#item-form');
  await page.focus('#f-fav');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#f-fav')).outlineOffset), '0px');
  await page.click('#btn-cancel');

  // ダークモードでも、区切りのプルダウンの文字が読める
  await page.click('#open-gen');
  await visible('#gen');
  const contrast = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('#p-sep'));
    const lum = (rgb) => {
      const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => v / 255);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return Math.abs(lum(cs.color) - lum(cs.backgroundColor));
  });
  assert.ok(contrast > 0.4, `コントラスト不足: ${contrast}`);
  await page.click('#gen-close');

  // ヘッダーのボタン: アイコンと文字の縦位置が揃っている
  const offsets = await page.evaluate(() => ['#open-gen', '#btn-new', '#btn-settings', '#btn-lock'].map((sel) => {
    const btn = document.querySelector(sel);
    const svg = btn.querySelector('svg').getBoundingClientRect();
    const textNode = [...btn.childNodes].reverse().find((n) => n.nodeType === Node.TEXT_NODE);
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const text = range.getBoundingClientRect();
    return { sel, diff: Math.abs((svg.top + svg.bottom) / 2 - (text.top + text.bottom) / 2) };
  }));
  for (const { sel, diff } of offsets) assert.ok(diff < 1.5, `${sel}: アイコンと文字が ${diff}px ずれている`);

  // 設定からサーバーを停止できる
  await page.click('#btn-settings');
  await visible('#settings');
  await page.click('#btn-shutdown');
  await visible('#confirm');
  assert.equal(await page.locator('#confirm-ok').innerText(), '停止する');
  await page.click('#confirm-ok');
  await page.waitForFunction(() => /停止しました/.test(document.querySelector('#shutdown-status').textContent));
  await page.waitForFunction(() => fetch('/api/vault').then(() => false, () => true));

  console.log('07-polish: OK');
} finally {
  await b.close();
  server.stop();
}
