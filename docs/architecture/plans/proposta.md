# Plano: Fluxo de Proposta Ponta a Ponta (Aceite, Rejeição, Contraproposta)

> **Status:** referência histórica parcialmente implementada; confirme o estado canônico em `docs/TODO.md` e no código atual.

## Contexto

O fluxo de proposta entre operador (esteira) e cliente (portal) está estruturado mas incompleto. Existem 5 problemas principais que quebram o fluxo:

1. **Bug crítico**: `deal.go:AddProposal` cria a proposta com status `DRAFT` em vez de `SENT`, então o portal nunca mostra os botões de aceitar/recusar ao cliente.
2. **Sem real-time no portal**: `PortalDealDetail` não escuta o evento WebSocket `proposal_update`, então o cliente não vê a proposta sem dar F5.
3. **Sem real-time na esteira**: `TabProposta` não escuta `proposal_update`, então o operador não vê respostas do cliente em tempo real.
4. **UI do operador incompleta**: Nenhum badge de status (SENT/ACCEPTED/REJECTED/COUNTER_OFFER), `counter_value` nunca exibido, botão "Histórico" sem função.
5. **Avanço de stage manual**: Criar uma proposta não avança o deal automaticamente de NEGOTIATION → PROPOSAL.

---

## Arquivos críticos

| Arquivo | Papel |
|---|---|
| `toca-deal/internal/domain/deal/deal.go:282-295` | `AddProposal` — define status inicial como DRAFT |
| `toca-deal/internal/services/deal_service.go:1221-1259` | Orquestra criação + publica `proposal.sent` |
| `toca-deal/internal/services/deal_service.go:1039-1137` | `AcceptMyDealProposal` / `RejectMyDealProposal` |
| `toca-comm/internal/service/event_consumer.go:87-154` | Consome `proposal.sent` e `proposal.responded`, faz broadcast WS |
| `toka/src/app/components/EsteiraDealDetails.tsx:255-409` | `TabProposta` — UI do operador |
| `toka/src/app/pages/PortalDealDetail.tsx:514-574` | `StageDetails PROPOSAL` — UI do cliente |
| `toka/src/app/hooks/usePortalWebSocket.ts` | Hook WS do portal (já existe, não usado no deal detail) |
| `toka/src/app/hooks/useWsSubscription.ts` | Hook WS do operador (já existe, não usado na esteira p/ propostas) |

---

## Implementação

### 1. Backend — Corrigir status inicial da proposta
**Arquivo**: `toca-deal/internal/domain/deal/deal.go:289`

Trocar `ProposalStatusDraft` → `ProposalStatusSent`:
```go
// Antes:
Status: ProposalStatusDraft,
// Depois:
Status: ProposalStatusSent,
```

### 2. Backend — Auto-avançar stage ao criar proposta
**Arquivo**: `toca-deal/internal/services/deal_service.go:1226` (logo após `d.AddProposal(...)`)

Inserir antes de `s.repo.Update`:
```go
if d.Status == deal.StatusNegotiation {
    d.Status = deal.StatusProposal
    d.AddHistory(deal.StatusProposal, createdBy, "Deal advanced to Proposal stage")
}
```

### 3. Frontend Operador — Status badges e counter_value
**Arquivo**: `toka/src/app/components/EsteiraDealDetails.tsx`

**3a. Status badge na "Proposta Atual"** (logo após a exibição de `latestProposal.value`):
```tsx
const proposalStatusConfig = {
  DRAFT:        { label: 'Rascunho',      class: 'bg-slate-100 text-slate-600' },
  SENT:         { label: 'Enviada',       class: 'bg-blue-100 text-blue-700' },
  ACCEPTED:     { label: 'Aceita',        class: 'bg-emerald-100 text-emerald-700' },
  REJECTED:     { label: 'Recusada',      class: 'bg-red-100 text-red-700' },
  COUNTER_OFFER:{ label: 'Contraproposta',class: 'bg-amber-100 text-amber-700' },
};
```

**3b. Exibir `counter_value` quando status é COUNTER_OFFER**:
Adicionar na grid de dados da proposta:
```tsx
{latestProposal.status === 'COUNTER_OFFER' && latestProposal.counter_value && (
  <div>
    <p className="text-xs text-muted-foreground">Contraproposta do cliente</p>
    <p className="text-lg font-bold text-amber-600">
      {formatCurrency(latestProposal.counter_value)}
    </p>
    {latestProposal.notes && (
      <p className="text-xs text-muted-foreground italic">"{latestProposal.notes}"</p>
    )}
  </div>
)}
```

**3c. Assinatura do tipo `Proposal`** — adicionar `counter_value?: number` ao tipo em `deal.service.ts` se ausente.

**3d. Botão "Histórico" funcional** — adicionar estado local `showHistory` + exibir painel expansível com todos os proposals e seus status:
```tsx
const [showHistory, setShowHistory] = useState(false);
// Botão ativa toggle; painel aparece abaixo mostrando proposals[] com badges
```

