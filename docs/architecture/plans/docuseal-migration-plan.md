# Migração Clicksign → DocuSeal self-hosted

> **Status:** NO-GO para o DocuSeal como substituto do Clicksign. ICP-Brasil e multi-tenant são requisitos eliminatórios; o restante deste documento fica como análise histórica e base para uma eventual avaliação futura.
**Data:** 12/11/2026
**Escopo:** `toca-signature`, `toca-deal`, `toka` (painel e portal), banco `signature`, gateway, Docker/deploy.

## 0. Decisão revisada (12/11/2026)

Os requisitos **ICP-Brasil** e **multi-tenant** são eliminatórios. Com eles, a
migração para o DocuSeal open source **não deve prosseguir**:

- o DocuSeal não oferece, no núcleo open source, assinatura com certificado
  ICP-Brasil/assinatura qualificada;
- selfie, documento oficial e WhatsApp não têm equivalente nativo;
- embedded signing, SMS, HTML API, field tags e white-label são recursos Pro;
- a API key e os webhooks são de conta/instalação; não há escopo de tenant
  documentado. Rodar uma instância por tenant é possível, mas transforma o
  DocuSeal em infraestrutura dedicada e não resolve o ICP-Brasil.

**Decisão:** manter o Clicksign como provider de assinatura enquanto não houver
uma alternativa que atenda, de forma comprovada, aos dois requisitos. O
Clicksign já é o baseline do código, tem credenciais por tenant e oferece
ICP-Brasil (nuvem ou token).

### Alternativas a avaliar

| Alternativa | ICP-Brasil | Multi-tenant | Observação |
|---|---|---|---|
| **Clicksign (atual)** | Sim, nuvem/token | Credencial por tenant no nosso desenho | Menor risco; mantém o código atual |
| **LibreSign (self-hosted, Nextcloud)** | Sim, SES/AES/QES e ICP-Brasil | Por instância Nextcloud/contas; validar isolamento | Candidato open source para PoC; não é plug-and-play |
| **Lacuna Rest PKI Core / PKI Express** | Sim, motor de assinatura | Não é um e-sign completo; multi-tenant é responsabilidade nossa | Usar como componente de um serviço próprio |
| **Outro provider gerenciado com ICP** | Validar contrato | Validar isolamento por conta | RFP: D4Sign, Bird ID etc.; não assumir paridade |

### Gates antes de retomar qualquer migração

1. **G-ICP:** política de assinatura por tipo de contrato; certificado A1/A3,
   carimbo de tempo, validação e evidências.
2. **G-Tenant:** API key, webhook, storage, logs e documentos isolados por
   tenant; teste negativo de acesso cruzado.
3. **G-Produto:** embedded, SMS, selfie, WhatsApp, white-label e adicionar
   signatário precisam ter equivalente ou decisão explícita de remoção.
4. **G-Operação:** cancelamento invalida o link; SLA, backup, restore e
   retenção de evidências.

Enquanto os quatro gates não estiverem verdes, **não migrar**.

## 1. Resumo executivo

O DocuSeal é tecnicamente adequado para assinatura eletrônica por link/e-mail,
com API REST, webhooks assinados, trilha de auditoria e armazenamento
self-hosted. Ele **não é um substituto direto** do Clicksign em todos os fluxos
atuais:

- o Clicksign oferece métodos que o DocuSeal open source não oferece de forma
  equivalente: WhatsApp, selfie, documento oficial e ICP-Brasil;
- a assinatura embarcada, SMS, HTML API, field tags e white-label são recursos
  **Pro** do DocuSeal;
- o DocuSeal self-hosted é uma conta/instalação, enquanto o Clicksign atual é
  configurado **por tenant**;
- o DocuSeal exige campos de assinatura posicionados no PDF, enquanto o fluxo
  atual assina o documento inteiro via requisitos do Clicksign.

