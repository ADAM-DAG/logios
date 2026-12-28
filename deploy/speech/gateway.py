"""Portable CPU fallback. Audio is never written to disk."""
import asyncio
import hmac
import io
import os
import re
from functools import lru_cache
from itertools import chain
from pathlib import Path

# The hub reads these settings during import. Only public model files are needed.
os.environ.update(HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_IMPLICIT_TOKEN="1")

from aiohttp import web
from faster_whisper import WhisperModel
from faster_whisper.utils import download_model

key = os.environ["SPEECH_KEY"]
if len(key) < 32:
    raise RuntimeError("Run the installer first")
busy = asyncio.Lock()
LIMIT = 16 * 1024 * 1024
SAMPLE_RATE = 16000
MAX_SAMPLES = SAMPLE_RATE * 300
REVISION = "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66"
MODEL_FILES = ("model.bin", "config.json", "tokenizer.json", "vocabulary.txt")


@lru_cache(maxsize=1)
def model():
    # A complete cache needs no network, even on a cold process start.
    for offline in (True, False):
        try:
            path = download_model("base", revision=REVISION, local_files_only=offline,
                                  use_auth_token=False)
        except FileNotFoundError:
            if offline:
                continue
            raise
        if all((Path(path) / name).is_file() for name in MODEL_FILES):
            return WhisperModel(path, device="cpu", compute_type="int8",
                                cpu_threads=2, local_files_only=True)
    raise RuntimeError("Incomplete speech model")


def reject_resource(*args):
    raise ValueError("An upload must contain its own audio")


def samples(audio):
    """Decode just this upload, counting actual samples instead of trusting duration tags."""
    import av
    import numpy as np

    pcm = bytearray()
    converter = av.AudioResampler(format="flt", layout="mono", rate=SAMPLE_RATE)
    options = {
        "protocol_whitelist": "pipe",
        "format_whitelist": "wav,mp3,flac,ogg,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,aac,caf,aiff,asf",
    }
    with av.open(io.BytesIO(audio), mode="r", options=options, io_open=reject_resource) as source:
        for frame in chain(source.decode(audio=0), (None,)):
            if frame is not None:
                frame.pts = None
            for block in converter.resample(frame):
                if len(pcm) + 4 * block.samples > 4 * MAX_SAMPLES:
                    raise ValueError("Audio exceeds five minutes")
                pcm.extend(block.to_ndarray().tobytes())
    values = np.frombuffer(pcm, dtype=np.float32)
    if len(values) < SAMPLE_RATE // 10 or not np.isfinite(values).all():
        raise ValueError("Invalid or too short audio")
    return values


def decode(audio, language):
    values = samples(audio)
    if values.max() < 0.0001 and values.min() > -0.0001:
        return ""
    parts, _ = model().transcribe(values, language=language, beam_size=1)
    return " ".join(part.text.strip() for part in parts)


async def parse(request):
    if request.content_type != "multipart/form-data" or "Content-Encoding" in request.headers:
        raise ValueError
    fields = {}
    total = 0
    async for part in await request.multipart():
        name = part.name
        if name not in {"file", "language", "model", "response_format", "transcript_mode"} or name in fields:
            raise ValueError
        buf = bytearray()
        while chunk := await part.read_chunk(65536):
            total += len(chunk)
            if total > LIMIT or (name != "file" and len(buf) + len(chunk) > 64):
                raise ValueError
            buf.extend(chunk)
        fields[name] = buf if name == "file" else buf.decode("ascii")
    language = fields.get("language", "auto")
    if (not fields.get("file") or not re.fullmatch("auto|[a-z]{2,3}", language)
            or fields.get("response_format", "json") != "json"
            or fields.get("transcript_mode", "clean") not in {"clean", "verbatim"}):
        raise ValueError
    return fields["file"], None if language == "auto" else language


async def transcribe(request):
    if not hmac.compare_digest(request.headers.get("Authorization", "").encode(), ("Bearer " + key).encode()):
        raise web.HTTPUnauthorized()
    if busy.locked():
        raise web.HTTPTooManyRequests()
    async with busy:
        try:
            async with asyncio.timeout(30):
                audio, language = await parse(request)
        except Exception:
            return web.json_response({"error": "Invalid audio request"}, status=400)
        try:
            text = await asyncio.to_thread(decode, audio, language)
            return web.json_response({"text": text}, headers={"Cache-Control": "no-store"})
        except Exception:
            return web.json_response({"error": "Transcription failed"}, status=422)


async def health(request):
    return web.json_response({"ok": True})


app = web.Application(client_max_size=LIMIT, handler_args={"auto_decompress": False})
app.router.add_get("/health", health)
app.router.add_post("/v1/audio/transcriptions", transcribe)
if __name__ == "__main__":
    web.run_app(app, port=8000, access_log=None)
