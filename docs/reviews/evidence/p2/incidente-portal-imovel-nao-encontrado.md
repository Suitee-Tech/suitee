# Incidente: "Imóvel não encontrado." no portal do cliente

**Data:** 2026-09-19 (relatado com screenshot da tela do portal).
**Sintoma:** ao abrir um imóvel no portal do cliente, a tela mostra apenas
**"Imóvel não encontrado."** — inclusive para imóveis que acabaram de ser
listados na Busca. No console aparece também `GET /api/v1/auth/me 401`, que é
**outro** assunto (ver §4).
**Módulo tocado:** `toka` (portal do cliente).

## 1. Causa raiz

`PortalImovelDetail` resolvia o imóvel por **um único caminho**: procurar o id
dentro do `overview` do portal (recomendação do lead e `matched_properties`).

Quem chega pela **Busca** (`/portal/buscar`) vem de outro conjunto de dados — a
busca do negócio (`GET /client-portal/deals/:id/properties`) — e a navegação já
entrega o objeto pronto em `location.state`:

```tsx
const detailState = { property, leadId: entry.leadId, dealId };
<Link to={`/portal/imoveis/${property.id}`} state={detailState}>
```

Só que a página de detalhe **ignorava esse estado** e fazia só a busca no
overview. Resultado: qualquer imóvel que não fosse exatamente a recomendação ou
um dos matches do lead caía na mensagem de não encontrado — com o imóvel
existindo, listado e visível na tela anterior. O mesmo acontecia ao **recarregar**
a página (o estado da navegação se perde) ou ao abrir "Ver imóvel" a partir do
Dashboard.

## 2. Correção (frontend)

A resolução do imóvel passou a ter **três fontes, em ordem de confiança**:

| # | Fonte | Cobre |
| --- | --- | --- |
| 1 | `location.state.property` (id confere) | clique vindo da Busca, de Meus Imóveis ou do Dashboard |
| 2 | busca do negócio ativo (`/client-portal/deals/:id/properties`) — nova consulta com chave própria (`portalKeys.detailProperty`) | **recarregar a página** ou abrir por link direto com um negócio ativo |
| 3 | overview do lead (recomendação / matches) | link direto sem negócio ativo |

Também:

- `PortalBuscar`, `PortalImoveis` e `PortalDashboard` passam o objeto no
  `state` da navegação (a Busca já passava; os outros dois passaram a passar);
- **consulta desabilitada não trava mais a tela**: no React Query v5 uma query
  `enabled: false` fica `isPending` para sempre — sem negócio ativo o detalhe
  ficava no spinner. O `loading` agora considera só as consultas que realmente
  estão rodando;
- falha do overview só vira mensagem de erro quando **nenhuma** outra fonte
  entregou o imóvel;
- quando o imóvel realmente não existe (saiu da carteira, não é do atendimento),
  a tela explica e oferece **"Ver imóveis disponíveis"** em vez de um beco sem
  saída; as ações de visitar/falar com o corretor usam o lead resolvido
  (navegação ou overview), não só o do overview.

## 3. Testes

`toka/src/apps/portal/pages/PortalImovelDetail.test.tsx` *(novo)*:

| Caso | Trava |
| --- | --- |
| imóvel no estado da navegação | o clique da Busca/lista renderiza o imóvel (antes: "não encontrado") |
| sem estado, com negócio ativo | recupera pela busca do negócio (o caso da recarga) |
| sem negócio ativo | cai no overview (recomendação do lead) |
| nenhuma das fontes | mostra a explicação + botão de busca, sem spinner eterno |

Suíte do portal: **17 arquivos / 87 testes ok**; `tsc` limpo. Imagem do
frontend reconstruída.

## 4. Sobre o `401` em `/auth/me`

Não tem relação com o imóvel: é o *token de acesso* expirado no navegador. O
portal tenta `/auth/me` uma vez, recebe 401, renova pelo cookie HttpOnly e
repete — o log do `toca-auth` mostra a chamada seguinte **200** para a mesma
conta (`91e6a9e7-…`, tenant `26fa7bea-…`). Esse desenho é o do P2/M18
(hint de sessão é só marcador; o cookie é a fonte de verdade), então o 401
isolado no console é esperado e não indica sessão inválida.

## 5. Continuação registrada

**Link direto sem negócio ativo e sem overview** (ex.: imóvel compartilhado por
mensagem, aberto por quem não é o lead atendido) continua sem fonte de dados:
não existe, hoje, `GET /client-portal/properties/:id` com autorização de cliente.
A tela agora diz o motivo e leva para a busca, mas um endpoint de detalhe
autorizado por posse seria a solução completa.
