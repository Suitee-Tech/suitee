# P1 / A10 — permissões explícitas nas leituras + posse na leitura de lead

Data: 2026-09-19. Serviço: `toca-crm` (+ `pkg/auth` para alinhar os defaults de Leads).

## O que estava errado

1. Nove rotas usavam `RequirePermission(provider, "")`, que **só exige "estar
   autenticado com papel funcional"** (`pkg/auth/middleware.go:705-708`):
   `GET /leads`, `/leads/by-email`, `/leads/by-phone`, `/leads/by-display-id`,
   `GET /leads/:id`, `GET /brokers`, `GET /brokers/:id`,
   `PATCH /brokers/me/qualification`. Qualquer papel — inclusive `financeiro` e
   `parceiro`, que não têm `leads:read` em catálogo algum — lia a base de leads
   com PII completa (nome, e-mail, telefone) e podia fazer harvesting pelas
   buscas por e-mail/telefone.
2. `GET /leads/:id` não checava **posse**: um corretor lia qualquer lead do
   tenant pelo UUID, embora a UI já filtrasse por corretor no cliente
   (`isAdmin` em `Leads.tsx:98`) e o repositório suportasse escopo
   (`BrokerScopeID`).

## O que foi feito

| Rota | Antes | Depois |
|---|---|---|
| `GET /leads`, `/by-email`, `/by-phone`, `/by-display-id` | `""` | `leads:read` |
| `GET /leads/:id` | `""` | `leads:read` + **posse** (`canReadLead`) |
| `GET /brokers/:id` | `""` | `brokers:read` (+ SQL tenant-scoped do A19) |
| `GET /brokers` | `""` | mantido `""`, agora **documentado** |
| `PATCH /brokers/me/qualification` | `""` | mantido `""`, documentado (auto-serviço) |

`canReadLead` (função pura, testada):
- quem tem `leads:reassign` (admin/gestor/operacoes) lê qualquer lead do tenant;
- os demais leem o lead **atribuído a eles** ou **não atribuído** (o pool da
  roleta que a tela também mostra);
- resposta **404** (não 403) para lead alheio — não confirma existência;
- sem account id no contexto ⇒ nega (fail-closed); sem provider ⇒ só o próprio /
  não atribuído.

## Duas regressões funcionais evitadas (e por quê)

Encontrei na verificação de consumo do frontend:

1. **`GET /brokers` (lista)**: é dado de referência consumido por seletores de
   **vários papéis** — `PropertyModal`/`CaptacaoWizard` (captação, papéis com
   `properties:capture`), `NovaComissaoModal` (financeiro) e filtros de relatório.
   Exigir `brokers:read` (admin/gestor/operacoes) esvaziaria esses seletores para
   corretor e financeiro. O vazamento real era a leitura **por id**, que agora
   exige `brokers:read` e é tenant-scoped. A lista continua referência, com
   comentário explicando.
2. **`operacoes` sem as permissões de Leads**: a matriz documentada
   (`ROLES-MATRIX.md:40-43`) dá W/R a `operacoes` em Leads (CRUD, excluir,
   reatribuir, import/export) e R a `auditor` em Visualizar Leads. O catálogo do
   backend omitia `operacoes` — ao passar a exigir a permissão explícita, isso
   bloquearia um papel de CRM pleno, inclusive nos enriquecimentos de tela de
   deals/contratos (`ContractTab` resolve o nome do cliente por `leadId`).
   Defaults alinhados à matriz: `leads:read` (+operacoes, +auditor),
   `leads:write`/`leads:delete`/`leads:reassign` (+operacoes). O TS do frontend
   foi regerado.

   Efeito colateral **aceito e documentado**: `financeiro` não tem `leads:read`
   (a matriz diz "—" para Leads nesse papel), então o card de comissão deixa de
   mostrar o *nome* do proprietário do lead — a chamada já usa
   `.catch(() => null)`, degradando sem quebrar a tela. Se o produto quiser o
   nome ali, o caminho certo é um enriquecimento próprio do financeiro (nome do
   cliente no payload da comissão), não reabrir `leads:read`.

## Evidência

**Testes novos** (`toca-crm/internal/api/v1/handlers`):
- `lead_p1_read_ownership_test.go` — 6 casos da função pura de posse;
- `lead_p1_read_ownership_http_test.go` — 3 casos pelo **caminho HTTP real**
  (handler → serviço → repositório), com middleware de teste que popula request
  context **e** chaves do gin context (é o que `auth.HasPermission` lê).

**Mutação** (`A10-mutation.txt`): removendo a chamada a `canReadLead` do handler,
o teste HTTP falha com o payload vazado:
```
--- FAIL: TestGetLeadByID_CorretorNaoLeLeadDeOutroCorretor
    VAZAMENTO: corretor-1 recebeu o lead de corretor-2 (200):
    {"data":{"id":"lead-alheio","name":"Cliente de outro corretor","email":"cliente@example.com",...}}
```
A primeira rodada da mutação **não** foi detectada — só a função pura estava
coberta. Foi o que motivou escrever o teste HTTP; sem ele a correção poderia ser
removida sem que nada acusasse.

**Suítes**: `toca-crm` (5 pacotes) ok, `pkg` ok, `make check-permission-catalog`
atualizado, frontend (`catalog.test.ts` + `PermissionsTab.test.tsx`) ok.

## Pendências deste item
- A posse é aplicada na **leitura**. As mutações (`PUT/PATCH /leads/:id`, notas,
  disqualify, convert) seguem sem checagem de posse — item P1 seguinte
  (A26/A25), junto com `assigned_broker_id` no corpo exigindo `leads:reassign`.
- `scope=tenant` na listagem continua existindo e é o caminho de **detecção de
  duplicidade** do fluxo de criação (termo ≥ 2 caracteres, limite 10); agora
  exige `leads:read`, o que exclui papéis sem acesso a leads (auditor,
  financeiro, parceiro, cliente).
