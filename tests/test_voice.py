"""Only simulated Docker operations and temporary stack settings."""
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import installer
from installer.voice import add_dictation


class VoiceTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        home = Path(directory.name).resolve()
        self.release = home / ".local/share/logios/releases/test"
        self.release.mkdir(parents=True)
        (self.release / "compose.yaml").touch()
        self.path = home / "stack.env"
        self.original = "COMPOSE_PROFILES=hermes,kuma\nLOGIOS_SPEECH_KEY=" + "a" * 64 + "\n"
        self.path.write_text(self.original)
        self.plan = dict(installed=True, plan_session=True, project="logios")
        self.running = False
        self.fail = ""
        self.actions = []
        for mock in (patch.object(Path, "home", return_value=home),
                     patch.object(installer, "CONFIG", home),
                     patch.object(installer, "SETTINGS", self.path),
                     patch("installer.voice.output", side_effect=self.docker)):
            mock.start()
            self.addCleanup(mock.stop)

    def docker(self, *args, **kwargs):
        if "inspect" in args:
            return str(self.release) if "working_dir" in str(args) else "image"
        self.assertEqual(kwargs["cwd"], self.release)
        profiles = kwargs["env"]["COMPOSE_PROFILES"]
        if "up" in args:
            self.assertIn("--no-deps", args)
            self.actions.append((args[-1], profiles))
            if args[-1] == "speech":
                self.running = True
            else:
                self.assertIn("--no-build", args)
                if self.fail == "dashboard" and "voice" in profiles:
                    raise subprocess.CalledProcessError(1, args)
        if "python" in args and (not self.running or self.fail == "model"):
            raise subprocess.CalledProcessError(1, args)
        if args[-1] == "speech-provider":
            return '{"url":"http://speech:8000"}'
        return ""

    def test_existing_only(self):
        self.assertFalse(add_dictation({"installed": False})["ok"])
        self.assertFalse(add_dictation(dict(self.plan, plan_session=False, dashboard_update=False))["ok"])
        self.assertFalse(self.actions)

    def test_preserve_other_services_and_retry(self):
        for _ in range(2):
            self.assertTrue(add_dictation(self.plan)["ok"])
        self.assertEqual(self.path.read_text(), self.original.replace("kuma", "kuma,voice"))
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.actions, [(name, "hermes,kuma,voice") for name in ("speech", "board", "board")])

    def test_model_failure_leaves_board_alone(self):
        self.fail = "model"
        self.assertEqual(add_dictation(self.plan), dict(ok=False, state="model"))
        self.assertEqual(self.path.read_text(), self.original)
        self.assertEqual(self.actions, [("speech", "hermes,kuma,voice")])

    def test_restore_profiles_on_dashboard_failure(self):
        self.fail = "dashboard"
        self.assertEqual(add_dictation(self.plan), dict(ok=False, state="dashboard"))
        self.assertEqual(self.path.read_text(), self.original)
        self.assertEqual(self.actions[-1], ("board", "hermes,kuma"))
