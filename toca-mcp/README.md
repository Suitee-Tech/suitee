# toca-mcp

Servidor **MCP** (*Model Context Protocol*) da plataforma Suitee. Expõe 58 ferramentas
para que modelos de linguagem (via `toca-ai`) consultem e operem dados de negócio em
nome de um usuário autenticado.

Porta padrão: `:8090` (SSE). Autenticação via JWT verificado por JWKS do Supabase.

---

## Arquitetura

```
toca-ai  ──→  toca-mcp (:8090/sse)
                   │
                   ├── pkg/auth.Middleware  (JWT + JWKS)
                   ├── verifiedSessionContext (tenant, role, rank)
                   ├── filtrarToolsPorRank   (oculta tools acima do rank)
                   ├── wrapWithRBAC          (RBAC granular por ferramenta)
                   └── instrumentarFerramenta (observabilidade)
                         │
                         └── handlers → toca-core/:8082, toca-financial/:8083,
                                        toca-crm/:8084, toca-deal/:8085,
                                        toca-calendar/:8088, ...
```

---

## Autenticação e RBAC

### Hierarquia de papéis (rank)

| Rank | Papel no JWT | Acesso |
|------|-------------|--------|
| 0 | (sem sessão) | nenhum |
| 1 | `user` / `authenticated` | ferramentas de leitura |
| 2 | `broker` | leitura + escrita básica |
| 3 | `owner` / `gestor` | leitura + escrita + operações destrutivas |
| 4 | `admin` / `service_role` | acesso total |

O papel funcional vem de `app_metadata.functional_role` no JWT verificado.

### RBAC granular

Além do rank mínimo, 18 ferramentas têm restrições adicionais por papel funcional:

| Categoria | Requisito extra |
|-----------|----------------|
| Ferramentas financeiras (11) | papel funcional: `financeiro`, `gestor` ou `admin` |
| Operações destrutivas de CRM (3) | rank ≥ 3 (gestor) |
| Dados sensíveis de gestão (2) | rank ≥ 3 ou papel financeiro/gestor/admin |

---

## 58 Ferramentas

Legenda: 📖 leitura · ✏️ escrita · 💥 escrita/destrutiva

### CRM (`crm`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `search_leads` | 📖 | user | Busca leads por nome, email, telefone ou filtros |
| `get_lead_by_id` | 📖 | user | Busca lead por UUID |
| `get_lead_by_email` | 📖 | user | Busca lead por e-mail |
| `get_lead_by_phone` | 📖 | user | Busca lead por telefone |
| `get_lead_by_display_id` | 📖 | user | Busca lead por ID de exibição |
| `create_lead` | 💥 | broker | Cria novo lead |
| `update_lead` | 💥 | broker | Atualiza dados do lead |
| `add_lead_note` | 💥 | broker | Adiciona nota ao lead |
| `add_lead_note_from_screen` | 💥 | broker | Adiciona nota ao lead a partir do contexto de tela |
| `search_brokers` | 📖 | user | Lista/busca corretores ativos |
| `get_broker_by_id` | 📖 | user | Busca corretor por UUID |
| `get_brokers` | 📖 | user | Lista todos os corretores |
| `get_broker_performance` | 📖 | broker | Métricas de performance do corretor (papéis `operacoes`, `gestor` ou `admin`) |

### Inventário (`inventory`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `search_properties` | 📖 | user | Busca imóveis por endereço, tipo, status |
| `get_property_by_id` | 📖 | user | Busca imóvel por UUID |
| `create_property` | 💥 | broker | Cadastra novo imóvel |
| `add_property_owner` | 💥 | broker | Vincula proprietário ao imóvel |
| `link_lead_to_property` | 💥 | broker | Vincula lead a imóvel de interesse |
| `unlink_lead_from_property` | 💥 | owner | Remove vínculo lead-imóvel (requer rank gestor+) |
| `set_property_active_deal` | 💥 | broker | Define o negócio ativo de um imóvel |

### Negócios/Deals (`deals`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `search_deals` | 📖 | user | Busca negócios por filtros |
| `get_deal_by_id` | 📖 | user | Busca negócio por UUID |
| `get_deal_guarantee` | 📖 | user | Consulta garantia locatícia, camadas de preço e alertas (redige dados sensíveis de bureau/recusa) |
| `get_deals_pipeline` | 📖 | user | Visão do pipeline de negócios |
| `create_deal` | 💥 | owner | Cria novo negócio (requer rank gestor+) |
| `create_deal_from_lead_and_property` | 💥 | owner | Cria negócio a partir de lead e imóvel (requer rank gestor+) |
| `update_deal_status` | 💥 | broker | Atualiza status do negócio |
| `add_deal_checklist_item` | 💥 | broker | Adiciona item ao checklist do negócio |
| `init_deal_checklist` | 💥 | broker | Inicializa checklist padrão do negócio |
| `update_deal_checklist_item_status` | 💥 | broker | Atualiza status de item do checklist |
| `remove_deal_checklist_item` | 💥 | owner | Remove item do checklist (requer rank gestor+) |
| `solicit_deal_checklist_item` | 💥 | broker | Solicita assinatura/envio de item do checklist |

