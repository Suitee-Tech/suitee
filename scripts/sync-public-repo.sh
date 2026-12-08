#!/usr/bin/env bash
set -euo pipefail

# Sincroniza uma branch do repositorio privado (oginoino/toka) para a copia
# local do repositorio publico (Suitee-Tech/suitee), excluindo artefatos
# privados de deploy, comercial e memoria interna.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_SOURCE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DEFAULT_TARGET_DIR="$(cd "${DEFAULT_SOURCE_DIR}/.." && pwd)/suitee"

PRIVATE_ONLY_PATHS=(
  "docker-compose.beta.yml"
  "docker-compose.hostinger-build.yml"
  "docker-compose.prod.yml"
  "docs/ANALISE_DIAGNOSTICO.md"
  "docs/DISCURSO-COMERCIAL.md"
  "docs/GUIA-DO-PROJETO.pdf"
  "graphify-out/memory"
  "graphify-out/graph.json"
  "graphify-out/GRAPH_TREE.html"
  "graphify-out/manifest.json"
)

SOURCE_DIR="${SOURCE_DIR:-$DEFAULT_SOURCE_DIR}"
TARGET_DIR="${PUBLIC_REPO_DIR:-$DEFAULT_TARGET_DIR}"
BRANCH=""
COMMIT_MESSAGE=""
DRY_RUN=0
DO_PUSH=0
ALLOW_DIRTY=0

usage() {
  cat <<'EOF'
Uso: scripts/sync-public-repo.sh [opcoes]

Sincroniza uma branch rastreada do repositorio privado para o clone publico
local, validando paridade de arquivos antes do commit.

Opcoes:
  --source <dir>       Diretorio do repo privado (padrao: raiz deste repo)
  --target <dir>       Diretorio do repo publico (padrao: ../suitee)
  --branch <nome>      Branch a sincronizar (padrao: branch atual do source)
  --message <texto>    Mensagem do commit no repo publico
  --dry-run            Mostra as mudancas previstas sem alterar o destino
  --push               Faz git push origin <branch> apos commitar
  --allow-dirty        Permite rodar com worktree sujo no source/target
  -h, --help           Exibe esta ajuda
EOF
}

