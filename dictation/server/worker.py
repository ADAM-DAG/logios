"""One sequential GPU worker. ABI fixed to CrispASR v0.8.61/src/cohere_v2.h."""
import array
import ctypes as c
import json
from pathlib import Path
import sys

import miniaudio

ROOT = Path.home() / ".local/share/logios-dictation"
LIB = ROOT / "crispasr-linux-x86_64-cuda13"


class Params(c.Structure):
    _fields_ = [('threads', c.c_int), ('verbosity', c.c_int), ('gpu', c.c_bool),
                ('tokens', c.c_int), ('timestamps', c.c_bool),
                ('timestamp_mode', c.c_int), ('beam', c.c_int)]


def load(model):
    ggml = c.CDLL(str(LIB / 'libggml.so.1'))
    ggml.ggml_backend_load_all_from_path(bytes(LIB))
    lib = c.CDLL(str(LIB / 'libcrispasr.so.1'))
    lib.cohere_v2_init_from_file.restype = c.c_void_p
    lib.cohere_v2_transcribe_ex.restype = c.POINTER(c.c_char_p)
    ctx = c.c_void_p(lib.cohere_v2_init_from_file(
        bytes(ROOT / (model + '.gguf')), Params(3, 0, True, 0, False, 0, 1)))
    if not ctx:
        raise RuntimeError('Model unavailable')
    return lib, ctx


def transcribe(engine, data, lang, mode):
    lib, ctx = engine
    pcm = array.array('f')
    try:
        for chunk in miniaudio.stream_memory(data, miniaudio.SampleFormat.FLOAT32,
                                             1, 16000, 16384):
            pcm.extend(chunk)
            if len(pcm) > 16000 * 300:
                return {'error': 'Audio exceeds five minutes'}
    except miniaudio.DecodeError:
        return {'error': 'Invalid or unsupported audio'}
    if len(pcm) < 1600:
        return {'error': 'Audio too short'}
    if max(pcm) < 0.0001 and min(pcm) > -0.0001:
        return {'text': ''}
    result = lib.cohere_v2_transcribe_ex(ctx, c.c_void_p(pcm.buffer_info()[0]),
                                         len(pcm), lang.encode(), mode.encode())
    if not result:
        raise RuntimeError('Inference failed')
    try:
        return {'text': (result[0] or b'').decode().strip()}
    finally:
        lib.cohere_v2_result_free(result)


if __name__ == '__main__':
    engine = load(sys.argv[1])
    for line in sys.stdin.buffer:
        size, language, mode = json.loads(line)
        audio = sys.stdin.buffer.read(size)
        print(json.dumps(transcribe(engine, audio, language, mode)), flush=True)
        del audio
