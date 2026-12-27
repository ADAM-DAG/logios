"""Private, isolated model switching without a provider login or network requests."""
import json
import shlex
import subprocess
import sys
import unittest
from unittest.mock import patch

from installer import hermes_models

FIXTURE = r"""
import sys, types
cli = types.ModuleType("hermes_cli")
sys.modules.update({"hermes_cli": cli, "hermes_cli.config": cli, "hermes_cli.models": cli})
model = {"provider": "nous", "default": "studio/old", "base_url": "private"}
cli.load_config = lambda: {"model": model, "platform_toolsets": {"api_server": []}}
cli.curated_models_for_provider = lambda provider: [
    ("studio/old", "private description"), ("studio/new", ""), ("invalid name", "")]
def update(key, value):
    assert key == "model.default" and value == "studio/new"
    print("diagnostics")
    model["default"] = value
cli.set_config_value = update
"""


class HermesModelTests(unittest.TestCase):
    def worker(self, request, extra=""):
        return subprocess.run(
            [sys.executable, "-I", "-c", FIXTURE + extra + "\n" + hermes_models.WORKER, json.dumps(request)],
            capture_output=True, text=True, timeout=8,
        )

    def test_read_and_change(self):
        result = self.worker({})
        self.assertEqual(result.returncode, 0)
        catalog = json.loads(result.stdout)
        self.assertEqual(catalog, dict(provider="nous", current="studio/old", models=["studio/old", "studio/new"]))
        result = self.worker(dict(provider="nous", current="studio/old", selected="studio/new"))
        self.assertEqual(result.returncode, 0)
        self.assertEqual(json.loads(result.stdout), dict(catalog, current="studio/new"))

    def test_stale_unlisted_unchanged_and_unsafe_profiles(self):
        request = dict(provider="nous", current="studio/old", selected="studio/new")
        for change in (dict(provider="other"), dict(current="stale"), dict(selected="unknown"), dict(selected="studio/old")):
            self.assertNotEqual(self.worker(dict(request, **change)).returncode, 0)
        self.assertNotEqual(self.worker(request, 'cli.load_config = lambda: {"model": model}').returncode, 0)

    @patch("os.execvp")
    def test_only_the_connected_alias_receives_the_request(self, run):
        hermes_models.launch("lab")
        ssh = run.call_args.args[1]
        self.assertEqual(ssh[-2], "lab")
        self.assertIn("BatchMode=yes", ssh)
        self.assertEqual(shlex.split(ssh[-1])[-3:], ["{}", "", hermes_models.WORKER])
        with self.assertRaises(RuntimeError):
            hermes_models.launch("-bad-host")
