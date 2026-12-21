// 取り込み・エクスポート。現行ツールの形式（配列）と新形式（{schema, items}）を受け付ける。
import { newItem } from './vault.js';

export class ImportError extends Error {
  constructor(msg = 'ファイルの形式が正しくありません。') { super(msg); this.name = 'ImportError'; }
}

const str = (v) => (typeof v === 'string' ? v : '');
const isDate = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

function normalize(row, now) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return null;
  if (typeof row.id !== 'string' || !row.id || typeof row.title !== 'string' || !row.title) return null;
  const item = newItem({
    title: row.title,
    url: str(row.url),
    username: str(row.username),
    password: str(row.password),
    notes: str(row.notes),
    tags: Array.isArray(row.tags) ? row.tags.filter((t) => typeof t === 'string' && t) : [],
    favorite: row.favorite === true,
  }, now, row.id);
  for (const key of ['createdAt', 'updatedAt', 'passwordChangedAt']) {
    if (isDate(row[key])) item[key] = row[key];
  }
  if (Array.isArray(row.history)) {
    item.history = row.history
      .filter((h) => h && typeof h.password === 'string' && isDate(h.changedAt))
      .map((h) => ({ password: h.password, changedAt: h.changedAt }));
  }
  return item;
}

/** ファイルの内容を項目に変換する。読めない行は skipped に数える。 */
export function parseImport(text, now) {
  let json;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new ImportError();
  }
  const rows = Array.isArray(json) ? json : (json && Array.isArray(json.items) ? json.items : null);
  if (!rows) throw new ImportError();

  const byId = new Map();
  let skipped = 0;
  for (const row of rows) {
    const item = normalize(row, now);
    if (!item) { skipped++; continue; }
    if (byId.has(item.id)) skipped++; // 同じファイル内の重複は後の行を採用
    byId.set(item.id, item);
  }
  return { items: [...byId.values()], skipped };
}

export function planImport(existing, incoming) {
  const ids = new Set(existing.map((i) => i.id));
  const overwritten = incoming.filter((i) => ids.has(i.id)).length;
  return { added: incoming.length - overwritten, overwritten };
}

export function applyImport(existing, incoming) {
  const byId = new Map(incoming.map((i) => [i.id, i]));
  const merged = existing.map((i) => byId.get(i.id) ?? i);
  const known = new Set(existing.map((i) => i.id));
  return [...merged, ...incoming.filter((i) => !known.has(i.id))];
}

export function exportJson(data) {
  return JSON.stringify(data, null, 2);
}