### Contratos (`contracts`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `get_contracts` | 📖 | user | Lista contratos |
| `get_contract_by_id` | 📖 | user | Busca contrato por UUID |
| `list_contract_templates` | 📖 | user | Lista templates de contrato |
| `get_contract_template_by_id` | 📖 | user | Busca template por UUID |
| `create_contract` | 💥 | owner | Gera contrato (requer rank gestor+) |

### Calendário (`calendar`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `get_calendar_events` | 📖 | user | Lista eventos do calendário |
| `search_appointments` | 📖 | user | Busca visitas/agendamentos |
| `get_appointment_by_id` | 📖 | user | Busca agendamento por UUID |
| `create_appointment` | 💥 | broker | Cria nova visita/agendamento |
| `update_appointment` | 💥 | broker | Atualiza visita/agendamento |

### Financeiro (`finance`)

> ⚠️ Todas as ferramentas financeiras exigem papel funcional `financeiro`, `auditor`, `gestor` ou `admin`.

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `search_charges` | 📖 | user | Busca cobranças |
| `search_transactions` | 📖 | user | Busca transações financeiras |
| `search_transfers` | 📖 | user | Busca repasses |
| `search_invoices` | 📖 | user | Busca notas fiscais |
| `get_financial_transactions` | 📖 | user | Detalha transações financeiras |
| `get_financial_charges` | 📖 | user | Detalha cobranças |
| `get_financial_transfers` | 📖 | user | Detalha repasses |
| `get_financial_dashboard` | 📖 | user | Dashboard financeiro consolidado |
| `get_financial_invoices` | 📖 | user | Detalha notas fiscais |
| `get_delinquency_aging` | 📖 | user | Relatório de inadimplência por faixa de atraso |

### Fiscal (`fiscal`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `get_fiscal_reports` | 📖 | user | Relatórios fiscais (requer papel financeiro+) |

### Documentos (`documents`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `get_documents` | 📖 | user | Lista documentos do tenant |

### Operações (`operations`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `create_inspection` | 💥 | broker | Cria nova vistoria |
| `update_inspection` | 💥 | broker | Atualiza vistoria existente |

### Configurações (`settings`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `get_company_settings` | 📖 | owner | Configurações da empresa (requer rank gestor+) |

### Help Center (`help`)

| Ferramenta | Tipo | Rank mín. | Descrição |
|-----------|------|----------|-----------|
| `search_help` | 📖 | user | Busca semântica no help center |
| `get_help_topic` | 📖 | user | Carrega tópico completo do help center |

---

## Configuração

Variáveis de ambiente (veja `env.example`):

| Variável | Obrigatória | Descrição |
|----------|------------|-----------|
| `SUPABASE_URL` | ✅ | URL do projeto Supabase |
| `SUPABASE_JWT_SECRET` | ✅ | Secret para verificação JWT |
| `CORE_SERVICE_URL` | ✅ | URL do toca-core |
| `FINANCIAL_SERVICE_URL` | ✅ | URL do toca-financial |
| `CRM_SERVICE_URL` | ✅ | URL do toca-crm |
| `DEAL_SERVICE_URL` | ✅ | URL do toca-deal |
| `CALENDAR_SERVICE_URL` | ✅ | URL do toca-calendar |
| `PORT` | — | Porta SSE (padrão: 8090) |

---

## Desenvolvimento

```bash
# Build
make build

# Testes
make test

# Executar localmente
make run

# Lint
make lint
```

Testes ficam em `cmd/toca-mcp/` (mesmo package `main`) e em `internal/helpcorpus/`.

---

## Estrutura

```
toca-mcp/
├── cmd/toca-mcp/
│   ├── main.go               # 2500+ L — servidor, todas as ferramentas
│   ├── auth_test.go          # Testes de autenticação e RBAC
│   ├── sanitize_test.go      # Testes de sanitização de payloads
│   └── sanitize_credenciais_test.go
├── internal/
│   └── helpcorpus/           # Motor de busca do help center
│       ├── corpus.go
│       └── helpcorpus_test.go
├── helpcorpus/               # Dados do help center (markdown)
├── Dockerfile
├── Makefile
└── env.example
```
