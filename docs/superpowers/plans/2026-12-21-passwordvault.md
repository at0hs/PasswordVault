# PasswordVault 再設計 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 保管庫をディスク上のファイルに保存する、依存ゼロのローカルパスワード保管庫（検索・タグ・サイトを開く・パスフレーズ生成・現行エクスポートの取り込み付き）を作る。

**Architecture:** Python 標準ライブラリのローカルサーバー（`pvserver.py`）が `public/` を配信し、暗号文 1 ファイルを読み書きする。暗号化・データ操作・取り込み・生成は DOM に依存しない ES モジュールに分け、UI（`main.js` / `ui.js`）がそれらをつなぐ。

**Tech Stack:** Python 3 標準ライブラリ（`http.server`, `unittest`）、ブラウザの Web Crypto と ES モジュール、手書き CSS。開発時のみ Node の `node:test` と、導入済みの Playwright を使う（実行環境には不要）。

**Spec:** `docs/superpowers/specs/2026-12-21-passwordvault-design.md`（見た目の基準: `docs/superpowers/prototypes/plain-css/`。使い捨てなので、コードはコピーせず参照する）

## Global Constraints

- 待ち受けは `127.0.0.1` のみ。既定ポート `8765`（`config.json` の `port` で変更可）
- 外部ライブラリ・CDN・外部フォントを使わない。ビルド工程なし。`package.json` は `{"private":true,"type":"module"}` のみ（依存を書かない）
- 全レスポンスに `Content-Security-Policy: default-src 'self'; img-src 'self' data:`
- 配信は `public/` の中だけ。`..` を拒否。`data/`・`backups/`・`logs/` は配信しない
- `PUT /api/vault` は `X-PV: 1` ヘッダー必須、`Origin` があれば同一オリジンのみ、`Host` は `127.0.0.1:<port>` / `localhost:<port>` のみ。CORS ヘッダーは返さない。本文は 10MB 以下
- 暗号: PBKDF2-SHA256 **600000** 回、ソルト 16 バイト、AES-256-GCM、IV 12 バイト（保存のたびに新規）、鍵は `extractable: false`
- ファイル形式: `{format:"passwordvault", version:1, rev, kdf:{name:"PBKDF2-SHA256", iterations, salt}, iv, data}`（バイナリは base64）
- 平文: `{schema:1, items:[{id,title,url,username,password,notes,tags,favorite,createdAt,updatedAt,passwordChangedAt,history:[{password,changedAt}]}]}`。種類（ログイン/メモ）は持たない
- パスワード履歴は直近 5 件。マスターパスワードは 8 文字以上、変更機能あり
- バックアップ: `backups/vault-YYYYMMDD-HHMMSS.json`。保持は直近 20 件 + 過去 30 日の各日の最後の 1 件
- コピーの 30 秒後にクリップボードを空にする。自動ロックは作らない（手動ロックのみ）
- 生成: 乱数は `crypto.getRandomValues`（棄却サンプリング）。パスフレーズは単語数 3〜8（既定 5）・区切り `-` `.` `_` なし・先頭大文字・末尾 2 桁数字。ランダム文字列は長さ 8〜64（既定 20）、選んだ文字種を各 1 文字以上含み、`0 O 1 l I` を除く。単語リストは自作の英単語 1,024〜2,048 語
- 取り込み: 現行形式 `[{id,type,title,username,password,notes}]` と新形式 `{schema,items}` の両方。同じ ID の上書きは、件数を見せて確認してから
- UI は日本語。配色は OS のライト/ダークに追従。フォントは `Yu Gothic UI` / `Meiryo UI`。アイコンは SVG 直書き
- 開発時の確認コマンド: `python -m unittest discover -s tests/py -v` / `node --test tests/js/` / `node tests/e2e/<file>.js`

## Review Focus

