#!/bin/sh
# Instala o guardião do Docker em uma VPS Alpine (beta ou produção).
#
# Execute como root no host, passando o caminho do docker-guard.sh:
#   sh install-docker-guard.sh /tmp/docker-guard.sh
#
# Efeitos (idempotentes):
#   - /usr/local/bin/docker-guard
#   - /etc/local.d/10-docker-guard.start  (tenta subir no boot)
#   - cron de 1 minuto para recuperar quedas
#   - habilita local, crond e docker no boot
set -eu

SRC="${1:-$(dirname "$0")/docker-guard.sh}"

[ -f "$SRC" ] || { echo "arquivo não encontrado: $SRC" >&2; exit 1; }

install -m 0755 "$SRC" /usr/local/bin/docker-guard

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

echo "docker-guard instalado"
echo "-- runlevel:"
rc-update show 2>/dev/null | grep -E 'docker|local|crond' || true
