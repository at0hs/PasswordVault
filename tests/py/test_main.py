import http.client
import socket
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def run_server(tmp, port):
    return subprocess.Popen(
        [sys.executable, str(ROOT / "pvserver.py"), "--port", str(port),
         "--data-dir", str(Path(tmp) / "data"), "--log-dir", str(Path(tmp) / "logs")],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


class MainTests(unittest.TestCase):
    def test_main_prints_port_and_serves(self):
        with tempfile.TemporaryDirectory() as tmp:
            proc = run_server(tmp, 0)
            try:
                line = proc.stdout.readline().strip()
                self.assertTrue(line.startswith("PORT="), line)
                port = int(line.split("=", 1)[1])
                conn = http.client.HTTPConnection("127.0.0.1", port)
                conn.request("GET", "/api/vault")
                self.assertEqual(conn.getresponse().status, 404)
                conn.close()
                self.assertTrue((Path(tmp) / "data" / "backups").is_dir())
            finally:
                proc.terminate()
                proc.wait(timeout=10)
                proc.stdout.close()
                proc.stderr.close()

    def test_port_in_use_exits_1_and_logs_reason(self):
        with tempfile.TemporaryDirectory() as tmp:
            with socket.socket() as s:
                s.bind(("127.0.0.1", 0))
                s.listen()
                port = s.getsockname()[1]
                proc = run_server(tmp, port)
                proc.communicate(timeout=20)
                self.assertEqual(proc.returncode, 1)
            log = (Path(tmp) / "logs" / "server.log").read_text(encoding="utf-8")
            self.assertIn(str(port), log)


if __name__ == "__main__":
    unittest.main()
