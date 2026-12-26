import io
import json
import subprocess
import unittest
from unittest.mock import patch

from installer import services


class ServiceTests(unittest.TestCase):
    def run_cli(self, *args, data=None, success=True):
        with (
            patch("sys.stdin", io.StringIO(json.dumps(data))),
            patch("sys.stdout", new_callable=io.StringIO) as out,
        ):
            code = services.main(args)
        result = json.loads(out.getvalue())
        self.assertEqual(code, 0 if success else 1)
        self.assertEqual(result["ok"], success)
        self.assertNotIn("private-marker", out.getvalue())
        return result

    def test_catalog_works_offline(self):
        with patch("subprocess.run") as run:
            items = self.run_cli("catalog")["services"]
            self.assertEqual(next(iter(items)), "enkrio")
            self.assertEqual(items["enkrio"]["fields"][0]["type"], "password")
            self.assertEqual(
                self.run_cli("catalog", "custom-home")["services"]["custom-home"],
                items["custom"],
            )
            run.assert_not_called()

    def test_named_target_only_and_credentials_on_stdin(self):
        with patch(
            "subprocess.run",
            return_value=subprocess.CompletedProcess([], 0, '{"ok":true}'),
        ) as run:
            data = {"secret": "private-marker"}
            self.run_cli(
                "save",
                "enkrio",
                "--replace",
                "vikunja",
                "--ssh",
                "my-host",
                "--instance",
                "lab",
                data=data,
            )
            cmd = run.call_args.args[0]
            self.assertEqual(cmd[0], "ssh")
            self.assertEqual(cmd[-2], "my-host")
            self.assertIn("logios-lab-board-1", cmd[-1])
            self.assertNotIn("private-marker", " ".join(cmd))
            self.assertEqual(json.loads(run.call_args.kwargs["input"]), data)

    def test_ssh_connector_rejects_another_docker_host_before_exec(self):
        import shlex
        from types import SimpleNamespace
        args = SimpleNamespace(action="list", id=None, replace=None, ssh="lab",
                               port=None, instance=None, preview=False)
        command, _ = services.command(args)
        # Run only the generated remote shell fragment with a fake Docker CLI.
        script = "docker() { echo ssh://other; }\n" + shlex.split(command[-1])[2]
        for target in ("tcp://other", ""):
            result = subprocess.run(
                ["/bin/sh", "-c", script], input="synthetic", text=True, capture_output=True,
                env={"DOCKER_HOST": target, "PATH": "/nonexistent"},
            )
            self.assertEqual(result.returncode, 2)
            self.assertEqual(result.stdout, "")

    def test_restic_forwards_one_timestamp_only(self):
        with patch(
            "subprocess.run",
            return_value=subprocess.CompletedProcess([], 0, '{"ok":true}'),
        ) as run:
            self.run_cli(
                "report",
                "restic",
                "--ssh",
                "backup",
                data=[
                    {
                        "time": "2026-01-01T01:00:00.1+01:00",
                        "paths": ["private-marker"],
                    },
                    {"time": "2026-01-01T00:00:00.567891234Z"},
                ],
            )
            self.assertEqual(
                json.loads(run.call_args.kwargs["input"]), {"latest": 1767225600567}
            )
        for payload in [[], [{}], [{"time": "2026-01-01T00:00:00"}]]:
            self.run_cli(
                "report", "restic", "--ssh", "backup", data=payload, success=False
            )

    def test_invalid_target_cannot_fall_back_to_local(self):
        with patch("subprocess.run") as run:
            for args in [
                ("list", "--ssh", "-bad"),
                ("list", "--ssh", ""),
                ("list", "--instance", ""),
                ("list", "--ssh=bad host"),
                ("list", "--preview", "--port", "0"),
                ("list", "--ssh", "remote", "--preview"),
                ("list", "--instance", "../bad"),
                ("save", "custom-../bad", "--ssh", "host"),
                ("test", "enkrio", "--replace", "mail", "--ssh", "host"),
            ]:
                self.run_cli(*args, success=False)
            run.assert_not_called()
