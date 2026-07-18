# Plano: Gestão segura de segredos (VPS, GitHub Actions, Repositório)

Este documento descreve como gerenciar segredos de forma segura na Suitee/TOCA, garantindo que segredos de aplicação não transitem pelo CI e que o `.env` de produção exista apenas na VPS.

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

## 2. GitHub Actions

O GitHub Actions deve seguir o princípio do menor privilégio: ele só guarda segredos de infraestrutura para executar o deploy. Segredos de aplicação não ficam no GitHub.

### 2.1 Environment e segredos permitidos (apenas estes)

O workflow usa o GitHub Environment `production`, coerente com os hosts `app.suitee.com.br` e `api.suitee.com.br`. Aplique required reviewers/protection rules nesse Environment e armazene nele, preferencialmente, apenas:

- `VPS_HOST`
- `VPS_USERNAME`
- `VPS_SSH_PRIVATE_KEY`
- `GHCR_PAT` (pull/login no GHCR)

### 2.2 Segredos proibidos (não armazenar no GitHub)
- Qualquer segredo de aplicação: `JWT_SECRET`, `INTERNAL_API_KEY`, `RABBITMQ_DEFAULT_PASS`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `DATABASE_URI_SERVICE`, `GRAFANA_*`, etc.
- Motivo: o deploy executa `docker compose ...` na VPS, que lê o `.env` local; não há necessidade de transportar segredos pelo Actions.

### 2.3 Auditoria (deve listar exatamente 4 secrets)

```bash
gh secret list --env production
# saída esperada: somente VPS_HOST, VPS_USERNAME, VPS_SSH_PRIVATE_KEY, GHCR_PAT
```

## 3. VPS (produção)

O `.env` de produção vive exclusivamente em `~/toca/.env` (para o usuário de deploy) e é gerenciado manualmente. O workflow de deploy não sobrescreve esse arquivo: apenas valida existência, aplica `chmod 600` e faz `docker compose pull && up -d`.

### 3.1 Primeira configuração (bootstrap do `.env`)

1. Exportar o `.env` canônico do cofre compartilhado (Bitwarden Secure Note / 1Password).
2. Validar chaves localmente contra o template:

```bash
diff <(cut -d= -f1 .env | sort) <(cut -d= -f1 .env.example | sort)
```

3. Enviar o arquivo para a VPS via SSH (sem logs adicionais, criptografado):

```bash
scp .env root@$VPS_HOST:~/toca/.env
```

4. Aplicar permissões e ownership:

```bash
ssh root@$VPS_HOST 'chmod 600 ~/toca/.env && chown root:root ~/toca/.env'
```

5. Apagar a cópia local após o envio:
- Linux:

```bash
shred -u .env
```

- macOS:

```bash
rm -P .env
```

### 3.2 Atualizar um segredo em produção

1. Atualizar o valor no cofre compartilhado (fonte da verdade).
2. Editar diretamente na VPS:

```bash
ssh root@$VPS_HOST 'nano ~/toca/.env'
```

3. Reiniciar apenas o serviço afetado:

```bash
ssh root@$VPS_HOST 'cd ~/toca && docker compose -f docker-compose.prod.yml restart <servico>'
```

### 3.3 Rotação de emergência (vazamento suspeito)

1. Revogar a credencial no provedor (Resend, AbacatePay, etc.).
2. Gerar novos valores para chaves internas quando aplicável:

```bash
openssl rand -base64 32
```

3. Atualizar `~/toca/.env` na VPS conforme § 3.2.
4. Atualizar o cofre compartilhado (fonte da verdade).
5. Se `JWT_SECRET` foi trocado, forçar logout limpando sessões/token store (avisar a equipe antes):

```bash
ssh root@$VPS_HOST 'cd ~/toca && docker compose exec redis redis-cli FLUSHDB'
```

## 4. Prevenção de vazamentos

- Manter `.env.example` atualizado e sem valores reais.
- Garantir que `.env*` e chaves estejam cobertos no `.gitignore`.
- Evitar copiar segredos em issues/PRs/logs; preferir referências (“segredo X rotacionado”) sem valores.

## 5. Checklist de ação imediata

- [ ] Rodar `gh secret list --env production` e remover secrets de aplicação do Environment
- [ ] Consolidar valores atuais de produção em Secure Note do cofre (fonte única)
- [ ] Validar que `~/toca/.env` na VPS está com `chmod 600` e `chown root:root`
- [ ] Mergear a mudança do workflow e acompanhar o primeiro deploy gerenciado até smoke e promoção
- [ ] Confirmar containers, endpoints públicos e estado (`docker compose ps`, logs e `.deploy/current-sha`)
- [ ] Atualizar links cruzados para a nova pasta `operations/` (quando aplicável)