**Recomendação:** migração **condicional e incremental**, com adaptador de
provider, feature flag por tenant e Clicksign mantido como fallback. Começar
por contratos com assinatura eletrônica simples por e-mail, em um tenant piloto.
Não desligar o Clicksign até que validade jurídica, isolamento multi-tenant,
cancelamento, adição de signatário e assinatura embarcada estejam resolvidos.

## 2. Arquitetura atual (inventário)

### 2.1 Fluxo

```text
toca-deal
  └─ publica signature.requested
       └─ toca-signature
            ├─ busca contrato e signatários no toca-deal
            ├─ renderiza HTML → PDF (Gotenberg)
            ├─ cria envelope/documentos/signatários/requisitos na Clicksign
            ├─ ativa e notifica
            └─ persiste signature.envelopes + outbox

Clicksign
  └─ POST /webhooks/clicksign (HMAC + IP allowlist)
       └─ toca-signature atualiza envelope/signers
            └─ publica signature.*
                 └─ toca-deal atualiza contrato e PDF assinado
```

### 2.2 Pontos de acoplamento

| Arquivo | Responsabilidade atual |
|---|---|
| `toca-signature/internal/clicksign/client.go` | Interface `API` e chamadas JSON:API v3 |
| `toca-signature/internal/service/envelope_service.go` | Pipeline de criação, requisitos, ativação, cancelamento, reenvio, edição, adição de signer e reconcile |
| `toca-signature/internal/service/webhook_service.go` | Tradução dos eventos Clicksign para o estado local e eventos de domínio |
| `toca-signature/internal/api/v1/handlers/webhook_handler.go` | HMAC `Content-Hmac`, allowlist de IP, persistência do body bruto |
| `toca-signature/internal/domain/credential` | Credenciais por tenant ou fallback global |
| `toca-signature/internal/repository/envelope_postgres.go` | Persistência e lookup por `external_envelope_id`/document key |
| `pkg/events/contracts/signature_events.go` | Contratos `signature.requested`, `signer_*`, `envelope_*`, `refused`, `expired` |
| `toca-deal/internal/services/contract_service.go` | Publica `signature.requested` e grava `signature_provider` |
| `toka/src/shared/components/signature/ClicksignWidget.tsx` | Widget embarcado Clicksign (CDN) |
| `toka/src/apps/portal/pages/PortalDealDetail.tsx` | Assinatura no portal do cliente |
| `gateway/internal/handlers/signature.go` | Proxy público `/webhooks/clicksign` |
| `supabase/migrations/20261003120000_clicksign_tenant_credentials.sql` | Credenciais Clicksign por tenant + rotação |

### 2.3 Banco e eventos

- `signature.envelopes`: `external_envelope_id`, `environment`, `status`,
  `metadata`, `kind`; índice único ativo por `(contract_id, kind)`.
- `signature.webhook_events`: body bruto, assinatura, IP, processamento.
- `signature.clicksign_credentials` e `..._rotations`: credenciais por tenant,
  criptografadas com AES-256-GCM; fallback por env.
- Eventos publicados: `signature.envelope_started`, `signer_viewed`,
  `signer_signed`, `envelope_finished`, `refused`, `expired`.
- Toda a escrita de webhook/reconcile usa transação service-role + outbox;
  a RLS continua protegendo o pool de aplicação.

## 3. O que o DocuSeal oferece

- Self-hosted via Docker (imagem `docuseal/docuseal`), SQLite por padrão ou
  PostgreSQL/MySQL via `DATABASE_URL`.
- API REST com autenticação `X-Auth-Token`.
- Criação de submissão a partir de PDF/DOCX/HTML; no PDF é possível declarar
  campos com `fields`/`areas` (assinatura, data, texto etc.).
- Múltiplos submitters, ordem de assinatura (`order`), prazo (`expire_at`),
  e-mail/SMS, 2FA por e-mail/telefone.
- Webhooks `form.viewed`, `form.started`, `form.completed`, `form.declined`,
  `submission.created`, `submission.completed`, `submission.expired`,
  `submission.archived`, além de eventos de template.
