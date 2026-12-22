// アプリの状態と、画面・API・暗号のつなぎ込み。
import { createSession, encryptVault, unlockVault, WrongPasswordError, UnsupportedFormatError } from './crypto.js';
import { initSettings } from './settings.js';
import { loadFilter, saveFilter, sanitizeFilter } from './prefs.js';
import { emptyVault, filterItems, collectTags, newItem, updateItem } from './vault.js';
import { fetchVault, putVault, ConflictError, CorruptVaultError } from './api.js';
import { $, showScreen, toast, setError, fillIcons, copyText } from './ui.js';
import { renderChips, renderList, renderDetail } from './view.js';
import {
  openItemForm, closeItemForm, readItemForm, setFormError, confirmDialog, openGenerator, initGenerator,
} from './dialogs.js';

const MIN_PASSWORD = 8;
const state = { session: null, data: null, rev: 0 };
const view = { query: '', filter: null, selectedId: null, showPassword: false, historyOpen: false, historyReveal: new Set() };
let editingId = null;

function selectItem(id) {
  Object.assign(view, { selectedId: id, showPassword: false, historyOpen: false });
  view.historyReveal.clear();
}

const byTitle = (a, b) => a.title.localeCompare(b.title, 'ja');
const selectedItem = () => state.data?.items.find((i) => i.id === view.selectedId);

function renderAll() {
  const items = state.data.items;
  const tags = collectTags(items);
  view.filter = sanitizeFilter(view.filter, tags);
  saveFilter(view.filter);
  renderChips($('#chips'), tags, view.filter, (filter) => { view.filter = filter; renderAll(); });
  renderList($('#list'), filterItems(items, view).sort(byTitle), view.selectedId, (id) => {
    selectItem(id);
    renderAll();
  });
  renderDetail($('#detail'), selectedItem(), view);
}

/** 暗号化して保存する。版が古い（別の画面で更新済み）ときは上書きせず通知する。 */
export async function save() {
  const file = await encryptVault(state.session, state.data, state.rev);
  try {
    state.rev = await putVault(file);
  } catch (e) {
    if (e instanceof ConflictError) toast(e.message, 6000);
    throw e;
  }
}

function enterMain() {
  Object.assign(view, { query: '', filter: loadFilter() });
  selectItem(null);
  $('#q').value = '';
  renderAll();
  showScreen('main');
}

async function showEntry() {
  try {
    const file = await fetchVault();
    showScreen(file ? 'lock' : 'setup');
    $(file ? '#master-password' : '#setup-password').focus();
  } catch (e) {
    $('#fatal-message').textContent = e instanceof CorruptVaultError
      ? '保管庫ファイルを読み込めません。\ndata/backups/ にあるバックアップから復元できます（手順は README を参照）。\nこのファイルは上書きされていません。'
      : `読み込みに失敗しました。サーバーが起動しているか確認してください。\n(${e.message})`;
    showScreen('fatal');
  }
}

async function onSetup(ev) {
  ev.preventDefault();
  const pw = $('#setup-password').value;
  if (pw.length < MIN_PASSWORD) return setError('#setup-error', `マスターパスワードは${MIN_PASSWORD}文字以上にしてください。`);
  if (pw !== $('#setup-confirm').value) return setError('#setup-error', '確認用のパスワードが一致しません。');
  setError('#setup-error', '');
  state.session = await createSession(pw);
  state.data = emptyVault();
  state.rev = 0;
  try {
    await save();
  } catch (e) {
    return setError('#setup-error', e.message);
  }
  $('#setup-password').value = $('#setup-confirm').value = '';
  enterMain();
}

async function onUnlock(ev) {
  ev.preventDefault();
  setError('#unlock-error', '');
  try {
    const file = await fetchVault(); // 別の画面での更新を取り込むため、毎回読み直す
    if (!file) return showEntry();
    const { session, data } = await unlockVault(file, $('#master-password').value);
    Object.assign(state, { session, data, rev: file.rev });
    $('#master-password').value = '';
    enterMain();
  } catch (e) {
    if (e instanceof WrongPasswordError) setError('#unlock-error', 'マスターパスワードが違います。');
    else if (e instanceof UnsupportedFormatError || e instanceof CorruptVaultError) setError('#unlock-error', e.message);
    else setError('#unlock-error', `エラーが発生しました: ${e.message}`);
  }
}

/** ロック時に、非表示の画面にも平文（一覧・詳細・フォーム・生成結果）を残さない。 */
function clearSensitiveUi() {
  for (const sel of ['#list', '#detail', '#chips']) $(sel).replaceChildren();
  for (const sel of ['#q', '#f-title', '#f-url', '#f-user', '#f-pass', '#f-tags', '#f-notes',
    '#pw-current', '#pw-new', '#pw-new2', '#import-file']) $(sel).value = '';
  $('#f-fav').checked = false;
  for (const sel of ['#gen-out', '#gen-bits', '#import-confirm-text']) $(sel).textContent = '';
  $('#import-confirm').hidden = true;
  Object.assign(view, { query: '', filter: null });
  selectItem(null);
  editingId = null;
}

