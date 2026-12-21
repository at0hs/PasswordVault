import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseImport, planImport, applyImport, exportJson, ImportError } from '../../public/js/importer.js';
import { newItem } from '../../public/js/vault.js';

const now = new Date(Date.UTC(2026, 11, 21, 9, 0, 0));
const NOW = now.toISOString();
const legacy = [
  { id: 'item-1', type: 'login', title: 'GitHub', username: 'tanaka', password: 'pw1', notes: '2段階認証' },
  { id: 'item-2', type: 'note', title: '共有サーバー', username: '', password: '', notes: '\\\\fs01\\share' },
];

test('parses_legacy_array', () => {
  const { items, skipped } = parseImport(JSON.stringify(legacy), now);
  assert.equal(skipped, 0);
  assert.deepEqual(items[0], {
    id: 'item-1', title: 'GitHub', url: '', username: 'tanaka', password: 'pw1', notes: '2段階認証',
    tags: [], favorite: false, createdAt: NOW, updatedAt: NOW, passwordChangedAt: NOW, history: [],
  });
  assert.equal(items[1].title, '共有サーバー');
  assert.equal(items[1].notes, '\\\\fs01\\share');
  assert.equal('type' in items[1], false);
});

test('parses_new_format_roundtrip', () => {
  const data = {
    schema: 1,
    items: [{ ...newItem({ title: '銀行', url: 'https://b.example', username: 'u', password: 'p', notes: 'n', tags: ['金融'], favorite: true }, new Date('2026-01-02T03:04:05.000Z'), 'x1'),
      history: [{ password: 'old', changedAt: '2026-01-01T00:00:00.000Z' }] }],
  };
  const { items, skipped } = parseImport(exportJson(data), now);
  assert.equal(skipped, 0);
  assert.deepEqual(items, data.items);
});

test('strips_bom', () => {
  const { items } = parseImport('\uFEFF' + JSON.stringify(legacy), now);
  assert.equal(items.length, 2);
});

test('empty_array_returns_zero_items', () => {
  assert.deepEqual(parseImport('[]', now), { items: [], skipped: 0 });
});

test('non_string_fields_become_empty', () => {
  const rows = [{ id: 'a', title: 't', username: 123, password: null, notes: { x: 1 } }];
  const { items } = parseImport(JSON.stringify(rows), now);
  assert.equal(items[0].username, '');
  assert.equal(items[0].password, '');
  assert.equal(items[0].notes, '');
});

test('invalid_rows_are_skipped', () => {
  const rows = [null, 5, 'x', {}, { id: 'a' }, { title: 't' }, { id: '', title: 't' }, { id: 7, title: 't' }, { id: 'ok', title: 'ok' }];
  const { items, skipped } = parseImport(JSON.stringify(rows), now);
  assert.deepEqual(items.map((i) => i.id), ['ok']);
  assert.equal(skipped, 8);
});

test('all_rows_invalid_returns_zero_and_skipped_count', () => {
  const { items, skipped } = parseImport('[{"foo":1},{"bar":2}]', now);
  assert.equal(items.length, 0);
  assert.equal(skipped, 2);
});

test('duplicate_ids_in_file_keep_last', () => {
  const rows = [{ id: 'a', title: 'first' }, { id: 'a', title: 'second' }];
  const { items, skipped } = parseImport(JSON.stringify(rows), now);
  assert.deepEqual(items.map((i) => i.title), ['second']);
  assert.equal(skipped, 1);
});

test('bad_new_format_fields_are_sanitized', () => {
  const rows = { schema: 1, items: [{ id: 'a', title: 't', tags: ['ok', 5, null], favorite: 'yes',
    createdAt: 'not a date', history: [{ password: 'p', changedAt: '2026-01-01T00:00:00.000Z' }, { password: 3 }, 'x'] }] };
  const { items } = parseImport(JSON.stringify(rows), now);
  assert.deepEqual(items[0].tags, ['ok']);
  assert.equal(items[0].favorite, false);
  assert.equal(items[0].createdAt, NOW);
  assert.deepEqual(items[0].history, [{ password: 'p', changedAt: '2026-01-01T00:00:00.000Z' }]);
});

test('invalid_input_throws_ImportError', () => {
  for (const text of ['', 'not json', '{"a":1}', '{"items":5}', '"str"', '42', 'null']) {
    assert.throws(() => parseImport(text, now), ImportError, text);
  }
});

test('plan_and_apply', () => {
  const existing = [newItem({ title: 'old' }, now, 'a'), newItem({ title: 'keep' }, now, 'b')];
  const incoming = [newItem({ title: 'new a' }, now, 'a'), newItem({ title: 'new c' }, now, 'c')];
  assert.deepEqual(planImport(existing, incoming), { added: 1, overwritten: 1 });
  const merged = applyImport(existing, incoming);
  assert.deepEqual(merged.map((i) => [i.id, i.title]), [['a', 'new a'], ['b', 'keep'], ['c', 'new c']]);
  assert.equal(existing[0].title, 'old'); // 元の配列は変更しない
});

test('export_json_is_indented', () => {
  assert.equal(exportJson({ schema: 1, items: [] }), '{\n  "schema": 1,\n  "items": []\n}');
});
