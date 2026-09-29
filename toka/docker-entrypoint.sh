#!/bin/sh
set -eu

ENV_JS_PATH=/usr/share/nginx/html/env.js

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

write_env_js() {
  keys="VITE_APP_VERSION VITE_API_URL VITE_MEDIA_URL VITE_WS_URL VITE_IMGPROXY_URL VITE_MULTI_PARTY_UI VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY VITE_INVOICE_API_URL VITE_API_DEBUG"

  printf '%s\n' 'window.__TOCA_ENV__ = {' > "$ENV_JS_PATH"

  first=1
  for key in $keys; do
    value=$(printenv "$key" 2>/dev/null || true)
    if [ -z "${value:-}" ]; then
      continue
    fi

    if [ "$first" -eq 0 ]; then
      printf '%s\n' ',' >> "$ENV_JS_PATH"
    fi
    first=0

    esc=$(json_escape "$value")
    printf '  "%s": "%s"' "$key" "$esc" >> "$ENV_JS_PATH"
  done

  printf '%s\n' '' >> "$ENV_JS_PATH"
  printf '%s\n' '};' >> "$ENV_JS_PATH"
}

write_env_js

# env.js is (re)written at runtime; ensure the unprivileged nginx worker can
# read it regardless of the mode inherited from the write-once source tree.
chmod 644 "$ENV_JS_PATH"

exec nginx -g 'daemon off;'
