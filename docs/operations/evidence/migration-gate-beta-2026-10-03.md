# Evidência: migration-gate no beta (2026-10-03)

O migration-gate (`scripts/deployment/migration-gate.sh`) roda em TODO
deploy de beta/prod, por release: preflight (manifest + checksum do alvo)
→ apply → verify (checksums antes/depois + status). O estado fica em
`/root/toca-beta/.deploy/beta/migrations/<release-sha>/` no host do beta.

## Estado capturado (antes do deploy desta rodada)

- **Registros de gate no beta**: 120 releases.
- **Última release com gate completo**: `df7f6ad1…` (2026-10-03 02:05).
  - `manifest.tsv`: 96 migrations, uma linha por migração
    (release, id, sha256, arquivo);
  - `checksums-before.tsv` / `checksums-after.tsv`: hashes do banco alvo
    antes e depois do apply — mesmo tamanho e conteúdo ordenado;
  - `database-target.sha256` + `apply.sha256`: identidade do alvo e do
    apply aplicado;
  - `checksum-status.txt`: `present`.

O manifest confirma o gate **forward-only com checksums** (não só
contagem): cada migration entra com o sha256 do arquivo e o verify
revalida o banco após o apply.

## Atualização pós-deploy desta rodada

O deploy de 2026-10-03 promoveu a release `b664820f` com **97
migrations** (entra `20261003120000_clicksign_tenant_credentials.sql`,
P1-14). Registro completo em
`/root/toca-beta/.deploy/beta/migrations/b664820ff6785b0c995d324596f0afa510fb76de/`:
`checksum-status.txt` = `present`, `verified.sha256` gravado e o manifest
terminando em `20261003120000`. Total de registros de gate no beta: **124**.

O gate também demonstrou o laço humano no ar: a primeira tentativa
parou no preflight com `MIGRATION_APPROVAL_SHA` ausente (1 migração
pendente, dry-run persistido) e o deploy só prosseguiu com a aprovação
explícita do operador — exatamente o comportamento de P0-06.

Procedimento de verificação manual (qualquer release):

```bash
ssh beta 'ls -d /root/toca-beta/.deploy/beta/migrations/*/ | wc -l'
ssh beta 'cat /root/toca-beta/.deploy/beta/migrations/<sha>/checksum-status.txt'
ssh beta 'tail -1 /root/toca-beta/.deploy/beta/migrations/<sha>/manifest.tsv'
```