1. 空・壊れた `vault.json`（0 バイト、不正な JSON）、`data/` が無い: サーバーは落ちず、起動時に `data/` を作る。壊れたファイルは上書きせず、画面は「読み込めません。`data/backups/` から復元できます」と案内する（→ Task 2, 8）
2. 日本語・絵文字・改行を含むタイトル/メモ/パスワード: 暗号化して復号すると一字一句同じ（→ Task 4）
3. 悪意のある入力: URL が `javascript:` / `data:` なら「開く」を出さない。タイトル・メモの HTML タグは文字として表示する（→ Task 5, 9）
4. 2 つのタブで保存: 後から保存した側が `409` になり、上書きせず「別の画面で更新されました。再読み込みしてください」と出す（→ Task 2, 8）
5. 取り込みファイルが、BOM 付き UTF-8（Windows）、空配列、`password` が数値/`null`、全行が不正: 落ちずに処理し、取り込める件数 0 なら明示する（→ Task 6, 11）

---

### Task 1: サーバーの土台（設定・静的配信・防御）

**Files:**
- Create: `pvserver.py`, `public/index.html`（仮のプレースホルダー）, `tests/py/test_static.py`
- Create: `package.json`

**Interfaces:**
- Produces:
  - `load_config(path: Path) -> dict` → `{"port": int, "dataDir": Path}`。ファイルが無ければ `{8765, <path の親>/data}`。相対の `dataDir` は設定ファイルのあるフォルダ基準
  - `make_server(public_dir: Path, store, port: int) -> ThreadingHTTPServer`。`127.0.0.1` に bind。`port=0` ならOS任せ。`server.server_address[1]` が実ポート。`store` は Task 2 の `VaultStore`（このタスクでは `None` 可）

- [ ] **Step 1: テストを書く**（`tests/py/test_static.py`。`port=0` で起動し `http.client` で叩く）
  - `test_serves_index`: `GET /` が 200、本文に `public/index.html` の内容、`Content-Security-Policy` が上記の値と一致
  - `test_rejects_path_traversal`: `GET /../pvserver.py` と `GET /%2e%2e/pvserver.py` が 404/400
  - `test_does_not_serve_data_dir`: `public/` の外に置いた `data/vault.json` は `GET /data/vault.json` で 404
  - `test_rejects_foreign_host`: `Host: evil.example` で 403。`Host: localhost:<port>` は 200
  - `test_load_config_defaults`: 設定ファイルが無いとき `port == 8765`、`dataDir` が `<親>/data`
- [ ] **Step 2: 失敗を確認** — `python -m unittest discover -s tests/py -v` → ImportError で FAIL
- [ ] **Step 3: 実装** — `pvserver.py` に上の 2 関数と `BaseHTTPRequestHandler` 派生を書く。`SimpleHTTPRequestHandler` は継承しない（ディレクトリ一覧・カレント配信を避けるため）。パスは `public_dir.resolve()` 配下に解決できたものだけ返し、MIME は `mimetypes` で `.js` → `text/javascript` を保証。`package.json` は Global Constraints の内容で作る
- [ ] **Step 4: 通過を確認** — 同コマンドで全 PASS
- [ ] **Step 5: コミット** — `git add pvserver.py public package.json tests/py && git commit -m "サーバーの土台（静的配信と防御）"`

### Task 2: 保管庫 API・原子的書き込み・バックアップ

**Files:**
- Modify: `pvserver.py`
- Test: `tests/py/test_vault_api.py`, `tests/py/test_backups.py`

**Interfaces:**
- Consumes: `make_server`（Task 1）
- Produces:
  - `class VaultStore(data_dir: Path, now=datetime.now)`。生成時に `data_dir` と `backups/` を作る
    - `read() -> bytes | None`（無ければ None）／`current_rev() -> int`（無ければ 0）
    - `write(vault: dict) -> int`。`vault["rev"]` が現在の rev と違えば `RevConflict`、形式不正なら `InvalidVault`。成功時は旧ファイルをバックアップへコピー → 一時ファイルへ書く → `fsync` → `os.replace`。保存する `rev` は `現在 + 1` で、それを返す
    - 現在のファイルが読めない/不正 JSON のとき `write` は `CorruptVault` を送出（上書きしない）。`read()` は壊れていてもそのバイト列を返す
  - `select_backups_to_keep(names: list[str], now: datetime) -> set[str]`（純関数。直近 20 件 + 30 日以内の各日の最後の 1 件）
  - HTTP: `GET /api/vault` → 200（本文はファイルそのまま）/ 404（無し）/ 500 + `{"error":"corrupt"}`（壊れている）。`PUT /api/vault` → 200 `{"rev": n}` / 409 / 400 / 403（`X-PV` 無し・Origin 不一致）/ 413（10MB 超）

