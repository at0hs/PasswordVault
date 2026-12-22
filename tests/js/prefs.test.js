import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFilter, saveFilter, sanitizeFilter } from '../../public/js/prefs.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

test('save_then_load_each_kind', () => {
  const s = memory();
  for (const f of [{ type: 'favorite' }, { type: 'password' }, { type: 'memo' }, { type: 'tag', name: '仕事' }]) {
    saveFilter(f, s);
    assert.deepEqual(loadFilter(s), f);
  }
  saveFilter(null, s);
  assert.equal(loadFilter(s), null);
});

test('broken_or_unknown_stored_value_becomes_null', () => {
  const s = memory();
  for (const bad of ['{oops', '5', '"x"', '{"type":"other"}', '{"type":"tag"}', '{"type":"tag","name":3}']) {
    s.setItem('passwordvault.filter', bad);
    assert.equal(loadFilter(s), null, bad);
  }
});

test('unavailable_storage_does_not_throw', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(loadFilter(broken), null);
  saveFilter({ type: 'memo' }, broken);
});

test('sanitize_drops_filter_for_missing_tag', () => {
  assert.equal(sanitizeFilter({ type: 'tag', name: '旧' }, ['仕事']), null);
  assert.deepEqual(sanitizeFilter({ type: 'tag', name: '仕事' }, ['仕事']), { type: 'tag', name: '仕事' });
  assert.deepEqual(sanitizeFilter({ type: 'memo' }, []), { type: 'memo' });
  assert.equal(sanitizeFilter(null, []), null);
});
