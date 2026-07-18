# Gestão segura de segredos (VPS, GitHub Actions, Repositório)

Este documento descreve como gerenciar segredos de forma segura na Suitee/TOCA, garantindo que segredos de aplicação não transitem pelo CI e que o arquivo de produção exista apenas na VPS.

> **Contrato atual:** o deploy direto usa `/root/toca/.env.prod`. O workflow de GitHub Actions está versionado, porém indisponível por `startup_failure`, e ainda espera `/root/toca/.env`; ele deve ser alinhado antes de voltar a operar.

## 1. Desenvolvimento local

### 1.1 `.env.example`
- `.env.example` deve conter todas as chaves usadas no projeto, sem valores reais.
- Sempre que uma variável nova for necessária, atualizar o `.env.example` no mesmo PR.

### 1.2 `.gitignore`
- O repositório deve ignorar `.env` e variações (`.env.*`, `*.env`, `*.pem`, `*.key`, etc.).
- Nunca commitar `.env` real (mesmo para “debug rápido”).

### 1.3 Compartilhamento seguro
- O `.env` canônico da equipe deve ficar em um cofre compartilhado (Bitwarden/1Password).
- Nunca enviar `.env` com valores reais por chat/e-mail.

## 2. GitHub Actions (versionado, atualmente indisponível)

O GitHub Actions deve seguir o princípio do menor privilégio: ele só guarda segredos de infraestrutura para executar o deploy. Segredos de aplicação não ficam no GitHub.

### 2.1 Environment e segredos permitidos (apenas estes)

Quando reativado, o workflow usa o GitHub Environment `production`, coerente com os hosts `app.suitee.com.br` e `api.suitee.com.br`. Aplique required reviewers/protection rules nesse Environment e armazene nele apenas:

- `VPS_HOST`
- `VPS_USERNAME`
- `VPS_SSH_PRIVATE_KEY`
- `GHCR_PAT` (pull/login no GHCR)

### 2.2 Segredos proibidos (não armazenar no GitHub)
- Qualquer segredo de aplicação: `JWT_SECRET`, `INTERNAL_API_KEY`, `RABBITMQ_DEFAULT_PASS`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `DATABASE_URI_SERVICE`, `GRAFANA_*`, etc.
- Motivo: o deploy executa `docker compose ...` na VPS, que lê o arquivo de ambiente local correspondente; não há necessidade de transportar segredos de aplicação pelo Actions.

### 2.3 Auditoria (deve listar exatamente 4 secrets)

```bash
gh secret list --env production
# saída esperada: somente VPS_HOST, VPS_USERNAME, VPS_SSH_PRIVATE_KEY, GHCR_PAT
```

## 3. VPS (produção direta)

O deploy direto lê `/root/toca/.env.prod`, gerenciado manualmente. O arquivo `/root/toca/.env` também existe para o contrato do workflow versionado; ambos permanecem exclusivamente na VPS e foram verificados com modo `600` e ownership `root:root`. `scripts/deployment/deploy-hostinger.sh` exclui `.env*` do `rsync`, preservando os arquivos remotos. `scripts/deployment/deploy-environment.sh` carrega `.env.prod`, valida o Compose, constrói as imagens locais e aplica a release.

Não mantenha duas cópias divergentes em `.env` e `.env.prod`. Antes de reativar o Actions, altere o workflow para consumir `.env.prod` e o mesmo ledger `.deploy/prod/state` usado pelo deploy direto.

### 3.1 Primeira configuração (bootstrap do `.env.prod`)

1. Exportar o `.env` canônico do cofre compartilhado (Bitwarden Secure Note / 1Password).
2. Validar chaves localmente contra o template:

```bash
diff <(cut -d= -f1 .env.prod | sort) <(cut -d= -f1 .env.example | sort)
```

3. Enviar o arquivo para a VPS via SSH (sem logs adicionais, criptografado):

```bash
scp .env.prod root@$VPS_HOST:/root/toca/.env.prod
```

4. Aplicar permissões e ownership:

```bash
ssh root@$VPS_HOST 'chmod 600 /root/toca/.env.prod && chown root:root /root/toca/.env.prod'
```

5. Apagar a cópia local após o envio:
- Linux:

```bash
shred -u .env.prod
```

- macOS:

```bash
rm -P .env.prod
```

### 3.2 Atualizar um segredo em produção

1. Atualizar o valor no cofre compartilhado (fonte da verdade).
2. Editar diretamente na VPS:

```bash
ssh root@$VPS_HOST 'nano /root/toca/.env.prod'
```

3. Reiniciar apenas o serviço afetado:

```bash
ssh root@$VPS_HOST 'cd /root/toca && set -a && . ./.env.prod && set +a && export IMAGE_TAG="$(tr -d "\r\n" < .deploy/prod/state/current-sha)" && docker compose --project-directory "$PWD" -f .deploy/prod/docker-compose.prod.yml restart <servico>'
```

### 3.3 Rotação de emergência (vazamento suspeito)

1. Revogar a credencial no provedor (Resend, AbacatePay, etc.).
2. Gerar novos valores para chaves internas quando aplicável:

```bash
openssl rand -base64 32
```

3. Atualizar `/root/toca/.env.prod` na VPS conforme § 3.2.
4. Atualizar o cofre compartilhado (fonte da verdade).
5. Se `JWT_SECRET` foi trocado, forçar logout limpando sessões/token store (avisar a equipe antes):

```bash
ssh root@$VPS_HOST 'docker exec toca-redis redis-cli FLUSHDB'
```

`FLUSHDB` limpa todo o banco Redis compartilhado, não apenas sessões. Execute-o somente com aprovação de incidente e após confirmar o impacto sobre caches, locks e filas auxiliares.

## 4. Prevenção de vazamentos

- Manter `.env.example` atualizado e sem valores reais.
- Garantir que `.env*` e chaves estejam cobertos no `.gitignore`.
- Evitar copiar segredos em issues/PRs/logs; preferir referências (“segredo X rotacionado”) sem valores.

## 5. Checklist operacional

- [ ] Rodar `gh secret list --env production` e remover secrets de aplicação do Environment
- [ ] Consolidar valores atuais de produção em Secure Note do cofre (fonte única)
- [x] Validar que `/root/toca/.env` e `/root/toca/.env.prod` estão com `chmod 600` e `chown root:root`
- [x] Confirmar o deploy direto até smoke e promoção
- [ ] Corrigir o `startup_failure` do Actions e, antes de reativá-lo, alinhar `.env.prod` e `.deploy/prod/state`
- [x] Confirmar containers, endpoints públicos e estado em `.deploy/prod/state/current-sha`
- [ ] Atualizar links cruzados para a nova pasta `operations/` (quando aplicável)
