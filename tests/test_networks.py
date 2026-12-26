"""Private Compose ranges for a Linux host with exhausted Docker pools."""

import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from installer import networks, NO_NETWORK_RANGE


class RangeTests(unittest.TestCase):
    def test_skip_routes_including_more_specific_and_docker(self):
        routes = [{"dst": "default"}, {"dst": "10.255.255.48/28"}, {"dst": "10.255.254.1"}]
        used = [{"IPAM": {"Config": [{"Subnet": "10.255.252.0/23"}, {"Subnet": "fd00::/8"}]}}]
        self.assertEqual(networks.free_ranges(routes, used), ["10.255.251.0/24", "10.255.250.0/24"])
        routes = [{"dst": s} for s in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]
        self.assertFalse(networks.free_ranges(routes, used))

    @patch("platform.system", return_value="Linux")
    @patch("subprocess.check_output")
    def test_refuse_to_replace_networks_or_guess(self, read, _linux):
        owned = {"Labels": {"com.docker.compose.project": "logios"}}
        read.side_effect = ['[{"dst":"default"}]', "one", json.dumps([owned])]
        self.assertFalse(networks.available_ranges("logios"))
        read.side_effect = FileNotFoundError()
        self.assertFalse(networks.available_ranges("logios"))

    @patch("installer.networks.available_ranges", return_value=["10.1.1.0/24", "10.1.2.0/24"])
    @patch("installer.networks.compose_up")
    def test_retry_once_only_for_address_pool_error(self, start, choose):
        with tempfile.TemporaryDirectory() as work:
            settings = Path(work) / "stack.env"
            settings.write_text("COMPOSE_PROFILES=hermes\n")
            env, base = {"LOGIOS_PROJECT": "test"}, ["docker", "compose", "-f", "compose.yaml"]
            start.side_effect = subprocess.CalledProcessError(1, [])
            with self.assertRaises(subprocess.CalledProcessError):
                networks.start_stack(base, env, settings)
            choose.assert_not_called()
            self.assertEqual(settings.read_text(), "COMPOSE_PROFILES=hermes\n")
            exhausted = subprocess.CalledProcessError(NO_NETWORK_RANGE, [])
            start.side_effect = [exhausted, None]
            networks.start_stack(base, env, settings)
            choose.assert_called_once_with("test")
            self.assertIn("LOGIOS_DEFAULT_SUBNET=10.1.1.0/24", settings.read_text())
            self.assertEqual(env["LOGIOS_APPS_SUBNET"], "10.1.2.0/24")
            self.assertEqual(settings.stat().st_mode & 0o777, 0o600)
            self.assertEqual(start.call_args.args[0][-5:], ["-f", "deploy/networks.compose.yaml", "up", "-d", "--build"])
            start.side_effect = exhausted
            with self.assertRaises(subprocess.CalledProcessError):
                networks.start_stack(base, env, settings)
            self.assertEqual(choose.call_count, 1)
