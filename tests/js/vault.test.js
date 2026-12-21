import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyVault, newItem, updateItem, filterItems, collectTags, parseTags, safeUrl, itemKind,
} from '../../public/js/vault.js';

const t = (n) => new Date(Date.UTC(2026, 11, n, 9, 0, 0));
const base = (over = {}) => newItem({ title: 'GitHub', username: 'u', password: 'p0', ...over }, t(1), 'id-1');

test('empty_vault', () => {
  assert.deepEqual(emptyVault(), { schema: 1, items: [] });
});

test('new_item_defaults', () => {
  const it = newItem({ title: 'メモ' }, t(1), 'id-9');
  assert.deepEqual(it, {
    id: 'id-9', title: 'メモ', url: '', username: '', password: '', notes: '', tags: [], favorite: false,
    createdAt: t(1).toISOString(), updatedAt: t(1).toISOString(), passwordChangedAt: t(1).toISOString(),
    history: [],
  });
  assert.match(newItem({ title: 'x' }, t(1)).id, /^[0-9a-f-]{36}$/);
});

test('update_pushes_history_only_on_password_change', () => {
  const a = base();
  const b = updateItem(a, { password: 'p1' }, t(2));
  assert.equal(b.password, 'p1');
  assert.deepEqual(b.history, [{ password: 'p0', changedAt: t(1).toISOString() }]);
  assert.equal(b.passwordChangedAt, t(2).toISOString());
  assert.equal(b.updatedAt, t(2).toISOString());
  assert.equal(b.createdAt, t(1).toISOString());
});

test('update_without_password_change_keeps_passwordChangedAt', () => {
  const a = base();
  const b = updateItem(a, { title: 'GH', password: 'p0' }, t(2));
  assert.equal(b.title, 'GH');
  assert.deepEqual(b.history, []);
  assert.equal(b.passwordChangedAt, t(1).toISOString());
  assert.equal(b.updatedAt, t(2).toISOString());
});

test('update_does_not_mutate_input', () => {
  const a = base();
  const snapshot = JSON.stringify(a);
  updateItem(a, { password: 'p1', tags: ['x'] }, t(2));
  assert.equal(JSON.stringify(a), snapshot);
});

test('history_capped_at_5', () => {
  let it = base();
  for (let i = 1; i <= 7; i++) it = updateItem(it, { password: `p${i}` }, t(1 + i));
  assert.equal(it.history.length, 5);
  assert.deepEqual(it.history.map((h) => h.password), ['p6', 'p5', 'p4', 'p3', 'p2']);
});

test('empty_old_password_is_not_added_to_history', () => {
  const it = updateItem(newItem({ title: 'x' }, t(1), 'i'), { password: 'p1' }, t(2));
  assert.deepEqual(it.history, []);
  assert.equal(it.passwordChangedAt, t(2).toISOString());
});

test('filter_matches_across_fields', () => {
  const items = [
    base({ title: '社内VPN' }),
    { ...base({ title: 'a' }), id: 'i2', username: 'E012345' },
    { ...base({ title: 'b' }), id: 'i3', url: 'https://kintai.example.co.jp' },
    { ...base({ title: 'c' }), id: 'i4', notes: '90日ごとに変更' },
  ];
  const q = (query) => filterItems(items, { query, filter: null }).map((i) => i.id);
  assert.deepEqual(q('vpn'), ['id-1']);
  assert.deepEqual(q('E012'), ['i2']);
  assert.deepEqual(q('KINTAI'), ['i3']);
  assert.deepEqual(q('90日'), ['i4']);
  assert.equal(q('').length, 4);
  assert.deepEqual(q('  vpn  '), ['id-1']);
  assert.deepEqual(q('zzz'), []);
});

test('filter_favorite_and_tag', () => {
  const items = [
    { ...base(), id: 'a', favorite: true, tags: ['仕事'] },
    { ...base(), id: 'b', favorite: false, tags: ['仕事', '開発'] },
    { ...base(), id: 'c', favorite: false, tags: [] },
  ];
  const ids = (filter) => filterItems(items, { query: '', filter }).map((i) => i.id);
  assert.deepEqual(ids({ type: 'favorite' }), ['a']);
  assert.deepEqual(ids({ type: 'tag', name: '仕事' }), ['a', 'b']);
  assert.deepEqual(ids({ type: 'tag', name: '開発' }), ['b']);
  assert.deepEqual(ids(null), ['a', 'b', 'c']);
});

test('item_kind_is_password_when_username_or_password_present', () => {
  const kind = (f) => itemKind(newItem({ title: 't', ...f }, t(1), 'i'));
  assert.equal(kind({ username: 'u' }), 'password');
  assert.equal(kind({ password: 'p' }), 'password');
  assert.equal(kind({ notes: 'メモだけ' }), 'memo');
  assert.equal(kind({ url: 'https://example.com' }), 'memo');
  assert.equal(kind({}), 'memo');
});

test('filter_by_kind_combines_with_query', () => {
  const items = [
    { ...base({ title: 'サーバー情報', username: '', password: '', notes: 'x' }), id: 'm1' },
    { ...base({ title: '別のメモ', username: '', password: '', notes: 'y' }), id: 'm2' },
    { ...base({ title: 'サーバーVPN', username: 'u', password: 'p' }), id: 'p1' },
  ];
  const ids = (type, query = '') => filterItems(items, { query, filter: { type } }).map((i) => i.id);
  assert.deepEqual(ids('memo'), ['m1', 'm2']);
  assert.deepEqual(ids('password'), ['p1']);
  assert.deepEqual(ids('memo', 'サーバー'), ['m1']);
});

test('tag_named_like_a_special_filter_is_not_confused', () => {
  const items = [
    { ...base({ username: 'u' }), id: 'a', tags: ['メモ', '★'] },
    { ...base({ title: 'n', username: '', password: '' }), id: 'b', tags: [] },
  ];
  const ids = (filter) => filterItems(items, { query: '', filter }).map((i) => i.id);
  assert.deepEqual(ids({ type: 'tag', name: 'メモ' }), ['a']);
  assert.deepEqual(ids({ type: 'tag', name: '★' }), ['a']);
  assert.deepEqual(ids({ type: 'memo' }), ['b']);
  assert.deepEqual(ids({ type: 'favorite' }), []);
});

test('collect_tags_unique_sorted', () => {
  const items = [{ tags: ['b', 'a'] }, { tags: ['a', 'c'] }, { tags: [] }];
  assert.deepEqual(collectTags(items), ['a', 'b', 'c']);
});

test('parse_tags', () => {
  assert.deepEqual(parseTags('仕事, 開発、 仕事,,'), ['仕事', '開発']);
  assert.deepEqual(parseTags(''), []);
});

test('safe_url_rejects_dangerous_or_invalid', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', ' javascript:alert(1)', 'JaVaScRiPt:alert(1)',
    '//evil.example', '', 'not a url', 'file:///etc/passwd', 'ftp://example.com']) {
    assert.equal(safeUrl(bad), null, bad);
  }
});

test('safe_url_accepts_http_and_https', () => {
  assert.equal(safeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeUrl(' http://localhost:8080 '), 'http://localhost:8080/');
});
