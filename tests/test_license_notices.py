import tempfile
import unittest
from pathlib import Path

from scripts.rust_beta import rust_notices


class LicenseNoticeTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.crate = dict(name="example", version="1", source="registry", license="MIT",
                          manifest_path=str(self.root / "Cargo.toml"))

    def notices(self):
        return "\n".join(rust_notices({"packages": [self.crate]}))

    def test_notice_alone_and_blank_license_are_insufficient(self):
        (self.root / "NOTICE").write_text("Credits")
        with self.assertRaisesRegex(ValueError, "missing license"):
            self.notices()
        (self.root / "LICENSE").write_text("  \n")
        with self.assertRaisesRegex(ValueError, "empty LICENSE"):
            self.notices()

    def test_independent_apache_option_uses_bundled_text(self):
        self.crate["license"] = "MIT OR Apache-2.0"
        self.assertIn("Apache-2.0 selected", self.notices())
        self.crate["license"] = "Apache-2.0 AND ISC"
        with self.assertRaisesRegex(ValueError, "missing license"):
            self.notices()

    def test_explicit_terms_and_notices_travel_together(self):
        self.crate.update(license=None, license_file="terms.txt")
        (self.root / "terms.txt").write_text("Permission to redistribute")
        (self.root / "NOTICE").write_text("Credits")
        notices = self.notices()
        self.assertIn("Permission to redistribute", notices)
        self.assertIn("Credits", notices)