die() {
  printf '[sync-public] erro: %s\n' "$*" >&2
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "comando obrigatorio nao encontrado: $1"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --source)
      [[ $# -ge 2 ]] || die "--source exige um diretorio"
      SOURCE_DIR="$2"
      shift 2
      ;;
    --target)
      [[ $# -ge 2 ]] || die "--target exige um diretorio"
      TARGET_DIR="$2"
      shift 2
      ;;
    --branch)
      [[ $# -ge 2 ]] || die "--branch exige um nome de branch"
      BRANCH="$2"
      shift 2
      ;;
    --message)
      [[ $# -ge 2 ]] || die "--message exige um texto"
      COMMIT_MESSAGE="$2"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --push)
      DO_PUSH=1
      shift
      ;;
    --allow-dirty)
      ALLOW_DIRTY=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "opcao desconhecida: $1"
      ;;
  esac
done

require_cmd git
require_cmd python3
require_cmd tar
require_cmd rsync

[[ -d "$SOURCE_DIR/.git" ]] || die "source nao e um repositorio Git: $SOURCE_DIR"
[[ -d "$TARGET_DIR/.git" ]] || die "target nao e um repositorio Git: $TARGET_DIR"

if [[ -z "$BRANCH" ]]; then
  BRANCH="$(git -C "$SOURCE_DIR" rev-parse --abbrev-ref HEAD)"
  [[ "$BRANCH" != "HEAD" ]] || die "HEAD destacado no source; informe --branch"
fi

git -C "$SOURCE_DIR" rev-parse --verify "$BRANCH" >/dev/null 2>&1 || \
  die "branch inexistente no source: $BRANCH"

if [[ "$ALLOW_DIRTY" -ne 1 ]]; then
  if [[ -n "$(git -C "$SOURCE_DIR" status --porcelain)" ]]; then
    die "worktree do source tem alteracoes nao commitadas (use --allow-dirty ou commite antes)"
  fi
  if [[ -n "$(git -C "$TARGET_DIR" status --porcelain)" ]]; then
    die "worktree do target tem alteracoes nao commitadas (use --allow-dirty ou limpe antes)"
  fi
fi

SOURCE_SHA="$(git -C "$SOURCE_DIR" rev-parse --short "$BRANCH")"
SOURCE_SUBJECT="$(git -C "$SOURCE_DIR" log -1 --format=%s "$BRANCH")"
if [[ -z "$COMMIT_MESSAGE" ]]; then
  COMMIT_MESSAGE="chore(sync): sync ${BRANCH} (${SOURCE_SHA}) — ${SOURCE_SUBJECT}"
fi

STAGING_DIR="$(mktemp -d "${TMPDIR:-/tmp}/suitee-sync.XXXXXX")"
EXPECTED_LIST="$(mktemp "${TMPDIR:-/tmp}/suitee-expected.XXXXXX")"
ACTUAL_LIST="$(mktemp "${TMPDIR:-/tmp}/suitee-actual.XXXXXX")"
DIFF_LIST="$(mktemp "${TMPDIR:-/tmp}/suitee-diff.XXXXXX")"

cleanup() {
  rm -rf "$STAGING_DIR" "$EXPECTED_LIST" "$ACTUAL_LIST" "$DIFF_LIST"
}
trap cleanup EXIT

printf '[sync-public] exportando %s (%s) de %s...\n' "$BRANCH" "$SOURCE_SHA" "$SOURCE_DIR"
git -C "$SOURCE_DIR" archive --format=tar "$BRANCH" | tar -xf - -C "$STAGING_DIR"

for excluded in "${PRIVATE_ONLY_PATHS[@]}"; do
  rm -rf "${STAGING_DIR}/${excluded}"
done

# Garante que nao sobrou diretorio vazio se subitens foram removidos
rmdir "${STAGING_DIR}/graphify-out" 2>/dev/null || true

build_expected_manifest() {
  git -C "$SOURCE_DIR" -c core.quotepath=false ls-tree -r --name-only "$BRANCH" \
    | python3 -c '
import sys
excludes = sys.argv[1:]
for line in sys.stdin:
    p = line.rstrip("\n")
    if any(p == ex or p.startswith(ex.rstrip("/") + "/") for ex in excludes):
        continue
    print(p)
' "${PRIVATE_ONLY_PATHS[@]}" \
    | LC_ALL=C sort >"$EXPECTED_LIST"
}

build_expected_manifest

if [[ "$DRY_RUN" -eq 1 ]]; then
  printf '[sync-public] DRY-RUN para %s (branch %s):\n' "$TARGET_DIR" "$BRANCH"
  rsync -ai --dry-run --delete --exclude='.git/' "${STAGING_DIR}/" "${TARGET_DIR}/"
  exit 0
fi

if git -C "$TARGET_DIR" show-ref --verify --quiet "refs/heads/${BRANCH}"; then
  git -C "$TARGET_DIR" checkout "$BRANCH" >/dev/null
else
  git -C "$TARGET_DIR" checkout -b "$BRANCH" >/dev/null
fi

rsync -a --delete --exclude='.git/' "${STAGING_DIR}/" "${TARGET_DIR}/"

git -C "$TARGET_DIR" add -A

git -C "$TARGET_DIR" -c core.quotepath=false ls-files | LC_ALL=C sort >"$ACTUAL_LIST"

if ! comm -3 "$EXPECTED_LIST" "$ACTUAL_LIST" >"$DIFF_LIST" || [[ -s "$DIFF_LIST" ]]; then
  printf '[sync-public] falha de paridade entre source filtrado e target:\n' >&2
  cat "$DIFF_LIST" >&2
  exit 1
fi

if git -C "$TARGET_DIR" diff --cached --quiet; then
  printf '[sync-public] nenhuma diferenca para commitar em %s (%s).\n' "$TARGET_DIR" "$BRANCH"
else
  git -C "$TARGET_DIR" commit -m "$COMMIT_MESSAGE"
  printf '[sync-public] commit criado em %s (%s).\n' "$TARGET_DIR" "$BRANCH"
fi

if [[ "$DO_PUSH" -eq 1 ]]; then
  git -C "$TARGET_DIR" push origin "$BRANCH"
  printf '[sync-public] push concluido em origin/%s.\n' "$BRANCH"
fi
