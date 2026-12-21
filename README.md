# PasswordVault

職場の Windows PC 1 台で使う、ローカル完結のパスワード保管庫です。
Python（標準ライブラリのみ）とブラウザだけで動き、外部ライブラリ・外部通信はありません。

保管庫は **`data/vault.json`（暗号化済み）** に保存されます。ブラウザを変えても、キャッシュやサイトデータを消しても残ります。

## 起動

`start.bat` をダブルクリックします。サーバーを起動して、ブラウザで `http://127.0.0.1:8765/` を開きます（すでに起動していれば、ブラウザを開くだけです）。
`pythonw` で動くので、ウィンドウは出ません。ログは `logs/server.log` にあります。

自動で起動したいときは、`start.bat` のショートカットをスタートアップフォルダ（`shell:startup`）に置きます。
止めるときは、タスクマネージャーで `pythonw.exe`（または `pyw.exe`）を終了します。

## 設定（任意）

`config.json` を置くと、ポートと保存先を変えられます。

```json
{ "port": 8765, "dataDir": "data" }
```

`dataDir` には絶対パスも指定できます（例: `"H:\\PasswordVault\\data"`）。会社のホームドライブを指定すると、IT 部門のバックアップ対象になる場合があります。

## マスターパスワード

- **忘れると復旧できません。** 保管庫は、あなたのマスターパスワードからしか開けません。
- 画面右上の「設定」から変更できます。

## バックアップと復元

保存のたびに、直前の保管庫が `data/backups/vault-YYYYMMDD-HHMMSS.json` にコピーされます（直近 20 件と、過去 30 日の各日の最後の 1 件を残します）。

復元するには:

1. サーバーを止める。
2. `data/vault.json` を別の場所へ退避する。
3. `data/backups/` から戻したいファイルを選び、`data/vault.json` という名前でコピーする。
4. `start.bat` で起動する。

保管庫を作り直したいときは、`data/vault.json` を削除（または退避）して起動すると、初回の画面に戻ります。

## 旧ツールのデータを引き継ぐ

旧ツールの「エクスポート」で出力した JSON を、新しいツールの「設定」→「取り込み」で読み込みます。取り込む前に、件数と上書きされる件数が表示されます。

## 開発

```
python -m unittest discover -s tests/py -v
node --test tests/js/*.test.js
for f in tests/e2e/0*.js; do node $f || break; done
```

`tests/e2e/` は Playwright（導入済みのもの）でブラウザを操作します。実行には不要で、開発時だけ使います。

設計: `docs/superpowers/specs/`、計画: `docs/superpowers/plans/`。
