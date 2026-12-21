import http.client
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from test_vault_api import ApiCase

ROOT = Path(__file__).resolve().parents[2]


class ShutdownTests(ApiCase):
    def post(self, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port)
        hdrs = {"Host": f"127.0.0.1:{self.port}", "Content-Length": "0"}
        hdrs.update(headers or {})
        conn.putrequest("POST", "/api/shutdown", skip_host=True)
        for k, v in hdrs.items():
            conn.putheader(k, v)
        conn.endheaders()
        status = conn.getresponse().status
        conn.close()
        return status

    def test_requires_xpv_header(self):
        self.assertEqual(self.post(), 403)

    def test_rejects_foreign_host_and_origin(self):
        self.assertEqual(self.post({"X-PV": "1", "Host": "evil.example"}), 403)
        self.assertEqual(self.post({"X-PV": "1", "Origin": "http://evil.example"}), 403)

    def test_shutdown_stops_the_server_loop(self):
        self.assertEqual(self.post({"X-PV": "1"}), 200)
        self.server_thread.join(timeout=5)
        self.assertFalse(self.server_thread.is_alive())


class MainShutdownTest(unittest.TestCase):
    def test_process_exits_with_0_after_shutdown(self):
        with tempfile.TemporaryDirectory() as tmp:
            proc = subprocess.Popen(
                [sys.executable, str(ROOT / "pvserver.py"), "--port", "0", "--data-dir", str(Path(tmp) / "data"),
                 "--log-dir", str(Path(tmp) / "logs")], stdout=subprocess.PIPE, text=True)
            try:
                port = int(proc.stdout.readline().split("=")[1])
                conn = http.client.HTTPConnection("127.0.0.1", port)
                conn.request("POST", "/api/shutdown", headers={"X-PV": "1", "Content-Length": "0"})
                self.assertEqual(conn.getresponse().status, 200)
                self.assertEqual(proc.wait(timeout=10), 0)
            finally:
                proc.kill()
                proc.stdout.close()


if __name__ == "__main__":
    unittest.main()
