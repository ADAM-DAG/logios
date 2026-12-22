"""Optional local codec tests. Install av in samples/tools for fixture generation only."""
import io
import ssl
import sys
import json
import urllib.request
from urllib.error import HTTPError
from worker import ROOT
from server import CONF

sys.path.insert(0, str(ROOT/'samples/tools'))
import av

tls = ssl.create_default_context(cafile=str(CONF/'server.crt'))
for fmt, codec in [('mp3','libmp3lame'),('flac','flac'),('ipod','aac'),('webm','libopus')]:
    buf = io.BytesIO()
    with av.open(str(ROOT/'jfk.wav')) as src, av.open(buf,mode='w',format=fmt) as dst:
        stream = dst.add_stream(codec, rate=48000)
        stream.cctx.layout = 'mono'
        for frame in src.decode(audio=0):
            dst.mux(stream.encode(frame))
        dst.mux(stream.encode(None))
    body = (b'--clip\r\nContent-Disposition: form-data; name="file"; filename="clip"\r\n\r\n'
            +buf.getvalue()+b'\r\n--clip--\r\n')
    req = urllib.request.Request((CONF/'url').read_text().strip(),body,{
        'Content-Type':'multipart/form-data; boundary=clip',
        'Authorization':'Bearer '+(CONF/'token').read_text().strip()})
    try:
        result = json.load(urllib.request.urlopen(req,context=tls))
        print(fmt, 'country' in result['text'])
    except HTTPError as exc:
        print(fmt,exc.code)
