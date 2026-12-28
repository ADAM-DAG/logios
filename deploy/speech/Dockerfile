FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
RUN pip install --no-cache-dir faster-whisper==1.2.1 av==16.0.1 aiohttp==3.14.5 && install -d -o 1000 -g 1000 -m 0700 /models
COPY --chmod=0444 gateway.py /gateway.py
ENV HOME=/models HF_HOME=/models/hub PYTHONDONTWRITEBYTECODE=1
USER 1000:1000
CMD ["python", "/gateway.py"]
