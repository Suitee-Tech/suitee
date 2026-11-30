#!/bin/sh
# Wrapper de inicialização do Documenso com suporte a pt-BR
# Aplica patches antes de iniciar o servidor principal

# Corrige o URL interno para o LocalJobProvider funcionar corretamente.
# O Node.js escuta na porta 3000 dentro do container. NEXT_PUBLIC_WEBAPP_URL
# aponta para a porta externa (3010), que não é acessível de dentro do container.
# Sem isso, background jobs (seal-document, webhooks) ficam PENDING para sempre.
export NEXT_PRIVATE_INTERNAL_WEBAPP_URL=http://localhost:3000

# Aplicar patch de pt-BR - procura em dois locais possíveis
if [ -f "/docker-patches/patch-ptbr.sh" ]; then
  sh /docker-patches/patch-ptbr.sh
elif [ -f "/data/patch-ptbr.sh" ]; then
  sh /data/patch-ptbr.sh
fi

# Continuar com o start.sh original
exec sh /app/apps/remix/start.sh
