// E2E 用の補助。開発時のみ使う（Playwright は導入済みのものを使う）。
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 一時フォルダ（または指定した dataDir）で pvserver.py を起動する。 */
export async function startServer(dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-e2e-'))) {
  const proc = spawn('python3', [path.join(ROOT, 'pvserver.py'), '--port', '0',
    '--data-dir', dataDir, '--log-dir', path.join(dataDir, '..', path.basename(dataDir) + '-logs')],
  { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve, reject) => {
    let buf = '';
    proc.stdout.on('data', (d) => {
      buf += d;
      const m = buf.match(/PORT=(\d+)/);
      if (m) resolve(Number(m[1]));
    });
    proc.on('exit', (code) => reject(new Error(`server exited early (${code})`)));
  });
  return {
    url: `http://127.0.0.1:${port}`,
    dataDir,
    stop() { proc.removeAllListeners('exit'); proc.kill(); },
  };
}

/** chromium を起動する。newPage() は毎回新しいコンテキスト（別プロファイル相当）で開く。 */
export async function launch() {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  return {
    browser,
    async newPage() {
      const context = await browser.newContext();
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      return page;
    },
    close: () => browser.close(),
  };
}

export function vaultFile(dataDir) {
  return path.join(dataDir, 'vault.json');
}

export const PW = 'correct horse battery';
const visible = (page, sel) => page.locator(sel).waitFor({ state: 'visible' });

/** 初回設定を UI で行い、メイン画面まで進む。 */
export async function createVault(page, url, pw = PW) {
  await page.goto(url);
  await visible(page, '#screen-setup');
  await page.fill('#setup-password', pw);
  await page.fill('#setup-confirm', pw);
  await page.press('#setup-confirm', 'Enter');
  await visible(page, '#screen-main');
}

/** ロック画面でパスワードを入れてメイン画面まで進む。 */
export async function unlock(page, pw = PW) {
  await visible(page, '#screen-lock');
  await page.fill('#master-password', pw);
  await page.press('#master-password', 'Enter');
  await visible(page, '#screen-main');
}

/** テスト用に、項目をまとめて投入する（?test=1 の __test.seed を使う）。 */
export function mk(over) {
  return { id: 'x', title: 't', url: '', username: '', password: '', notes: '', tags: [], favorite: false,
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    passwordChangedAt: '2026-12-01T00:00:00.000Z', history: [], ...over };
}
