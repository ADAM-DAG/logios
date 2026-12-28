"""The release guard checks the actual Git blobs, including force-added files."""
from pathlib import Path
import subprocess
import tempfile
import unittest
from scripts.check_publication import checked_files, reason


class PublicationTests(unittest.TestCase):
    def test_private_names(self):
        for name in ("keys/site.p8", "public/.env.production", "backend/src/mail-key.json",
                     "profiles/owner", "a/secrets/token.json", "dist/phone.json.bak",
                     "a/stack.env", "ios/GoogleService-Info.plist", "login.pair.json",
                     "mac/SETTINGS.JSON", "deploy/app.zip", "public/../.npmrc"):
            with self.subTest(name=name):
                self.assertTrue(reason(name, b""))
        for name in ("src/lib/api.ts", "deploy/t3.compose.yaml", "README.md", "public/icon.svg"):
            self.assertIsNone(reason(name, b""))

    def test_contents(self):
        for data in (b"-----BEGIN " + b"RSA PRIVATE KEY-----",
                     b"https://" + b"name:private@example.invalid",
                     b"LOGIOS_SERVICE_KEY=" + b"a" * 32):
            self.assertTrue(reason("setup.txt", data))

    def test_checks_index_without_echoing_data(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            def git(*args):
                subprocess.run(["git", *args], cwd=root, check=True, capture_output=True)
            git("init", "--quiet")
            doc = root / "guide.md"
            doc.write_bytes(b"https://" + b"user:not-for-output@example.invalid")
            git("add", "guide.md")
            doc.write_text("safe")
            with self.assertRaises(ValueError) as error:
                list(checked_files(root))
            self.assertNotIn("not-for-output", str(error.exception))
            git("add", "guide.md")
            self.assertEqual(list(checked_files(root)), [("guide.md", b"safe")])
            (root / ".env").write_text("private")
            git("add", "--force", ".env")
            with self.assertRaisesRegex(ValueError, "private or generated path"):
                list(checked_files(root))
            (root / "alias").symlink_to("guide.md")
            git("add", "alias")
            with self.assertRaisesRegex(ValueError, "regular staged file"):
                list(checked_files(root, ["alias"]))
