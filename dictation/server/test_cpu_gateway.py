"""Run with the speech test environment. No model or network download is needed."""
import importlib.util
import os
from pathlib import Path
import secrets
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from aiohttp import FormData
from aiohttp.test_utils import TestClient, TestServer


class GatewayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        key = secrets.token_hex(32)
        self.auth = {"Authorization": "Bearer " + key}
        self.download = Mock()
        self.engine = Mock()
        source = Path(__file__).resolve().parents[2] / "deploy/speech/gateway.py"
        spec = importlib.util.spec_from_file_location("gateway", source)
        self.gateway = importlib.util.module_from_spec(spec)
        with patch.dict(os.environ, SPEECH_KEY=key), patch.dict(sys.modules, {
            "faster_whisper": SimpleNamespace(WhisperModel=self.engine),
            "faster_whisper.utils": SimpleNamespace(download_model=self.download),
        }):
            spec.loader.exec_module(self.gateway)
            self.assertEqual(os.environ["HF_HUB_DISABLE_TELEMETRY"], "1")
            self.assertEqual(os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"], "1")
        self.client = TestClient(TestServer(self.gateway.app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.path = "/v1/audio/transcriptions"

    def test_uses_cached_pinned_model_without_provider_credentials(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in self.gateway.MODEL_FILES:
                (Path(folder) / name).touch()
            self.download.return_value = folder
            self.gateway.model()
            self.gateway.model()
            self.download.assert_called_once_with("base", revision=self.gateway.REVISION,
                                                  local_files_only=True, use_auth_token=False)
            self.assertTrue(self.engine.call_args.kwargs["local_files_only"])

    def test_first_download_and_incomplete_cache(self):
        with tempfile.TemporaryDirectory() as folder:
            self.download.side_effect = [FileNotFoundError(), folder]
            with self.assertRaisesRegex(RuntimeError, "Incomplete"):
                self.gateway.model()
            self.assertEqual([call.kwargs["local_files_only"] for call in self.download.call_args_list],
                             [True, False])
            self.engine.assert_not_called()

    async def test_only_the_requested_clip_and_language_reach_the_decoder(self):
        form = FormData()
        form.add_field("file", b"fixture", filename="speech.wav")
        form.add_field("language", "nl")
        form.add_field("model", "whisper-1")
        with patch.object(self.gateway, "decode", return_value="Goedemorgen") as decode:
            response = await self.client.post(self.path, data=form, headers=self.auth)
            self.assertEqual(await response.json(), {"text": "Goedemorgen"})
            self.assertEqual(response.headers["Cache-Control"], "no-store")
            decode.assert_called_once_with(b"fixture", "nl")

    async def test_malformed_uploads_never_reach_the_decoder(self):
        self.assertEqual((await self.client.post(self.path)).status, 401)
        for key, value in [("file", "other"), ("note", "unused"), ("language", "z" * 65)]:
            form = FormData()
            form.add_field("file", b"fixture", filename="speech.wav")
            form.add_field(key, value)
            response = await self.client.post(self.path, data=form, headers=self.auth)
            self.assertEqual(response.status, 400)
        self.download.assert_not_called()
