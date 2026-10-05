#!/usr/bin/env sh
# check-internal-keys.sh — confere o pareamento entre as chaves internas
# NOMEADAS do receptor (INTERNAL_SERVICE_KEYS) e a chave que cada chamador
# apresenta (INTERNAL_CALLER_KEY_<SERVICO>) num arquivo de ambiente real.
#
# Por que existe: em 2026-10-05 o beta passou ~40 minutos com o documento de
# assinatura "enviado" que nunca chegava a ninguém. A causa não estava no
# código: a linha `INTERNAL_SERVICE_KEYS=` do .env.beta ficou com o texto da
# linha seguinte colado no fim da última entrada
#
#   ...toca-signature:<chave>INTERNAL_CALLER_KEY_GATEWAY=<chave>
#
# O registro continuou com 14 entradas "válidas" e o alarme de boot não tinha o
# que reclamar (a contagem seguia certa), mas a chave do toca-signature não
# batia com nenhuma entrada: toda chamada interna dele respondia 401 no
# receptor, o evento de envio foi para a DLQ e nenhum signatário foi notificado.
# O sintoma apareceu longe da causa e nada na stack apontava para uma linha
# torta de arquivo de ambiente.
#
# Este script é a verificação que faltava, para rodar no host ANTES (ou logo
# depois) de mexer em chaves internas.
#
# Uso:
#   scripts/check-internal-keys.sh /root/toca-beta/.env.beta
#   scripts/check-internal-keys.sh            # tenta ./env.beta, ./.env.beta
#   scripts/check-internal-keys.sh --self-test  # valida o próprio validador
#
# Saída: nunca imprime chave nenhuma — só nome, tamanho e impressão digital
# (sha256 truncado), que é o suficiente para comparar dois ambientes.
#
# Códigos de saída: 0 ok, 1 violação, 2 uso/IO.
set -eu

if [ "${1:-}" = "--self-test" ]; then
  fixture_dir="$(mktemp -d "${TMPDIR:-/tmp}/check-internal-keys.XXXXXX")"
  trap 'rm -rf "$fixture_dir"' EXIT
  key_a="$(printf 'a%.0s' $(seq 64))"
  key_b="$(printf 'b%.0s' $(seq 64))"
  key_c="$(printf 'c%.0s' $(seq 64))"

  cat >"$fixture_dir/ok.env" <<EOF
INTERNAL_API_KEY=$key_c
INTERNAL_SERVICE_KEYS=toca-signature:$key_a,toca-deal:$key_b
INTERNAL_CALLER_KEY_TOCA_SIGNATURE=$key_a
INTERNAL_CALLER_KEY_TOCA_DEAL=$key_b
EOF
  # O defeito de 2026-10-05: a linha seguinte colada no fim da última entrada.
  cat >"$fixture_dir/glued.env" <<EOF
INTERNAL_API_KEY=$key_c
INTERNAL_SERVICE_KEYS=toca-signature:${key_a}INTERNAL_CALLER_KEY_TOCA_DEAL=$key_b
INTERNAL_CALLER_KEY_TOCA_SIGNATURE=$key_a
INTERNAL_CALLER_KEY_TOCA_DEAL=$key_b
EOF
  # Registro com a chave de outro serviço: 401 na chamada interna.
  cat >"$fixture_dir/divergent.env" <<EOF
INTERNAL_API_KEY=$key_c
INTERNAL_SERVICE_KEYS=toca-signature:$key_b,toca-deal:$key_b
INTERNAL_CALLER_KEY_TOCA_SIGNATURE=$key_a
INTERNAL_CALLER_KEY_TOCA_DEAL=$key_b
EOF

  failures=0
  run_case() {
    fixture="$1"
    expected="$2"
    label="$3"
    set +e
    output="$("$0" "$fixture" 2>&1)"
    status=$?
    set -e
    if [ "$status" -ne "$expected" ]; then
      printf 'check-internal-keys: self-test FALHOU (%s): esperado exit %s, obtido %s\n' \
        "$label" "$expected" "$status" >&2
      printf '%s\n' "$output" >&2
      failures=$((failures + 1))
    fi
  }

  run_case "$fixture_dir/ok.env" 0 "arquivo sadio"
  run_case "$fixture_dir/glued.env" 1 "linha colada"
  run_case "$fixture_dir/divergent.env" 1 "chave divergente"

  if [ "$failures" -gt 0 ]; then
    printf 'check-internal-keys: self-test com %d falha(s)\n' "$failures" >&2
    exit 1
  fi
  printf 'check-internal-keys: self-test ok (3 cenarios)\n'
  exit 0
fi

ENV_FILE="${1:-}"
if [ -z "$ENV_FILE" ]; then
  for candidate in ./.env.beta ./.env.prod ./env.beta; do
    if [ -f "$candidate" ]; then
      ENV_FILE="$candidate"
      break
    fi
  done
fi
if [ -z "$ENV_FILE" ] || [ ! -f "$ENV_FILE" ]; then
  echo "check-internal-keys: informe o arquivo de ambiente (ex.: /root/toca-beta/.env.beta)" >&2
  exit 2