- [ ] **Step 1: テストを書く**
  - `test_get_404_when_empty`、`test_put_then_get_roundtrip`（`rev` が 0 → 1、続けて 1 → 2）
  - `test_put_stale_rev_conflicts`: 同じ `rev=0` で 2 回目の PUT が 409 で、ファイルは 1 回目のまま
  - `test_put_requires_xpv_header`、`test_put_rejects_foreign_origin`、`test_put_rejects_oversize`（10MB+1）、`test_put_rejects_wrong_format`（`format` が違う/`kdf` 欠落 → 400）
  - `test_corrupt_file_not_overwritten`: `vault.json` に `b""` と `b"{oops"` を置く。GET は 500 `corrupt`、PUT は 409 以外の 4xx/5xx でファイルのバイト列が不変
  - `test_creates_missing_data_dir`: 存在しない `data_dir` を渡して `VaultStore` を作ると `data/` と `backups/` ができる
  - `test_backup_created_before_overwrite`: 2 回目の保存後、`backups/` に 1 件あり、中身が 1 回目の内容
  - `test_no_partial_write_on_failure`: `os.replace` を失敗させる（モンキーパッチ）と `vault.json` は元のまま
  - `test_select_backups_to_keep`: 100 件（毎時）を渡し、直近 20 件と各日の最後の 1 件（30 日分）だけが残り、31 日以上前は残らない
- [ ] **Step 2: 失敗を確認** — `python -m unittest discover -s tests/py -v`
- [ ] **Step 3: 実装** — 上記のとおり。`rev` はファイルの JSON 内の値を読む。バックアップ名は秒単位で衝突したら `-2` を付ける。保存後に `select_backups_to_keep` で不要分を削除
- [ ] **Step 4: 通過を確認**
- [ ] **Step 5: コミット** — `git add -A pvserver.py tests/py && git commit -m "保管庫API・原子的書き込み・バックアップ"`

### Task 3: 起動スクリプトと README

**Files:**
- Create: `server.pyw`, `start.bat`, `README.md`（既存を置き換え）, `.gitignore`（`data/`, `logs/`, `config.json`）
- Modify: `pvserver.py`
- Test: `tests/py/test_main.py`

**Interfaces:**
- Produces: `main(argv: list[str] | None = None) -> None`。引数 `--port N` `--data-dir DIR` `--config FILE`（省略可）。起動したら標準出力に `PORT=<実ポート>` を 1 行出して `serve_forever`。`pythonw` で動いているときは `logs/server.log` にだけ書く。ポートが使用中なら `logs/server.log` に理由を書いて終了コード 1。`server.pyw` は `import pvserver; pvserver.main()` だけ（`pythonw` の標準出力が無い場合に備える）

- [ ] **Step 1: テストを書く** — `test_main_prints_port_and_serves`: `subprocess` で `python pvserver.py --port 0 --data-dir <tmp>` を起動し、`PORT=` を読んで `GET /api/vault` が 404 になる。終了時に terminate。`test_port_in_use_exits_1`: 同じポートで 2 つ目を起動すると終了コード 1
- [ ] **Step 2: 失敗を確認**
- [ ] **Step 3: 実装** — `main`、`server.pyw`、`start.bat`（`pythonw server.pyw` を起動し、`http://127.0.0.1:<port>` を既定ブラウザで開く。すでに同じサーバーが応答しているなら起動せず開くだけ）。`README.md` に、起動方法、`config.json` の例（`port`・`dataDir`）、**バックアップからの復元手順**、**マスターパスワードを忘れると復旧できないこと**、現行の平文エクスポートを取り込む手順を書く
- [ ] **Step 4: 通過を確認** — `python -m unittest discover -s tests/py -v`
- [ ] **Step 5: コミット** — `git add -A . && git commit -m "起動スクリプトとREADME"`

### Task 4: 暗号モジュール

**Files:**
- Create: `public/js/crypto.js`, `tests/js/crypto.test.js`

