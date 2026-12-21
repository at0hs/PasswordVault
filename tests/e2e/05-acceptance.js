// 受け入れ確認: 別のブラウザ・サーバー再起動後も残る / 平文が保存されない / 外部通信がない。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, launch, createVault, unlock, PW } from './helpers.js';

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'legacy-export.json');
const NEW_PASSWORD = 'Zq7!newly-added-secret';
const SECRETS = [PW, NEW_PASSWORD, 'Kx9#mP2vLq8w', 'ぱすわーど😀', 'アクセス権の申請は情シスへ'];

function allFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? allFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

let server = await startServer();
const dataDir = server.dataDir;
const logDir = path.join(dataDir, '..', `${path.basename(dataDir)}-logs`);
const b1 = await launch();
const b2 = await launch();
const requests = [];
try {
  // --- 1 つ目のブラウザ: 作成 → 取り込み → 検索 → 追加 → ロック ---
  const page = await b1.newPage();
  page.on('request', (r) => requests.push(r.url()));
  await createVault(page, `${server.url}/?test=1`);
  await page.click('#btn-settings');
  await page.setInputFiles('#import-file', FIXTURE);
  await page.locator('#import-confirm').waitFor({ state: 'visible' });
  await page.click('#import-ok');
  await page.waitForFunction(() => window.__test.items().length === 3);
  await page.click('#settings-close');

  await page.fill('#q', '勤怠');
  assert.equal(await page.locator('#list li').count(), 1);
  await page.fill('#q', '');

  await page.click('#btn-new');
  await page.fill('#f-title', '追加した項目');
  await page.fill('#f-pass', NEW_PASSWORD);
  await page.click('#btn-save');
  await page.locator('#item-form').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#list li').count(), 4);
  await page.click('#btn-lock');
  await page.locator('#screen-lock').waitFor({ state: 'visible' });

  // --- サーバーを止めて再起動（ポートも変わる）→ 別のブラウザで開く ---
  server.stop();
  server = await startServer(dataDir);
  const other = await b2.newPage();
  other.on('request', (r) => requests.push(r.url()));
  await other.goto(`${server.url}/?test=1`);
  await unlock(other);
  const titles = (await other.evaluate(() => window.__test.items())).map((i) => i.title).sort();
  assert.deepEqual(titles, ['GitHub', '共有サーバー（メモ）', '勤怠システム', '追加した項目'].sort());

  // --- 平文がファイルにもログにも書かれていない ---
  for (const file of [...allFiles(dataDir), ...allFiles(logDir)]) {
    const text = fs.readFileSync(file, 'utf8');
    for (const secret of SECRETS) assert.ok(!text.includes(secret), `${secret} が ${file} に含まれている`);
  }
  assert.ok(allFiles(path.join(dataDir, 'backups')).length >= 1, 'バックアップがある');

  // --- 外部への通信がない ---
  const external = requests.filter((u) => !(u.startsWith('http://127.0.0.1:') || u.startsWith('data:') || u.startsWith('blob:')));
  assert.deepEqual(external, []);
  assert.ok(requests.length > 0);

  console.log('05-acceptance: OK');
} finally {
  await b1.close();
  await b2.close();
  server.stop();
}
