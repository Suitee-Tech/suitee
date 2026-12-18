#!/usr/bin/env bash
set -euo pipefail

# Sincroniza uma branch do repositorio privado (oginoino/toka) para a copia
# local do repositorio publico (Suitee-Tech/suitee), excluindo artefatos
# privados de deploy, comercial e memoria interna.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_SOURCE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DEFAULT_TARGET_DIR="$(cd "${DEFAULT_SOURCE_DIR}/.." && pwd)/suitee"

PRIVATE_ONLY_PATHS=(
  ".env.beta.example"
  ".env.prod.example"
  ".github/workflows/deploy-aws.yml"
  "AGENTS.md"
  "docker-compose.beta.yml"
  "docker-compose.hostinger-build.yml"
  "docker-compose.prod.yml"
  "docker/clamav"
  "docs/ANALISE_DIAGNOSTICO.md"
  "docs/DISCURSO-COMERCIAL.md"
  "docs/GUIA-DO-PROJETO.pdf"
  "docs/cariri"
  "docs/deployment/aws.md"
  "docs/deployment/hostinger-provisioning.md"
  "docs/deployment/hostinger.md"
  "docs/deployment/production-deploy.md"
  "docs/deployment/secrets-management.md"
  "docs/deployment/self-hosted-enterprise.md"
  "docs/diagnostics"
  "docs/features/admin/planos-e-assinaturas.md"
  "docs/features/admin/subscription-abacate-beta.md"
  "docs/operations"
  "docs/reviews"
  "graphify-out/GRAPH_TREE.html"
  "graphify-out/graph.json"
  "graphify-out/manifest.json"
  "graphify-out/memory"
  "infra"
  "scripts/billing"
  "scripts/build-push-ecr.sh"
  "scripts/migrate-rds.sh"
  "scripts/smoke-aws.sh"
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

sanitize_public_staging() {
  python3 - "$STAGING_DIR" "${PRIVATE_ONLY_PATHS[@]}" <<'PY'
import pathlib, re, sys

staging = pathlib.Path(sys.argv[1])
excludes = [e.rstrip("/") for e in sys.argv[2:]]

def is_private_target(source_file: pathlib.Path, raw_target: str) -> bool:
    t = raw_target.strip().lstrip("<").rstrip(">").split("#", 1)[0].split("?", 1)[0]
    if not t or re.match(r"^(https?:|mailto:|tel:|data:)", t, re.I):
        return False
    t = re.sub(r":\d+(?::\d+)?$", "", t)
    candidates = [
        (source_file.parent / t).resolve(),
        (staging / t.lstrip("/")).resolve(),
    ]
    for cand in candidates:
        try:
            rel = cand.relative_to(staging.resolve()).as_posix()
        except ValueError:
            continue
        if any(rel == ex or rel.startswith(ex + "/") for ex in excludes):
            return True
    return False

def filter_private_link_lines(path: pathlib.Path) -> None:
    if not path.exists():
        return
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    kept = []
    for line in lines:
        links = re.findall(r"!?\[[^\]]*\]\(([^)]+)\)", line)
        if links and any(is_private_target(path, tgt) for tgt in links):
            continue
        kept.append(line)
    path.write_text("".join(kept), encoding="utf-8")

# 1. README.md publico: remove blocos privados de AWS/Hostinger/infra e links excluidos
readme = staging / "README.md"
if readme.exists():
    text = readme.read_text(encoding="utf-8")
    text = re.sub(
        r"\n> \[!TIP\]\n> \*\*Quer testar ou hospedar o Suitee na nuvem\?\*\*[^\n]*\n(?:> [^\n]*\n)*",
        "\n",
        text,
    )
    text = text.replace(
        "- **Infraestrutura**: Docker, Docker Compose e deploy direto na Hostinger por SSH/rsync",
        "- **Infraestrutura**: Docker e Docker Compose para desenvolvimento local e containers modulares",
    )
    text = re.sub(
        r"\nO caminho operacional de publicação é o pipeline direto da Hostinger\.[\s\S]*?\[guia de deploy\]\(\./docs/deployment/hostinger\.md\)\.\n",
        "\n",
        text,
    )
    text = re.sub(
        r"\n## ☁️ Hospedar na AWS \(ECS \+ RDS \+ Cognito\)[\s\S]*?(?=\n## 🔌 APIs e Swagger)",
        "\n",
        text,
    )
    readme.write_text(text, encoding="utf-8")
    filter_private_link_lines(readme)

# 2. docs/README.md publico: remove linhas que apontam para docs privados e secoes vazias
docs_readme = staging / "docs/README.md"
if docs_readme.exists():
    filter_private_link_lines(docs_readme)
    dtext = docs_readme.read_text(encoding="utf-8")
    dtext = re.sub(
        r"\n### 🧰 Operações\n(?:(?!\n### )[\s\S])*?(?=\n### |\Z)",
        "\n",
        dtext,
    )
    dtext = dtext.replace(
        "Guias focados na infraestrutura de produção e implantação.\n\n",
        "Guias focados na construção e otimização de containers.\n\n",
    )
    docs_readme.write_text(dtext, encoding="utf-8")

# 3. docs/architecture/infra/access.md: substitui redirect para arquivo privado
access_md = staging / "docs/architecture/infra/access.md"
if access_md.exists():
    access_md.write_text(
        "# Acesso à produção\n\n"
        "Runbooks operacionais e credenciais de produção são mantidos apenas no repositório privado.\n",
        encoding="utf-8",
    )
PY
}

verify_public_safety() {
  python3 - "$STAGING_DIR" "${PRIVATE_ONLY_PATHS[@]}" <<'PY'
import hashlib, pathlib, re, sys

staging = pathlib.Path(sys.argv[1])
excludes = [e.rstrip("/") for e in sys.argv[2:]]
violations = []

for ex in excludes:
    if (staging / ex).exists():
        violations.append(f"caminho privado ainda presente no staging: {ex}")

forbidden_files_re = re.compile(
    r"(^|/)(?:\.env(?!\.example$)(?!\.[a-z0-9_-]+\.example$).*|.*\.tfvars(?:\..*)?$|.*\.tfstate(?:\..*)?$|backend\.hcl$|.*\.pem$|.*\.key$|projec(?:ao|oes).*\.(?:pdf|docx))$",
    re.I,
)
banned_sha256 = {
    "95be4c54c04d80f7c4d1e0fb9ac2c9b2b51a8c4fc27601ef484c9dc45b06745e": "AWS account ID real",
    "fdd76b6aa87291735d75e612c03c6275b572e096de37df501b61452154681e2b": "IP real de VPS",
    "e68b6862a776424f16c7919f2aa4571ba1caf389ce1b38b9fb6fded7da2ead9b": "Hostname real Hostinger",
    "4fdca467b6714d9354c472c903eda41d3b3fa404d6c03f8cb3f6fccc541bf8fd": "Supabase project-ref real",
    "1990484362133d55b4776ecd1a8192fa8155e7cf237d8be4dcfa7ce8646738f0": "Telefone pessoal em fixture/doc",
    "09680a46921bae1a1941d7238fb1d5f6e2155fcc7a2e95bbdbe1c8021ee525c6": "Email pessoal de teste",
    "5df5d8a619d30ff82913976ee7418fac9f40409b8bb90cb3194c1e38f61c6b5c": "Nome real em fixture",
    "b32307331d2b9779595e4f8104ceef0d6542b41aab61ff72c156558ed166f51d": "Nome real em fixture",
    "fa59a4857f039c58b69e83da05c611fbaa7348a222ff1e54504f813fc859f890": "Endereco real em fixture",
    "d0c6e68c4a39b7799de0095dd48b1216ec38c18bf7aa4fc6f52665f9d7e4b1d6": "ID real em fixture",
}
candidate_token_re = re.compile(
    r"(?:\b\d{12,13}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b|[a-z0-9.-]+\.hstgr\.cloud|\b[a-z]{20}\b|[a-z0-9.+_-]+\+[a-z0-9_-]+(?=@)|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[a-z]{4,12}\s+[a-z]{5,12}\b)",
    re.I,
)
forbidden_content_patterns = [
    ("Nome literal de bucket S3 prod", re.compile(r"suitee-(?:documents|avatars|logos|properties|messages|inspections|financial|exports)-prod")),
    ("Chave privada embutida", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
    ("AWS Access Key ID", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("AbacatePay prod key literal", re.compile(r"\babc_prod_[A-Za-z0-9]{10,}\b")),
]

skip_exts = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".woff", ".woff2", ".ico", ".svg"}
for p in sorted(staging.rglob("*")):
    if not p.is_file():
        continue
    rel = p.relative_to(staging).as_posix()
    if forbidden_files_re.search(rel):
        violations.append(f"arquivo sensivel proibido no staging: {rel}")
    if p.suffix.lower() in skip_exts or p.name == "pnpm-lock.yaml":
        continue
    try:
        content = p.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        continue
    for label, pat in forbidden_content_patterns:
        if pat.search(content):
            # Testes unitarios que explicitamente validam rejeicao de chave privada usam stubs sinteticos
            if label == "Chave privada embutida" and (rel.endswith("_test.go") or ".test." in rel):
                continue
            violations.append(f"{rel}: {label}")
    # Migracao historica ja aplicada tem comentario imutavel para checksum SHA-256
    if rel == "supabase/migrations/20261124170000_comm_whatsapp_sessions.sql":
        continue
    seen = set()
    for m in candidate_token_re.finditer(content):
        tok = m.group(0).lower()
        if tok in seen:
            continue
        seen.add(tok)
        h = hashlib.sha256(tok.encode()).hexdigest()
        if h in banned_sha256:
            violations.append(f"{rel}: {banned_sha256[h]}")

if violations:
    sys.stderr.write("[sync-public] BLOQUEADO por auditoria de seguranca/exposicao:\n")
    for v in violations:
        sys.stderr.write(f"  - {v}\n")
    sys.exit(1)
print("[sync-public] auditoria de seguranca e exposicao: OK (0 violacoes).")
PY
}

sanitize_public_staging
verify_public_safety
if command -v node >/dev/null 2>&1; then
  node "${STAGING_DIR}/scripts/docs/check-docs.mjs"
fi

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
