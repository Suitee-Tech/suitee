# Migração Completa para Supabase (Auth + Postgres + Storage)

Este documento centraliza as diretrizes, comandos e validações para a migração da infraestrutura (Autenticação, Banco de Dados e Storage) para o Supabase. Todo o processo deve seguir rigorosos padrões técnicos, com validação e revisão por pares (Peer Review).

## 1. Visão Geral e Arquitetura
- **Objetivo**: Migrar a autenticação (JWT HS256), o banco de dados (MongoDB) e o armazenamento de arquivos para o ecossistema Supabase.
- **Componentes Afetados**:
  - **Auth**: Substituição progressiva do fluxo legado (JWT HS256 emitido internamente) por validação RS256 do Supabase Auth (via JWKS) no Middleware.
  - **Banco de Dados**: Migração do MongoDB para PostgreSQL no Supabase, adotando um modelo Multi-Tenant com isolamento estrito via RLS (Row Level Security).
  - **Storage**: Substituição de storage genérico por Supabase Storage com upload multipart pelo backend (Go).

### 1.1. Estado atual no repositório (importante)
- O Middleware já valida tokens RS256 via JWKS (Supabase) quando o JWKS está configurado e mantém fallback HS256 quando `JWT_SECRET` está presente.
- Ainda existem pontos do sistema que emitem tokens HS256 (modo legado). A migração completa exige descomissionar a emissão interna e migrar os clientes para autenticar diretamente via Supabase Auth.
- A aplicação lê conexão do banco via `DATABASE_URI` (Postgres) e não via `SUPABASE_DB_URL` (esta variável pode existir apenas como convenção/alias em infra).
- Já existe implementação de Supabase Storage no backend e ela é ativada via `STORAGE_PROVIDER=supabase`.

---

## 2. Checklist de Pré-migração (Histórico)
- [x] **Projeto Supabase**: Criar projeto e obter as credenciais.
- [x] **Acesso ao Banco**: Garantir permissões de DDL no PostgreSQL.
- [x] **Configuração de Ambiente**: Definir as variáveis necessárias.
- [x] **Revisão de Dependências (Go)**: Instalar pacotes para PostgreSQL e validação JWT.
- [x] **MongoDB**: Dependências do MongoDB foram removidas com sucesso de todos os módulos.

---

## 3. Tratamento de Dependências (Histórico)
As dependências do driver oficial do MongoDB (`go.mongodb.org/mongo-driver`) foram removidas de todos os módulos. O sistema agora opera exclusivamente com PostgreSQL.

Pacotes instalados e em uso:
```bash
# Driver e Toolkit PostgreSQL (pool de conexões)
go get github.com/jackc/pgx/v5
go get github.com/jmoiron/sqlx

# Validação de JWT RS256 e Chaves Públicas (JWKS)
go get github.com/MicahParks/keyfunc/v2
go get github.com/golang-jwt/jwt/v5
```

---

## 4. Configurações de Ambiente
Adicione as seguintes variáveis aos arquivos `.env` e gerenciadores de secrets da nuvem:

Observação (Postgres): o schema `auth` é reservado pelo Supabase. As tabelas internas do serviço `toca-auth` são criadas no schema `toca_auth`.

```env
# Obrigatórias no backend
INTERNAL_API_KEY=...

# Auth
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
SUPABASE_JWKS_URL=${SUPABASE_URL}/auth/v1/.well-known/jwks.json

# Banco de dados (usado pela aplicação)
DATABASE_URI=postgres://postgres.[project-ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres?pgbouncer=true
DATABASE_URI_SERVICE=postgres://postgres.[project-ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres?pgbouncer=true

# Storage
STORAGE_PROVIDER=supabase

# Cliente (Web/Mobile)
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```
**Atenção (Segurança)**: A `SUPABASE_SERVICE_ROLE_KEY` possui privilégios para ignorar o RLS. Ela deve ser mantida estritamente no backend e nunca exposta em aplicações clientes (Web/Mobile).

Observação: O JWT interno via HS256 (`JWT_SECRET`) foi completamente removido e não é mais suportado.

---

## 5. Scripts de Backup e Restore

### 5.1. Backup da Origem (MongoDB)
Antes de iniciar qualquer script ETL de migração de dados, crie um snapshot de segurança:
```bash
# Executar em ambiente seguro com acesso à rede do cluster Mongo
mongodump --uri="mongodb+srv://user:pass@cluster.mongodb.net/toca_db" \
  --out=/backups/mongo_toca_pre_migracao_$(date +%F) \
  --gzip
```

