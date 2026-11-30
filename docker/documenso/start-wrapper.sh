#!/bin/sh
# Wrapper de inicialização do Documenso com suporte a pt-BR
# Aplica patches antes de iniciar o servidor principal

# Aplicar patch de pt-BR - procura em dois locais possíveis
if [ -f "/docker-patches/patch-ptbr.sh" ]; then
  sh /docker-patches/patch-ptbr.sh
elif [ -f "/data/patch-ptbr.sh" ]; then
  sh /data/patch-ptbr.sh
fi

# Continuar com o start.sh original
exec sh /app/apps/remix/start.sh
