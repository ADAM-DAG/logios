"""Full-stack backup and recovery invariants, using isolated synthetic data."""

import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import Mock, patch

from installer import backup
from installer.apps import GROUPS


def rows(*names):
    return "\n".join(f"lab_{name} {name}" for name in names)


def record(*paths):
    item = {
        "time": "2026-03-01T04:05:06.123Z",
        "paths": list(paths),
        "id": "a" * 64,
        "tags": ["stack"],
    }
    return json.dumps([{"snapshots": [item]}])


class BackupTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = self.home = Path(tmp.name)
        (home / "stack.env").write_text("COMPOSE_PROFILES=restic\nLOGIOS_PROJECT=lab\n")
        (home / "restic.key").write_text("synthetic-passphrase")
        stack = self.stack = backup.Stack.__new__(backup.Stack)
        stack.home, stack.project, stack.image = self.home, "lab", "fixture"
        stack.run = Mock(return_value="")
        stack.volumes = Mock(return_value=["board"])
        stack.running = Mock(return_value={"running-id": "board"})

    def test_inventory_includes_all_managed_data_and_retained_volumes(self):
        self.assertEqual(set(backup.DATA), set(GROUPS))
        actual = backup.inventory("lab", rows("snapshots", *backup.VOLUMES), GROUPS)
        self.assertEqual(
            actual,
            sorted(
                [
                    "board",
                    "agent",
                    "models",
                    "provider-data",
                    "speech",
                    "workflows",
                    "kuma-data",
                    "home-config",
                    "git-data",
                    "git-config",
                    "tasks-db",
                    "tasks-files",
                ]
            ),
        )
        self.assertEqual(
            backup.inventory(
                "lab", rows("board", "snapshots", "workflows"), ["restic"]
            ),
            ["board", "workflows"],
        )

    def test_provider_volume_is_required_independently_of_local_models(self):
        actual = backup.inventory("lab", rows("board", "snapshots", "provider-data"), ["hermes", "restic"])
        self.assertEqual(actual, ["board", "provider-data"])
        with self.assertRaises(RuntimeError):
            backup.inventory("lab", rows("board", "snapshots", "agent", "models"), ["hermes", "restic"])

    def test_incomplete_or_foreign_sources_abort(self):
        for value in (
            rows("board"),
            rows("board", "snapshots"),
            rows("board", "snapshots", "workflows", "unknown"),
            rows("board", "snapshots") + "\nforeign_data workflows",
        ):
            with self.assertRaises(RuntimeError):
                backup.inventory("lab", value, ["automation", "restic"])

    def test_password_not_in_config_and_never_back_up_unrelated_files(self):
        (self.home / "smtp.json").write_text("{}")
        (self.home / "personal").write_text("private")
        (self.home / "voice").mkdir()
        (self.home / "voice" / "token").write_text("fixture")
        with tarfile.open(fileobj=io.BytesIO(backup.packet(self.home, True))) as packet:
            self.assertEqual(
                set(packet.getnames()),
                {
                    "tmp/password",
                    "stack/config/stack.env",
                    "stack/config/smtp.json",
                    "stack/config/voice/token",
                },
            )
            for item in packet:
                self.assertEqual(item.mode, 0o600)
        (self.home / "apns.json").symlink_to(self.home / "personal")
        with self.assertRaises(RuntimeError):
            backup.packet(self.home, True)

    def test_backup_job_is_networkless_with_read_only_data(self):
        self.stack.job(
            "test", sources=("workflows", "agent"), data=backup.packet(self.home)
        )
        command = self.stack.run.call_args.args
        self.assertIn("none", command)
        self.assertNotIn("synthetic-passphrase", str(command))
        for k in ("workflows", "agent"):
            self.assertIn(
                f"type=volume,source=lab_{k},target=/stack/volumes/{k},volume-nocopy,readonly",
                command,
            )

    def test_failed_or_interrupted_backup_restarts_only_original_containers(self):
        for failure in (RuntimeError, KeyboardInterrupt):
            with self.assertRaises(failure):
                with self.stack.stopped(["board"]) as services:
                    self.assertEqual(services, {"board"})
                    raise failure()
            self.stack.run.assert_called_with("docker", "start", "running-id")

    def test_offline_stack_stays_off(self):
        self.stack.running.return_value = {}
        with self.stack.stopped(["board"]) as services:
            self.assertFalse(services)
        self.assertFalse(
            any(c.args[1] in ("stop", "start") for c in self.stack.run.call_args_list)
        )

    def test_shared_volume_refuses_snapshot(self):
        self.stack.run.side_effect = ["", "another-writer", ""]
        with self.assertRaises(RuntimeError), self.stack.stopped(["board"]):
            self.fail("Cannot continue while a volume is in use")
        self.stack.run.assert_called_with("docker", "start", "running-id")

    def test_wrong_password_does_not_stop_the_stack(self):
        self.stack.job = Mock(side_effect=subprocess.CalledProcessError(1, "docker"))
        with self.assertRaises(subprocess.CalledProcessError):
            self.stack.backup()
        self.stack.running.assert_not_called()

    def test_lock_excludes_other_commands_and_releases(self):
        with backup.project_lock(self.home):
            with self.assertRaises(RuntimeError), backup.project_lock(self.home):
                self.fail("Both maintenance jobs acquired the lock")
        with backup.project_lock(self.home):
            pass

    def test_snapshot_identity_distinguishes_legacy_and_full_snapshots(self):
        for data in (
            "[]",
            record("/source"),
            record("/stack/config", "/stack/volumes/board", "/tmp/password"),
        ):
            with self.assertRaises(RuntimeError):
                backup.describe(data)
        description = backup.describe(
            record("/stack/config", "/stack/volumes/board", "/stack/volumes/workflows")
        )
        self.assertEqual(description["scope"], "stack")
        self.assertEqual(description["volumes"], ["board", "workflows"])

    def test_latest_snapshot_after_adding_apps_ignores_result_order(self):
        group = json.loads(record("/stack/config", "/stack/volumes/board"))[0]
        earlier = group["snapshots"][0]
        later = dict(
            earlier,
            paths=[*earlier["paths"], "/stack/volumes/kuma-data"],
            time="2026-03-01T05:05:06.456789012+01:00",
            id="b" * 64,
        )
        for items in ([earlier, later], [later, earlier]):
            info = backup.describe(json.dumps([{"snapshots": items}]))
            self.assertEqual(info["snapshot"], later["id"])
            self.assertEqual(info["volumes"], ["board", "kuma-data"])
        later["paths"].append("/tmp/password")
        with self.assertRaises(RuntimeError):
            backup.describe(json.dumps([{"snapshots": [later, earlier]}]))
        with self.assertRaises(RuntimeError):
            backup.describe('[{"snapshots": []}]')

    def test_restore_cannot_overlay_existing_config_or_project_volumes(self):
        with patch.object(Path, "home", return_value=self.home):
            for name in ("", "Invalid", "../prod"):
                with self.assertRaises(RuntimeError):
                    self.stack.restore(name)
            (self.home / ".config" / "logios-test").mkdir(parents=True)
            with self.assertRaises(RuntimeError):
                self.stack.restore("test")
            self.stack.run.return_value = "existing volume"
            with self.assertRaises(RuntimeError):
                self.stack.restore("other")
            self.assertFalse((self.home / ".config" / "logios-other").exists())

    def test_restored_settings_are_retargeted_and_paths_are_restricted(self):
        for name in ("stack.env", "../stack.env", "restic.key", "other"):
            stream = io.BytesIO()
            with tarfile.open(fileobj=stream, mode="w") as archive:
                archive.add(self.home / "stack.env", arcname=name)
            if name == "stack.env":
                content = backup.restored_config(stream.getvalue(), "logios-test")[
                    "stack.env"
                ]
                self.assertIn(b"LOGIOS_PROJECT=logios-test", content)
                self.assertNotIn(b"LOGIOS_PROJECT=lab", content)
            else:
                with self.assertRaises(RuntimeError):
                    backup.restored_config(stream.getvalue(), "logios-test")