### 5.2. Backup e Restore no Destino (PostgreSQL Supabase)
Scripts úteis para realizar dumps e restores de segurança no Supabase durante a janela de testes e pós-migração:
```bash
# Backup completo do schema e dados (Postgres)
pg_dump --clean --if-exists --quote-all-identifiers \
  -h aws-0-[region].pooler.supabase.com -p 5432 \
  -U postgres.[project-ref] -d postgres \
  -F c -f /backups/postgres_toca_$(date +%F).dump

# Restore do Postgres (usado em rollbacks ou ambientes de staging)
pg_restore --clean --if-exists --no-owner --no-privileges \
  -h aws-0-[region].pooler.supabase.com -p 5432 \
  -U postgres.[project-ref] -d postgres \
  /backups/postgres_toca_$(date +%F).dump
```

---

## 6. Comandos SQL Necessários e Etapas Detalhadas

### 6.1. Schemas e Padrão Multi-Tenant
Para reduzir colisões de nomes e isolar contextos delimitados, crie schemas segregados:

```sql
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS crm;
CREATE SCHEMA IF NOT EXISTS comm;
```

### 6.2. Criação de Tabelas (Exemplo Piloto: Propriedades)
Todas as tabelas multi-tenant devem conter a coluna `tenant_id` e seguir um padrão rigoroso.

```sql
CREATE TABLE core.properties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    title VARCHAR(255) NOT NULL,
    price DECIMAL(15,2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ -- Para Soft Deletes
);

-- Índices de performance baseados em consultas por tenant
CREATE INDEX idx_properties_tenant_id ON core.properties(tenant_id);
```

### 6.3. Políticas de Segurança em Nível de Linha (RLS)
O `tenant_id` será injetado e lido do token JWT através da claim customizada `app_metadata.tenant_id`.

```sql
-- Ativar RLS na tabela
ALTER TABLE core.properties ENABLE ROW LEVEL SECURITY;

-- Política de Leitura (Select)
CREATE POLICY "tenant_isolation_select" ON core.properties
FOR SELECT USING (
  tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid)
);

-- Política de Modificação (Insert, Update, Delete)
CREATE POLICY "tenant_isolation_modify" ON core.properties
FOR ALL USING (
  tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid)
) WITH CHECK (
  tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid)
);
```

### 6.4. Configuração do Storage (Supabase)
Os Buckets devem ser criados e configurados para suportar o isolamento Multi-Tenant.
```sql
-- Criar buckets Públicos e Privados
INSERT INTO storage.buckets (id, name, public) 
VALUES 
  ('toca-avatars', 'toca-avatars', true),
  ('toca-logos', 'toca-logos', true),
  ('toca-property-images', 'toca-property-images', true),
  ('toca-documents', 'toca-documents', false),
  ('toca-message-attachments', 'toca-message-attachments', false);

-- Criar RLS no Storage para os Buckets Privados (Ex: toca-documents)
-- Apenas o dono do tenant_id (pasta raiz do bucket) pode acessar o arquivo
CREATE POLICY "Tenant isolation for documents"
ON storage.objects FOR ALL USING (
  bucket_id = 'toca-documents' AND
  (storage.foldername(name))[1] = (auth.jwt() -> 'app_metadata' ->> 'tenant_id')
);
```
*(O caminho real de salvamento dos arquivos seguirá o padrão: `{tenant_id}/{dominio}/{uuid}.{ext}`)*.

---

## 7. Validação de Dados Migrados e Testes

### 7.1. Validação de Integridade (Sanity Checks de Dados)
Após o fim dos scripts de ETL para migrar os dados do Mongo para o Postgres:
1. **Contagem de Registros**: O total de registros não deletados no MongoDB deve ser idêntico à contagem SQL.
   ```sql
   SELECT COUNT(*) FROM core.properties WHERE deleted_at IS NULL;
   ```
2. **Checagem de Órfãos e Integridade do Isolamento**:
   ```sql
   -- Validar se existem registros inseridos acidentalmente sem tenant
   SELECT COUNT(*) FROM core.properties WHERE tenant_id IS NULL; -- DEVE retornar 0
   ```

### 7.2. Testes de Validação no Backend (Go)
É obrigatório incluir testes automatizados (Unit/Integration Tests) garantindo que as policies e injeções de contexto funcionam corretamente.
```go
func TestRLS_TenantIsolation(t *testing.T) {
    // 1. Simular login gerando um token do Tenant A
    tokenA := generateMockSupabaseToken(tenantA_ID)
    
    // 2. Inserir um registro pertencente ao Tenant A
    repo := postgres.NewPropertyRepository(db)
    ctxA := context.WithValue(context.Background(), "tenant_id", tenantA_ID)
    err := repo.Create(ctxA, &Property{Title: "Casa de Praia", Price: 500000})
    assert.NoError(t, err)

    // 3. Tentar listar com o contexto do Tenant B
    ctxB := context.WithValue(context.Background(), "tenant_id", tenantB_ID)
    props, err := repo.List(ctxB)
    
    // 4. Validação do teste
    assert.NoError(t, err)
    assert.Empty(t, props, "FALHA CRÍTICA: Tenant B acessou propriedades do Tenant A")
}
```

