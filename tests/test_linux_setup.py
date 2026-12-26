"""Exercise the actual exported file with a synthetic Linux console and no network."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch, MagicMock

from installer import remote


class SetupTests(unittest.TestCase):
    def test_inventory_without_docker(self):
        # No real SSH or system commands. Run the exact probe with Linux fixtures.
        import io
        from contextlib import redirect_stdout
        from unittest.mock import mock_open
        probe = Path(__file__).resolve().parents[1] / "backend/src/server_check.py"
        output = io.StringIO()
        source = probe.read_text()
        with patch("sys.platform","linux"), patch("glob.glob",return_value=[]), \
             patch("platform.machine",return_value="x86_64"), \
             patch("builtins.open",mock_open(read_data="MemTotal: 8388608 kB\nMemAvailable: 4194304 kB")), \
             patch("subprocess.check_output",side_effect=FileNotFoundError), redirect_stdout(output):
            exec(compile(source, str(probe), "exec"), {})
        report = json.loads(output.getvalue())
        self.assertEqual(report["logiosInventory"], 1)
        self.assertTrue(report["linux"])
        self.assertEqual(report["available"], 4096)
        self.assertFalse(report["docker"])
        self.assertFalse(report["compose"])

    def test_inventory_ignores_remote_docker(self):
        import io
        from contextlib import redirect_stdout
        probe = Path(__file__).resolve().parents[1] / "backend/src/server_check.py"
        with patch.dict(os.environ, {"DOCKER_HOST": "ssh://other"}, clear=True), \
             patch("subprocess.check_output", return_value=""), redirect_stdout(io.StringIO()) as output:
            runpy.run_path(str(probe))
            self.assertFalse(json.loads(output.getvalue())["docker"])

    def test_paired_ssh_only_pins_exact_destination(self):
        with tempfile.TemporaryDirectory() as home, patch.object(Path, "home", return_value=Path(home)):
            folder = Path(home) / ".local/share/logios-rust"
            folder.mkdir(parents=True)
            host = "sam@192.168.1.8"
            pin = folder / ("linux-" + hashlib.sha256(host.encode()).hexdigest())
            pin.write_text("test")
            pin.with_suffix(".id").write_text("a" * 64)
            for agent in (True, False):
                options = remote.ssh_base(host, agent)
                self.assertIn("StrictHostKeyChecking=yes", options)
                self.assertIn("IdentityAgent=none", options)
                self.assertIn(str(folder / ("linux-" + "a" * 64)), options)
                self.assertIn(f'UserKnownHostsFile="{pin}"', options)
                self.assertNotIn("-F", remote.ssh_base("other", agent))
            pin.with_suffix(".id").write_text("../unexpected")
            with self.assertRaises(RuntimeError):
                remote.ssh_base(host, True)

    @unittest.skipUnless(os.environ.get("LOGIOS_RUST_BINARY"), "requires packaged helper")
    def test_export_and_approval(self):
        with tempfile.TemporaryDirectory() as home:
            def cli(action, value):
                return json.loads(subprocess.check_output(
                    [os.environ["LOGIOS_RUST_BINARY"], "server-setup"],
                    env={"LOGIOS_HOME": home, "PATH": "/usr/bin:/bin"},
                    input=json.dumps(dict(action=action, value=value)), text=True))

            result = cli("export", "192.168.1.25")
            file = Path(home) / "logios-pair.py"
            file.write_text(result["script"])
            self.assertNotIn("PRIVATE KEY", file.read_text())
            helper = runpy.run_path(str(file))
            self.assertEqual(len(result["key"]), 16)
            self.assertTrue(time.time() < helper["EXPIRES"] <= time.time()+1800)
            fake = MagicMock()
            fake.getsockname.return_value = ("192.168.1.8", 4321)
            key = helper["PUBLIC"].split()[1]
            body = "sam@192.168.1.8 " + key + " 000123"
            secret = helper["SECRET"].encode()
            def mac(s):
                return hmac.new(secret, s.encode(), hashlib.sha256).hexdigest().encode()

            fake.recv.side_effect = [b"invalid", mac("accept " + body)]
            fake.__enter__.return_value = fake
            main = helper["main"]
            with patch.dict(main.__globals__, approve_ssh=lambda: None), \
                 patch("sys.platform","linux"), patch("os.geteuid",return_value=501), \
                 patch("pwd.getpwuid", return_value=SimpleNamespace(pw_name="sam")), \
                 patch("secrets.randbelow",return_value=123), patch("builtins.print"), \
                 patch("socket.socket",return_value=fake), patch.object(Path, "home",return_value=Path(home)), \
                 patch.object(Path, "read_text",return_value=helper["PUBLIC"]), \
                 patch("builtins.input",side_effect=["n","y"]):
                with self.assertRaises(SystemExit):
                    main()
                fake.send.assert_not_called()
                main()
            self.assertEqual(fake.send.call_count, 2)
            self.assertEqual(fake.send.call_args.args[0], body[:-7].encode()+b" "+mac(body))
            authorized = Path(home) / ".ssh/authorized_keys"
            self.assertEqual(authorized.read_text().strip(),helper["PUBLIC"])
            pending = Path(home) / "linux-pending"
            pending.write_text("null")
            self.assertIn("expired", cli("pair","000123")["error"])
