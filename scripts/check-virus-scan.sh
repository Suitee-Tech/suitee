#!/usr/bin/env bash
# check-virus-scan (P1-13): o funil de uploads é fail-closed no código —
# sem clamd no compose de produção e CLAMAV_URL no toca-deal, TODO upload
# seria recusado em runtime. Este gate trava o wiring no lugar.
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
failures=0

fail() {
  printf '[check-virus-scan] %s\n' "$1" >&2
  failures=$((failures + 1))
}

# 1. O serviço clamav precisa existir no compose com a porta 3310 (em checkouts
# públicos sem docker-compose.prod.yml, validamos docker-compose.yml).
compose_file="$repo_dir/docker-compose.prod.yml"
compose_label="docker-compose.prod.yml"
clamav_env_pattern='CLAMAV_URL=clamav:3310'
if [[ ! -f "$compose_file" ]]; then
  compose_file="$repo_dir/docker-compose.yml"
  compose_label="docker-compose.yml"
  clamav_env_pattern='CLAMAV_URL=.*clamav:3310'
fi

if ! grep -qE '^\s+clamav:\s*$' "$compose_file"; then
  fail "$compose_label não declara o serviço clamav"
fi
if ! grep -q 'clamav/clamav:stable@sha256:' "$compose_file"; then
  fail "clamav em $compose_label não está pinado por digest (P1-16)"
fi
if ! awk '/^  [a-z0-9-]+:\s*$/ { inblk=0 } /^  clamav:\s*$/ { inblk=1 } inblk' "$compose_file" | grep -q '3310'; then
  fail "serviço clamav não expõe a porta 3310 em $compose_label"
fi

# 2. O bloco do toca-deal precisa declarar CLAMAV_URL apontando para o clamd.
if ! awk '/^  [a-z0-9-]+:\s*$/ { inblk=0 } /^  toca-deal:\s*$/ { inblk=1 } inblk' "$compose_file" | grep -qE "$clamav_env_pattern"; then
  fail "bloco do toca-deal em $compose_label não declara $clamav_env_pattern"
fi

# 3. O scanner é injetado no router do toca-deal.
if ! grep -q 'virusscan.NewClamAVScanner' "$repo_dir/toca-deal/internal/api/v1/routes/routes.go"; then
  fail "routes.go do toca-deal não injeta o clamd scanner"
fi

# 4. O Upload do DocumentService recusa scanner ausente (fail-closed).
if ! grep -q 'virus scanner not configured for uploads' "$repo_dir/toca-deal/internal/services/document_service.go"; then
  fail "DocumentService.Upload não é fail-closed sem scanner"
fi

if (( failures > 0 )); then
  printf '[check-virus-scan] %d violação(ões) — uploads seriam recusados em runtime\n' "$failures" >&2
  exit 1
fi

printf '[check-virus-scan] clamd no compose + CLAMAV_URL + fail-closed no upload\n'
