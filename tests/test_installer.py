"""Exercise first-install choices without touching Docker or writing owner data."""

import io
import socket
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import installer


class ListenerTests(unittest.TestCase):
    def test_remote_context_never_queries_the_daemon(self):
        for env in ({"DOCKER_HOST": "ssh://other"}, {"DOCKER_CONTEXT": "other", "DOCKER_HOST": "unix:///local"}):
            with patch.dict("os.environ", env, clear=True), patch.object(installer, "probe") as probe:
                probe.side_effect = lambda *cmd: "ssh://other" if cmd[1] == "context" else ""
                result = installer.checks()
                self.assertTrue(result["remoteDocker"])
                self.assertFalse(result["docker"])
                self.assertFalse(any(c.args[:2] == ("docker", "info") for c in probe.call_args_list))


    def test_direct_install_stops_before_creating_config_for_remote_context(self):
        with tempfile.TemporaryDirectory() as tmp:
            config = Path(tmp) / "config"
            result = subprocess.run(
                [sys.executable, "logios.py", "install", "--services", "core"],
                env={"DOCKER_HOST": "ssh://other", "LOGIOS_CONFIG": str(config), "PATH": "/nonexistent"},
                text=True, capture_output=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("local Docker socket", result.stderr)
            self.assertFalse(config.exists())

    def test_compose_failure_reports_only_specific_network_exhaustion(self):
        for message, code in (
            (
                "Error: all predefined address pools have been fully subnetted",
                installer.NO_NETWORK_RANGE,
            ),
            ("port is already allocated", 1),
        ):
            cmd = [sys.executable, "-c", "import sys; sys.exit(sys.argv[1])", message]
            output = io.BytesIO()
            with patch("sys.stderr", io.TextIOWrapper(output)) as terminal:
                with self.assertRaises(subprocess.CalledProcessError) as error:
                    installer.compose_up(cmd, None)
                self.assertEqual(error.exception.returncode, code)
                terminal.flush()
                self.assertIn(message.encode(), output.getvalue())

    def test_running_listener_is_not_reusable(self):
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            port = listener.getsockname()[1]
            self.assertFalse(installer.available(port))
        self.assertTrue(installer.available(port))


class SetupTests(unittest.TestCase):
    def setUp(self):
        for target in ("cli", "available", "checks"):
            mock = patch.object(installer, target)
            setattr(self, target, mock.start())
            self.addCleanup(mock.stop)
        self.available.return_value = True
        self.checks.return_value = dict(
            port=8787,
            automation=5679,
            appPorts=installer.app_ports(8787),
            existing=False,
            remote=False,
            docker=True,
            localDocker=True,
            selected=[],
        )
        self.cli.return_value = "Hermes up\nOllama up\nOther output from Docker\n"
        self.status = patch.dict(
            installer.STATUS, dict(stage="installing", steps=[]), clear=True
        )
        self.status.start()
        self.addCleanup(self.status.stop)
        settings = patch.object(installer, "settings", return_value={})
        settings.start()
        self.addCleanup(settings.stop)

    def test_preview_reuses_only_an_unchanged_build(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(installer, "run") as run:
            root = Path(tmp)
            for name in ("node_modules/hono/package.json", "src/main.tsx", "dist/index.html",
                         "dist/assets/app.js", "package-lock.json"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("before")
            with patch.object(installer, "ROOT", root):
                installer.build_preview("24")
                self.assertEqual(run.call_count, 2)
                run.reset_mock()
                installer.build_preview("24")
                run.assert_not_called()
                for name in ("src/main.tsx", "dist/assets/app.js", "package-lock.json"):
                    (root / name).write_text("after")
                    installer.build_preview("24")
                    self.assertEqual(run.call_count, 2)
                    run.reset_mock()
                installer.build_preview("26")
                self.assertEqual(run.call_count, 2)

    def test_installer_handoff_uses_only_selected_and_healthy_apps(self):
        self.cli.return_value = "Installed Gitea up\nInstalled Restic up\nInstalled Vikunja up\nInstalled Uptime Kuma down\n"
        installer.install(
            "docker", ["gitea", "kuma", "restic"], False, [9012, 9013], apps_start=22000
        )
        self.assertEqual(
            self.cli.call_args_list[0].kwargs["env"]["LOGIOS_APPS_PORT"], "22000"
        )
        apps = installer.STATUS["apps"]
        self.assertEqual(set(apps), {"gitea", "restic"})
        self.assertEqual(apps["gitea"]["port"], 22000)
        self.assertIsNone(apps["restic"]["port"])

    def test_select_ports_and_install_models(self):
        installer.install("docker", ["ai", "automation"], False, [9012, 9013])
        self.assertEqual(installer.STATUS["stage"], "ready")
        self.assertEqual(installer.STATUS["board"], 9012)
        self.assertEqual(installer.STATUS["health"], ["Hermes up", "Ollama up"])
        self.assertEqual(
            [call.args[0] for call in self.cli.call_args_list],
            ["install", "model", "model", "check"],
        )
        env = self.cli.call_args_list[0].kwargs["env"]
        self.assertEqual(env["LOGIOS_PORT"], "9012")
        self.assertEqual(env["LOGIOS_N8N_PORT"], "9013")

    def test_hermes_provider_handoff(self):
        self.checks.return_value.update(launcher="python3 logios.py", remote=True)
        self.cli.return_value = "Hermes up\n"
        with patch.dict("os.environ", {"LOGIOS_WIZARD_INSTANCE": "lab"}):
            installer.install("docker", ["hermes"], False, None, provider="nous")
        self.assertEqual(installer.STATUS["stage"], "ready")
        self.assertEqual(installer.STATUS["hermesLauncher"],
                         "python3 logios.py hermes --provider nous --instance lab")
        self.assertEqual([c.args[0] for c in self.cli.call_args_list], ["install", "check"])

    def test_plan_sharing_uses_standard_nous_login(self):
        self.checks.return_value.update(launcher="python3 logios.py", remote=True)
        self.cli.return_value = "Hermes up\n"
        installer.install("docker", ["hermes"], False, None, provider="nous-chatgpt")
        self.assertEqual(installer.STATUS["hermesProvider"], "nous-chatgpt")
        self.assertEqual(installer.STATUS["hermesLauncher"], "python3 logios.py hermes --provider nous")

    def test_custom_model_install_skips_downloads(self):
        self.cli.return_value = "Hermes up\nOllama up\nChat unselected\nOllama empty\nHermes starter absent\nChat private-marker"
        installer.install("docker", ["ai"], False, None, starter=False)
        self.assertEqual(installer.STATUS["setup"]["chat"], "unselected")
        self.assertTrue(installer.STATUS["setup"]["emptyOllama"])
        self.assertTrue(installer.STATUS["setup"]["missingHermesStarter"])
        self.assertNotIn("private-marker", str(installer.STATUS))
        self.assertEqual(installer.STATUS["stage"], "ready")
        self.assertEqual(
            [call.args[0] for call in self.cli.call_args_list], ["install", "check"]
        )
        self.assertIn("--defer-model", self.cli.call_args_list[0].args)

    def test_remote_ports_match_forwarding(self):
        self.checks.return_value.update(remote=True)
        installer.install("docker", [], False, [9001, 9002])
        self.assertEqual(installer.STATUS["board"], 8787)

    def test_network_failure_guidance_is_safe_to_show_in_setup(self):
        self.cli.side_effect = subprocess.CalledProcessError(
            installer.NO_NETWORK_RANGE, ["private-marker"], stderr="private-marker"
        )
        installer.install("docker", [], False, None)
        self.assertEqual(installer.STATUS["stage"], "failed")
        self.assertIn("network address ranges", installer.STATUS["error"])
        self.assertNotIn("private-marker", str(installer.STATUS))
        self.cli.assert_called_once()

    def test_invalid_selection_never_starts_docker(self):
        installer.install("docker", ["automation"], False, [9050, 9050])
        self.assertEqual(installer.STATUS["stage"], "failed")
        self.available.return_value = False
        installer.install("docker", [], False, [9050, 9051])
        self.assertEqual(installer.STATUS["stage"], "failed")
        self.cli.assert_not_called()

    def test_existing_install_preserves_ports(self):
        self.checks.return_value.update(existing=True, selected=["voice"])
        installer.install("docker", ["voice"], False, [9900, 9901])
        self.assertEqual(installer.STATUS["board"], 8787)
        self.assertEqual(self.cli.call_args_list[0].args, ("start",))

    def test_remote_preview_never_changes_tunnel_port(self):
        self.checks.return_value.update(node="24", remote=True)
        self.available.return_value = False
        with patch.object(installer, "run") as run:
            installer.install("preview", [], False, None)
            run.assert_not_called()
        self.assertIn("forwarded", installer.STATUS["error"])

    def test_nonlocal_docker_context(self):
        self.checks.return_value.update(localDocker=False)
        installer.install("docker", [], False, None)
        self.cli.assert_not_called()
        self.assertIn("SSH", installer.STATUS["error"])

    def test_dashboard_port_5679_without_automation_avoids_collision(self):
        installer.install("docker", ["ai"], False, [5679, 5679], starter=False)
        self.assertEqual(installer.STATUS["stage"], "ready")
        env = self.cli.call_args_list[0].kwargs["env"]
        self.assertEqual(env["LOGIOS_PORT"], "5679")
        self.assertNotEqual(env["LOGIOS_N8N_PORT"], "5679")

    def test_async_backup_records_result_and_failure(self):
        self.cli.return_value = '{"latest": 1700000000000, "volumes": ["board", "models"]}'
        installer.run_backup()
        self.assertEqual(installer.STATUS["backup"]["state"], "done")
        self.assertEqual(installer.STATUS["backup"]["volumes"], 2)
        self.cli.side_effect = RuntimeError("disk full")
        installer.run_backup()
        self.assertEqual(installer.STATUS["backup"], {"state": "failed"})
