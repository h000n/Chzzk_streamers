import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from collect_data import build_payload, read_excel, source_date, write_json


class ConversionTest(unittest.TestCase):
    def setUp(self):
        self.df = pd.DataFrame({
            "스트리머 이름": ["가", "가"],
            "채널 URL": ["https://chzzk.naver.com/a", "https://chzzk.naver.com/b"],
            "팔로워 수": [0, 42],
            "등급": [None, None],
        })

    def test_roundtrip_and_noop(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "result.xlsx"
            dest = source.with_suffix(".json")
            self.df.to_excel(source, index=False)
            date = source_date(source, "2026-12-25T13:55:04Z")
            self.assertEqual(date, "2026-12-25T22:55:04+09:00")
            payload = build_payload(read_excel(source, "0"), source, date)
            self.assertEqual(payload["rows"][0][2:], [0, None])
            self.assertTrue(write_json(payload, dest))
            with patch("collect_data.os.replace") as replace:
                self.assertFalse(write_json(payload, dest))
                replace.assert_not_called()

    def test_invalid_input(self):
        for df in [self.df.drop(columns="등급"), self.df.iloc[[0, 0]],
                   *[self.df.assign(**{"팔로워 수": [x, 1]}) for x in [-1, None, 1.2, "bad"]]]:
            with self.assertRaises(ValueError):
                build_payload(df, "test.xlsx")