- `combined_document_url` e `audit_log_url` na submissão concluída.
- Assinatura HMAC dos webhooks no header `X-Docuseal-Signature`, no formato
  `timestamp.hmac_sha256` sobre `timestamp.body`, com tolerância de 5 minutos.
- Armazenamento local ou S3/Google/Azure; SMTP configurável.
- Licença AGPLv3 com termos adicionais de atribuição em interfaces.

## 4. Lacunas e decisões obrigatórias

### 4.1 Matriz de compatibilidade

| Recurso atual | DocuSeal open source/self-hosted | Decisão |
|---|---|---|
| Link/e-mail de assinatura | Sim | Migra |
| 2FA por e-mail | Verificar na versão instalada | Teste obrigatório |
| SMS | Pro | Licença ou manter Clicksign |
| WhatsApp | Não há suporte nativo equivalente | Manter Clicksign ou remover do produto |
| Selfie | Não documentado no núcleo | Manter Clicksign |
| Selfie + documento | Não documentado no núcleo | Manter Clicksign |
| ICP-Brasil / assinatura qualificada | Não documentado | **Não migrar** sem parecer jurídico e provider qualificado |
| Assinatura embarcada no painel/portal | Pro | Licença Pro ou abrir link em nova aba |
| White-label/logo | Pro | Licença Pro ou aceitar atribuição DocuSeal |
| HTML API/field tags | Pro | Evitar; usar PDF + fields |
| Ordem de signatários | Sim (`order`) | Migra |
| Múltiplos documentos/anexos | Sim (`documents`) | Migra |
| Cancelamento | `DELETE /submissions/{id}` arquiva | **Spike:** confirmar invalidação do link |
| Adicionar signatário após criação | Não há endpoint claro para adicionar submitter | **Gap:** manter Clicksign ou recriar submissão |
| Editar signatário | `PUT /submitters/{id}` | Migra com restrições |

### 4.2 Decisão multi-tenant

O Clicksign atual tem credencial por tenant. No DocuSeal self-hosted, a API key
é de usuário/conta e não há escopo de tenant documentado; os webhooks também
são por conta/instalação.

Opções:

1. **Instância compartilhada (mais simples):** um DocuSeal, uma API key, todos
   os tenants. Isolamento apenas no `toca-signature` por `external_id`,
   `metadata` e RLS. Menor custo operacional, maior blast radius e commingling
   de documentos. Exige aprovação de segurança/LGPD.
2. **Instância por tenant (mais forte):** um banco/volume/container e uma API
   key por tenant; `provider_credentials` já suporta `base_url` por tenant.
   Melhor isolamento, porém provisionamento, upgrade e backup por tenant.
3. **Híbrido (recomendado para o piloto):** DocuSeal compartilhado somente para
   um tenant piloto de baixo risco; Clicksign permanece para os demais e para
   ICP-Brasil/selfie/WhatsApp.

O plano de dados deve ser desenhado para a opção 2 mesmo que o piloto use a 1:
`provider_credentials` com `(tenant_id, provider)`, `base_url`, API key e
webhook secret criptografados.

### 4.3 Validade jurídica

- O DocuSeal produz assinatura eletrônica, PDF assinado e trilha de auditoria;
  isso **não equivale automaticamente** a assinatura avançada/qualificada com
  certificado ICP-Brasil.
- A aceitação depende do tipo de contrato, do consentimento das partes e da
  evidência preservada (MP 2.200-2/2001, LGPD e política contratual).
- Antes do go-live: parecer jurídico por tipo de contrato, matriz de risco e
  definição de quais fluxos continuam no Clicksign.
- Preservar PDF final + audit log + hash + recibos; não depender apenas de URL
  temporária do provider.

## 5. Arquitetura-alvo

### 5.1 Provider abstraction

Criar uma camada neutra em `toca-signature/internal/signature` (nome
provisório):