**Interfaces:**
- Produces:
  - `export const ITERATIONS = 600000`
  - `export class WrongPasswordError extends Error`、`export class UnsupportedFormatError extends Error`
  - `export async function createSession(password: string, iterations = ITERATIONS): Promise<{key: CryptoKey, kdf: {name, iterations, salt}}>`（新しいソルト）
  - `export async function encryptVault(session, data: object, rev: number): Promise<VaultFile>`（保存のたびに新しい IV）
  - `export async function unlockVault(file: VaultFile, password: string): Promise<{session, data: object}>`（`format`/`version` が違えば `UnsupportedFormatError`、鍵違い・改ざんは `WrongPasswordError`）

- [ ] **Step 1: テストを書く**（`node --test tests/js/`）
  - `roundtrip_unicode`: タイトル `"銀行🏦\n改行"`、パスワード `"ぱすわーど😀\t"` を含むデータを暗号化→復号し、`deepEqual`
  - `wrong_password_throws`、`tampered_ciphertext_throws`（`data` の 1 文字を変える）
  - `fresh_iv_each_save`: 同じ入力を 2 回暗号化すると `iv` も `data` も異なる
  - `default_iterations_is_600000`: `createSession("password1")` の `kdf.iterations === 600000`
  - `file_shape`: `format === "passwordvault"`、`version === 1`、`rev` が渡した値、`kdf.name === "PBKDF2-SHA256"`、ソルト 16 バイト・IV 12 バイト（base64 を戻して長さを確認）
  - `key_not_extractable`: `session.key.extractable === false`
  - `unsupported_version_throws`
  - 速度のため、`wrong_password` 等は `iterations` を小さい値で `createSession` する
- [ ] **Step 2: 失敗を確認**
- [ ] **Step 3: 実装** — `crypto.subtle` は `globalThis.crypto` を使う（ブラウザと Node の両方で動く）。base64 変換はこのファイル内に持つ
- [ ] **Step 4: 通過を確認**
- [ ] **Step 5: コミット** — `git add public/js/crypto.js tests/js && git commit -m "暗号モジュール"`

### Task 5: 保管庫データの操作

**Files:**
- Create: `public/js/vault.js`, `tests/js/vault.test.js`

**Interfaces:**
- Produces（`Item` は Global Constraints の平文形式）:
  - `emptyVault(): {schema: 1, items: []}`
  - `newItem(fields: {title, url?, username?, password?, notes?, tags?: string[], favorite?}, now: Date, id?: string): Item`（`id` 省略時は `crypto.randomUUID()`。`history: []`。3 つの日時は `now.toISOString()`）
  - `updateItem(item: Item, fields, now: Date): Item`（パスワードが変わったときだけ、旧パスワードを `history` の先頭に `{password, changedAt: item.passwordChangedAt}` で積み、最大 5 件に切り詰め、`passwordChangedAt` を更新。常に `updatedAt` を更新）
  - `filterItems(items, {query: string, tag: null | "★" | string}): Item[]`（`title`/`username`/`url`/`notes` の部分一致、大文字小文字を区別しない。`tag === "★"` は `favorite` のみ）
  - `collectTags(items): string[]`（重複なし、五十音/辞書順）、`parseTags(text: string): string[]`（`,` `、` 区切り、前後空白除去、空要素と重複を除く）
  - `safeUrl(url: string): string | null`（`http:`/`https:` だけ正規化した href を返す。それ以外・不正は null）

- [ ] **Step 1: テストを書く**
  - `update_pushes_history_only_on_password_change`、`history_capped_at_5`（7 回変更 → 5 件、最古が落ちる）、`update_without_password_change_keeps_passwordChangedAt`
  - `filter_matches_across_fields`（`"vpn"` が title、`"E012"` が username、`"kintai"` が url、メモ内語に一致）、`filter_favorite_and_tag`
  - `parse_tags`: `"仕事, 開発、 仕事,,"` → `["仕事","開発"]`
  - **（Review Focus 3）** `safe_url`: `javascript:alert(1)`、`data:text/html,x`、`" javascript:..."`、`"//evil"`、空文字、`"not a url"` はすべて null。`"https://example.com/a?b=1"` と `"http://localhost:8080"` は返る
