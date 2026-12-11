#!/bin/sh
# Aplica os overrides pt-BR (arquivos de build + padrões do banco) no Documenso.
set -eu

PATCH_SCRIPT="/docker-patches/apply-ptbr-patch.mjs"
if [ ! -f "$PATCH_SCRIPT" ] && [ -f "/data/apply-ptbr-patch.mjs" ]; then
  PATCH_SCRIPT="/data/apply-ptbr-patch.mjs"
fi

if [ ! -f "$PATCH_SCRIPT" ]; then
  echo "[pt-BR patch] erro: apply-ptbr-patch.mjs não encontrado" >&2
  exit 1
fi

exec node "$PATCH_SCRIPT" "$@"
