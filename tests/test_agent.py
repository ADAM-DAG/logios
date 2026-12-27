"""Contract checks for the JSON interface and the SSH payload."""

import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile

from installer import agent, remote


class PlanTests(unittest.TestCase):
    def setUp(self):
        for name in ("checks", "probe", "available", "settings", "run_cli"):
            p = patch.object(agent, name)
            setattr(self, name, p.start())
            self.addCleanup(p.stop)
        self.settings.return_value = {"LOGIOS_HERMES_KEY": "private-marker"}
        self.checks.return_value = dict(
            os="Linux",
            localDocker=True,
            docker="27",
            compose="2",
            resources="4 CPUs",
            disk=40,
            existing=False,
            selected=[],
            port=8787,
            automation=5679,
        )
        self.probe.side_effect = lambda *a: (
            "unix:///socket" if a[1] == "context" else ""
        )
        self.available.return_value = True
        self.run_cli.return_value = subprocess.CompletedProcess(
            [], 0, "private-marker\nHermes up\nOllama up"
        )
        self.env = patch.dict("os.environ", {}, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)

    def call(self, *args):
        with patch("sys.stdout", new_callable=io.StringIO) as out:
            code = agent.main(["agent", *args])
        output = out.getvalue()
        self.assertNotIn("private-marker", output)
        result = json.loads(output)
        self.assertEqual(code, int(not result["ok"]))
        return result

    def test_plan_and_status_do_not_install(self):
        self.assertEqual(self.call("plan")["action"], "install")
        self.assertEqual(self.call("status")["state"], "absent")
        self.run_cli.assert_not_called()

    def test_apply_identifies_exhausted_docker_networks_without_forwarding_logs(self):
        self.run_cli.return_value = subprocess.CompletedProcess(
            [], agent.NO_NETWORK_RANGE, "private-marker"
        )
        result = self.call("apply")
        self.assertFalse(result["ok"])
        self.assertEqual(result["problem"], "network_pool")
        self.assertIn("network address ranges", result["next"])
        self.run_cli.assert_called_once()

    @patch("installer.agent.inspect_stack", side_effect=lambda plan: plan)
    def test_resume_only_requires_unchanged_project(self, _inspect_stack):
        flags = ("--services", "hermes", "--resume-only", "--port", "8787")
        self.assertFalse(self.call("apply", *flags)["ok"])
        self.checks.return_value.update(existing=True, selected=["ai"])
        self.assertFalse(self.call("apply", *flags)["ok"])
        self.checks.return_value.update(selected=["hermes"])
        self.assertFalse(self.call("apply", *flags, "--reconfigure")["ok"])
        self.assertFalse(self.call("apply", *flags, "--new-only")["ok"])
        self.run_cli.assert_not_called()
        self.assertTrue(self.call("apply", *flags)["ok"])
        self.run_cli.assert_called_once_with("start", env=None)
        self.assertIn("--resume-only", remote.agent_options(SimpleNamespace(resume_only=True)))

    def test_update_only_running_legacy_dashboard(self):
        self.assertFalse(self.call("update-dashboard")["ok"])
        self.checks.return_value.update(existing=True, selected=["hermes"])
        self.assertFalse(self.call("update-dashboard")["ok"])
        self.run_cli.assert_not_called()
        self.probe.side_effect = ["aabbcc", "ddeeff session"]
        updated = self.call("update-dashboard")
        self.assertEqual(updated["state"], "updated")
        self.assertTrue(updated["plan_session"])
        self.run_cli.assert_called_once_with("update-dashboard")
        self.settings.return_value.update(LOGIOS_ORIGIN="https://test.invalid")
        self.assertFalse(self.call("update-dashboard")["ok"])

    def test_installable_catalog_and_port_selection(self):
        catalog = self.call("catalog")
        self.assertEqual(set(catalog["apps"]), {"gitea", "kuma", "restic", "vikunja", "homeassistant"})
        self.assertNotIn("proxmox", catalog["services"])
        plan = self.call("plan", "--services", "kuma,restic", "--apps-port", "26500")
        self.assertTrue(plan["ok"])
        self.assertEqual(plan["apps"]["kuma"]["port"], 26501)
        self.assertIsNone(plan["apps"]["restic"]["port"])
        self.assertNotIn("gitea", plan["apps"])
        for value in ("", "kuma,other", "proxmox", "core,gitea"):
            self.assertFalse(self.call("apply", "--services", value)["ok"])
        self.assertFalse(self.call("apply", "--services", "kuma", "--apps-port", "8786")["ok"])
        self.assertFalse(self.call("plan", "--apps-port", "65533")["ok"])
        self.run_cli.assert_not_called()

    def test_reconfiguring_checks_only_new_ports(self):
        self.checks.return_value.update(existing=True, selected=["gitea"])
        self.available.return_value = False
        self.assertTrue(self.call("plan")["ok"])
        self.assertFalse(self.call("backup")["ok"])
        self.assertFalse(self.call("apply", "--reconfigure", "--services", "kuma")["ok"])
        self.assertTrue(self.call("plan", "--reconfigure", "--services", "restic")["ok"])
        self.run_cli.assert_not_called()

    @patch("installer.remote.subprocess.Popen")
    def test_only_selected_web_apps_get_tunnels(self, popen):
        ports = {"gitea": 25000, "kuma": 25001}
        for value in ("", "restic", "kuma,kuma", "admin", "22"):
            with self.assertRaises(RuntimeError):
                remote.app_tunnel("home", value, ports)
        popen.assert_not_called()
        popen.return_value.stdout.readline.return_value = "ready\n"
        remote.app_tunnel("home", "kuma", ports)
        cmd = popen.call_args.args[0]
        self.assertIn("127.0.0.1:25001:127.0.0.1:25001", cmd)
        self.assertNotIn("25000", str(cmd))

    def test_restore_needs_distinct_destination_and_passes_through_ssh(self):
        self.checks.return_value.update(existing=True, selected=["restic"])
        self.assertFalse(self.call("restore")["ok"])
        self.assertFalse(self.call("restore", "--into", "../home")["ok"])
        self.assertFalse(self.call("backup", "--into", "anything")["ok"])
        self.assertFalse(self.call("restore", "--instance", "demo", "--into", "demo")["ok"])
        self.run_cli.assert_not_called()
        self.run_cli.return_value = subprocess.CompletedProcess(
            [], 0, '{"instance":"recovered","scope":"stack","volumes":["board"]}'
        )
        self.assertEqual(self.call("restore","--into","recovered")["state"], "restored_stopped")
        self.run_cli.assert_called_once_with("restore","--into","recovered",timeout=None)
        with patch("installer.remote.transfer",return_value=("rev", {"ok":True})) as transfer:
            self.call("restore","--ssh","my-host","--instance","demo","--into","recovered")
            self.assertEqual(remote.agent_options(transfer.call_args.args[1]),
                ["restore","--instance","demo","--into","recovered"])

    def test_preflight_guards(self):
        self.available.return_value = False
        self.assertFalse(self.call("apply")["ok"])
        self.assertFalse(self.call("apply", "--services", "invalid")["ok"])
        self.assertFalse(self.call("apply", "--port", "65536")["ok"])
        self.assertFalse(self.call("apply", "--starter-models")["ok"])
        self.available.return_value = True
        self.checks.return_value.update(port=5679, automation=5679)
        plan = self.call("plan", "--services", "core")
        self.assertTrue(plan["ok"])
        self.assertNotEqual(plan["ports"]["automation"], 5679)
        self.assertFalse(self.call("plan", "--services", "automation")["ok"])
        self.checks.return_value.update(port=8787, automation=5679, localDocker=False)
        self.assertFalse(self.call("apply")["ok"])
        self.run_cli.assert_not_called()

    @patch("installer.agent.inspect_stack", side_effect=lambda plan: plan)
    def test_apply_passes_planned_automation_port_to_install(self, _inspect_stack):
        self.checks.return_value.update(port=5679, automation=5679)
        result = self.call("apply", "--port", "5679", "--services", "core")
        self.assertTrue(result["ok"])
        self.assertEqual(result["ports"]["automation"], 5680)
        self.assertEqual(self.run_cli.call_args.args[0], "install")
        env = self.run_cli.call_args.kwargs.get("env") or {}
        self.assertEqual(env.get("LOGIOS_N8N_PORT"), "5680")

    def test_new_only_rechecks_on_apply_and_crosses_ssh(self):
        flags = ("--services", "ai", "--new-only")
        self.assertTrue(self.call("plan", *flags)["ok"])
        self.checks.return_value.update(existing=True, selected=["ai"])
        self.assertFalse(self.call("apply", *flags)["ok"])
        self.assertFalse(self.call("plan", *flags)["ok"])
        self.assertFalse(self.call("apply", "--services", "core", "--reconfigure", "--new-only")["ok"])
        self.assertFalse(self.call("status", "--new-only")["ok"])
        self.run_cli.assert_not_called()
        with patch("installer.remote.transfer", return_value=("rev", {"ok": True})) as transfer:
            self.call("apply", "--ssh", "workshop", *flags)
            self.assertEqual(remote.agent_options(transfer.call_args.args[1]), ["apply", *flags])

    def test_no_silent_reconfiguration(self):
        self.checks.return_value.update(existing=True, selected=["ai"])
        self.assertEqual(self.call("plan")["services"], ["ai"])
        self.assertFalse(self.call("apply", "--services", "core")["ok"])
        self.assertEqual(
            self.call("plan", "--reconfigure", "--services", "core")["action"],
            "configure",
        )
        self.run_cli.assert_not_called()

    @patch("installer.agent.urllib.request.build_opener")
    def test_hermes_without_local_models(self, opener):
        self.assertIn("hermes", self.call("catalog")["services"])
        self.assertFalse(self.call("plan", "--services", "ai,hermes")["ok"])
        self.assertFalse(self.call("apply", "--services", "hermes", "--starter-models")["ok"])
        self.run_cli.assert_not_called()
        opener.return_value.open.return_value.__enter__.return_value.read.return_value = b'{"ok":true}'
        self.run_cli.return_value = subprocess.CompletedProcess([], 0, "Hermes up\nChat unselected")
        result = self.call("apply", "--services", "hermes", "--new-only")
        self.assertEqual(result["checks"], {"Hermes": "up", "Dashboard": "up"})
        self.assertIn("logios.py hermes", " ".join(result["next"]))
        self.assertEqual([c.args[0] for c in self.run_cli.call_args_list], ["install", "check"])

    @patch("installer.agent.urllib.request.build_opener")
    def test_apply_and_resume(self, opener):
        opener.return_value.open.return_value.__enter__.return_value.read.return_value = (
            b'{"ok":true}'
        )
        result = self.call("apply", "--services", "ai", "--starter-models")
        self.assertEqual(
            result["checks"], {"Hermes": "up", "Ollama": "up", "Dashboard": "up"}
        )
        self.assertEqual(
            [x.args[0] for x in self.run_cli.call_args_list],
            ["install", "model", "check"],
        )
        self.checks.return_value.update(existing=True, selected=["ai"])
        self.call("apply")
        self.assertEqual(self.run_cli.call_args_list[-2].args, ("start",))
        opener.return_value.open.side_effect = OSError()
        self.assertFalse(self.call("status")["ok"])
        self.assertEqual(self.call("stop")["state"], "stopped")

    @patch("installer.agent.urllib.request.build_opener")
    def test_optional_failures_are_reported_separately(self, opener):
        self.checks.return_value.update(existing=True, selected=["ai"])
        opener.return_value.open.return_value.__enter__.return_value.read.return_value = b'{"ok":true}'
        self.run_cli.return_value = subprocess.CompletedProcess(
            [], 0, "Hermes up\nOllama up\nGitHub down\nHome Assistant partial\nprivate-marker up\nChat unselected\nHermes starter absent\nChat private-marker"
        )
        result = self.call("status")
        self.assertEqual(self.run_cli.call_args.args, ("check", "--managed-only"))
        self.assertEqual(result["state"], "running")
        self.assertEqual(result["setup"]["chat"], "unselected")
        self.assertTrue(result["setup"]["missingHermesStarter"])
        self.assertIn("Test chat", " ".join(result["next"]))
        self.assertNotIn("private-marker", str(result))
        self.assertEqual(result["attention"], ["GitHub", "Home Assistant"])
        self.assertEqual(result["checks"]["Home Assistant"], "partial")
        self.run_cli.return_value = subprocess.CompletedProcess([], 1, "Hermes down\nOllama up")
        self.assertFalse(self.call("status")["ok"])

    @patch("installer.remote.open_private")
    @patch("installer.remote._native_link")
    @patch("installer.remote.settings", return_value={})
    @patch("installer.remote.port", return_value=19887)
    def test_native_local_connect_stays_in_app(self, port, settings, link, browser):
        args = SimpleNamespace(ssh=None)
        self.run_cli.return_value = subprocess.CompletedProcess([], 0, "a" * 64)
        remote.dispatch("native", args)
        link.assert_called_once_with("http://127.0.0.1:19887/#ticket=" + "a" * 64)
        browser.assert_not_called()
        settings.return_value = {"LOGIOS_ORIGIN": "https://private.invalid"}
        with self.assertRaises(RuntimeError):
            remote.dispatch("native", args)
        self.run_cli.assert_called_once_with("ticket")

    @patch("installer.remote.subprocess.Popen")
    @patch("installer.remote.transfer")
    def test_native_refuses_unsafe_or_unavailable_remote(self, transfer, popen):
        args = SimpleNamespace(ssh="lab", instance=None, setup_port=0)
        plan = dict(ok=True, installed=True, private_https=False,
                    ports={"dashboard": 80, "automation": 5679}, services=["ai"])
        for override in ({}, {"installed": False}, {"private_https": True}):
            transfer.return_value = ("rev", {**plan, **override})
            with self.assertRaises(RuntimeError):
                remote.dispatch("native", args)
        popen.assert_not_called()

    def test_remote_input_and_payload(self):
        for bad in ("-oForwardAgent=yes", "a;echo", "a b", "a\n", "$(id)", "a@-f", ""):
            with self.assertRaises(RuntimeError):
                remote.validate_host(bad)
        for host in ("my-server", "me@home.tailnet.ts.net", "100.100.10.1"):
            remote.validate_host(host)
        opts = remote.ssh_base("home", True)
        self.assertIn("StrictHostKeyChecking=yes", opts)
        self.assertIn("BatchMode=yes", opts)
        with zipfile.ZipFile(io.BytesIO(remote.bundle())) as z:
            self.assertIn("backend/src/main.rs", z.namelist())
            self.assertIn("backend/Cargo.lock", z.namelist())
            self.assertIn("server/catalog.json", z.namelist())
            self.assertNotIn("server/index.mjs", z.namelist())
            self.assertIn("LICENSE", z.namelist())
            self.assertFalse(
                any(
                    ".env" in name
                    or "node_modules" in name
                    or name.startswith("build/")
                    for name in z.namelist()
                )
            )
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / "installer").mkdir()
            (root / "installer/server.sha256").write_text("0" * 64 + "  file")
            (root / "file").write_text("unexpected edit")
            with self.assertRaises(RuntimeError):
                remote.bundle(root)

    def test_invalid_cli_usage(self):
        p = subprocess.run(
            [sys.executable, "logios.py", "agent", "plan", "--ssh", "x;bad"],
            capture_output=True,
        )
        self.assertEqual(p.returncode, 1)
        self.assertEqual(json.loads(p.stdout)["state"], "error")