- [ ] **Step 2: 失敗を確認**
- [ ] **Step 3: 実装**（`safeUrl` は `new URL` で解析し `protocol` を検査）
- [ ] **Step 4: 通過を確認**
- [ ] **Step 5: コミット** — `git add public/js/vault.js tests/js && git commit -m "保管庫データの操作"`

### Task 6: 取り込み・エクスポート

**Files:**
- Create: `public/js/importer.js`, `tests/js/importer.test.js`

**Interfaces:**
- Consumes: `newItem`（Task 5）
- Produces:
  - `export class ImportError extends Error`
  - `parseImport(text: string, now: Date): {items: Item[], skipped: number}`（先頭の BOM を除く。JSON が配列なら現行形式、`{schema, items}` なら新形式。それ以外は `ImportError`。`id` か `title` が文字列でない/空の行は `skipped`。`username`/`password`/`notes` が文字列以外なら空文字にする。現行の `type` は捨て、`type:"note"` も同じ項目として扱う）
  - `planImport(existing: Item[], incoming: Item[]): {added: number, overwritten: number}`
  - `applyImport(existing: Item[], incoming: Item[]): Item[]`（同じ `id` は置き換え、その他は末尾に追加）
  - `exportJson(data: {schema, items}): string`（インデント 2）

- [ ] **Step 1: テストを書く**
  - `parses_legacy_array`: 現行の 2 件（`type:"login"` と `type:"note"`）を変換し、`url: ""`、`tags: []`、`favorite: false`、`history: []`、日時が `now` になる
  - `parses_new_format_roundtrip`: `exportJson` の出力を `parseImport` すると同じ項目
  - **（Review Focus 5）** `strips_bom`、`empty_array_returns_zero_items`、`non_string_password_becomes_empty`（`123`, `null`）、`all_rows_invalid_returns_zero_and_skipped_count`、`non_json_throws_ImportError`、`object_without_items_throws_ImportError`
  - `plan_and_apply`: 既存 `id` 1 件と新規 1 件 → `{added:1, overwritten:1}`、`applyImport` の結果が 2 件
- [ ] **Step 2: 失敗を確認**
- [ ] **Step 3: 実装**
- [ ] **Step 4: 通過を確認**
- [ ] **Step 5: コミット** — `git add public/js/importer.js tests/js && git commit -m "取り込みとエクスポート"`

### Task 7: パスワード生成

**Files:**
- Create: `public/js/generator.js`, `public/js/wordlist.js`, `tests/js/generator.test.js`

**Interfaces:**
- Produces:
  - `export const SYMBOLS = "!@#$%^&*-_=+?"`、`export const AMBIGUOUS = "0O1lI"`
  - `export const WORDS: string[]`（`wordlist.js`。重複なし・`^[a-z]{3,8}$`・1,024〜2,048 語。自作）
  - `uniformInt(n: number, fill = (a) => crypto.getRandomValues(a)): number`（`[0, n)` を偏りなく返す棄却サンプリング）
  - `generatePassphrase(opts: {words?: number, separator?: "-"|"."|"_"|"", capitalize?: boolean, number?: boolean}, randInt = uniformInt): {text: string, bits: number}`（`bits` = 語数 × log2(語数のリスト長) + 数字を付けるなら log2(100)）
  - `generateRandom(opts: {length?: number, upper?: boolean, lower?: boolean, digits?: boolean, symbols?: boolean}, randInt = uniformInt): {text: string, bits: number} | null`（文字種が 0 個なら null。選んだ文字種を各 1 文字以上含み、`AMBIGUOUS` を含まない。`bits` = 長さ × log2(使う文字数)）

- [ ] **Step 1: テストを書く**
  - `wordlist_valid`: 件数・重複なし・形式
  - `uniform_int_rejects_biased_values`: `n=3` で `fill` が先頭に `0xFFFFFFFF`（棄却されるべき値）を返し、次に `4` を返すと結果は `1`（`4 % 3`）で、`fill` が 2 回呼ばれる
  - `passphrase_shape`: 既定で `-` 区切り 5 語、各語の先頭が大文字、末尾が 2 桁の数字。`separator:""`、`number:false`、`capitalize:false`、`words:3`/`8` の組み合わせも確認
  - `random_includes_each_selected_set` を 200 回繰り返し確認、`random_excludes_ambiguous`、`random_length`（8, 20, 64）、`random_no_sets_returns_null`
  - `bits_values`: 既定のパスフレーズの `bits` が `5*log2(WORDS.length)+log2(100)` に一致
