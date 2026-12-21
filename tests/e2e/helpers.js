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
