#!/bin/sh
# Mantém o daemon Docker ativo em VPS Alpine/Hostinger.
#
# Uso:
#   docker-guard.sh          -> verificação normal (cron a cada minuto)
#   docker-guard.sh --boot   -> chamado pelo /etc/local.d no boot
#
# Ele só age quando a API do Docker não responde. Se o serviço estiver
# "started" mas o daemon estiver travado, faz restart; se estiver parado,
# faz start. Depois espera até 60s pela API voltar.
set -u

LOG="${DOCKER_GUARD_LOG:-/var/log/docker-guard.log}"

log() {
    printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*" >>"$LOG"
}

if docker info >/dev/null 2>&1; then
    exit 0
fi

log "docker indisponível; tentando recuperar (modo=${1:-cron})"

if rc-service docker status >/dev/null 2>&1; then
    rc-service docker restart >>"$LOG" 2>&1
else
    rc-service docker start >>"$LOG" 2>&1
fi

i=0
while [ "$i" -lt 12 ]; do
    i=$((i + 1))
    sleep 5
    if docker info >/dev/null 2>&1; then
        log "docker voltou após $((i * 5))s"
        exit 0
    fi
done

log "ERRO: docker não respondeu após 60s"
exit 1