- [ ] **Step 2: 失敗を確認**
- [ ] **Step 3: 実装** — 文字種ごとに 1 文字ずつ確保し、残りを全体から選んでから、`randInt` で Fisher–Yates シャッフルする
- [ ] **Step 4: 通過を確認**
- [ ] **Step 5: コミット** — `git add public/js/generator.js public/js/wordlist.js tests/js && git commit -m "パスワード生成"`

### Task 8: UI の骨格・API 呼び出し・ロック画面

**Files:**
- Create: `public/index.html`（Task 1 の仮を置き換え）, `public/css/style.css`, `public/js/api.js`, `public/js/main.js`, `public/js/ui.js`, `tests/e2e/helpers.js`, `tests/e2e/01-setup-unlock.js`

**Interfaces:**
- Consumes: `createSession` / `encryptVault` / `unlockVault`（Task 4）、`emptyVault`（Task 5）、サーバーの API（Task 2）
- Produces:
  - `api.js`: `fetchVault(): Promise<VaultFile | null>`（404 → null、500 `corrupt` → `CorruptVaultError`）、`putVault(file): Promise<number>`（新しい `rev`。409 → `ConflictError`。常に `X-PV: 1` を付ける）
  - `main.js` の状態: `{session, data, rev}`。`save(): Promise<void>` は `encryptVault(session, data, rev)` → `putVault` → `rev` を更新。`ConflictError` のときはデータを上書きせず通知（Review Focus 4）
  - **DOM の約束**（以降の UI タスクと E2E が使う id）: `#screen-setup` `#screen-lock` `#screen-main`、`#master-password` `#master-confirm` `#unlock-error`、`#btn-lock`、`#toast`、通知は `#toast` に出す
  - `tests/e2e/helpers.js`: `startServer(): Promise<{url: string, dataDir: string, stop(): void}>`（一時フォルダと `--port 0` で `python pvserver.py` を起動し、`PORT=` を読む）、`launch(): Promise<{browser, newPage(): Promise<Page>}>`（`require('playwright')` の chromium。引数不要）

- [ ] **Step 1: E2E を書く**（`tests/e2e/01-setup-unlock.js`。`node:assert` で検証し、失敗時は終了コード 1）
  - 初回に `#screen-setup` が出る。7 文字は拒否、確認不一致は拒否、8 文字以上で作成でき `#screen-main` に入る
  - ロック → `#screen-lock`。誤ったパスワードで `#unlock-error` が出る。正しいパスワードで入れる
  - **別のブラウザプロファイル（新しい `browser.newContext()` / 別の chromium 起動）で同じ URL を開いても `#screen-lock` が出て、同じパスワードで解除できる**
  - `localStorage` と `indexedDB` と Cookie を消して再読み込みしても、まだ解除できる
  - **（Review Focus 1）** サーバー停止中に `data/vault.json` を `{oops` に書き換えて起動し直すと、画面に「読み込めません」と `data/backups/` の案内が出て、ファイルは書き換わっていない
  - **（Review Focus 4）** 同じ保管庫を 2 つのページで開き、両方で解除。片方が「再読み込みしてください」の通知を出し、もう片方の保存内容が壊れない（項目追加は Task 10 で完成するため、ここでは `main.js` の `save()` を `window.__test.save()` として公開して呼ぶ）
- [ ] **Step 2: 失敗を確認** — `node tests/e2e/01-setup-unlock.js`
- [ ] **Step 3: 実装** — `index.html` はプロトタイプの構造を参考に、3 つの画面を持つ 1 枚にする（外部リソースなし、`<script type="module" src="js/main.js">`）。`style.css` はプロトタイプの変数とレイアウトを参考にする。`ui.js` は画面切り替えと通知だけを持つ。ロック時は `state` の鍵とデータを破棄する。`window.__test` はテスト用の公開で、`save` だけを含める
- [ ] **Step 4: 通過を確認** — `node tests/e2e/01-setup-unlock.js` が終了コード 0
- [ ] **Step 5: コミット** — `git add -A public tests && git commit -m "UIの骨格・ロック画面・API呼び出し"`

