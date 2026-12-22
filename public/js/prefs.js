// 画面の好み（選んだ絞り込みチップ）。秘密ではないので localStorage に保存する。
// 消えても「すべて」に戻るだけ。保管庫のデータはここに置かない。
const KEY = 'passwordvault.filter';
const KINDS = ['favorite', 'password', 'memo'];

const storageOrNull = () => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};

export function loadFilter(storage = storageOrNull()) {
  try {
    const f = JSON.parse(storage.getItem(KEY));
    if (KINDS.includes(f?.type)) return { type: f.type };
    if (f?.type === 'tag' && typeof f.name === 'string') return { type: 'tag', name: f.name };
  } catch { /* 使えない・壊れている場合は絞り込みなし */ }
  return null;
}

export function saveFilter(filter, storage = storageOrNull()) {
  try {
    if (filter) storage.setItem(KEY, JSON.stringify(filter));
    else storage.removeItem(KEY);
  } catch { /* 保存できなくても操作は続けられる */ }
}

/** 存在しないタグの絞り込みは外す。 */
export function sanitizeFilter(filter, tags) {
  return filter?.type === 'tag' && !tags.includes(filter.name) ? null : filter;
}
