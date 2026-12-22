"""Portable CPU fallback. Audio is never written to disk."""
import asyncio
import hmac
import io
import os
from functools import lru_cache

from aiohttp import web
from faster_whisper import WhisperModel

key = os.environ["SPEECH_KEY"]
if len(key) < 32:
    raise RuntimeError("Run the installer first")
busy = asyncio.Lock()


@lru_cache(maxsize=1)
def model():
    return WhisperModel("base", device="cpu", compute_type="int8", cpu_threads=2)


def decode(audio, language):
    parts, _ = model().transcribe(io.BytesIO(audio), language=language, beam_size=1)
    return " ".join(part.text.strip() for part in parts)


async def transcribe(request):
    if not hmac.compare_digest(request.headers.get("Authorization", "").encode(), ("Bearer " + key).encode()):
        raise web.HTTPUnauthorized()
    if busy.locked():
        raise web.HTTPTooManyRequests()
    async with busy:
        try:
            reader = await request.multipart()
            audio, language, total = None, None, 0
            async for part in reader:
                buf = bytearray()
                while chunk := await part.read_chunk():
                    total += len(chunk)
                    if total > 16 * 1024 * 1024:
                        raise ValueError()
                    buf.extend(chunk)
                if part.name == "file":
                    audio = buf
                elif part.name == "language" and buf != b"auto":
                    language = buf.decode("ascii")
            if not audio:
                raise ValueError()
            text = await asyncio.to_thread(decode, audio, language)
            return web.json_response({"text": text})
        except Exception:
            return web.json_response({"error": "Transcription failed"}, status=422)


async def health(request):
    return web.json_response({"ok": True})


app = web.Application()
app.router.add_get("/health", health)
app.router.add_post("/v1/audio/transcriptions", transcribe)
if __name__ == "__main__":
    web.run_app(app, port=8000, access_log=None)
