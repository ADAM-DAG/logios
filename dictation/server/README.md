# Private dictation on your server

This is a single-user HTTPS speech service. No hosted inference, recording store, access logs, or LLM pass. The gateway reads multipart data in memory and sends audio over a private pipe to a disposable process. The model stays warm for about 90 seconds. Audio buffers are released after use. This does not guarantee immediate erasure of process memory.

## Install

Target Ubuntu 24.04 x86-64, Python 3.12, an NVIDIA GPU with a CUDA 13 capable driver, existing CUDA libraries under `/usr/local/lib/ollama/cuda_v13`, user systemd with linger enabled, curl, OpenSSL and an authenticated Tailscale node with MagicDNS. No Ollama API calls. From a dedicated checkout at `dictation/server` run `bash install.sh`. This downloads checksum-pinned models and runtime, installs pinned Python packages in an isolated environment, creates local credentials if missing, and enables and restarts the user unit. It leaves Tailscale Serve unchanged. Check with `systemctl --user status logios-dictation`. Stop with `systemctl --user disable --now logios-dictation`.

The service binds the node's Tailscale IPv4 on port 8446 on tailscale0 and local loopback only. It retries startup every ten seconds if the node address is unavailable. Transfer only `url`, `token` and `server.der` from `~/.config/logios-dictation/` over authenticated SSH. Pin the exact leaf for that host. Never disable verification globally or copy server.key. The certificate lasts one year. Before expiry or a hostname change, provision a fresh certificate/key pair and DER pin, restart the unit and update clients over SSH. Existing credentials persist on reinstall. Rotate a compromised token with a fresh 32-byte random hex value and restart.

## API

GET /health checks HTTPS gateway liveness without loading weights. POST /v1/audio/transcriptions requires Authorization with the Bearer token and multipart/form-data. Send each field at most once.

| Field | Accepted values |
|---|---|
| file | Required. WAV (prefer 16 kHz mono PCM), MP3 or FLAC. Convert M4A/WebM to WAV first. |
| model | whisper-1 (default alias for nano), nano, 2b |
| language | auto (default), en, nl, el, fr, de, it, es, pt, pl, ar, ja, ko, zh |
| transcript_mode | clean (default), verbatim |
| response_format | json (default) |

Success returns `{"text":"…"}`. Unsupported fields or invalid audio return 400, invalid authentication 401, concurrent requests 429 and GPU pressure or worker failure 503. Retry busy requests after a short delay. Limit audio to 0.1–300 seconds and field payloads combined to 16 MiB. Upload timeout is 30 seconds, inference timeout 60 seconds. Only one worker runs. Changing models unloads it. The GPU check reserves 1800 MiB beyond estimated startup memory and backs off at 70% utilization. Checks are snapshots and cannot preempt in-flight inference.

## Checks

Run from the checkout. Tests use public and synthetic clips. The smoke test exercises the live server and switches models, so run when idle.

```bash
D=$HOME/.local/share/logios-dictation
bash fixtures.sh
"$D/env/bin/python" -m unittest
"$D/env/bin/python" smoke.py
for model in nano 2b; do
  LD_LIBRARY_PATH=/usr/local/lib/ollama/cuda_v13 OPENBLAS_NUM_THREADS=1 "$D/env/bin/python" bench.py "$model"
done
echo 'av==19.1.0 --hash=sha256:11b038fd6a842030fb7d2bc9bb43c1fe3fe57009f98fe7c9ac9a5c26e1c4c190' | PYTHONPATH="$D/pip.whl" "$D/env/bin/python" -m pip --isolated install --only-binary=:all: --require-hashes --target="$D/samples/tools" -r /dev/stdin
"$D/env/bin/python" formats.py
```

Local trial on RTX 4060 Laptop, Q8, auto language, clean mode. Four Google FLEURS recordings each from Dutch test and Greek and English validation. Lowercase word edit distance with punctuation stripped. This tiny sample includes number formatting differences and does not measure code-switching or personal names.

| Model | Dutch /74 | Greek /63 | English /79 | GPU memory after trial |
|---|---:|---:|---:|---:|
| Nano | 2 | 1 | 8 | 840 MiB |
| 2B | 2 | 0 | 7 | 2584 MiB |

## Dependencies

No weights, drivers, binaries or samples are committed. [CrispASR v0.8.61](https://github.com/CrispStrobe/CrispASR/releases/tag/v0.8.61) is MIT with separate third-party notices, including GNU runtime libraries with their own terms. Keep the upstream notices and review redistribution obligations before packaging any binaries. [Nano](https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF) and [2B](https://huggingface.co/cstr/cohere-transcribe-2.0-GGUF) weights are Apache 2.0. Python runtime packages use MIT, MIT-0, BSD, PSF and Apache licenses. CUDA comes from the host. Test-only eSpeak NG, PyAV and [FLEURS](https://huggingface.co/datasets/google/fleurs) samples are downloaded separately and are outside the service.

## Clients

- [Logios Dictation for Mac](../mac) uses Control + Shift + Space for hold-to-talk or tap-to-toggle. It can fall back to a locally installed whisper.cpp model if the server is busy or unreachable.
- [Logios Dictation mobile](../mobile) captures PCM on Android and iOS, encodes it as WAV in memory and lets you copy the transcript. The Mac pairing helper and the mobile export tool keep credentials outside Git. Only share a pairing file privately with your own devices.

Both clients pin the endpoint certificate. A generic OpenAI client must support private CAs or certificate pinning to work with this setup. Neither the bearer token nor the TLS private key should appear in support tickets, test fixtures or logs.

## Choosing a model

Nano is the default for short dictation. Use 2B when the additional memory and cold start are acceptable. The first request after a model switch or idle unload loads weights again. A small trial of 12 public speech clips gave the larger model two fewer word edits across 216 words. It is worth trying both with your own accent and vocabulary.

The default clean mode is part of the speech model. It removes some fillers and can leave repetitions. It does not interpret commands, rewrite paragraphs or send transcripts to an external text model. With an isolated Qwen3 0.6B CPU trial on this host, the first extra pass took 3.6 seconds and subsequent passes took 228–419 ms. It fixed one English repetition but left the Dutch filler and spoken formatting in the test set. No separate cleanup service is required.

## License

MIT for this repository's original code. The external runtime, weights, optional test data, Python dependencies, host drivers and networking tools remain under their respective licenses. This repository distributes source and installation instructions only.
