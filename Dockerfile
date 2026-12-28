FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY src src
COPY installer/providers.json installer/providers.json
COPY public public
COPY index.html tsconfig.json vite.config.ts LICENSE NOTICE THIRD_PARTY_NOTICES.md ./
RUN npm run build

FROM rust:1-bookworm@sha256:ee8a3230f0354f37138a93947f3e75893448215e160623e125340aa2da114b1d AS native
WORKDIR /app
COPY backend backend
COPY server/catalog.json server/catalog.json
COPY --from=web /app/dist dist
COPY --from=web /app/node_modules/dejavu-fonts-ttf node_modules/dejavu-fonts-ttf
RUN cargo build --release --locked --manifest-path backend/Cargo.toml
COPY scripts/rust_beta.py scripts/rust_beta.py
RUN python3 scripts/rust_beta.py --notices-only /app/rust-licenses.txt

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c
WORKDIR /app
COPY --from=native /app/backend/target/release/logios /usr/local/bin/logios
COPY --from=web /app/LICENSE /app/NOTICE /app/THIRD_PARTY_NOTICES.md /app/dist/dependencies.txt /usr/share/doc/logios/
COPY --from=web /app/node_modules/dejavu-fonts-ttf/LICENSE /usr/share/doc/logios/font-license.txt
COPY --from=native /app/rust-licenses.txt /usr/share/doc/logios/
RUN install -d -o 1000 -g 1000 -m 0700 /state \
    && chmod 0755 /usr/share/doc/logios && chmod 0444 /usr/share/doc/logios/*
USER 1000:1000
ENV LOGIOS_HOME=/state HOST=0.0.0.0
CMD ["logios","serve"]
