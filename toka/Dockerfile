# syntax=docker/dockerfile:1.7

# Build stage
FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS builder

WORKDIR /app

# Enable pnpm via corepack. Version is pinned through "packageManager" in
# package.json, so corepack reads it from there — do NOT use pnpm@latest
# here; the lockfile and packageManager field define the reviewed toolchain.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
# Install pnpm directly (bypass Corepack network download that fails in
# air-gapped / NAT-restricted build environments). Version is kept in sync
# with the "packageManager" field in package.json.
RUN npm install -g pnpm@10.33.0 --prefer-offline 2>/dev/null || npm install -g pnpm@10.33.0
# Keep pnpm's content-addressed store between builds so unchanged packages
# do not need to be downloaded again. The lockfile still controls resolution.
RUN --mount=type=cache,id=toka-pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prefer-offline

# Build-time env
ARG VITE_APP_VERSION=unknown
ARG VITE_API_URL=/api/v1
ARG VITE_WS_URL
ARG VITE_MEDIA_URL
ARG VITE_IMGPROXY_URL
ARG VITE_MULTI_PARTY_UI=true
ARG BUILD_MINIFY=esbuild
ENV VITE_APP_VERSION=$VITE_APP_VERSION
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL
ENV VITE_MEDIA_URL=$VITE_MEDIA_URL
ENV VITE_IMGPROXY_URL=$VITE_IMGPROXY_URL
ENV VITE_MULTI_PARTY_UI=$VITE_MULTI_PARTY_UI
ENV BUILD_MINIFY=$BUILD_MINIFY

# Copy source files (exclude node_modules via .dockerignore)
COPY src ./src
COPY public ./public
# Scripts de validação do bundle (budget + guarda de credencial) rodam no
# build:ci. A pasta inteira vem porque o build depende de scripts novos com
# frequência — copiar arquivo a arquivo já quebrou o build do frontend quando a
# guarda de credencial foi adicionada e ficou de fora desta lista.
COPY scripts ./scripts
COPY index.html vite.config.ts postcss.config.mjs tsconfig.json tsconfig.node.json tsconfig.app.json ./

# Build and validate the exact release bundle. This keeps the Docker artifact
# behind the same bundle budget used by CI.
RUN pnpm run build:ci

# Run stage
FROM nginx:1.31.4-alpine@sha256:db35bfc6b2951e7f8a72db5db120288c127ffaeeb4a6d4b95a26fead017d5913

# Copy optimized nginx config with caching & compression
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
# The deploy pipeline publishes the source tree write-once (umask 077 +
# chmod a-w), so copied assets can arrive mode 0400 (root-only). nginx serves
# as the unprivileged `nginx` user and would 403 on them; make the tree
# world-readable (and directories traversable).
RUN chmod -R a+rX /usr/share/nginx/html
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

EXPOSE 80

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://127.0.0.1/ || exit 1

ENTRYPOINT ["/docker-entrypoint.sh"]
