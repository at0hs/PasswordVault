"""PasswordVault ローカルサーバー（標準ライブラリのみ）。

public/ の静的ファイルを配信し、暗号化済みの保管庫ファイルを読み書きする。
サーバーは暗号文しか扱わない。
"""
import json
import mimetypes
import os
import re
import threading
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

DEFAULT_PORT = 8765
MAX_BODY = 10 * 1024 * 1024
KEEP_LATEST = 20
KEEP_DAILY_DAYS = 30
BACKUP_RE = re.compile(r"^vault-(\d{8})-(\d{6})(?:-(\d+))?\.json$")
CSP = "default-src 'self'; img-src 'self' data:"

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")


def load_config(path: Path) -> dict:
    """設定ファイルを読む。無ければ既定値（port=8765、dataDir=<設定ファイルの親>/data）。"""
    path = Path(path)
    base = path.parent
    raw = {}
    if path.exists():
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
    data_dir = Path(raw.get("dataDir", "data"))
    if not data_dir.is_absolute():
        data_dir = base / data_dir
    return {"port": int(raw.get("port", DEFAULT_PORT)), "dataDir": data_dir}


class RevConflict(Exception):
    """保存前に読んだ版番号が、サーバー上の版と違う。"""


class InvalidVault(Exception):
    """保管庫ファイルの形式が正しくない。"""


class CorruptVault(Exception):
    """サーバー上の保管庫ファイルが読めない。上書きしない。"""


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def validate_vault(vault) -> None:
    if not isinstance(vault, dict):
        raise InvalidVault("not an object")
    if vault.get("format") != "passwordvault" or vault.get("version") != 1:
        raise InvalidVault("unsupported format")
    if not _is_int(vault.get("rev")) or vault["rev"] < 0:
        raise InvalidVault("bad rev")
    kdf = vault.get("kdf")
    if not (isinstance(kdf, dict) and isinstance(kdf.get("name"), str)
            and _is_int(kdf.get("iterations")) and isinstance(kdf.get("salt"), str)):
        raise InvalidVault("bad kdf")
    if not isinstance(vault.get("iv"), str) or not isinstance(vault.get("data"), str):
        raise InvalidVault("bad payload")


def _backup_key(name: str):
    m = BACKUP_RE.match(name)
    if not m:
        return None
    return (m.group(1), m.group(2), int(m.group(3) or 1))


def select_backups_to_keep(names: list, now: datetime) -> set:
    """残すバックアップ名: 直近 20 件 + 過去 30 日の各日の最後の 1 件。"""
    keyed = sorted(((_backup_key(n), n) for n in names if _backup_key(n)), reverse=True)
    keep = {n for _, n in keyed[:KEEP_LATEST]}
    oldest_day = (now - timedelta(days=KEEP_DAILY_DAYS)).strftime("%Y%m%d")
    seen_days = set()
    for (day, _, _), n in keyed:  # 新しい順なので、各日の最初が最後の 1 件
        if day >= oldest_day and day not in seen_days:
            seen_days.add(day)
            keep.add(n)
    return keep


class VaultStore:
    """暗号化済みの保管庫ファイル（data/vault.json）の読み書きとバックアップ。"""

    def __init__(self, data_dir: Path, now=datetime.now):
        self.data_dir = Path(data_dir)
        self.path = self.data_dir / "vault.json"
        self.backup_dir = self.data_dir / "backups"
        self.now = now
        self.backup_dir.mkdir(parents=True, exist_ok=True)

    def read(self):
        try:
            return self.path.read_bytes()
        except FileNotFoundError:
            return None

    def current_rev(self) -> int:
        raw = self.read()
        if raw is None:
            return 0
        try:
            vault = json.loads(raw.decode("utf-8"))
            validate_vault(vault)
        except (ValueError, InvalidVault) as e:
            raise CorruptVault(str(e))
        return vault["rev"]

    def write(self, vault: dict) -> int:
        validate_vault(vault)
        current = self.current_rev()
        if vault["rev"] != current:
            raise RevConflict(current)
        new_rev = current + 1
        existing = self.read()
        if existing is not None:
            self._backup(existing)
        out = dict(vault, rev=new_rev)
        tmp = self.path.with_name("vault.json.tmp")
        try:
            with open(tmp, "wb") as f:
                f.write(json.dumps(out, ensure_ascii=False).encode("utf-8"))
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.path)
        finally:
            if tmp.exists():
                tmp.unlink()
        self._prune()
        return new_rev

    def _backup(self, content: bytes) -> None:
        stamp = self.now().strftime("vault-%Y%m%d-%H%M%S")
        target = self.backup_dir / f"{stamp}.json"
        n = 2
        while target.exists():
            target = self.backup_dir / f"{stamp}-{n}.json"
            n += 1
        target.write_bytes(content)

    def _prune(self) -> None:
        names = [p.name for p in self.backup_dir.iterdir()]
        keep = select_backups_to_keep(names, self.now())
        for n in names:
            if _backup_key(n) and n not in keep:
                (self.backup_dir / n).unlink()


