# Gestão segura de segredos (VPS, GitHub Actions, Repositório)

Este documento descreve como gerenciar segredos de forma segura na Suitee/TOCA, garantindo que segredos de aplicação não transitem pelo CI e que o arquivo de produção exista apenas na VPS.

> **Contrato atual:** o deploy direto usa `/root/toca/.env.prod`. O job de GitHub Actions que acessava a VPS foi removido até P0-05; o workflow atual faz CI/build de imagens, mas não lê arquivo de ambiente remoto nem altera produção.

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

## 2. GitHub Actions (CI/GHCR, sem deploy remoto)

O workflow `.github/workflows/deploy-hostinger.yml` usa o `GITHUB_TOKEN` efêmero do runner para publicar imagens no GHCR. Não existe atualmente job SSH, referência ao GitHub Environment `production` nem etapa que aplique migrations, faça smoke ou promova uma release na VPS. O `startup_failure` observado continua em P0-05, mas sua resolução isolada não reativa deploy remoto.

### 2.1 Segredos de deploy enquanto o job remoto está ausente

O workflow atual não referencia estes segredos legados:

- `VPS_HOST`
- `VPS_USERNAME`
- `VPS_SSH_PRIVATE_KEY`
- `GHCR_PAT`

Não os cadastre para um job inexistente. Se já estiverem no Environment `production`, audite dependências em outros workflows, remova os que não tiverem consumidor e revogue/rotacione a chave SSH ou PAT correspondente. P0-05 deve definir novamente, com menor privilégio e reviewers, qualquer segredo que um futuro job remoto realmente necessite; não restaure automaticamente o conjunto antigo.

### 2.2 Segredos proibidos (não armazenar no GitHub)
- Qualquer segredo de aplicação ou banco: `JWT_SECRET`, `INTERNAL_API_KEY`, `RABBITMQ_DEFAULT_PASS`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `DATABASE_URI_SERVICE`, `MIGRATION_DATABASE_URI`, `GRAFANA_*`, etc.
- Motivo: o deploy direto executa na VPS e lê o arquivo de ambiente local; não há necessidade de transportar segredos de aplicação pelo Actions.

### 2.3 Auditoria

```bash
gh secret list --env production
# O workflow atual não exige nenhum secret de deploy nesse Environment.
# Investigue cada entrada antes de remover: outro workflow pode ser consumidor.
```

## 3. VPS (produção direta)

O deploy direto lê `/root/toca/.env.prod`, gerenciado manualmente, com modo `600` e ownership `root:root`. O código rejeita symlink, arquivo não regular, owner diferente do usuário efetivo e qualquer bit de leitura/escrita/execução para grupo ou outros. A árvore enviada vem de `git archive` e nenhum `.env` ignorado entra no snapshot. `/root/toca/.env` é legado, não uma segunda fonte de verdade.

Depois de adquirir o lock do ambiente, `scripts/deployment/deploy-environment.sh` copia `.env.prod` uma única vez para um arquivo temporário `0600`. Compose, todas as fases do gate e o rollback automático recebem a mesma cópia; uma rotação concorrente só vale no deploy seguinte. O arquivo é dotenv literal e **não é executado como shell**: o parser lê chaves específicas, rejeita duplicatas relevantes e não avalia `$()`, crases, expansões ou comandos. A cópia temporária é removida no cleanup. O estado de cada release guarda apenas o caminho absoluto do arquivo administrado, nunca seus bytes; um rollback operacional posterior relê esse caminho para usar credenciais já rotacionadas.

`MIGRATION_APPROVAL_SHA` não é segredo e não deve entrar em nenhum `.env` ou cofre. Ela é capturada da sessão do operador antes da leitura do dotenv; uma linha de mesmo nome no arquivo não concede aprovação. Quando há migrations pendentes, o valor efêmero precisa coincidir com a SHA completa do `HEAD`/release.

Não mantenha duas cópias divergentes em `.env` e `.env.prod`. Antes de qualquer retorno do deploy remoto em P0-05, o novo job precisa reutilizar `.env.prod` como dados e o mesmo estado `.deploy/prod`, sem enviar segredos ao runner nem criar um segundo ledger.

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

3. Executar novamente o deploy direto a partir de uma árvore limpa. O pipeline cria um novo snapshot `0600` do dotenv e recria a stack com o valor rotacionado. Se apenas a senha de `MIGRATION_DATABASE_URI` mudou, o binding write-once continua válido porque deriva de usuário, host, porta e database; a URI de serviço também pode girar a senha, mas continua sendo uma role distinta:

```bash
make deploy-prod
```

Não use `. ./.env.prod` ou `source .env.prod`: isso transformaria dados administrados em código shell. Se a urgência exigir uma recriação manual limitada, use `docker compose --env-file .env.prod ... up -d --no-deps --force-recreate <servico>` apenas dentro do procedimento de incidente e registre a divergência operacional.

Trocar host, porta, database ou nome da role DDL muda `.deploy/<ambiente>/migrations/database-target.sha256` e falha fechado. Trate isso como migração de ambiente: preserve o binding antigo, valide o novo alvo/ledger e memberships em janela aprovada e só então faça um rebind documentado. Nunca apague o arquivo apenas para “destravar” um deploy.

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

- [ ] Rodar `gh secret list --env production`, identificar consumidores e remover credenciais legadas sem uso
- [ ] Consolidar valores atuais de produção em Secure Note do cofre (fonte única)
- [x] Validar que `/root/toca/.env.prod` está com `chmod 600` e `chown root:root`
- [x] Confirmar o deploy direto até smoke e promoção
- [x] Remover do workflow o job de deploy remoto que não implementava o gate atual
- [ ] Corrigir o `startup_failure` e concluir P0-05; só então projetar um job remoto sobre o mesmo protocolo e estado do deploy direto
- [x] Confirmar containers, endpoints públicos e estado em `.deploy/prod/state/current-sha`
- [ ] Atualizar links cruzados para a nova pasta `operations/` (quando aplicável)
