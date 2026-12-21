// 項目フォーム・確認・パスワード生成のダイアログ。
import { $, copyText } from './ui.js';
import { parseTags } from './vault.js';
import { generatePassphrase, generateRandom } from './generator.js';

// --- 項目フォーム ---
export function openItemForm(item) {
  $('#item-dialog-title').textContent = item ? '項目を編集' : '新しい項目';
  $('#f-title').value = item?.title ?? '';
  $('#f-url').value = item?.url ?? '';
  $('#f-user').value = item?.username ?? '';
  $('#f-pass').value = item?.password ?? '';
  $('#f-pass').type = 'password';
  $('#f-tags').value = item ? item.tags.join(', ') : '';
  $('#f-fav').checked = item?.favorite ?? false;
  $('#f-notes').value = item?.notes ?? '';
  setFormError('');
  $('#item-dialog').showModal();
  $('#f-title').focus();
}
export const closeItemForm = () => $('#item-dialog').close();
export const setFormError = (message) => { $('#form-error').textContent = message; };
export function readItemForm() {
  return {
    title: $('#f-title').value.trim(),
    url: $('#f-url').value.trim(),
    username: $('#f-user').value.trim(),
    password: $('#f-pass').value,
    tags: parseTags($('#f-tags').value),
    favorite: $('#f-fav').checked,
    notes: $('#f-notes').value,
  };
}

// --- 確認 ---
/** OK なら true、キャンセル（Esc を含む）なら false。 */
export function confirmDialog({ title, message, okLabel = '削除' }) {
  const dlg = $('#confirm');
  $('#confirm-title').textContent = title;
  $('#confirm-message').textContent = message;
  $('#confirm-ok').textContent = okLabel;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
  });
}

// --- パスワード生成 ---
let mode = 'phrase';
const checked = (id) => $(id).checked;

function regenerate() {
  const result = mode === 'phrase'
    ? generatePassphrase({
      words: Number($('#p-words').value), separator: $('#p-sep').value,
      capitalize: checked('#p-cap'), number: checked('#p-num'),
    })
    : generateRandom({
      length: Number($('#r-len').value),
      upper: checked('#r-up'), lower: checked('#r-lo'), digits: checked('#r-di'), symbols: checked('#r-sy'),
    });
  $('#gen-out').textContent = result ? result.text : '文字種を1つ以上選んでください';
  $('#gen-bits').textContent = result ? `強度の目安: 約 ${Math.round(result.bits)} ビット` : '';
  for (const id of ['#gen-copy', '#gen-use']) $(id).disabled = !result;
}

/** 生成ダイアログを開く。withUse なら「使う」を出し、使ったときだけパスワードを返す（それ以外は null）。 */
export function openGenerator({ withUse = false } = {}) {
  const dlg = $('#gen');
  $('#gen-use').hidden = !withUse;
  dlg.returnValue = '';
  regenerate();
  dlg.showModal();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => {
      resolve(dlg.returnValue === 'use' ? $('#gen-out').textContent : null);
    }, { once: true });
  });
}

export function initGenerator() {
  const dlg = $('#gen');
  dlg.addEventListener('input', (e) => {
    if (e.target.id === 'p-words') $('#p-words-v').textContent = e.target.value;
    if (e.target.id === 'r-len') $('#r-len-v').textContent = e.target.value;
    regenerate();
  });
  dlg.querySelectorAll('.tabs button').forEach((tab) => tab.addEventListener('click', () => {
    mode = tab.dataset.mode;
    dlg.querySelectorAll('.tabs button').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    $('#opts-phrase').hidden = mode !== 'phrase';
    $('#opts-random').hidden = mode !== 'random';
    regenerate();
  }));
  $('#gen-again').addEventListener('click', regenerate);
  $('#gen-copy').addEventListener('click', () => copyText($('#gen-out').textContent, 'コピーしました（30秒後に消去）'));
  $('#gen-use').addEventListener('click', () => dlg.close('use'));
  $('#gen-close').addEventListener('click', () => dlg.close('close'));
  $('#confirm-ok').addEventListener('click', () => $('#confirm').close('ok'));
  $('#confirm-cancel').addEventListener('click', () => $('#confirm').close('cancel'));
}
