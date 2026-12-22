"""Authenticated local HTTPS checks. No token or transcript output."""
import asyncio
import io
import ssl
import time
import wave
import aiohttp
from server import CONF
from worker import ROOT

url = (CONF/'url').read_text().strip()
tls = ssl.create_default_context(cafile=str(CONF/'server.crt'))
token = (CONF/'token').read_text().strip()


async def main():
    async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(ssl=tls)) as session:
        async def send(data, status=200, auth=token, **fields):
            start = time.monotonic()
            async with session.post(url, data={'file':data, 'model':'whisper-1',
                                    'response_format':'json', **fields},
                                    headers={'Authorization':'Bearer '+auth}) as r:
                result = await r.json()
                print(r.status, len(data), round(time.monotonic()-start,3), len(result.get('text','')))
                assert r.status == status
                return result.get('text','')
        clip = (ROOT/'jfk.wav').read_bytes()
        await send(clip, 401, auth='invalid')
        await send(clip, 400, language='xx')
        # Cold load followed by warm repeats.
        for i in range(3):
            assert 'country' in await send(clip, language='en')
        await send(b'bad audio', 400)
        filler = (ROOT/'samples/en.wav').read_bytes()
        assert 'um' not in (await send(filler)).lower()
        assert 'um' in (await send(filler, transcript_mode='verbatim')).lower()
        for code in ('nl', 'el'):
            assert len(await send((ROOT/f'samples/{code}0.wav').read_bytes(), language=code)) > 20
        buf = io.BytesIO()
        with wave.open(io.BytesIO(clip)) as src, wave.open(buf,'wb') as dst:
            dst.setparams(src.getparams())
            dst.writeframes(src.readframes(src.getnframes())*10)
        task = asyncio.create_task(send(buf.getvalue()))
        await asyncio.sleep(.1)
        await send(clip, 429)
        long_text = (await task).lower()
        print('Long clip country count', long_text.count('country'))
        assert long_text.count('country') == 20 and long_text.endswith('country.')
        assert 'country' in await send(clip, model='2b')


asyncio.run(main())
