// 保管庫データの操作。DOM に依存しない純粋な関数群。
const HISTORY_LIMIT = 5;

export function emptyVault() {
  return { schema: 1, items: [] };
}

export function newItem(fields, now, id = globalThis.crypto.randomUUID()) {
  const iso = now.toISOString();
  return {
    id,
    title: fields.title,
    url: fields.url ?? '',
    username: fields.username ?? '',
    password: fields.password ?? '',
    notes: fields.notes ?? '',
    tags: fields.tags ? [...fields.tags] : [],
    favorite: fields.favorite ?? false,
    createdAt: iso,
    updatedAt: iso,
    passwordChangedAt: iso,
    history: [],
  };
}

/** パスワードが変わったときだけ旧パスワードを履歴へ積む（最大 5 件）。元の項目は変更しない。 */
export function updateItem(item, fields, now) {
  const iso = now.toISOString();
  const next = { ...item, ...fields, history: [...item.history], updatedAt: iso };
  if (fields.tags) next.tags = [...fields.tags];
  if (fields.password !== undefined && fields.password !== item.password) {
    if (item.password) {
      next.history.unshift({ password: item.password, changedAt: item.passwordChangedAt });
      next.history = next.history.slice(0, HISTORY_LIMIT);
    }
    next.passwordChangedAt = iso;
  }
  return next;
}

/** ユーザーIDかパスワードがあれば 'password'、どちらも空なら 'memo'。 */
export function itemKind(item) {
  return item.username || item.password ? 'password' : 'memo';
}

/**
 * filter は null（絞り込みなし）または
 * { type: 'favorite' | 'password' | 'memo' } / { type: 'tag', name }。
 */
export function filterItems(items, { query, filter }) {
  const q = query.trim().toLowerCase();
  return items.filter((i) => {
    if (filter) {
      if (filter.type === 'favorite' && !i.favorite) return false;
      if ((filter.type === 'password' || filter.type === 'memo') && itemKind(i) !== filter.type) return false;
      if (filter.type === 'tag' && !i.tags.includes(filter.name)) return false;
    }
    if (!q) return true;
    return [i.title, i.username, i.url, i.notes].some((v) => (v ?? '').toLowerCase().includes(q));
  });
}

export function collectTags(items) {
  return [...new Set(items.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b, 'ja'));
}

export function parseTags(text) {
  return [...new Set(text.split(/[,、，]/).map((s) => s.trim()).filter(Boolean))];
}

/** http / https の URL だけ、正規化した href を返す。それ以外は null。 */
export function safeUrl(url) {
  try {
    const u = new URL(String(url).trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