```go
type Provider interface {
    Name() string
    Create(ctx context.Context, tenantID string, req CreateRequest) (*RemoteEnvelope, error)
    Get(ctx context.Context, tenantID, externalID string) (*RemoteEnvelope, error)
    ListSigners(ctx context.Context, tenantID, externalID string) ([]RemoteSigner, error)
    ListDocuments(ctx context.Context, tenantID, externalID string) ([]RemoteDocument, error)
    UpdateSigner(ctx context.Context, tenantID, externalID, signerID string, req UpdateSignerRequest) (*RemoteSigner, error)
    Resend(ctx context.Context, tenantID, externalID, signerID string) error
    Cancel(ctx context.Context, tenantID, externalID string) error
}
```

- `clicksign` continua existindo e é encapsulado por um adapter que preserva o
  comportamento atual.
- `docuseal` implementa a mesma interface.
- O `EnvelopeService` deixa de falar JSON:API diretamente; a orquestração
  (buscar contrato, renderizar PDF, persistir, publicar eventos) fica neutra.
- Webhooks usam um `ProviderEvent` neutro:

```go
type ProviderEvent struct {
    Provider      string
    Type          EventType // viewed, signed, refused, finished, expired, canceled
    ExternalID    string
    SignerID      string
    OccurredAt    time.Time
    DocumentURL   string
    AuditLogURL   string
    Raw           []byte
    DeliveryID    string
}
```

O `WebhookService` atual pode ser preservado recebendo eventos já normalizados,
reduzindo o risco de reescrever a máquina de estados.

### 5.2 Seleção de provider

- `SignatureEnvelope.Provider` (`clicksign` | `docuseal`) por envelope.
- `Contract.SignatureProvider` deixa de ser hardcoded em `toca-deal`.
- `signature.requested` ganha `provider` opcional; se vazio, o `toca-signature`
  resolve a configuração do tenant.
- Feature flag:
  - `SIGNATURE_PROVIDER_DEFAULT=clicksign`;
  - `SIGNATURE_DOCUSEAL_ENABLED=false`;
  - allowlist de tenants (`SIGNATURE_DOCUSEAL_TENANTS` ou tabela de config).
- Nenhuma troca automática de provider para envelope já criado.

### 5.3 Pipeline DocuSeal

1. Resolver credenciais do tenant e provider.
2. Buscar contrato/signatários no `toca-deal`.
3. Renderizar PDF do contrato e anexos com o renderer atual.
4. Gerar uma **página de assinaturas** determinística (A4) com blocos por
   signatário e metadados (nome, papel, data).
5. Calcular as áreas normalizadas (`x`, `y`, `w`, `h`, `page`) dos campos
   `signature` e `date` nessa página.
6. Persistir o envelope local em `PENDING` com um `provider_request_id`
   (UUID) antes da chamada externa, para tolerar webhook que chegue antes do
   `external_id`.
7. Chamar `POST /api/submissions/pdf`:

   ```json
   {
     "name": "Contrato <id>",
     "send_email": true,
     "submitters_order": "preserved",
     "expire_at": "<deadline>",
     "variables": {
       "tenant_id": "<tenant>",
       "contract_id": "<contract>",
       "envelope_id": "<nosso id>",
       "kind": "contract"
     },
     "message": { "subject": "...", "body": "..." },
     "documents": [
       {
         "name": "contrato.pdf",
         "file": "<base64>",
         "fields": [
           {
             "name": "signature_<signer_id>",
             "type": "signature",
             "role": "signer_1",
             "required": true,
             "areas": [{ "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.06, "page": 3 }]
           }
         ]
       }
     ],
     "submitters": [
       {
         "name": "Ana",
         "email": "ana@example.com",
         "role": "signer_1",
         "external_id": "<nosso signer id>",
         "order": 0,
         "send_email": true
       }
     ]
   }
   ```

8. Persistir `external_envelope_id = submission.id`, IDs de submitters,
   `embed_src`/URL de assinatura e status `RUNNING`.
