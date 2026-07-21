FROM node:24.18.0-bookworm-slim@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d

ARG RUNTIME_RECIPE_SHA256
WORKDIR /opt/supabase-cli
COPY supabase-cli/package.json supabase-cli/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm cache clean --force

LABEL com.suitee.supabase-cli.version="2.107.0" \
      com.suitee.supabase-cli.recipe-sha256="$RUNTIME_RECIPE_SHA256"
ENTRYPOINT ["/opt/supabase-cli/node_modules/.bin/supabase"]
