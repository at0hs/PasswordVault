// 設定ダイアログ: マスターパスワードの変更、取り込み、エクスポート。
import { $, toast } from './ui.js';
import { WrongPasswordError } from './crypto.js';
import { shutdownServer } from './api.js';
import { confirmDialog } from './dialogs.js';
import { parseImport, planImport, applyImport, exportJson, ImportError } from './importer.js';

const MIN_PASSWORD = 8;
const pad = (n) => String(n).padStart(2, '0');
const timestamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

function status(selector, message, ok = false) {
  const el = $(selector);
  el.textContent = message;
  el.classList.toggle('ok', ok);
}

/**
 * getData(): 現在の保管庫データ / commit(items): 保存（失敗したら例外）/
 * changePassword(current, next): マスターパスワードを変更して保存 / onChange(): 画面の再描画 /
 * onStopped(): サーバー停止後の画面（平文を消してロック状態にする）
 */
export function initSettings({ getData, commit, changePassword, onChange, onStopped }) {
  let pending = null; // 取り込み待ちの項目

  const clear = () => {
    for (const id of ['#pw-current', '#pw-new', '#pw-new2']) $(id).value = '';
    status('#pw-status', '');
    status('#import-message', '');
    $('#import-file').value = '';
    $('#import-confirm').hidden = true;
    pending = null;
  };

  $('#btn-settings').addEventListener('click', () => { clear(); $('#settings').showModal(); });
  $('#settings-close').addEventListener('click', () => $('#settings').close());

  // --- マスターパスワードの変更 ---
  $('#pw-change').addEventListener('click', async () => {
    const [current, next, again] = ['#pw-current', '#pw-new', '#pw-new2'].map((id) => $(id).value);
    if (next.length < MIN_PASSWORD) return status('#pw-status', `新しいパスワードは${MIN_PASSWORD}文字以上にしてください。`);
    if (next !== again) return status('#pw-status', '確認用のパスワードが一致しません。');
    try {
      await changePassword(current, next);
    } catch (e) {
      return status('#pw-status', e instanceof WrongPasswordError ? '現在のパスワードが違います。' : e.message);
    }
    for (const id of ['#pw-current', '#pw-new', '#pw-new2']) $(id).value = '';
    status('#pw-status', 'マスターパスワードを変更しました。', true);
  });

  // --- 取り込み ---
  $('#import-file').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    $('#import-confirm').hidden = true;
    pending = null;
    status('#import-message', '');
    if (!file) return;
    try {
      const { items, skipped } = parseImport(await file.text(), new Date());
      if (items.length === 0) {
        const note = skipped ? `（読めない行が ${skipped} 件ありました）` : '';
        return status('#import-message', `取り込める項目がありません。${note}`);
      }
      const { overwritten } = planImport(getData().items, items);
      pending = items;
      $('#import-confirm-text').textContent = `${items.length} 件を取り込み / うち ${overwritten} 件は上書き`
        + (skipped ? `\n（読めない行 ${skipped} 件は除きます）` : '');
      $('#import-confirm').hidden = false;
    } catch (e) {
      status('#import-message', e instanceof ImportError ? e.message : `読み込みに失敗しました: ${e.message}`);
    }
  });
  $('#import-cancel').addEventListener('click', () => {
    pending = null;
    $('#import-confirm').hidden = true;
    $('#import-file').value = '';
  });
  $('#import-ok').addEventListener('click', async () => {
    if (!pending) return;
    try {
      await commit(applyImport(getData().items, pending));
    } catch (e) {
      return status('#import-message', e.message);
    }
    const count = pending.length;
    pending = null;
    $('#import-confirm').hidden = true;
    $('#import-file').value = '';
    status('#import-message', `${count} 件を取り込みました。`, true);
    onChange();
  });

  // --- サーバーの停止 ---
  $('#btn-shutdown').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'サーバーを停止', message: '停止すると、start.bat を実行するまで保管庫を開けません。', okLabel: '停止する',
    });
    if (!ok) return;
    try {
      await shutdownServer();
    } catch (e) {
      return status('#shutdown-status', e.message);
    }
    status('#shutdown-status', 'サーバーを停止しました。このタブは閉じて構いません。', true);
    $('#settings').close();
    onStopped();
  });

  // --- エクスポート（平文） ---
  $('#export-btn').addEventListener('click', () => {
    const blob = new Blob([exportJson(getData())], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `passwordvault-export-${timestamp(new Date())}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('エクスポートしました（平文です。取り扱いに注意してください）');
  });
}