function lock() {
  Object.assign(state, { session: null, data: null, rev: 0 });
  clearSensitiveUi();
  $('#master-password').value = '';
  setError('#unlock-error', '');
  showEntry();
}

function onDetailClick(ev) {
  const act = ev.target.closest('[data-act]')?.dataset.act;
  const item = selectedItem();
  if (!act || !item) return;
  if (act === 'toggle-pass') { view.showPassword = !view.showPassword; renderDetail($('#detail'), item, view); }
  if (act === 'copy-pass') copyText(item.password, 'パスワードをコピーしました（30秒後に消去）');
  if (act === 'copy-user') copyText(item.username, 'ユーザーIDをコピーしました');
  const index = Number(ev.target.closest('[data-act]').dataset.index);
  if (act === 'edit') { editingId = item.id; openItemForm(item); }
  if (act === 'delete') deleteSelected(item);
  if (act === 'history-toggle') { view.historyOpen = !view.historyOpen; renderDetail($('#detail'), item, view); }
  if (act === 'toggle-history-pass') {
    if (!view.historyReveal.delete(index)) view.historyReveal.add(index);
    renderDetail($('#detail'), item, view);
  }
  if (act === 'copy-history-pass') copyText(item.history[index].password, 'パスワードをコピーしました（30秒後に消去）');
  if (act === 'open' && item.username) copyText(item.username, 'ユーザーIDをコピーしました'); // リンクはそのまま開く
}

/** 保存に失敗したら元のデータに戻す。 */
async function commit(nextItems) {
  const previous = state.data;
  state.data = { ...previous, items: nextItems };
  try {
    await save();
  } catch (e) {
    state.data = previous;
    throw e;
  }
}

/** 現在のパスワードを確かめてから、新しいソルトで鍵を作り直して保存する。 */
async function changePassword(current, next) {
  const file = await fetchVault();
  await unlockVault(file, current); // 違えば WrongPasswordError
  const previous = state.session;
  state.session = await createSession(next);
  try {
    await save();
  } catch (e) {
    state.session = previous;
    throw e;
  }
}

let submitting = false; // 二重送信で項目が重複しないように

async function onItemSubmit(ev) {
  ev.preventDefault();
  if (submitting) return;
  const fields = readItemForm();
  if (!fields.title) return setFormError('タイトルは必須です。');
  submitting = true;
  try {
    await saveItem(fields);
  } finally {
    submitting = false;
  }
}

async function saveItem(fields) {
  const now = new Date();
  const items = state.data.items;
  let nextItems;
  let savedId = editingId;
  if (editingId) {
    nextItems = items.map((i) => (i.id === editingId ? updateItem(i, fields, now) : i));
  } else {
    const item = newItem(fields, now);
    savedId = item.id;
    nextItems = [...items, item];
  }
  try {
    await commit(nextItems);
  } catch (e) {
    return setFormError(e.message); // 入力内容は残したまま、フォームを閉じない
  }
  if (!editingId) selectItem(savedId);
  closeItemForm();
  renderAll();
}

async function deleteSelected(item) {
  const ok = await confirmDialog({ title: '項目を削除', message: `「${item.title}」を削除します。元に戻せません。` });
  if (!ok) return;
  try {
    await commit(state.data.items.filter((i) => i.id !== item.id));
  } catch (e) {
    return toast(e.message);
  }
  selectItem(null);
  renderAll();
}

function onGlobalKey(ev) {
  const t = ev.target;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable;
  if (ev.key === '/' && !typing && !$('#screen-main').hidden) {
    ev.preventDefault();
    $('#q').focus();
  }
}

fillIcons();
initGenerator();
initSettings({
  getData: () => state.data, commit, changePassword, onChange: renderAll,
  onStopped() {
    Object.assign(state, { session: null, data: null, rev: 0 });
    clearSensitiveUi();
    $('#fatal-message').textContent = 'サーバーを停止しました。\nこのタブは閉じて構いません。再開するには start.bat を実行してください。';
    showScreen('fatal');
  },
});
$('#btn-new').addEventListener('click', () => { editingId = null; openItemForm(null); });
$('#open-gen').addEventListener('click', () => openGenerator());
$('#item-form').addEventListener('submit', onItemSubmit);
$('#btn-cancel').addEventListener('click', closeItemForm);
$('#btn-pass-toggle').addEventListener('click', () => {
  const input = $('#f-pass');
  input.type = input.type === 'password' ? 'text' : 'password';
});
$('#btn-gen-fill').addEventListener('click', async () => {
  const password = await openGenerator({ withUse: true });
  if (password) $('#f-pass').value = password;
});
$('#detail').addEventListener('click', onDetailClick);
$('#q').addEventListener('input', (ev) => { view.query = ev.target.value; renderAll(); });
document.addEventListener('keydown', onGlobalKey);
$('#setup-form').addEventListener('submit', onSetup);
$('#lock-form').addEventListener('submit', onUnlock);
$('#btn-lock').addEventListener('click', lock);

// テスト用の操作口。URL に ?test=1 があるときだけ有効にする。
if (new URLSearchParams(location.search).has('test')) {
  window.__test = {
    save,
    async seed(items) { state.data = { ...state.data, items }; renderAll(); await save(); },
    items: () => state.data?.items,
  };
}

showEntry();