---

## 8. Rollback Procedures
Caso a migração apresente falhas críticas em produção (ex: degradação severa de performance ou quebra de isolamento):

1. **Reversão do Tráfego (Frontend/DNS)**:
   - Se aplicável, apontar imediatamente o frontend ou os load balancers de volta para o cluster/versão da API legada.
2. **Reversão de Configuração (Backend)**:
   - Desativar a flag de migração (`USE_SUPABASE=false`).
   - Restaurar as variáveis originais de JWT (`JWT_SECRET`).
   - Reverter as implementações de injeção de dependência para voltar a instanciar os Repositórios do MongoDB.
3. **Tratamento de Dados Gravados**:
   - Caso novos dados tenham sido escritos no Postgres, utilizar a estratégia predefinida de ETL reverso para o Mongo, ou notificar usuários sobre a perda da janela de transação se o downtime permitir.
   - Restaurar o MongoDB com o `mongorestore` apenas se o banco de origem tiver sido corrompido (caso contrário, a origem permanece intocada atuando como backup vivo).
4. **Comunicação de Incidente**:
   - Disparar comunicado interno para stakeholders detalhando a causa raiz, os impactos e o cancelamento provisório da migração.

---

## 9. Checklist de Pós-migração
- [ ] **Monitoramento de Erros e Logs**: Checar APM (Sentry, Datadog) para spikes de HTTP 500 e falhas específicas de RLS no DB (Erro Postgres: `42501 Insufficient Privilege`).
- [ ] **Verificação Funcional de Storage**: Realizar fluxo completo de upload e download de anexo em bucket privado para garantir o funcionamento das *Signed URLs*.
- [ ] **Validação de Token (Auth)**: Assegurar que os tokens RS256 do Supabase estão sendo cacheados localmente pelo `kid` para evitar gargalos de rate-limit no JWKS endpoint.
- [x] **Descomissionamento Progressivo (Day 2)**:
  - Desligar Jobs/Cron atrelados ao MongoDB.
  - Remover dependências do Mongo (`go.mongodb.org`) e deletar os arquivos e interfaces antigas no código. *(As dependências do driver oficial do MongoDB foram removidas com sucesso).*
  - Excluir instâncias e clusters do MongoDB (após período seguro de estabilidade, ex: 15-30 dias).

---

## 10. Casos de Uso Práticos (Exemplos)

### 10.1. Autenticação: Fluxo Frontend → Backend
**Antes da Migração**: O usuário enviava as credenciais diretamente, e o backend em Go validava o hash, gerava o token HS256 e o retornava.
**Após Migração**:
1. O cliente (React/Mobile) autentica diretamente via SDK do Supabase: `supabase.auth.signInWithPassword({ email, password })`.
2. O cliente extrai a sessão e envia o `access_token` no header `Authorization: Bearer <token>` em todas as requisições para a API em Go.
3. O Backend Go intercepta a requisição (Middleware), faz o download/cache do JWKS, valida a assinatura criptográfica RS256 e extrai o `app_metadata.tenant_id`.
4. O Middleware injeta o `tenant_id` e o `account_id` no `context.Context` (`c.Set("tenant_id", tenantID)`), permitindo que a camada de repositório opere com segurança.

### 10.2. Acesso ao Banco de Dados (Repositório Go)
Para substituir um repositório MongoDB por PostgreSQL, a implementação em Go utilizará transações explícitas e garantirá que o `tenant_id` sempre faça parte da query quando o RLS não puder ser usado implicitamente (ex: usando `pgxpool`).

```go
// arquivo: toca-core/internal/repository/property_postgres.go
func (r *PropertyPostgresRepo) Create(ctx context.Context, p *domain.Property) error {
    // 1. Extração segura do contexto (injetada pelo middleware validado)
    tenantID, ok := ctx.Value("tenant_id").(string)
    if !ok || tenantID == "" {
        return errors.New("unauthorized: tenant_id ausente no contexto")
    }
    
    // 2. Query com isolamento explícito de tenant_id
    query := `
        INSERT INTO core.properties (tenant_id, title, price) 
        VALUES ($1, $2, $3) RETURNING id, created_at
    `
    
    // 3. Execução no banco via pool de conexões (pgx)
    err := r.db.QueryRow(ctx, query, tenantID, p.Title, p.Price).Scan(&p.ID, &p.CreatedAt)
    if err != nil {
        return fmt.Errorf("erro ao inserir propriedade: %w", err)
    }
    
    return nil
}
```
*Peer Review Note: Sempre revise se os métodos dos repositórios validam a presença do `tenant_id` e se ele está atrelado às chaves transacionais para evitar acessos cruzados acidentais.*
