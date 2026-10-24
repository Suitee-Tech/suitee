FROM node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205

ARG RUNTIME_RECIPE_SHA256
WORKDIR /opt/supabase-cli
COPY supabase-cli/package.json supabase-cli/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm cache clean --force

LABEL com.suitee.supabase-cli.version="2.110.0" \
      com.suitee.supabase-cli.recipe-sha256="$RUNTIME_RECIPE_SHA256"
ENTRYPOINT ["/opt/supabase-cli/node_modules/.bin/supabase"]
