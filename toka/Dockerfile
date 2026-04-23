# Build stage
FROM node:20-alpine AS builder

WORKDIR /app

# Enable pnpm via corepack and install dependencies
COPY package.json pnpm-lock.yaml ./
RUN corepack enable && corepack prepare pnpm@latest --activate
RUN pnpm install --frozen-lockfile

# Build-time env
ARG VITE_API_URL=/api/v1
ARG VITE_WS_URL
ARG VITE_IMGPROXY_URL
ARG VITE_MULTI_PARTY_UI
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL
ENV VITE_IMGPROXY_URL=$VITE_IMGPROXY_URL
ENV VITE_MULTI_PARTY_UI=$VITE_MULTI_PARTY_UI

# Copy source files (exclude node_modules via .dockerignore)
COPY src ./src
COPY public ./public
COPY index.html vite.config.ts postcss.config.mjs tsconfig.json tsconfig.node.json tsconfig.app.json ./

# Build
# Run pnpm install again to ensure clean lockfile state if needed
RUN pnpm install --frozen-lockfile
RUN pnpm run build

# Run stage
FROM nginx:1.27-alpine

# Copy optimized nginx config with caching & compression
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

EXPOSE 80

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://localhost/ || exit 1

ENTRYPOINT ["/docker-entrypoint.sh"]
