FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY src src
COPY public public
COPY index.html tsconfig.json vite.config.ts LICENSE NOTICE THIRD_PARTY_NOTICES.md ./
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit
FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /state && chown node:node /state
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY server server
USER node
ENV LOGIOS_HOME=/state HOST=0.0.0.0
CMD ["node","server/index.mjs"]
