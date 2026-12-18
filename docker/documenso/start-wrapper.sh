#!/bin/sh
# Wrapper de inicialização do Documenso com suporte a pt-BR
# Aplica patches antes de iniciar o servidor principal

# Corrige o URL interno para o LocalJobProvider funcionar corretamente.
# O Node.js escuta na porta 3000 dentro do container. NEXT_PUBLIC_WEBAPP_URL
# aponta para a porta externa (3010), que não é acessível de dentro do container.
# Sem isso, background jobs (seal-document, webhooks) ficam PENDING para sempre.
export NEXT_PRIVATE_INTERNAL_WEBAPP_URL=http://localhost:3000

# Garante transporte local explícito e materializa o certificado PKCS#12 (.p12)
# no caminho checado pelo `/app/apps/remix/start.sh` do Documenso quando o
# conteúdo em base64 (`NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS`) é passado via env.
# Sem isso, `start.sh` procura apenas `/opt/documenso/cert.p12` e registra o falso
# aviso "Certificate not found or not readable" no boot.
export NEXT_PRIVATE_SIGNING_TRANSPORT="${NEXT_PRIVATE_SIGNING_TRANSPORT:-local}"
CERT_PATH="${NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH:-/tmp/documenso-cert.p12}"
if [ ! -r "$CERT_PATH" ] && [ -n "${NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS:-}" ]; then
  if ! mkdir -p "$(dirname "$CERT_PATH")" 2>/dev/null || [ ! -w "$(dirname "$CERT_PATH")" ]; then
    CERT_PATH="/tmp/documenso-cert.p12"
  fi
  if node -e '
    const fs = require("fs");
    const target = process.argv[1];
    const b64 = (process.env.NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS || "").replace(/\s+/g, "");
    if (!b64) process.exit(1);
    const buf = Buffer.from(b64, "base64");
    if (buf.length < 32) process.exit(1);
    fs.writeFileSync(target, buf, { mode: 0o600 });
  ' "$CERT_PATH"; then
    export NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH="$CERT_PATH"
    echo "[documenso] certificado P12 carregado em $CERT_PATH"
  else
    echo "[documenso] aviso: não foi possível decodificar NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS para $CERT_PATH" >&2
  fi
elif [ ! -r "$CERT_PATH" ] && [ -z "${NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS:-}" ]; then
  case "$(printf '%s' "${DOCUMENSO_ENV:-development}" | tr '[:upper:]' '[:lower:]'):$(printf '%s' "${DOCUMENSO_AUTO_CERT:-false}" | tr '[:upper:]' '[:lower:]')" in
    development:*|local:*|dev:*|test:*|*:true)
      if command -v openssl >/dev/null 2>&1; then
        mkdir -p "$(dirname "$CERT_PATH")" 2>/dev/null || CERT_PATH="/tmp/documenso-cert.p12"
        if [ ! -w "$(dirname "$CERT_PATH")" ]; then
          CERT_PATH="/tmp/documenso-cert.p12"
        fi
        DEV_KEY="/tmp/documenso-dev.key"
        DEV_CRT="/tmp/documenso-dev.crt"
        if [ -z "${NEXT_PRIVATE_SIGNING_PASSPHRASE:-}" ]; then
          NEXT_PRIVATE_SIGNING_PASSPHRASE="$(node -e 'process.stdout.write(require("crypto").randomBytes(16).toString("hex"))')"
          export NEXT_PRIVATE_SIGNING_PASSPHRASE
        fi
        export DOCUMENSO_DEV_CERT_PASS="$NEXT_PRIVATE_SIGNING_PASSPHRASE"
        if openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 \
          -subj "/CN=Suitee Digital Signature/O=Suitee" \
          -keyout "$DEV_KEY" -out "$DEV_CRT" >/dev/null 2>&1 && \
          openssl pkcs12 -export -out "$CERT_PATH" \
          -inkey "$DEV_KEY" -in "$DEV_CRT" \
          -passout env:DOCUMENSO_DEV_CERT_PASS >/dev/null 2>&1; then
          chmod 0600 "$CERT_PATH"
          export NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH="$CERT_PATH"
          NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS="$(node -e 'process.stdout.write(require("fs").readFileSync(process.argv[1]).toString("base64"))' "$CERT_PATH")"
          export NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS
          echo "[documenso] certificado P12 gerado em $CERT_PATH"
        fi
        unset DOCUMENSO_DEV_CERT_PASS
        rm -f "$DEV_KEY" "$DEV_CRT"
      fi
      ;;
  esac
