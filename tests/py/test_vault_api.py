import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

import pvserver  # noqa: E402


def vault(rev=0, data="ZGF0YQ=="):
    return {
        "format": "passwordvault", "version": 1, "rev": rev,
        "kdf": {"name": "PBKDF2-SHA256", "iterations": 600000, "salt": "c2FsdA=="},
        "iv": "aXY=", "data": data,
    }


class ApiCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "public").mkdir()
        self.data_dir = self.root / "data"  # 存在しない状態から作らせる
        self.store = pvserver.VaultStore(self.data_dir)
        self.server = pvserver.make_server(self.root / "public", self.store, 0)
        self.port = self.server.server_address[1]
        self.server_thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.server_thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def request(self, method, body=None, headers=None, raw_length=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port)
        hdrs = {"Host": f"127.0.0.1:{self.port}"}
        hdrs.update(headers or {})
        payload = None
        if body is not None:
            payload = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        conn.putrequest(method, "/api/vault", skip_host=True)
        for k, v in hdrs.items():
            conn.putheader(k, v)
        if payload is not None or raw_length is not None:
            conn.putheader("Content-Length", str(raw_length if raw_length is not None else len(payload)))
        conn.endheaders()
        if payload is not None and raw_length is None:
            conn.send(payload)
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res.status, data

    def put(self, body, **kw):
        headers = {"X-PV": "1"}
        headers.update(kw.pop("headers", {}))
        return self.request("PUT", body, headers=headers, **kw)


class ApiTests(ApiCase):
    def test_get_404_when_empty(self):
        status, _ = self.request("GET")
        self.assertEqual(status, 404)

    def test_creates_missing_data_dir(self):
        self.assertTrue(self.data_dir.is_dir())
        self.assertTrue((self.data_dir / "backups").is_dir())

    def test_put_then_get_roundtrip(self):
        status, body = self.put(vault(rev=0))
        self.assertEqual((status, json.loads(body)), (200, {"rev": 1}))
        status, body = self.request("GET")
        self.assertEqual(status, 200)
        got = json.loads(body)
        self.assertEqual(got["rev"], 1)
        self.assertEqual(got["data"], "ZGF0YQ==")
        status, body = self.put(vault(rev=1, data="bmV3"))
        self.assertEqual((status, json.loads(body)), (200, {"rev": 2}))

    def test_put_stale_rev_conflicts(self):
        self.assertEqual(self.put(vault(rev=0, data="Zmlyc3Q="))[0], 200)
        status, _ = self.put(vault(rev=0, data="c2Vjb25k"))
        self.assertEqual(status, 409)
        self.assertEqual(json.loads(self.request("GET")[1])["data"], "Zmlyc3Q=")

    def test_put_requires_xpv_header(self):
        status, _ = self.request("PUT", vault())
        self.assertEqual(status, 403)
        self.assertEqual(self.request("GET")[0], 404)

    def test_put_rejects_foreign_origin(self):
        status, _ = self.put(vault(), headers={"Origin": "http://evil.example"})
        self.assertEqual(status, 403)
        origin = f"http://127.0.0.1:{self.port}"
        status, _ = self.put(vault(), headers={"Origin": origin})
        self.assertEqual(status, 200)

    def test_put_rejects_foreign_host(self):
        status, _ = self.put(vault(), headers={"Host": "evil.example"})
        self.assertEqual(status, 403)

    def test_put_rejects_oversize(self):
        status, _ = self.put(None, raw_length=10 * 1024 * 1024 + 1)
        self.assertEqual(status, 413)

    def test_put_rejects_wrong_format(self):
        bad = vault()
        bad["format"] = "other"
        self.assertEqual(self.put(bad)[0], 400)
        no_kdf = vault()
        del no_kdf["kdf"]
        self.assertEqual(self.put(no_kdf)[0], 400)
        bad_rev = vault()
        bad_rev["rev"] = "0"
        self.assertEqual(self.put(bad_rev)[0], 400)
        self.assertEqual(self.put(b"not json")[0], 400)
        self.assertEqual(self.request("GET")[0], 404)

    def test_corrupt_file_not_overwritten(self):
        for content in (b"", b"{oops"):
            (self.data_dir / "vault.json").write_bytes(content)
            status, body = self.request("GET")
            self.assertEqual(status, 500)
            self.assertEqual(json.loads(body), {"error": "corrupt"})
            status, _ = self.put(vault(rev=0))
            self.assertEqual(status, 500)
            self.assertEqual((self.data_dir / "vault.json").read_bytes(), content)


class StoreTests(ApiCase):
    def test_backup_created_before_overwrite(self):
        self.put(vault(rev=0, data="Zmlyc3Q="))
        self.put(vault(rev=1, data="c2Vjb25k"))
        backups = list((self.data_dir / "backups").glob("vault-*.json"))
        self.assertEqual(len(backups), 1)
        self.assertEqual(json.loads(backups[0].read_text())["data"], "Zmlyc3Q=")

    def test_no_partial_write_on_failure(self):
        self.put(vault(rev=0, data="Zmlyc3Q="))
        before = (self.data_dir / "vault.json").read_bytes()
        with mock.patch("pvserver.os.replace", side_effect=OSError("boom")):
            with self.assertRaises(OSError):
                self.store.write(vault(rev=1, data="c2Vjb25k"))
        self.assertEqual((self.data_dir / "vault.json").read_bytes(), before)
        self.assertEqual(list(self.data_dir.glob("*.tmp")), [])


if __name__ == "__main__":
    unittest.main()
