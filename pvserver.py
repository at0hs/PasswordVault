"""PasswordVault ローカルサーバー（標準ライブラリのみ）。

public/ の静的ファイルを配信し、暗号化済みの保管庫ファイルを読み書きする。
サーバーは暗号文しか扱わない。
"""
import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

DEFAULT_PORT = 8765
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
        self._serve_static(path)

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
