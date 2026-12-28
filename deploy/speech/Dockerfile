FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
COPY --chmod=0444 requirements.txt /requirements.txt
RUN echo 'pip==26.3.1 --hash=sha256:5a08f47025d7d2502ca1434017098ba9ad26ab253cbfde8065aa4accc0d22afb' | python -m pip --isolated --disable-pip-version-check install --only-binary=:all: --require-hashes --no-cache-dir -r /dev/stdin \
    && python -m pip --isolated --disable-pip-version-check install --only-binary=:all: --require-hashes --no-cache-dir -r /requirements.txt \
    && python -m pip check \
    && install -d -o 1000 -g 1000 -m 0700 /models
COPY --chmod=0444 gateway.py /gateway.py
ENV HOME=/models HF_HOME=/models/hub PYTHONDONTWRITEBYTECODE=1
USER 1000:1000
CMD ["python", "/gateway.py"]
