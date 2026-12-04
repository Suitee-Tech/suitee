#!/bin/sh
# Wrapper de inicialização do Documenso com suporte a pt-BR
# Aplica patches antes de iniciar o servidor principal

# Corrige o URL interno para o LocalJobProvider funcionar corretamente.
# O Node.js escuta na porta 3000 dentro do container. NEXT_PUBLIC_WEBAPP_URL
# aponta para a porta externa (3010), que não é acessível de dentro do container.
# Sem isso, background jobs (seal-document, webhooks) ficam PENDING para sempre.
export NEXT_PRIVATE_INTERNAL_WEBAPP_URL=http://localhost:3000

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

# Aplicar patch de pt-BR - procura em dois locais possíveis
if [ -f "/docker-patches/patch-ptbr.sh" ]; then
  sh /docker-patches/patch-ptbr.sh
elif [ -f "/data/patch-ptbr.sh" ]; then
  sh /data/patch-ptbr.sh
fi

# Em desenvolvimento local com Postgres pronto, aplica migrations e provisiona
# API token/webhook idempotentes para evitar 401 Invalid token pós-reset.
if [ -f "/docker-patches/bootstrap-local.mjs" ] && [ -n "${DOCUMENSO_BOOTSTRAP_API_KEY:-}" ]; then
  (
    cd /app/apps/remix && \
    export NEXT_PRIVATE_DIRECT_DATABASE_URL="${NEXT_PRIVATE_DIRECT_DATABASE_URL:-$NEXT_PRIVATE_DATABASE_URL}" && \
    npx prisma migrate deploy --schema /app/packages/prisma/schema.prisma && \
    node /docker-patches/bootstrap-local.mjs
  ) || echo "[documenso] aviso: bootstrap local falhou; prosseguindo com start.sh"
fi

# Continuar com o start.sh original
exec sh /app/apps/remix/start.sh