**3e. Substituir o "Fluxo de Aprovação" (mock)** pelo histórico real, exibindo status badge colorido em cada item.

### 4. Frontend Operador — WebSocket para resposta do cliente
**Arquivo**: `toka/src/app/components/EsteiraDealDetails.tsx:TabProposta`

Adicionar no componente `TabProposta`:
```tsx
import { useWsSubscription } from '../hooks/useWsSubscription';

// Dentro do componente:
useWsSubscription('proposal_update', (event) => {
  if (event?.payload?.deal_id === contract.id) {
    onRefresh();
  }
});
```

Isso faz a tab de proposta recarregar automaticamente quando o cliente aceitar/recusar/contrapropostar.

### 5. Frontend Portal — WebSocket para nova proposta do operador
**Arquivo**: `toka/src/app/pages/PortalDealDetail.tsx`

Importar e usar `usePortalWebSocket` (já existe em `hooks/usePortalWebSocket.ts`):
```tsx
import { usePortalWebSocket } from '../hooks/usePortalWebSocket';

// Dentro de PortalDealDetail:
const { onMessage } = usePortalWebSocket();

useEffect(() => {
  const unsubscribe = onMessage((type, payload) => {
    if (type === 'proposal_update' && payload?.deal_id === id) {
      invalidateDeal(id!);
    }
  });
  return unsubscribe;
}, [onMessage, id, invalidateDeal]);
```

### 6. Frontend Portal — Melhorar exibição de propostas
**Arquivo**: `toka/src/app/pages/PortalDealDetail.tsx:514-574` (StageDetails PROPOSAL)

Melhorias:
- Mostrar `payment_method` na proposta atual
- Adicionar badge de status (Enviada / Aceita / Recusada / Contraproposta) visível
- Quando status é `ACCEPTED` ou `REJECTED`: mostrar mensagem de confirmação em vez dos botões
- Mostrar histórico de todas as propostas em accordeon/lista abaixo da proposta atual

---

## TypeScript — verificar tipo `Proposal`
**Arquivo**: `toka/src/app/services/deal.service.ts`

Confirmar que `Proposal` tem o campo `counter_value`:
```typescript
interface Proposal {
  id: string;
  value: number;
  counter_value?: number;   // ← garantir que existe
  payment_method: string;
  installments?: number;
  down_payment?: number;
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'COUNTER_OFFER';
  created_at: string;
  created_by: string;
  notes?: string;
}
```

---

## Fluxo completo pós-implementação

```
Operador (Esteira)                    Backend                     Cliente (Portal)
─────────────────                     ───────                     ────────────────
1. Clica "Nova Proposta"
2. Preenche valor + método
3. Clica "Salvar Proposta"
                          → POST /deals/:id/proposals
                          → deal.AddProposal(status=SENT)
                          → deal.status → PROPOSAL
                          → Publica proposal.sent
                          ← comm: in-app notif cliente
                          ← comm: WS broadcast "proposal_update"
                                                              4. Portal recebe WS
                                                              5. invalidateDeal()
                                                              6. Proposta exibida
                                                                 com botões Aceitar/
                                                                 Contraproposta

                                                              7. Cliente clica "Aceitar"
                          ← POST /client-portal/deals/:id/
                               proposals/:pid/accept
                          ← deal.proposal.status = ACCEPTED
                          ← Publica proposal.responded(accepted)
                          ← comm: in-app notif operador
                          ← comm: WS broadcast "proposal_update"
8. Esteira recebe WS
9. onRefresh() chamado
10. Badge "Aceita" visível

                                                              (ou)
                                                              7b. Cliente clica
                                                                  "Contraproposta"
                                                              8b. Preenche valor
                                                                  + motivo
                          ← POST .../reject {counterValue}
                          ← proposal.status = COUNTER_OFFER
                          ← proposal.counter_value = X
                          ← Publica proposal.responded(counter_offer)
                          ← WS broadcast "proposal_update"
11. Esteira recebe WS
12. onRefresh()
13. Badge "Contraproposta"
    + counter_value visível
14. Operador cria nova
    proposta em resposta → repete o fluxo
```

---

## Verificação

1. **Backend**: Criar proposta via `POST /api/v1/deals/:id/proposals` → confirmar que `proposal.status = "SENT"` na resposta e que o deal avançou para `"PROPOSAL"`.
2. **Portal**: Com deal em PROPOSAL, abrir `PortalDealDetail` → confirmar que botões "Aceitar" e "Contraproposta" aparecem (antes do fix não apareciam por causa do status DRAFT).
3. **Real-time operador**: Aceitar proposta no portal → verificar que `EsteiraDealDetails` atualiza automaticamente (sem F5) e exibe badge "Aceita".
4. **Real-time portal**: Operador cria nova proposta → verificar que portal atualiza automaticamente e exibe a nova proposta.
5. **Counter-offer**: Cliente enviar contraproposta → operador vê badge "Contraproposta" + `counter_value` exibido → operador cria nova proposta → cliente pode aceitar.
6. **Histórico**: Botão "Histórico (N)" exibe todas as propostas com status corretos.
