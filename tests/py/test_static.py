import http.client
import sys
import tempfile
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

import pvserver  # noqa: E402

CSP = "default-src 'self'; img-src 'self' data:"


class ServerCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "public").mkdir()
        (self.root / "public" / "index.html").write_text("<h1>hello</h1>", encoding="utf-8")
        (self.root / "public" / "app.js").write_text("export {}", encoding="utf-8")
        (self.root / "data").mkdir()
        (self.root / "data" / "vault.json").write_text("{}", encoding="utf-8")
        (self.root / "secret.txt").write_text("top secret", encoding="utf-8")
        self.server = pvserver.make_server(self.root / "public", None, 0)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def get(self, path, host=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port)
        conn.putrequest("GET", path, skip_host=True)
        conn.putheader("Host", host or f"127.0.0.1:{self.port}")
        conn.endheaders()
        res = conn.getresponse()
        body = res.read()
        headers = dict(res.getheaders())
        conn.close()
        return res.status, headers, body


class StaticTests(ServerCase):
    def test_serves_index(self):
        status, headers, body = self.get("/")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"<h1>hello</h1>")
        self.assertEqual(headers["Content-Security-Policy"], CSP)

    def test_js_mime_type(self):
        status, headers, _ = self.get("/app.js")
        self.assertEqual(status, 200)
        self.assertTrue(headers["Content-Type"].startswith("text/javascript"))

    def test_rejects_path_traversal(self):
        for path in ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt"]:
            status, _, body = self.get(path)
            self.assertIn(status, (400, 404), path)
            self.assertNotIn(b"top secret", body)

    def test_does_not_serve_data_dir(self):
        status, _, _ = self.get("/data/vault.json")
        self.assertEqual(status, 404)

    def test_rejects_foreign_host(self):
        status, _, _ = self.get("/", host="evil.example")
        self.assertEqual(status, 403)
        status, _, _ = self.get("/", host=f"localhost:{self.port}")
        self.assertEqual(status, 200)


class ConfigTests(unittest.TestCase):
    def test_load_config_defaults(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg = pvserver.load_config(Path(tmp) / "config.json")
            self.assertEqual(cfg["port"], 8765)
            self.assertEqual(cfg["dataDir"], Path(tmp) / "data")

    def test_load_config_relative_data_dir(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "config.json"
            path.write_text('{"port": 9000, "dataDir": "vault"}', encoding="utf-8")
            cfg = pvserver.load_config(path)
            self.assertEqual(cfg["port"], 9000)
            self.assertEqual(cfg["dataDir"], Path(tmp) / "vault")


if __name__ == "__main__":
    unittest.main()