9. Publicar `signature.envelope_started` (ou usar `submission.created` como
   confirmação) e deixar e-mail/2FA a cargo do DocuSeal.

Observações:

- Usar **PDF + fields**, não HTML API/field tags (Pro).
- Um papel por signatário (`signer_1`, `witness_1`) para evitar colisão de
  campos de mesma role.
- `Group` atual vira `order`; mesmo grupo = mesmo `order` (paralelo). Sem grupo
  = todos com `order: 0` e `submitters_order: "preserved"` ou `"random"`,
  conforme o comportamento atual desejado.
- A página de assinaturas evita depender de templates DocuSeal e preserva o
  contrato como fonte da verdade.

### 5.4 Webhooks

- Novo endpoint público `POST /webhooks/docuseal` no `toca-signature` e rota
  correspondente no gateway.
- Verificar `X-Docuseal-Signature`:
  - header `timestamp.hmac`;
  - HMAC-SHA256 de `timestamp + "." + rawBody` com o secret do webhook;
  - tolerância de 5 minutos;
  - rejeitar replay por cache de `(event_uuid/timestamp + hash)`.
- Persistir o body bruto em `signature.webhook_events` antes de validar o
  domínio; ack 200 para eventos desconhecidos, para evitar retry infinito.
- Resolver o envelope por `submission.id`; fallback para
  `variables.envelope_id`/`external_id` em caso de corrida.
- Nunca confiar em `tenant_id` do corpo; resolver pelo envelope local.
- DocuSeal reentrega webhooks com backoff; a idempotência deve usar o ID do
  evento/submissão e o hash do body.

## 6. Banco e migração de dados

### 6.1 Migrações aditivas