fi

python3 - "$ENV_FILE" <<'PY'
import hashlib
import re
import sys

path = sys.argv[1]
try:
    raw_lines = open(path, encoding="utf-8").read().split("\n")
except OSError as exc:
    print("check-internal-keys: %s" % exc, file=sys.stderr)
    sys.exit(2)

env = {}
for line in raw_lines:
    stripped = line.strip()
    if not stripped or stripped.startswith("#") or "=" not in line:
        continue
    key, _, value = line.partition("=")
    env[key.strip()] = value.strip()

def fingerprint(value):
    if not value:
        return "-"
    return hashlib.sha256(value.encode()).hexdigest()[:12]

problems = []
warnings = []

registry_raw = env.get("INTERNAL_SERVICE_KEYS", "")
callers = {
    key[len("INTERNAL_CALLER_KEY_"):].lower().replace("_", "-"): value
    for key, value in env.items()
    if key.startswith("INTERNAL_CALLER_KEY_")
}

if not registry_raw.strip():
    if callers:
        problems.append(
            "INTERNAL_SERVICE_KEYS vazio, mas ha %d INTERNAL_CALLER_KEY_* definidas: "
            "os receptores nao reconhecem nenhuma chave nomeada" % len(callers)
        )
    entries = {}
else:
    entries = {}
    for raw_entry in registry_raw.split(","):
        entry = raw_entry.strip()
        if not entry:
            continue
        if ":" not in entry:
            problems.append("entrada sem 'nome:chave' no registro: %s" % entry[:40])
            continue
        parts = entry.split(":")
        name = parts[0].strip()
        key = parts[1].strip() if len(parts) > 1 else ""
        if not name or not key:
            problems.append("entrada com nome ou chave vazio: %s" % entry[:40])
            continue
        # Assinatura exata do defeito de 2026-10-05: a linha seguinte colada no
        # fim da chave. Chave hexadecimal de 64 caracteres nao tem "=" nem
        # maiusculas de nome de variavel.
        if "=" in key or re.search(r"[A-Z]{2,}", key):
            problems.append(
                "entrada '%s' com chave corrompida (len=%d, fp=%s): parece ter "
                "texto de outra linha colado (ex.: INTERNAL_CALLER_KEY_*=...)"
                % (name, len(key), fingerprint(key))
            )
        elif not re.fullmatch(r"[0-9a-f]{64}", key):
            warnings.append(
                "entrada '%s' com chave fora do formato hex-64 (len=%d) — "
                "confirme se o gerador mudou" % (name, len(key))
            )
        if name in entries:
            problems.append("servico '%s' aparece duas vezes no registro" % name)
        entries[name] = key

seen_keys = {}
for name, key in entries.items():
    if key in seen_keys:
        problems.append(
            "chave repetida entre '%s' e '%s' (fp=%s): os dois viram a mesma "
            "identidade" % (seen_keys[key], name, fingerprint(key))
        )
    seen_keys[key] = name

shared_key = env.get("INTERNAL_API_KEY", "")

for name, key in sorted(callers.items()):
    registered = entries.get(name)
    if registered is None:
        problems.append(
            "%s apresenta INTERNAL_CALLER_KEY (fp=%s) e NAO tem entrada no "
            "registro: toda chamada interna dele responde 401"
            % (name, fingerprint(key))
        )
        continue
    if registered != key:
        problems.append(
            "%s: chave apresentada (fp=%s) diferente da registrada (fp=%s) — "
            "401 garantido nas chamadas internas"
            % (name, fingerprint(key), fingerprint(registered))
        )

registered_names = set(entries)
for name in sorted(registered_names - set(callers)):
    warnings.append(
        "registro tem '%s' sem INTERNAL_CALLER_KEY_%s correspondente: nenhum "
        "servico deste arquivo apresenta essa chave"
        % (name, name.upper().replace("-", "_"))
    )

print("check-internal-keys: %s" % path)
print("  registro: %d entrada(s); chamadores com chave propria: %d"
      % (len(entries), len(callers)))
for name in sorted(entries):
    marker = "ok " if callers.get(name) == entries[name] else "!! "
    print("  %s%-16s registro fp=%s len=%d%s"
          % (marker, name, fingerprint(entries[name]), len(entries[name]),
             "" if callers.get(name) == entries[name]
             else " | chamador fp=%s" % fingerprint(callers.get(name, ""))))
if not shared_key:
    warnings.append(
        "INTERNAL_API_KEY ausente: sem a chave compartilhada, uma chave nomeada "
        "nao registrada deixa de ter qualquer fallback"
    )

for warning in warnings:
    print("  aviso: %s" % warning)
for problem in problems:
    print("  VIOLACAO: %s" % problem)

if problems:
    print("check-internal-keys: %d violacao(oes) — as chamadas internas dos "
          "servicos acima vao falhar com 401" % len(problems))
    sys.exit(1)
print("check-internal-keys: ok")
PY