### Task 9: 一覧・詳細・検索・タグ・サイトを開く

**Files:**
- Modify: `public/index.html`, `public/css/style.css`, `public/js/ui.js`, `public/js/main.js`
- Test: `tests/e2e/02-browse.js`

**Interfaces:**
- Consumes: `filterItems` / `collectTags` / `safeUrl`（Task 5）
- Produces: **DOM の約束** — 検索 `#q`、チップ `#chips button`（`aria-pressed`）、一覧 `#list li`（`data-id`、選択は `aria-selected="true"`）、詳細 `#detail`。詳細内のボタンは `data-act` で識別: `open`（サイトを開く＋ID コピー）、`copy-user`、`toggle-pass`、`copy-pass`、`history-toggle`。`#detail` のパスワード欄は既定で伏せ字。`/` キーで `#q` にフォーカス（入力中は無効）。コピーは `copyText(text, message)` で行い、30 秒後に `navigator.clipboard.writeText("")`

- [ ] **Step 1: E2E を書く**（`02-browse.js`。保管庫は `window.__test.seed(items)` で投入する。`__test` に `seed` を追加）
  - 検索 `vpn` で絞られ、空にすると戻る。`/` キーで `#q` にフォーカスし、`#q` に入力中の `/` は文字として入る
  - チップ `★` とタグで絞り込める
  - パスワードは伏せ字で、`toggle-pass` で見える。コピー後 30 秒でクリップボードが空になる（`page.clock` で時間を進める）
  - `open` は、`https://` の URL のときだけボタンがあり、クリックすると新しいページが開いて `rel` に `noopener` が付き、ユーザー ID がコピーされる
  - **（Review Focus 3）** URL が `javascript:alert(1)` の項目には `open` ボタンが出ない。タイトル `<img src=x onerror=window.__pwned=1>` を持つ項目を一覧と詳細に出しても `window.__pwned` は未定義で、テキストとして見える
- [ ] **Step 2: 失敗を確認**
- [ ] **Step 3: 実装** — 描画は `textContent` と DOM 生成を使い、`innerHTML` にユーザー入力を入れない（プロトタイプの `innerHTML` 方式は踏襲しない）。見た目は試作に合わせる
- [ ] **Step 4: 通過を確認** — `node tests/e2e/01-setup-unlock.js && node tests/e2e/02-browse.js`
- [ ] **Step 5: コミット** — `git add -A public tests && git commit -m "一覧・詳細・検索・タグ・サイトを開く"`

### Task 10: 追加・編集・削除・生成ダイアログ・履歴

**Files:**
- Modify: `public/index.html`, `public/css/style.css`, `public/js/ui.js`, `public/js/main.js`
- Test: `tests/e2e/03-edit.js`

**Interfaces:**
- Consumes: `newItem` / `updateItem` / `parseTags`（Task 5）、`generatePassphrase` / `generateRandom` / `WORDS`（Task 7）、`save()`（Task 8）
- Produces: **DOM の約束** — `#btn-new`、編集フォーム `#item-form` と欄 `#f-title` `#f-url` `#f-user` `#f-pass` `#f-tags` `#f-fav` `#f-notes`、`#btn-save`、`#btn-gen-fill`（編集欄の生成）、ヘッダーの `#open-gen`、生成ダイアログ `#gen`（タブ `[data-mode]`、`#gen-out` `#gen-bits` `#gen-again` `#gen-copy` `#gen-close`、オプション欄は試作の id に合わせる: `#p-words #p-sep #p-cap #p-num` `#r-len #r-up #r-lo #r-di #r-sy`）、編集ボタン `data-act="edit"`、削除 `data-act="delete"` と確認ダイアログ `#confirm` `#confirm-ok`

- [ ] **Step 1: E2E を書く**（`03-edit.js`）
  - 新規作成（タイトル必須。空だと保存不可）→ 一覧に出る → 再読み込み → 解除 → 残っている
  - **（Review Focus 2）** タイトルに `銀行🏦`、メモに改行と日本語を入れて保存し、再読み込み・解除後も同じ文字列
  - 編集でパスワードを変えると、詳細の履歴に旧パスワードが 1 件出る。タイトルだけ変えると履歴は増えない
  - 削除は確認ダイアログの OK で消え、キャンセルでは消えない
  - 生成ダイアログ: パスフレーズが既定で 5 語、`#p-words` を 3 にすると 3 語。`#r-len` を 12 にし ランダム文字列タブでは 12 文字。「コピー」でクリップボードに入る。`#btn-gen-fill` で `#f-pass` に入る
