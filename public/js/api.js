// サーバーの保管庫 API を呼ぶ。
export class ConflictError extends Error {
  constructor() { super('別の画面で更新されました。再読み込みしてください。'); this.name = 'ConflictError'; }
}
export class CorruptVaultError extends Error {
  constructor() { super('保管庫ファイルを読み込めません。'); this.name = 'CorruptVaultError'; }
}

/** 保管庫ファイルを取得する。まだ無ければ null。壊れていれば CorruptVaultError。 */
export async function fetchVault() {
  const res = await fetch('/api/vault', { cache: 'no-store' });
  if (res.status === 404) return null;
  if (res.status === 500) {
    const body = await res.json().catch(() => ({}));
    if (body.error === 'corrupt') throw new CorruptVaultError();
  }
  if (!res.ok) throw new Error(`読み込みに失敗しました (${res.status})`);
  return res.json();
}

/** 保管庫ファイルを保存し、新しい rev を返す。版が古ければ ConflictError。 */
export async function putVault(file) {
  const res = await fetch('/api/vault', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-PV': '1' },
    body: JSON.stringify(file),
  });
  if (res.status === 409) throw new ConflictError();
  if (!res.ok) throw new Error(`保存に失敗しました (${res.status})`);
  return (await res.json()).rev;
}

/** サーバーを停止する。 */
export async function shutdownServer() {
  const res = await fetch('/api/shutdown', { method: 'POST', headers: { 'X-PV': '1' } });
  if (!res.ok) throw new Error(`停止に失敗しました (${res.status})`);
}
