// アプリの状態と、画面・API・暗号のつなぎ込み。
import { createSession, encryptVault, unlockVault, WrongPasswordError, UnsupportedFormatError } from './crypto.js';
import { emptyVault, filterItems, collectTags } from './vault.js';
import { fetchVault, putVault, ConflictError, CorruptVaultError } from './api.js';
import { $, showScreen, toast, setError, fillIcons, copyText } from './ui.js';
import { renderChips, renderList, renderDetail } from './view.js';

const MIN_PASSWORD = 8;
const state = { session: null, data: null, rev: 0 };
const view = { query: '', tag: null, selectedId: null, showPassword: false };

const byTitle = (a, b) => a.title.localeCompare(b.title, 'ja');
const selectedItem = () => state.data?.items.find((i) => i.id === view.selectedId);

function renderAll() {
  const items = state.data.items;
  renderChips($('#chips'), collectTags(items), view.tag, (tag) => { view.tag = tag; renderAll(); });
  renderList($('#list'), filterItems(items, view).sort(byTitle), view.selectedId, (id) => {
    view.selectedId = id;
    view.showPassword = false;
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
  Object.assign(view, { query: '', tag: null, selectedId: null, showPassword: false });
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

function lock() {
  Object.assign(state, { session: null, data: null, rev: 0 });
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
  if (act === 'open' && item.username) copyText(item.username, 'ユーザーIDをコピーしました'); // リンクはそのまま開く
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
    async seed(items) { state.data.items = items; renderAll(); await save(); },
    items: () => state.data?.items,
  };
}

showEntry();
