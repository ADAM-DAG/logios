"""Private terminal setup must stay on the selected Logios host and instance."""

import io
import os
from pathlib import Path
import re
import shlex
import sys
import tempfile
import unittest
from unittest.mock import patch

from installer import hermes, hermes_login


class HermesTests(unittest.TestCase):
    def test_native_provider_allowlist_matches_both_wizards(self):
        swift = Path("dictation/mac/Unified/StackInstall.swift").read_text()
        names = swift.split("static let providers = [", 1)[1].split("]", 1)[0]
        self.assertEqual(set(re.findall(r'"([^"]+)"', names)), set(hermes.PROVIDERS))

    @patch("os.execvp")
    def test_device_login_uses_a_private_ssh_pipe(self, run):
        with self.assertRaises(ValueError):
            hermes_login.launch("lab", "all")
        with self.assertRaises(RuntimeError):
            hermes_login.launch("-bad", "nous")
        run.assert_not_called()
        for provider in hermes_login.PROVIDERS:
            hermes_login.launch("lab", provider)
            cmd = run.call_args.args[1]
            self.assertEqual(cmd[:2], ["ssh", "-T"])
            self.assertIn("BatchMode=yes", cmd)
            self.assertIn("ForwardAgent=no", cmd)
            self.assertEqual(cmd[-2], "lab")
            self.assertEqual(shlex.split(cmd[-1]), ["python3", "-I", "-c",
                             hermes_login.REMOTE, provider, "", hermes_login.WORKER])

    def test_codex_identity_is_not_a_hermes_login_option(self):
        for start in (lambda: hermes_login.launch("lab", "openai-codex"),
                      lambda: hermes.command("openai-codex", "lab")):
            with self.assertRaises(ValueError):
                start()

    def test_only_interactive_ssh_with_approved_arguments(self):
        with patch("sys.stdin.isatty", return_value=False), patch("sys.stderr", io.StringIO()), \
                patch("subprocess.call") as run, self.assertRaises(SystemExit):
            hermes.main(["--provider", "nous"])
        run.assert_not_called()
        with self.assertRaises(RuntimeError):
            hermes.command("nous", "-bad")
        with self.assertRaises(ValueError):
            hermes.command("nous; exit", "lab")
        cmd = hermes.command("nous", "user@lab", "private")
        self.assertEqual(cmd[:2], ["ssh", "-t"])
        self.assertIn("ForwardAgent=no", cmd)
        self.assertEqual(cmd[-2], "user@lab")
        self.assertEqual(shlex.split(cmd[-1]), ["python3", "-I", "-c", hermes.TARGET,
                                               "nous", "private", hermes.PICK])

    def invoke(self, provider, cid, answer="no", code=0, endpoint="unix:///socket"):
        with tempfile.TemporaryDirectory() as home:
            config = Path(home) / ".config/logios-private"
            config.mkdir(parents=True)
            (config / "stack.env").write_text(
                "LOGIOS_PROJECT=logios-private\nCOMPOSE_PROFILES=hermes,voice\n"
                "LOGIOS_HERMES_KEY=private-marker\n"
            )
            with patch.dict(os.environ, {"HOME": home, "DOCKER_HOST": endpoint}, clear=True), \
                    patch.object(Path, "home", return_value=Path(home)), \
                    patch.object(sys, "argv", ["setup", provider, "private", hermes.PICK]), \
                    patch("builtins.input", return_value=answer) as prompt, \
                    patch("sys.stdout", io.StringIO()) as output, \
                    patch("subprocess.check_output", return_value=cid) as docker, \
                    patch("subprocess.call", return_value=code) as run:
                exec(hermes.TARGET, {})
            self.assertNotIn("private-marker", output.getvalue() + str(run.call_args))
            self.assertIn("label=com.docker.compose.project=logios-private", docker.call_args_list[0].args[0])
            self.assertIn("label=com.docker.compose.service=hermes-provider", docker.call_args_list[0].args[0])
            prompt.assert_called_once()
            return run.call_args.args[0], docker.call_args_list

    def test_scoped_model_setup_and_optional_restart(self):
        cid = "a" * 64
        cmd, calls = self.invoke("nous", cid)
        self.assertEqual(cmd[:7], ["docker", "exec", "-it", "--user", "hermes", "-e", "HOME=/opt/data"])
        self.assertEqual(cmd[7], cid)
        self.assertEqual(cmd[-2:], [hermes.PICK, "nous"])
        self.assertEqual(len(calls), 1)
        cmd, calls = self.invoke("all", cid, "yes")
        self.assertEqual(cmd[-3:], ["hermes", "model", "--no-browser"])
        self.assertEqual(calls[-1].args[0], ["docker", "restart", cid])

    def test_stop_on_ambiguous_target_or_cancel(self):
        cid = "b" * 64
        for response in ("", cid + "\n" + cid):
            with self.assertRaisesRegex(SystemExit, "Expected one running"):
                self.invoke("custom", response)
        with self.assertRaisesRegex(SystemExit, "local Docker socket"):
            self.invoke("custom", cid, endpoint="ssh://elsewhere")
        with self.assertRaisesRegex(SystemExit, "No model selected"):
            self.invoke("nous", cid, code=20)
