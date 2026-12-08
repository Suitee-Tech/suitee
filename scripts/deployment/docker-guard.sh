#!/bin/sh
# Guardião do Docker para VPS Alpine/Hostinger.
#
# Cobre dois cenários:
#   1. daemon parado/travado  -> start/restart e espera a API voltar;
#   2. containers ausentes    -> sobe o compose da release atual.
#
# Uso:
#   docker-guard.sh          -> cron (a cada minuto)
#   docker-guard.sh --boot   -> /etc/local.d no boot
#
# Configuração em /etc/docker-guard.conf (gerada pelo install-docker-guard.sh):
#   GUARD_PROJECT, GUARD_DIR, GUARD_COMPOSE, GUARD_ENV,
#   GUARD_STATE, GUARD_TAG_SUFFIX, GUARD_SENTINEL
set -u

LOG="${DOCKER_GUARD_LOG:-/var/log/docker-guard.log}"
CONF="${DOCKER_GUARD_CONF:-/etc/docker-guard.conf}"
[ -f "$CONF" ] && . "$CONF"

GUARD_PROJECT="${GUARD_PROJECT:-}"
GUARD_DIR="${GUARD_DIR:-/root/toca}"
GUARD_COMPOSE="${GUARD_COMPOSE:-$GUARD_DIR/.deploy/prod/docker-compose.prod.yml}"
GUARD_ENV="${GUARD_ENV:-$GUARD_DIR/.env.prod}"
GUARD_STATE="${GUARD_STATE:-$GUARD_DIR/.deploy/prod/state}"
GUARD_TAG_SUFFIX="${GUARD_TAG_SUFFIX:--prod}"
GUARD_SENTINEL="${GUARD_SENTINEL:-toca-gateway}"
GUARD_SENTINELS="${GUARD_SENTINELS:-$GUARD_SENTINEL}"
GUARD_LOCK_PREFIX="${GUARD_LOCK_PREFIX:-$GUARD_DIR/.deploy/prod}"
DOCKER_BIN="${DOCKER_BIN:-docker}"
RC_SERVICE_BIN="${RC_SERVICE_BIN:-rc-service}"

# Evita execuções concorrentes (cron + boot). Se um lock antigo ficou para trás
# (processo morto), remove após 5 minutos.
LOCK="${DOCKER_GUARD_LOCK:-/run/docker-guard.lock}"
if ! mkdir "$LOCK" 2>/dev/null; then
    if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +5 2>/dev/null)" ]; then
        rmdir "$LOCK" 2>/dev/null || true
        mkdir "$LOCK" 2>/dev/null || exit 0
    else
        exit 0
    fi
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT INT TERM

log() {
    printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*" >>"$LOG"
}

# Um deploy em andamento recria containers de propósito; o guardião não deve
# competir com ele. deploy.lock/owner traz "pid="; pipeline.lock vale enquanto
# for recente (o owner não tem PID).
deploy_in_progress() {
    for lock in "$GUARD_LOCK_PREFIX/deploy.lock" "$GUARD_LOCK_PREFIX/pipeline.lock"; do
        [ -d "$lock" ] || continue
        owner="$lock/owner"
        if [ -f "$owner" ]; then
            pid="$(sed -n 's/^pid=//p' "$owner" 2>/dev/null | head -1)"
            if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
                return 0
            fi
        fi
        if [ -n "$(find "$lock" -maxdepth 0 -mmin -10 2>/dev/null)" ]; then
            return 0
        fi
    done
    return 1
}

wait_docker() {
    i=0
    while [ "$i" -lt 12 ]; do
        i=$((i + 1))
        sleep 5
        if "$DOCKER_BIN" info >/dev/null 2>&1; then
            return 0
        fi
    done
    return 1
}

ensure_daemon() {
    if "$DOCKER_BIN" info >/dev/null 2>&1; then
        return 0
    fi

    log "docker indisponível; tentando recuperar (modo=${1:-cron})"
    if "$RC_SERVICE_BIN" docker status >/dev/null 2>&1; then
        "$RC_SERVICE_BIN" docker restart >>"$LOG" 2>&1
    else
        "$RC_SERVICE_BIN" docker start >>"$LOG" 2>&1
    fi

    if wait_docker; then
        log "daemon voltou"
        return 0
    fi
    log "ERRO: daemon não respondeu após 60s"
    return 1
}

containers_running() {
    running_names="$("$DOCKER_BIN" ps --filter status=running --format '{{.Names}}' 2>/dev/null || true)"
    for sentinel in $GUARD_SENTINELS; do
        printf '%s\n' "$running_names" | grep -qx "$sentinel" || return 1
    done
    return 0
}

ensure_containers() {
    if containers_running; then
        return 0
    fi

    log "containers ausentes ($GUARD_SENTINELS); subindo compose"

    tag="$(tr -d '\r\n' <"$GUARD_STATE/current-sha" 2>/dev/null || true)"
    if [ -z "$tag" ]; then
        log "ERRO: current-sha ausente em $GUARD_STATE"
        return 1
    fi
    tag="${tag}${GUARD_TAG_SUFFIX}"

    if [ ! -f "$GUARD_COMPOSE" ] || [ ! -f "$GUARD_ENV" ]; then
        log "ERRO: compose/env ausente ($GUARD_COMPOSE / $GUARD_ENV)"
        return 1
    fi

    if ! (
        cd "$GUARD_DIR" || exit 1
        if [ -n "$GUARD_PROJECT" ]; then
            export COMPOSE_PROJECT_NAME="$GUARD_PROJECT"
        fi
        export IMAGE_TAG="$tag"
        "$DOCKER_BIN" compose --env-file "$GUARD_ENV" --project-directory "$GUARD_DIR" \
            -f "$GUARD_COMPOSE" up -d --no-build
    ) >>"$LOG" 2>&1; then
        log "ERRO: docker compose up falhou"
        return 1
    fi

    i=0
    while [ "$i" -lt 30 ]; do
        i=$((i + 1))
        sleep 2
        if containers_running; then
            log "containers de volta"
            return 0
        fi
    done

    log "ERRO: $GUARD_SENTINELS não subiu após 60s"
    return 1
}

if deploy_in_progress; then
    log "deploy em andamento; guardião não interfere"
    exit 0
fi

ensure_daemon "${1:-cron}" || exit 1
ensure_containers || exit 1