```sql
ALTER TABLE signature.envelopes
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'clicksign';

ALTER TABLE signature.webhook_events
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'clicksign';

CREATE INDEX IF NOT EXISTS idx_signature_envelopes_provider_external
  ON signature.envelopes (provider, external_envelope_id)
  WHERE external_envelope_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS signature.provider_credentials (
  tenant_id UUID NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('clicksign','docuseal')),
  base_url TEXT NOT NULL,
  api_key_encrypted TEXT NOT NULL,
  webhook_secret_encrypted TEXT NULL,
  environment TEXT NOT NULL DEFAULT 'production',
  auth_scheme TEXT NOT NULL DEFAULT 'bearer',
  config JSONB NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL,
  PRIMARY KEY (tenant_id, provider)
);

CREATE TABLE IF NOT EXISTS signature.provider_credential_rotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  provider TEXT NOT NULL,
  revision INTEGER NOT NULL,
  rotated_by TEXT NOT NULL,
  note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

- Manter `signature.clicksign_credentials` para rollback e leitura legada.
- Backfill: envelopes/webhooks antigos ficam `clicksign` pelo default.
- RLS nas novas tabelas com o mesmo predicado por tenant; escrita de credencial
  pelo pool de aplicação autenticado, leitura pelo provider.
- `metadata` do envelope guarda `audit_log_url`, `signed_document_url`,
  `provider_request_id`, `submitter_ids` e `provider_status` sem exigir novas
  colunas para cada URL.

### 6.2 Modelo de domínio

Adicionar campos genéricos, preservando os campos Clicksign para
compatibilidade durante a transição:

```text
Provider             string     `json:"provider"`
ProviderSignerID     string     `json:"provider_signer_id,omitempty"`
ProviderDocumentID   string     `json:"provider_document_id,omitempty"`
ProviderAuditLogURL  string     `json:"provider_audit_log_url,omitempty"`
```

- Manter `clicksign_signer_key`/`clicksign_document_key` como aliases legados
  no JSON por pelo menos uma release; a UI nova usa os campos genéricos.
- `external_envelope_id` passa a ser o `submission.id` no DocuSeal.
- `environment` continua genérico (`sandbox`/`production`).

### 6.3 Sem migração de documentos históricos

Não copiar PDFs/assinaturas antigas para o DocuSeal. Envelopes existentes
continuam no Clicksign até terminar. O DocuSeal só recebe novos envelopes.
Isso reduz risco jurídico e evita reescrita de evidências.

## 7. Mapeamento de estados e eventos

| Evento DocuSeal | Estado local | Evento publicado |
|---|---|---|
| `submission.created` | `RUNNING` (após envio) | `signature.envelope_started` (uma vez) |
| `form.viewed` | Signer `VIEWED` | `signature.signer_viewed` |
| `form.started` | Signer `VIEWED`/em andamento | `signature.signer_viewed` (dedup) |
| `form.completed` | Signer `SIGNED`; se todos, `PARTIALLY_SIGNED`/`FINISHED` | `signature.signer_signed`; `envelope_finished` só na conclusão |
| `submission.completed` | `FINISHED` | `signature.envelope_finished` (dedup) |
| `form.declined` | Signer/envelope `REFUSED` | `signature.refused` |
| `submission.expired` | `EXPIRED` | `signature.expired` |
| `submission.archived` | `CANCELED` (se originado por nós) | `signature.refused`/cancelamento |
| Webhook duplicado | sem mudança | dedup por event ID/hash |

Cuidados:

- `form.completed` e `submission.completed` podem chegar fora de ordem; o
  estado final deve ser derivado da submissão + submitters em reconcile.
- O `evidence_url`/`audit_log_url` deve ser persistido no envelope e enviado no
  evento de conclusão.
- O PDF assinado deve ser baixado e armazenado no nosso storage, não apenas
  referenciado por URL.

## 8. API pública e frontend

### 8.1 Backend

- `GET /api/v1/signature/envelopes/by-contract/:contractId` retorna `provider`,
  `provider_signer_id`, `signing_url`/`embed_src` e URLs de evidência.
- `POST /api/v1/signature/envelopes/:id/resend` e `PATCH signers` traduzem para
  `PUT /submitters/{id}` no DocuSeal.
- `POST /cancel`: implementar apenas após o spike de invalidação do link.
- `POST /add signer`: escondido/indisponível no DocuSeal enquanto não houver
  endpoint equivalente; não simular com um segundo envelope silencioso.
- `GET /signature/config` retorna provider ativo e capacidades (embedded,
  authMethods) para a UI.
- Credenciais: endpoint genérico
  `/signature/admin/providers/:provider/credentials` (mantendo o endpoint
  Clicksign antigo durante a transição).

### 8.2 Frontend

- Criar `SignatureWidget` provider-aware; manter `ClicksignWidget` atrás de
  `provider === "clicksign"`.
- DocuSeal:
  - se houver licença Pro: usar `embed_src`/SDK React oficial;
  - sem Pro: abrir link de assinatura em nova aba e exibir status/retorno.
- Substituir textos “Clicksign” por “assinatura” ou nome do provider.
- `SendForSignatureModal`: desabilitar/ocultar auth methods não suportadas
  pelo provider, com mensagem clara; não permitir selecionar selfie/ICP-Brasil
  e depois falhar no backend.
- Portal do cliente (`PortalDealDetail`) deve usar o mesmo componente.
- `toca-deal`: `SignatureProvider` deve refletir o provider escolhido, não
  `"clicksign"` hardcoded; ao regenerar contrato, limpar provider/envelope.

## 9. Infraestrutura

### 9.1 Serviço

- `docuseal` (imagem oficial), PostgreSQL dedicado (`docuseal`), volume
  persistente ou S3/MinIO; nunca SQLite em produção.
- `SECRET_KEY_BASE` forte e persistente; rotação documentada.
- `DATABASE_URL`, `HOST`, `FORCE_SSL`, SMTP (`SMTP_ADDRESS`, `SMTP_PORT`,
  `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_AUTHENTICATION`),
  storage S3.
- Reverse proxy com TLS; host público de assinatura, por exemplo
  `assinatura.suitee.com.br`.
- Painel administrativo do DocuSeal restrito a VPN/allowlist; API e webhook
  com rede controlada.
- Health check `/up`; backup do Postgres + arquivos; teste de restore.
- Monitoramento: disponibilidade, latência da API, fila/retries de webhook,
  espaço em disco, erros 5xx.

### 9.2 Local

Adicionar ao compose local um perfil `docuseal` com DocuSeal + Postgres e
SMTP apontando para o Mailpit (`host.docker.internal:54325`). O webhook local
pode ir direto para `http://toca-signature:8093/webhooks/docuseal` na rede do
compose, com HMAC; não é necessário ngrok para testar o fluxo interno. Para
testar o link de assinatura no navegador, publicar a porta 3030.

