// 一覧・詳細の描画。ユーザー入力は textContent / 属性でだけ扱う。
import { el, icon } from './ui.js';
import { safeUrl } from './vault.js';

const MASK = '••••••••••••';

/** active は null（すべて）/ "★" / タグ名。 */
export function renderChips(container, tags, active, onPick) {
  const chip = (label, value) => el('button', {
    class: 'chip', type: 'button', 'aria-pressed': active === value, text: label,
  });
  const entries = [['すべて', null], ['★', '★'], ...tags.map((t) => [t, t])];
  container.replaceChildren(...entries.map(([label, value]) => {
    const node = chip(label, value);
    node.addEventListener('click', () => onPick(value));
    return node;
  }));
}

export function renderList(container, items, selectedId, onSelect) {
  container.replaceChildren(...items.map((item) => {
    const li = el('li', {
      class: 'row', role: 'option', tabindex: 0, 'data-id': item.id, 'aria-selected': item.id === selectedId,
    },
    el('div', { class: 'avatar', text: [...item.title][0] ?? '?' }),
    el('div', { class: 'meta' },
      el('div', { class: 'title', text: item.title }),
      el('div', { class: 'sub', text: item.username || (item.password ? '' : 'メモ') })),
    item.favorite ? el('span', { class: 'star' }, icon('star')) : null);
    li.addEventListener('click', () => onSelect(item.id));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter') onSelect(item.id); });
    return li;
  }));
}

const iconButton = (act, name, title) => el('button', { class: 'btn icon', type: 'button', 'data-act': act, title }, icon(name));
const field = (label, value, ...actions) => el('div', { class: 'field' },
  el('span', { class: 'label', text: label }), value, ...actions);
const formatDate = (iso) => new Date(iso).toLocaleDateString('ja-JP');

export function renderDetail(container, item, { showPassword, historyOpen, historyReveal }) {
  if (!item) {
    container.replaceChildren(el('div', { class: 'empty', text: '項目を選択してください' }));
    return;
  }
  const href = safeUrl(item.url);
  const rows = [];
  if (item.url) {
    rows.push(field('サイト', el('span', { class: 'value', text: item.url }),
      href ? el('a', { class: 'btn', 'data-act': 'open', href, target: '_blank', rel: 'noopener noreferrer' },
        icon('link'), item.username ? '開く＋IDコピー' : '開く') : null));
  }
  if (item.username) {
    rows.push(field('ユーザーID', el('span', { class: 'value', text: item.username }), iconButton('copy-user', 'copy', 'コピー')));
  }
  if (item.password) {
    rows.push(field('パスワード',
      el('span', { class: 'value mono', 'data-field': 'password', text: showPassword ? item.password : MASK }),
      iconButton('toggle-pass', 'eye', '表示 / 非表示'), iconButton('copy-pass', 'copy', 'コピー')));
  }
  if (item.notes) rows.push(field('メモ', el('span', { class: 'value notes', text: item.notes })));

  container.replaceChildren(
    el('h1', {}, item.title, item.favorite ? el('span', { class: 'star' }, icon('star')) : null,
      el('span', { class: 'actions' }, iconButton('edit', 'edit', '編集'), iconButton('delete', 'trash', '削除'))),
    el('div', { class: 'tags' }, item.tags.map((t) => el('span', { class: 'tag', text: t }))),
    el('div', { class: 'card' }, rows),
    el('div', { class: 'hint', text: `最終更新 ${formatDate(item.updatedAt)}` }),
    renderHistory(item, historyOpen, historyReveal),
  );
}

function renderHistory(item, open, reveal) {
  if (!item.history.length) return null;
  const toggle = el('button', {
    class: 'linklike', type: 'button', 'data-act': 'history-toggle', 'aria-expanded': open,
    text: `パスワード変更履歴（${item.history.length}件）`,
  });
  if (!open) return el('div', {}, toggle);
  const list = el('ul', { class: 'history' }, item.history.map((h, i) => el('li', {},
    el('span', { class: 'when', text: formatDate(h.changedAt) }),
    el('span', { class: 'pw mono', text: reveal.has(i) ? h.password : MASK }),
    el('button', { class: 'btn icon', type: 'button', 'data-act': 'toggle-history-pass', 'data-index': i, title: '表示 / 非表示' }, icon('eye')),
    el('button', { class: 'btn icon', type: 'button', 'data-act': 'copy-history-pass', 'data-index': i, title: 'コピー' }, icon('copy')))));
  return el('div', {}, toggle, list);
}