elif [ -r "$CERT_PATH" ]; then
  export NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH="$CERT_PATH"
  if [ -z "${NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS:-}" ]; then
    NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS="$(node -e 'process.stdout.write(require("fs").readFileSync(process.argv[1]).toString("base64"))' "$CERT_PATH")"
    export NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS
  fi
fi

# Aguarda o Postgres estar aceitando conexões antes de rodar `prisma migrate deploy`
# para evitar crash-loop no arranque em paralelo com o Supabase local.
if [ -n "${NEXT_PRIVATE_DATABASE_URL:-}" ]; then
  node -e '
    const net = require("net");
    const u = new URL(process.env.NEXT_PRIVATE_DATABASE_URL);
    const host = u.hostname;
    const port = Number(u.port || 5432);
    const deadline = Date.now() + 45000;
    function probe() {
      const s = net.connect({ host, port, timeout: 2000 });
      s.on("connect", () => { s.destroy(); process.exit(0); });
      const retry = () => {
        s.destroy();
        if (Date.now() >= deadline) {
          console.error("[documenso] aviso: Postgres ainda inacessível em " + host + ":" + port + "; prosseguindo assim mesmo");
          process.exit(0);
        }
        setTimeout(probe, 1500);
      };
      s.on("error", retry);
      s.on("timeout", retry);
    }
    probe();
  '
fi

PATCH_SH="/docker-patches/patch-ptbr.sh"
if [ ! -f "$PATCH_SH" ] && [ -f "/data/patch-ptbr.sh" ]; then
  PATCH_SH="/data/patch-ptbr.sh"
fi

# Garante patches pt-BR nos arquivos (no-op rápido quando já embutido no build da imagem)
if [ -f "$PATCH_SH" ]; then
  sh "$PATCH_SH" --files-only
fi

# Garante schema migrado antes de aplicar defaults/branding no banco e bootstrap local.
# Se "OrganisationGlobalSettings" e "ApiToken" já existem, pula a primeira execução
# lenta do Prisma aqui (start.sh executa `prisma migrate deploy` logo em seguida).
if [ -n "${NEXT_PRIVATE_DATABASE_URL:-${NEXT_PRIVATE_DIRECT_DATABASE_URL:-}}" ]; then
  (
    cd /app/apps/remix && \
    export NEXT_PRIVATE_DIRECT_DATABASE_URL="${NEXT_PRIVATE_DIRECT_DATABASE_URL:-$NEXT_PRIVATE_DATABASE_URL}" && \
    if ! node -e '
      const { Client } = require("pg");
      const c = new Client(process.env.NEXT_PRIVATE_DIRECT_DATABASE_URL);
      c.connect()
        .then(() => c.query("SELECT 1 FROM \"OrganisationGlobalSettings\" LIMIT 1"))
        .then(() => c.query("SELECT 1 FROM \"ApiToken\" LIMIT 1"))
        .then(() => c.end().then(() => process.exit(0)))
        .catch(() => c.end().catch(() => {}).then(() => process.exit(1)));
    ' 2>/dev/null; then
      npx prisma migrate deploy --schema /app/packages/prisma/schema.prisma
    fi && \
    if [ -f "/docker-patches/bootstrap-local.mjs" ] && [ -n "${DOCUMENSO_BOOTSTRAP_API_KEY:-}" ]; then
      node /docker-patches/bootstrap-local.mjs
    fi
  ) || echo "[documenso] aviso: pré-migração/bootstrap falhou; prosseguindo com start.sh"
fi

# Sincroniza defaults pt-BR / America/Sao_Paulo / dd/MM/yyyy HH:mm e branding no banco
# em qualquer ambiente (após migrations/bootstrap garantirem que as tabelas existem).
if [ -f "$PATCH_SH" ]; then
  sh "$PATCH_SH" --db-only || echo "[documenso] aviso: patch pt-BR no banco falhou; prosseguindo com start.sh"
fi

# Continuar com o start.sh original
exec sh /app/apps/remix/start.sh