### 9.3 Produção

- Não subir DocuSeal no mesmo container do `toca-signature`.
- Definir orçamento de CPU/RAM e política de upgrade/rollback da imagem.
- Segredos no secret manager/`.env.prod`, nunca no Git.
- Definir retenção e expurgo de documentos/backups conforme LGPD.

## 10. Fases de migração

### Fase 0 — Descoberta e gates (1 semana)

- Spike local: criar submissão PDF com 1, 2 e 3 signatários, ordem, anexos,
  prazo e 2FA; testar webhooks e HMAC.
- Responder aos gates:
  - G1 jurídico: qual nível de assinatura cada contrato exige?
  - G2 segurança: instância compartilhada ou por tenant?
  - G3 produto: embedded/white-label/SMS justificam licença Pro?
  - G4 operação: cancelamento invalida link? adicionar signer é possível?
- Entregável: ADR de provider e matriz de contratos que podem migrar.

**Saída:** go/no-go documentado. Se G1/G2 falharem, não avançar.

### Fase 1 — Abstração e schema (1 sprint)

- Criar interface neutra e adaptador Clicksign.
- Adicionar `provider`, credenciais genéricas, eventos e migrações aditivas.
- Ajustar `toca-deal` para provider configurável.
- Manter comportamento atual e todos os testes Clicksign verdes.
- Não habilitar DocuSeal em produção.

### Fase 2 — Adapter DocuSeal (2 sprints)

- Implementar `Create`, `Get`, `ListSigners`, `ListDocuments`, `UpdateSigner`,
  `Resend`, `Cancel` (se suportado) e parser de webhook.
- Gerar página de assinaturas/campos e testar em PDFs reais.
- Adicionar `POST /webhooks/docuseal` + gateway + HMAC.
- Persistir PDF assinado/audit log no storage interno.
- Testes unitários, fixtures de webhook, integração local.
- Staging com DocuSeal self-hosted.

### Fase 3 — Frontend e piloto (1 sprint)

- `SignatureWidget` provider-aware e cópia neutra.
- Ajustar portal/painel, auth methods e estados.
- Habilitar somente um tenant piloto, com contratos elegíveis.
- Comparar trilha de evidências e transições de contrato com Clicksign.
- Rodar e2e de envio, assinatura, recusa, expiração, reenvio e reconcile.

### Fase 4 — Canary e rollout (1–2 sprints)

- Expandir por tenant, monitorando:
  - envelopes presos, webhooks atrasados, PDF ausente;
  - contratos em `PENDING_SIGNATURE` sem evento terminal;
  - erros de provider e tempo de assinatura.
- Rollback por feature flag para novos envios.
- Não migrar envelopes Clicksign em andamento.

### Fase 5 — Descomissionamento (posterior)

- Só após todos os envelopes Clicksign estarem terminais e o período de
  retenção/legal estar coberto.
- Arquivar evidências Clicksign; manter endpoint de webhook antigo durante a
  cauda de retenção.
- Remover código/credenciais Clicksign apenas com aprovação jurídica e de
  operações.

## 11. Critérios de aceite

- Criar envelope DocuSeal com:
  - 1 signatário;
  - múltiplos signatários;
  - grupos/ordem;
  - anexos;
  - prazo;
  - e-mail/2FA suportado.
