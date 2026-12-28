"""Pipe into 'python -' in the speech image with --network=none. No weights needed."""
import io
import os
import secrets
import unittest
from unittest.mock import patch

import av
import numpy as np

os.environ["SPEECH_KEY"] = secrets.token_hex(32)
import gateway


def clip(container="wav", codec="pcm_s16le", silent=False):
    buffer = io.BytesIO()
    with av.open(buffer, mode="w", format=container) as output:
        stream = output.add_stream(codec, rate=48000)
        stream.cctx.layout = "mono"
        data = np.zeros(48000, dtype=np.int16)
        if not silent:
            data[::12] = 1234
        frame = av.AudioFrame.from_ndarray(data.reshape(1, -1), format="s16", layout="mono")
        frame.sample_rate = 48000
        output.mux(stream.encode(frame))
        output.mux(stream.encode(None))
    return buffer.getvalue()


class AudioTests(unittest.TestCase):
    def test_phone_and_browser_containers(self):
        for container, codec in (("wav", "pcm_s16le"), ("webm", "libopus"), ("ipod", "aac"),
                                 ("mp3", "libmp3lame"), ("flac", "flac"), ("ogg", "libopus")):
            with self.subTest(container=container), patch.object(gateway, "model") as model:
                model.return_value.transcribe.return_value = ([], None)
                self.assertEqual(gateway.decode(clip(container, codec), "nl"), "")
                args, options = model.return_value.transcribe.call_args
                self.assertEqual(options["language"], "nl")
                self.assertEqual(args[0].dtype, np.float32)
                self.assertEqual(args[0].ndim, 1)
                self.assertAlmostEqual(len(args[0]), 16000, delta=500)

    def test_silence_and_excess_samples_never_start_the_model(self):
        with patch.object(gateway, "model") as model:
            self.assertEqual(gateway.decode(clip(silent=True), None), "")
            with patch.object(gateway, "MAX_SAMPLES", 15999):
                with self.assertRaisesRegex(ValueError, "exceeds"):
                    gateway.decode(clip("flac", "flac"), None)
            model.assert_not_called()


if __name__ == "__main__":
    unittest.main()
