FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
RUN pip install --no-cache-dir faster-whisper==1.2.1 av==16.0.1 aiohttp==3.14.5 && mkdir /models && chown 1000 /models
COPY gateway.py /gateway.py
ENV HOME=/models HF_HOME=/models/hub HF_HUB_DISABLE_TELEMETRY=1 HF_HUB_DISABLE_IMPLICIT_TOKEN=1 PYTHONDONTWRITEBYTECODE=1
USER 1000
CMD ["python", "/gateway.py"]
