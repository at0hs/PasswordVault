import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

import pvserver  # noqa: E402


def name(dt):
    return dt.strftime("vault-%Y%m%d-%H%M%S.json")


class SelectBackupsTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 21, 12, 0, 0)
        # 毎時 900 件（約 37.5 日分）
        self.times = [self.now - timedelta(hours=h) for h in range(900)]
        self.names = [name(t) for t in self.times]
        self.keep = pvserver.select_backups_to_keep(self.names, self.now)

    def test_keeps_newest_20(self):
        for t in self.times[:20]:
            self.assertIn(name(t), self.keep)

    def test_keeps_only_last_of_each_day_within_30_days(self):
        self.assertIn("vault-20261210-230000.json", self.keep)
        self.assertNotIn("vault-20261210-100000.json", self.keep)

    def test_drops_older_than_30_days(self):
        self.assertNotIn("vault-20261101-230000.json", self.keep)
        self.assertNotIn("vault-20261101-010000.json", self.keep)

    def test_size_is_bounded(self):
        self.assertLessEqual(len(self.keep), 20 + 31)
        self.assertGreaterEqual(len(self.keep), 31)

    def test_ignores_unknown_names(self):
        keep = pvserver.select_backups_to_keep(["notes.txt", "vault-20261221-100000.json"], self.now)
        self.assertEqual(keep, {"vault-20261221-100000.json"})


if __name__ == "__main__":
    unittest.main()
