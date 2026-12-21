// 試作用ロジック（Tailwind版と共通の動き。クラス名だけが違う）
const ICONS = {
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><circle cx="16" cy="16" r="1"/><circle cx="12" cy="12" r="1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  link: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24">${ICONS[n]}</svg>`;
document.querySelectorAll('[data-icon]').forEach(e => e.innerHTML = icon(e.dataset.icon));

const items = [
  { id: 1, title: 'GitHub', url: 'https://github.com/login', user: 'tanaka.s', pw: 'Kx9#mP2vLq8w', tags: ['開発', '仕事'], fav: true, note: '2段階認証あり。バックアップコードは金庫に保管。', updated: '2026-12-10' },
  { id: 2, title: '勤怠システム', url: 'https://kintai.example.co.jp', user: 'E012345', pw: 'mango-river-lamp-42', tags: ['社内'], fav: true, note: '', updated: '2026-11-02' },
  { id: 3, title: '経費精算', url: 'https://keihi.example.co.jp', user: 'tanaka.s@example.co.jp', pw: 'Tz7!qW3nBv5e', tags: ['社内'], fav: false, note: '90日ごとに変更が必要。', updated: '2026-10-21' },
  { id: 4, title: '社内VPN', url: 'https://vpn.example.co.jp', user: 'tanaka.s', pw: 'brick-ocean-quiet-9', tags: ['社内', 'インフラ'], fav: false, note: '', updated: '2026-09-30' },
  { id: 5, title: 'Microsoft 365', url: 'https://login.microsoftonline.com', user: 'tanaka.s@example.co.jp', pw: 'Hs4$kD8yRa2m', tags: ['仕事'], fav: false, note: '', updated: '2026-08-15' },
  { id: 6, title: '共有サーバー（メモ）', url: '', user: '', pw: '', tags: ['インフラ'], fav: false, note: '\\\\fs01\\share\\team\nアクセス権の申請は情シスへ。', updated: '2026-07-04' },
];
const state = { q: '', tag: 'すべて', sel: 1, show: false };
const $ = (s) => document.querySelector(s);
const esc = (s) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 1400); }
async function copy(text, msg) { await navigator.clipboard.writeText(text).catch(() => {}); toast(msg); }

function visible() {
  const q = state.q.toLowerCase();
  return items.filter(i =>
    (state.tag === 'すべて' || (state.tag === '★' ? i.fav : i.tags.includes(state.tag))) &&
    (!q || [i.title, i.user, i.url, i.note].some(v => v.toLowerCase().includes(q))));
}
function render() {
  const tags = ['すべて', '★', ...new Set(items.flatMap(i => i.tags))];
  $('#chips').innerHTML = tags.map(t => `<button class="chip" aria-pressed="${t === state.tag}" data-tag="${t}">${t}</button>`).join('');
  $('#list').innerHTML = visible().map(i => `
    <li class="row" role="option" aria-selected="${i.id === state.sel}" data-id="${i.id}">
      <div class="avatar">${esc(i.title[0])}</div>
      <div class="meta"><div class="title">${esc(i.title)}</div><div class="sub">${esc(i.user || 'メモ')}</div></div>
      ${i.fav ? `<span class="star">${icon('star')}</span>` : ''}
    </li>`).join('');
  const it = items.find(i => i.id === state.sel);
  if (!it) { $('#detail').innerHTML = '<div class="empty">項目を選択してください</div>'; return; }
  const f = (label, val, extra = '') => `<div class="field"><span class="label">${label}</span><span class="value">${val}</span>${extra}</div>`;
  $('#detail').innerHTML = `
    <h1>${esc(it.title)} <button class="btn icon" title="編集">${icon('edit')}</button></h1>
    <div class="tags">${it.tags.map(t => `<span class="tag">${t}</span>`).join('')}</div>
    <div class="card">
      ${it.url ? f('サイト', `<a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.url)}</a>`,
        `<button class="btn" data-act="open">${icon('link')}開く＋IDコピー</button>`) : ''}
      ${it.user ? f('ユーザーID', esc(it.user), `<button class="btn icon" data-act="cu" title="コピー">${icon('copy')}</button>`) : ''}
      ${it.pw ? f('パスワード', `<span class="mono">${state.show ? esc(it.pw) : '••••••••••••'}</span>`,
        `<button class="btn icon" data-act="eye" title="表示">${icon('eye')}</button><button class="btn icon" data-act="cp" title="コピー">${icon('copy')}</button>`) : ''}
      ${it.note ? f('メモ', esc(it.note).replace(/\n/g, '<br>')) : ''}
    </div>
    <div class="hint">最終更新 ${it.updated}　·　パスワード変更履歴 2件</div>`;
}
document.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-tag]'); if (chip) { state.tag = chip.dataset.tag; render(); }
  const row = e.target.closest('[data-id]'); if (row) { state.sel = +row.dataset.id; state.show = false; render(); }
  const act = e.target.closest('[data-act]')?.dataset.act; const it = items.find(i => i.id === state.sel);
  if (act === 'eye') { state.show = !state.show; render(); }
  if (act === 'cu') copy(it.user, 'IDをコピーしました');
  if (act === 'cp') copy(it.pw, 'パスワードをコピーしました（30秒後に消去）');
  if (act === 'open') { copy(it.user, 'IDをコピーして、サイトを開きます'); }
});
$('#q').addEventListener('input', (e) => { state.q = e.target.value; render(); });
document.addEventListener('keydown', (e) => { if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('#q').focus(); } });

// --- パスワード生成（crypto.getRandomValues。偏りを避ける） ---
const WORDS = 'apple river lamp mango brick ocean quiet maple tiger cloud stone piano garden orange violet silver forest window candle rocket pepper harbor meadow thunder velvet anchor bridge canyon dolphin ember falcon glacier hazel island jungle kettle lantern marble nectar olive pillow quartz ribbon saddle timber umbrella valley walnut yonder zephyr'.split(' ');
function rnd(n) { const a = new Uint32Array(1), lim = 2 ** 32 - (2 ** 32 % n); do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; }
let mode = 'phrase', bits = 0;
function generate() {
  if (mode === 'phrase') {
    const n = +$('#p-words').value, cap = $('#p-cap').checked, num = $('#p-num').checked;
    const w = Array.from({ length: n }, () => WORDS[rnd(WORDS.length)]).map(x => cap ? x[0].toUpperCase() + x.slice(1) : x);
    let out = w.join($('#p-sep').value); bits = n * Math.log2(WORDS.length);
    if (num) { out += rnd(100); bits += Math.log2(100); }
    $('#gen-out').textContent = out;
  } else {
    const sets = [['r-up', 'ABCDEFGHJKLMNPQRSTUVWXYZ'], ['r-lo', 'abcdefghijkmnopqrstuvwxyz'], ['r-di', '23456789'], ['r-sy', '!@#$%^&*-_=+?']].filter(([id]) => $('#' + id).checked).map(s => s[1]);
    if (!sets.length) { $('#gen-out').textContent = '（文字種を1つ以上選択）'; bits = 0; }
    else {
      const all = sets.join(''), len = +$('#r-len').value;
      const chars = sets.map(s => s[rnd(s.length)]); while (chars.length < len) chars.push(all[rnd(all.length)]);
      for (let i = chars.length - 1; i > 0; i--) { const j = rnd(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
      $('#gen-out').textContent = chars.join(''); bits = len * Math.log2(all.length);
    }
  }
  $('#gen-bits').textContent = `強度の目安: 約 ${Math.round(bits)} ビット` + (mode === 'phrase' ? `（単語リスト ${WORDS.length} 語の試作版。本番は約 2,000 語）` : '');
}
$('#open-gen').onclick = () => { $('#gen').showModal(); generate(); };
$('#gen-close').onclick = () => $('#gen').close();
$('#gen-again').onclick = generate;
$('#gen-copy').onclick = () => copy($('#gen-out').textContent, 'コピーしました');
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  mode = b.dataset.mode;
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  $('#opts-phrase').hidden = mode !== 'phrase'; $('#opts-random').hidden = mode !== 'random'; generate();
});
$('#gen').addEventListener('input', (e) => {
  if (e.target.id === 'p-words') $('#p-words-v').textContent = e.target.value;
  if (e.target.id === 'r-len') $('#r-len-v').textContent = e.target.value;
  generate();
});
render();
