"""Private pairing exports against a synthetic TLS endpoint."""
import io
import json
import os
from pathlib import Path
import runpy
import secrets
import sys
import tempfile
import unittest
from unittest.mock import patch


class PairExportTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.origin = "https://voice.example.invalid"
        self.token = secrets.token_hex(32)
        self.settings = self.root / "stack.env"
        self.settings.write_text("COMPOSE_PROFILES=voice\nLOGIOS_ORIGIN=" + self.origin
                                 + "\nLOGIOS_SPEECH_KEY=" + self.token + "\n")
        self.settings.chmod(0o600)
        self.voice = self.root / "voice"

    def export(self, origin=None):
        with patch.dict(os.environ, LOGIOS_CONFIG=str(self.root)), \
                patch.object(sys, "argv", ["pair.py", origin or self.origin]), \
                patch("socket.create_connection") as connect, \
                patch("ssl.create_default_context") as context, \
                patch("sys.stdout", new_callable=io.StringIO) as output:
            tls = context.return_value.wrap_socket.return_value.__enter__.return_value
            tls.getpeercert.return_value = b"fixture-certificate"
            try:
                runpy.run_path(str(Path(__file__).parents[1] / "deploy/pair.py"))
            except SystemExit:
                connect.assert_not_called()
                raise
            self.assertNotIn(self.token, output.getvalue())
            connect.assert_called_once_with(("voice.example.invalid", 443), timeout=10)

    def test_owner_only_on_first_and_repeat_export(self):
        self.export()
        (self.voice / "token").chmod(0o644)
        self.export()
        self.assertEqual(self.voice.stat().st_mode & 0o777, 0o700)
        self.assertEqual(len(list(self.voice.iterdir())), 4)
        for file in self.voice.iterdir():
            self.assertEqual(file.stat().st_mode & 0o777, 0o600)
        pair = json.loads((self.voice / "logios.pair.json").read_text())
        self.assertTrue(pair["token"] == self.token)
        self.assertEqual(pair["url"], self.origin + "/v1/audio/transcriptions")

    def test_rejects_mismatched_destination_and_shared_settings(self):
        with self.assertRaises(SystemExit):
            self.export("https://other.example.invalid")
        self.settings.chmod(0o644)
        with self.assertRaises(SystemExit):
            self.export()
        self.assertFalse(self.voice.exists())

    def test_export_will_not_follow_a_symlink(self):
        self.voice.mkdir(mode=0o700)
        dest = self.root / "other"
        dest.write_text("unchanged")
        (self.voice / "token").symlink_to(dest)
        with self.assertRaises(SystemExit):
            self.export()
        self.assertTrue(dest.read_text() == "unchanged")
