#!/bin/sh
# Instala o guardião do Docker em uma VPS Alpine (beta ou produção).
#
# Uso (como root no host):
#   sh install-docker-guard.sh /tmp/docker-guard.sh beta
#   sh install-docker-guard.sh /tmp/docker-guard.sh prod
#
# Efeitos (idempotentes):
#   - /usr/local/bin/docker-guard
#   - /etc/docker-guard.conf (caminhos/tag do ambiente)
#   - /etc/local.d/10-docker-guard.start  (tenta subir no boot)
#   - cron de 1 minuto para recuperar quedas
#   - habilita local, crond e docker no boot
set -eu

SRC="${1:-$(dirname "$0")/docker-guard.sh}"
ENV_NAME="${2:-}"

[ -f "$SRC" ] || { echo "arquivo não encontrado: $SRC" >&2; exit 1; }

if [ -z "$ENV_NAME" ]; then
    case "$(hostname 2>/dev/null)" in
        *beta*) ENV_NAME=beta ;;
        *) ENV_NAME=prod ;;
    esac
fi

case "$ENV_NAME" in
    beta)
        PROJECT=suitee-beta
        DIR=/root/toca-beta
        COMPOSE="$DIR/.deploy/beta/docker-compose.beta.yml"
        ENVFILE="$DIR/.env.beta"
        STATE="$DIR/.deploy/beta/state"
        TAG_SUFFIX=-beta
        ;;
    prod)
        PROJECT=suitee-prod
        DIR=/root/toca
        COMPOSE="$DIR/.deploy/prod/docker-compose.prod.yml"
        ENVFILE="$DIR/.env.prod"
        STATE="$DIR/.deploy/prod/state"
        TAG_SUFFIX=-prod
        ;;
    *)
        echo "ambiente inválido: $ENV_NAME (use beta ou prod)" >&2
        exit 1
        ;;
esac

install -m 0755 "$SRC" /usr/local/bin/docker-guard

cat > /etc/docker-guard.conf <<EOF
GUARD_PROJECT=$PROJECT
GUARD_DIR=$DIR
GUARD_COMPOSE=$COMPOSE
GUARD_ENV=$ENVFILE
GUARD_STATE=$STATE
GUARD_TAG_SUFFIX=$TAG_SUFFIX
GUARD_SENTINEL=toca-gateway
GUARD_LOCK_PREFIX=$DIR/.deploy/$ENV_NAME
EOF
chmod 0600 /etc/docker-guard.conf

cat > /etc/local.d/10-docker-guard.start <<'EOF'
#!/bin/sh
/usr/local/bin/docker-guard --boot
EOF
chmod 0755 /etc/local.d/10-docker-guard.start

mkdir -p /etc/crontabs
touch /etc/crontabs/root
if ! grep -q '/usr/local/bin/docker-guard' /etc/crontabs/root; then
    printf '%s\n' '* * * * * /usr/local/bin/docker-guard' >> /etc/crontabs/root
fi
chmod 0600 /etc/crontabs/root

rc-update add docker boot 2>/dev/null || true
rc-update add local default 2>/dev/null || true
rc-update add crond default 2>/dev/null || true
rc-service crond start 2>/dev/null || true

echo "docker-guard instalado ($ENV_NAME)"
echo "-- configuração:"
cat /etc/docker-guard.conf
echo "-- runlevel:"
rc-update show 2>/dev/null | grep -E 'docker|local|crond' || true
