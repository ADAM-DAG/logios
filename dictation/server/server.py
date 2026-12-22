"""Private, bounded, in-memory dictation gateway."""
import asyncio
import hmac
import json
import logging
from pathlib import Path
import socket
import ssl
import subprocess
import sys
import time

from aiohttp import web

CONF = Path.home() / '.config/logios-dictation'
LIMIT = 16 * 1024 * 1024
MODELS = {'whisper-1': 'nano', 'nano': 'nano', '2b': '2b'}
LANGS = 'auto en nl el fr de it es pt pl ar ja ko zh'.split()


def reply(status, message):
    return web.json_response({'error': {'message': message}}, status=status)


async def available(model, warm):
    proc = await asyncio.create_subprocess_exec(
        'nvidia-smi', '--query-gpu=memory.free,utilization.gpu',
        '--format=csv,noheader,nounits', stdout=subprocess.PIPE)
    data, _ = await proc.communicate()
    free, busy = map(int, data.split(b'\n')[0].split(b','))
    needed = 0 if warm else {'nano': 1100, '2b': 2900}[model]
    return free >= 1800 + needed and busy < 70


class Engine:
    proc = None
    model = None
    last = 0

    def __init__(self):
        self.lock = asyncio.Lock()

    async def stop(self):
        if self.proc and self.proc.returncode is None:
            self.proc.kill()
            await self.proc.wait()
        self.proc = self.model = None

    async def monitor(self, app):
        async def watch():
            while True:
                await asyncio.sleep(5)
                if self.proc and not self.lock.locked():
                    async with self.lock:
                        try:
                            async with asyncio.timeout(3):
                                keep = time.monotonic() - self.last < 90 and await available(self.model, True)
                        except Exception:
                            keep = False
                        if not keep:
                            await self.stop()
        task = asyncio.create_task(watch())
        yield
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        await self.stop()

    async def run(self, model, data, lang, mode):
        if self.proc and (self.proc.returncode is not None or self.model != model):
            await self.stop()
        if not await available(model, self.proc is not None):
            await self.stop()
            return reply(503, 'GPU busy, retry shortly')
        if not self.proc:
            self.proc = await asyncio.create_subprocess_exec(
                sys.executable, '-B', 'worker.py', model, stdin=subprocess.PIPE,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, limit=1024*1024)
            self.model = model
        self.proc.stdin.write(json.dumps([len(data), lang, mode]).encode()+b'\n')
        self.proc.stdin.write(data)
        await self.proc.stdin.drain()
        result = json.loads(await self.proc.stdout.readline())
        self.last = time.monotonic()
        if 'error' in result:
            return reply(400, result['error'])
        return web.json_response(result, headers={'Cache-Control': 'no-store'})


async def parse(req):
    if req.content_type != 'multipart/form-data' or 'Content-Encoding' in req.headers:
        raise ValueError
    form = await req.multipart()
    fields = {}
    total = 0
    async for part in form:
        name = part.name
        if name not in {'file','model','language','response_format','transcript_mode'} or name in fields:
            raise ValueError
        value = bytearray()
        while chunk := await part.read_chunk(65536):
            total += len(chunk)
            if total > LIMIT or (name != 'file' and len(value)+len(chunk) > 64):
                raise ValueError
            value.extend(chunk)
        fields[name] = bytes(value) if name == 'file' else value.decode()
    lang = fields.get('language', 'auto')
    mode = fields.get('transcript_mode', 'clean')
    if (lang not in LANGS or mode not in ('clean','verbatim') or
            fields.get('response_format','json') != 'json' or not fields.get('file')):
        raise ValueError
    return MODELS[fields.get('model','whisper-1')], fields['file'], lang, mode


def app_for(token):
    app = web.Application(client_max_size=LIMIT, handler_args={'auto_decompress': False})
    engine = Engine()
    app.cleanup_ctx.append(engine.monitor)

    async def health(req):
        return web.json_response({'status': 'ok'})

    async def transcribe(req):
        if not hmac.compare_digest(req.headers.get('Authorization','').encode(), b'Bearer '+token):
            return reply(401, 'Unauthorized')
        if engine.lock.locked():
            return reply(429, 'Busy, retry shortly')
        async with engine.lock:
            try:
                async with asyncio.timeout(30):
                    args = await parse(req)
            except Exception:
                return reply(400, 'Invalid multipart, fields or audio size')
            try:
                async with asyncio.timeout(60):
                    return await engine.run(*args)
            except Exception:
                await engine.stop()
                return reply(503, 'Transcription unavailable')

    app.router.add_get('/health', health)
    app.router.add_post('/v1/audio/transcriptions', transcribe)
    return app


if __name__ == '__main__':
    logging.disable(logging.CRITICAL)
    token = (CONF/'token').read_bytes().strip()
    if len(token) < 32:
        raise ValueError('Missing credential')
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(CONF/'server.crt', CONF/'server.key')
    ip = subprocess.check_output(['tailscale','ip','-4'], text=True).strip()
    sockets = []
    for device in [b'tailscale0', b'lo']:
        listener = socket.socket()
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, device)
        listener.bind((ip, 8446))
        sockets.append(listener)
    web.run_app(app_for(token), sock=sockets, ssl_context=tls, access_log=None, print=None)