- [ ] **Step 2: 失敗を確認**
- [ ] **Step 3: 実装** — 保存は `save()` を使う。保存に失敗したときは編集内容を保持したままフォームを閉じない
- [ ] **Step 4: 通過を確認** — 01〜03 をすべて実行
- [ ] **Step 5: コミット** — `git add -A public tests && git commit -m "追加・編集・削除・生成ダイアログ・履歴"`

### Task 11: 設定（マスターパスワード変更・取り込み・エクスポート）

**Files:**
- Modify: `public/index.html`, `public/css/style.css`, `public/js/ui.js`, `public/js/main.js`
- Test: `tests/e2e/04-settings.js`
- Create: `tests/e2e/fixtures/legacy-export.json`（現行形式 3 件: login 2、note 1。日本語を含む）

**Interfaces:**
- Consumes: `parseImport` / `planImport` / `applyImport` / `exportJson`（Task 6）、`createSession`（Task 4）
- Produces: **DOM の約束** — `#btn-settings` で設定ダイアログ `#settings` を開く。マスターパスワード変更 `#pw-current` `#pw-new` `#pw-new2` `#pw-change`。取り込み `#import-file`（`input[type=file]`）と確認 `#import-confirm`（「N 件を取り込み / うち M 件は上書き」の文言と `#import-ok`）。エクスポート `#export-btn`（平文である警告を同じダイアログ内に常時表示）

- [ ] **Step 1: E2E を書く**（`04-settings.js`）
  - 現行形式の `legacy-export.json` を取り込むと確認に「3 件を取り込み / うち 0 件は上書き」と出て、OK で一覧に 3 件出る。もう一度取り込むと「うち 3 件は上書き」と出る
  - **（Review Focus 5）** BOM 付きファイル、`[]`、全行が不正なファイルで、画面は落ちず、「取り込める項目がありません」と出る
  - エクスポートでダウンロードされた JSON を `parseImport` に通すと元の項目と一致する
  - マスターパスワード変更: 現在のパスワードが違うと拒否、新しいパスワードが 8 文字未満・不一致は拒否、成功後にロック → 古いパスワードでは解除不可、新しいパスワードで解除でき、項目が残っている
- [ ] **Step 2: 失敗を確認**
- [ ] **Step 3: 実装** — パスワード変更は `createSession(new)` → `encryptVault` → `save()`。ファイルは `File.text()` で読む
- [ ] **Step 4: 通過を確認** — 01〜04 をすべて実行
- [ ] **Step 5: コミット** — `git add -A public tests && git commit -m "設定（パスワード変更・取り込み・エクスポート）"`

### Task 12: 総合確認

**Files:**
- Modify: `README.md`（必要なら）
- Test: `tests/e2e/05-acceptance.js`

- [ ] **Step 1: 受け入れ E2E を書く** — 一時データフォルダで、新規作成 → 現行形式の取り込み → 検索 → 項目追加 → ロック、までを 1 本で通し、その後 **サーバーを停止して再起動** → **別のブラウザ（新規 chromium 起動）** で同じ項目が見えること。さらに `data/vault.json` と `data/backups/` に平文のパスワード文字列が含まれないこと（`grep` 相当）、`logs/server.log` にも含まれないこと
- [ ] **Step 2: 実行して通過を確認** — `python -m unittest discover -s tests/py -v && node --test tests/js/ && for f in tests/e2e/0*.js; do node $f || exit 1; done` がすべて通る
- [ ] **Step 3: 外部通信がないことを確認** — Playwright で `request` イベントを集め、すべて `127.0.0.1` 宛てであることを `05-acceptance.js` 内で検証する
- [ ] **Step 4: README を実際の手順に合わせて確認・修正する**
- [ ] **Step 5: コミット** — `git add -A . && git commit -m "総合確認"`
