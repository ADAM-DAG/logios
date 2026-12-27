FROM node:24-bookworm-slim AS web
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY src src
COPY installer/providers.json installer/providers.json
COPY public public
COPY index.html tsconfig.json vite.config.ts LICENSE NOTICE THIRD_PARTY_NOTICES.md ./
RUN npm run build

FROM rust:1-bookworm AS native
WORKDIR /app
COPY backend backend
COPY server/catalog.json server/catalog.json
COPY --from=web /app/dist dist
COPY --from=web /app/node_modules/dejavu-fonts-ttf node_modules/dejavu-fonts-ttf
RUN cargo build --release --locked --manifest-path backend/Cargo.toml

FROM debian:bookworm-slim
WORKDIR /app
RUN install -d -o 1000 -g 1000 -m 0700 /state
COPY --from=native /app/backend/target/release/logios /usr/local/bin/logios
USER 1000:1000
ENV LOGIOS_HOME=/state HOST=0.0.0.0
CMD ["logios","serve"]
