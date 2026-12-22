FROM python:3.12-slim
RUN pip install --no-cache-dir faster-whisper==1.2.1 av==16.0.1 aiohttp==3.14.5 && mkdir /models && chown 1000 /models
COPY gateway.py /gateway.py
ENV HOME=/models HF_HOME=/models/hub
USER 1000
CMD ["python", "/gateway.py"]