- Webhook válido atualiza signer/envelope e publica os eventos corretos.
- HMAC inválido, timestamp velho/futuro ou replay são rejeitados.
- Webhook duplicado não duplica eventos/transições.
- `submission.completed` disponibiliza PDF assinado + audit log; ambos
  persistidos no nosso storage.
- Recusa, expiração e cancelamento liberam o contrato conforme regra atual.
- Reconcile corrige estado perdido sem depender do webhook.
- Nenhum tenant consegue ler/alterar envelope de outro.
- Clicksign continua funcionando com DocuSeal desabilitado.
- Rollback por feature flag não exige migração destrutiva.

## 12. Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Assinatura simples não aceita para certos contratos | Jurídico | Gate G1; manter Clicksign/ICP-Brasil |
| Instância única mistura tenants | Segurança/LGPD | Gate G2; instância por tenant ou piloto restrito |
| Cancelamento não invalida link | Operacional/jurídico | Spike; manter Clicksign se não houver garantia |
| Sem “adicionar signatário” pós-criação | Produto | Ocultar no DocuSeal; recriar submissão só com aceite explícito |
| Embedded/white-label/SMS exigem Pro | Custo/produto | Orçamento e decisão de licença |
| AGPL/atribuição | Legal | Revisão de licença; manter atribuição |
| Coordenadas de assinatura erradas | Documento inválido | Página determinística + testes com PDFs reais |
| Provider fora do ar | Contratos travados | Reconcile, fallback operacional, status ERROR + retry |
| URLs de evidência expiram | Perda probatória | Baixar PDF/audit log para storage próprio |
| Retenção/expurgo inadequados | LGPD | Política de retenção e backup testado |

## 13. Rollback

- `SIGNATURE_PROVIDER_DEFAULT=clicksign` e feature flag DocuSeal desligada.
- Novos envios voltam ao Clicksign sem reverter schema.
- Envelopes DocuSeal já criados continuam com webhook/reconcile até terminal;
  não recriar automaticamente no Clicksign (risco de duas assinaturas).
- Manter `signature.clicksign_credentials`, rotas e webhook antigos durante
  toda a transição.
- Migrações são aditivas; rollback de aplicação não exige drop de colunas.

## 14. Perguntas abertas

1. Quais tipos de contrato podem usar assinatura eletrônica simples?
2. O produto exige ICP-Brasil, selfie, WhatsApp ou SMS? Em quais tenants?
3. O isolamento por tenant é requisito contratual/LGPD ou basta isolamento
   lógico no `toca-signature`?
4. Há orçamento para DocuSeal Pro (embedded, SMS, white-label)?
5. O DocuSeal self-hosted consegue invalidar links no cancelamento?
6. É possível adicionar signatário a uma submissão existente? Se não, qual o
   comportamento de produto?
7. Qual o período de retenção de PDFs/audit logs e onde armazená-los?
8. Quem opera/atualiza o DocuSeal e qual o SLA de plantão?

## 15. Referências

- [DocuSeal — repositório oficial](https://github.com/docusealco/docuseal)
- [DocuSeal — API Reference](https://www.docuseal.com/docs/api)
- [DocuSeal — OpenAPI](https://console.docuseal.com/openapi.yml)
- [DocuSeal — HMAC de webhooks (código)](https://github.com/docusealco/docuseal/blob/master/lib/webhook_urls/signatures.rb)
- [DocuSeal — envio de webhooks (código)](https://github.com/docusealco/docuseal/blob/master/lib/send_webhook_request.rb)
- [DocuSeal — Docker Compose oficial](https://github.com/docusealco/docuseal/blob/master/docker-compose.yml)
- [DocuSeal — licença e termos adicionais](https://github.com/docusealco/docuseal/blob/master/LICENSE_ADDITIONAL_TERMS)
- [DocuSeal — embedded signing](https://www.docuseal.com/embedding)
- [Clicksign — documentação local do projeto](../../signature/signature.md)
- [Arquitetura do toca-signature](../services/toca-signature/README.md)
