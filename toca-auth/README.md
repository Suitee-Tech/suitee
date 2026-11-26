# toca-auth

> Microserviço responsável por autenticação, identidade e gestão de usuários, empresas e convites da plataforma Suitee.

## Responsabilidade

O toca-auth é o serviço central de identidade do ecossistema. Ele gerencia o ciclo de vida completo de autenticação: registro, login, OAuth, refresh de token, OTP, recuperação de senha e logout. A validação de JWT é delegada ao Supabase (via JWKS), e o serviço mantém sua própria base de usuários e credenciais em Postgres.

Além da autenticação pura, o serviço cobre a gestão de **empresas (tenants)**: criação, membros, convites, papéis funcionais e grupos. Suporta troca de contexto entre empresas (`switch-context`) e um fluxo de onboarding onde o usuário cria a própria empresa sem papel prévio.

O serviço também expõe endpoints de **LGPD** (direito de acesso e esquecimento), **audit-trail** global de eventos de autenticação, **política de aprovação por valor** (consultada pelo toca-deal), e **preferências** de usuário. Redis é usado para gerenciamento de sessões e blacklist de tokens.

## Endpoints principais

| Método | Rota | Permissão | Descrição |
|--------|------|-----------|-----------|
| `POST` | `/api/v1/auth/register` | Público | Cadastro de nova conta |
| `POST` | `/api/v1/auth/login` | Público | Login com e-mail e senha |
| `POST` | `/api/v1/auth/oauth/login` | Público | Login OAuth |
| `POST` | `/api/v1/auth/refresh` | Público | Renovar access token |
| `POST` | `/api/v1/auth/forgot-password` | Público | Solicitar recuperação de senha |
| `POST` | `/api/v1/auth/reset-password` | Público | Redefinir senha (via sessão de recuperação) |
| `GET` | `/api/v1/auth/invitations/:token` | Público | Consultar convite por token |
| `POST` | `/api/v1/auth/invitations/:token/accept` | Público | Aceitar convite público |
| `POST` | `/api/v1/auth/otp/request` | Público | Solicitar OTP |
| `POST` | `/api/v1/auth/otp/verify` | Público | Verificar OTP |
| `POST` | `/api/v1/auth/portal/refresh` | Público | Renovar token do portal do cliente |
| `GET` | `/api/v1/auth/me` | JWT | Dados do usuário autenticado |
| `PATCH` | `/api/v1/auth/me` | JWT | Atualizar dados próprios |
| `GET` | `/api/v1/auth/companies` | JWT | Listar empresas do usuário |
| `POST` | `/api/v1/auth/switch-context` | JWT | Trocar contexto de empresa |
| `POST` | `/api/v1/auth/logout` | JWT | Logout (invalida token) |
| `POST` | `/api/v1/auth/logout-all` | JWT | Logout de todas as sessões |
| `POST` | `/api/v1/companies` | JWT (não-cliente) | Criar empresa (onboarding) |
| `GET` | `/api/v1/companies/:id/members` | `company:read_members` | Listar membros da empresa |
| `POST` | `/api/v1/companies/:id/invite` | `company:manage_members` | Convidar membro |
| `POST` | `/api/v1/companies/:id/groups` | `company:manage_members` | Criar grupo |
| `GET` | `/api/v1/settings/preferences` | JWT | Preferências do usuário |
| `GET` | `/api/v1/audit-trail` | `system:view_audit_trail` | Audit trail global |
| `GET` | `/api/v1/lgpd/me/data` | JWT | Exportar dados (LGPD Art. 9) |
| `DELETE` | `/api/v1/lgpd/me/account` | JWT | Excluir conta (LGPD Art. 18) |
| `GET` | `/api/v1/auth/internal/tenants/:tenant_id/approval-policy` | Internal Key | Política de aprovação (uso interno) |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PORT` | Não | Porta do serviço (default `8090`) |
| `APP_ENV` | Não | Ambiente (`development`, `production`) |
| `APP_MODE` | Não | Modo Gin (`debug`, `release`) |
| `DATABASE_URI` | Sim | URI de conexão com o Postgres |
| `DATABASE_URI_SERVICE` | Não | URI para pool de serviço (BYPASSRLS; default igual a `DATABASE_URI`) |
| `DATABASE_NAME` | Sim | Nome do banco (`toca_auth`) |
| `LOG_LEVEL` | Não | Nível de log (`debug`, `info`, `warn`, `error`) |
| `LOG_FORMAT` | Não | Formato de log (`json`, `text`) |
| `CORS_ALLOWED_ORIGINS` | Não | Origins CORS permitidas |
| `SUPABASE_URL` | Sim | URL do projeto Supabase |
| `SUPABASE_JWKS_URL` | Sim | URL do JWKS para validação de JWT |
| `SUPABASE_ANON_KEY` | Sim | Chave anônima do Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Sim | Chave de serviço do Supabase |
| `STORAGE_PROVIDER` | Não | Provedor de storage (`supabase`) |
| `INTERNAL_API_KEY` | Sim | Chave compartilhada para rotas internas |
| `REDIS_URI` | Não | URI do Redis para sessões e blacklist de tokens |
| `BCRYPT_COST` | Não | Custo do bcrypt para hash de senhas (default `12`) |
| `FRONTEND_URL` | Não | URL do frontend (para CORS e links de e-mail) |

## Como rodar localmente

```bash
cp env.example .env
make run
```

## Testes

```bash
make test
```

## Dependências externas

- **Supabase** — validação de JWT (JWKS) e gerenciamento de autenticação OAuth
- **PostgreSQL** — armazenamento de contas, credenciais, convites e preferências
- **Redis** — gerenciamento de sessões e blacklist de tokens (revogação em tempo real)
- **RabbitMQ** — publicação de eventos de domínio (ex.: `user.registered`, `invitation.sent`)

## Documentação relacionada

- [`docs/`](../docs/) — documentação geral da plataforma