class Handler(BaseHTTPRequestHandler):
    server_version = "PasswordVault"
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):  # pythonw には標準エラー出力が無い
        pass

    # --- 共通 ---
    def _send(self, status, body=b"", content_type="text/plain; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _host_allowed(self) -> bool:
        port = self.server.server_address[1]
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    # --- GET ---
    def do_GET(self):
        if not self._host_allowed():
            return self._send(403, b"forbidden")
        path = unquote(urlsplit(self.path).path)
        if path == "/api/vault":
            return self._get_vault()
        self._serve_static(path)

    def _json(self, status, obj):
        self._send(status, json.dumps(obj).encode("utf-8"), "application/json; charset=utf-8")

    def _get_vault(self):
        try:
            self.server.store.current_rev()  # 壊れていないか確認
            raw = self.server.store.read()
        except CorruptVault:
            return self._json(500, {"error": "corrupt"})
        if raw is None:
            return self._json(404, {"error": "not found"})
        self._send(200, raw, "application/json; charset=utf-8")

    # --- PUT ---
    def _origin_allowed(self) -> bool:
        origin = self.headers.get("Origin")
        if origin is None:
            return True
        port = self.server.server_address[1]
        return origin in (f"http://127.0.0.1:{port}", f"http://localhost:{port}")

    def _reject(self, status, error):
        self.close_connection = True  # 未読の本文が次のリクエストに混ざらないように
        self._json(status, {"error": error})

    def do_POST(self):
        if urlsplit(self.path).path != "/api/shutdown":
            return self._reject(404, "not found")
        if not self._host_allowed() or self.headers.get("X-PV") != "1" or not self._origin_allowed():
            return self._reject(403, "forbidden")
        self.close_connection = True
        self._json(200, {"ok": True})
        # shutdown() はサーバーループの外のスレッドから呼ぶ必要がある
        threading.Thread(target=self.server.shutdown, daemon=True).start()

    def do_PUT(self):
        if urlsplit(self.path).path != "/api/vault":
            return self._reject(404, "not found")
        if not self._host_allowed() or self.headers.get("X-PV") != "1" or not self._origin_allowed():
            return self._reject(403, "forbidden")
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._reject(411, "length required")
        if length > MAX_BODY:
            return self._reject(413, "too large")
        raw = self.rfile.read(length)
        try:
            vault = json.loads(raw.decode("utf-8"))
            self.server.store.write(vault)  # 検証・競合判定・保存
        except (ValueError, InvalidVault):
            return self._json(400, {"error": "invalid"})
        except RevConflict as e:
            return self._json(409, {"error": "conflict", "rev": e.args[0]})
        except CorruptVault:
            return self._json(500, {"error": "corrupt"})
        self._json(200, {"rev": vault["rev"] + 1})

    def _serve_static(self, path: str):
        public = self.server.public_dir
        if "\0" in path:
            return self._send(400, b"bad request")
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        target = (public / rel).resolve()
        if not target.is_relative_to(public) or not target.is_file():
            return self._send(404, b"not found")
        ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype == "application/json":
            ctype += "; charset=utf-8"
        self._send(200, target.read_bytes(), ctype)


def make_server(public_dir: Path, store, port: int) -> ThreadingHTTPServer:
    """127.0.0.1 だけで待ち受けるサーバーを作る。port=0 なら OS が選ぶ。"""
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.public_dir = Path(public_dir).resolve()
    server.store = store
    server.daemon_threads = True
    return server


ROOT = Path(__file__).resolve().parent


def _setup_logging(log_dir: Path):
    import logging
    log_dir.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(filename=log_dir / "server.log", level=logging.INFO,
                        format="%(asctime)s %(message)s", encoding="utf-8")
    return logging


def main(argv=None) -> None:
    """サーバーを起動する。--port / --data-dir / --config / --log-dir で上書きできる。"""
    import argparse
    import sys

    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int)
    ap.add_argument("--data-dir")
    ap.add_argument("--config", default=str(ROOT / "config.json"))
    ap.add_argument("--log-dir", default=str(ROOT / "logs"))
    args = ap.parse_args(argv)

    log = _setup_logging(Path(args.log_dir))
    try:
        cfg = load_config(Path(args.config))
        port = cfg["port"] if args.port is None else args.port
        data_dir = Path(args.data_dir) if args.data_dir else cfg["dataDir"]
        store = VaultStore(data_dir)
        server = make_server(ROOT / "public", store, port)
    except Exception as e:  # ポート使用中・設定不正など。理由はログにだけ書く（秘密は含まない）
        log.error("起動に失敗しました（port=%s）: %s", locals().get("port"), e)
        raise SystemExit(1)

    actual = server.server_address[1]
    log.info("Server started on 127.0.0.1:%s (data: %s)", actual, data_dir)
    if sys.stdout is not None:  # pythonw では標準出力が無い
        print(f"PORT={actual}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        log.info("Server stopped")


if __name__ == "__main__":
    main()
