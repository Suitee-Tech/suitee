# Revisão de acesso a imóveis — lead recomendado, negócio e portal/Buscar

**Data:** 2026-09-19.
**Pedido:** revisar o acesso aos imóveis nos estágios *lead com imóvel
recomendado*, *negócio envolvendo o imóvel* e *portal/Buscar* (comprar e alugar
imóveis disponíveis), com UX coerente e descrição do valor.
**Módulos tocados:** `toca-crm` (recomendação), `toca-deal` (busca do portal),
`toka` (telas do portal e card do operador).

## 1. Mapa dos três estágios

| Estágio | Quem lê | Caminho | Escopo verificado |
| --- | --- | --- | --- |
| Imóvel **recomendado** do lead | operador (define) e cliente (vê) | `PUT /leads/:id/recommended-property` → `core.properties/:id` com o token do operador; portal lê o **snapshot** gravado no lead | `leads:write` + `RequireLeadOwnership`; `GetByID` do core é `id AND tenant_id AND deleted_at IS NULL` |
| **Negócio** com o imóvel | operador e cliente | `GET /deals/:id/property` do portal → `propertyPostgresRepository.GetSummaryByID(tenant, id)` | `findMyDeal` (vínculo do cliente com o negócio) + `tenant_id` do negócio na consulta |
| **Portal/Buscar** | cliente | `GET /client-portal/deals/:id/properties` → `Search(tenant, dealType, params)` | idem, com o tenant do negócio |

Nada vaza entre tenants: todas as consultas levam `tenant_id` e o cliente só
alcança o negócio do qual é signatário. O que estava errado era **o que** a
vitrine mostrava e **como** ela descrevia o valor.

## 2. Achados (e o que foi corrigido)

### A1 — A busca do portal mostrava imóvel vendido/alugado como disponível (corrigido)

`Search` não filtrava `status`, enquanto a recomendação de lead
(`ListRecommendations`) já filtrava. Prova no banco de desenvolvimento
(`portal-imoveis-sql-antes-depois.txt`): o portfólio tem **2 imóveis — um
`status=sold` e um `status=rented`**; o SQL antigo devolvia os dois para a busca
"para comprar".

**Correção:** mesma régua da recomendação —
`COALESCE(metadata->>'status','') IN ('', 'published', 'in_portfolio', 'available')`.

### A2 — Valor da OUTRA finalidade exibido como preço (corrigido)

O `priceExpr` fazia `COALESCE(sale_price, rent_price, 0)`: no mesmo portfólio, o
apartamento **alugado** aparecia na busca de venda com **R$ 3.200** — o aluguel
como se fosse preço de compra.

**Correção:** o valor é **somente** o da finalidade consultada; sem preço para
ela, o resultado é 0 e a interface diz *"Preço sob consulta"*.

### A3 — Busca e recomendação discordavam sobre "disponível para" (corrigido)

`Search` comparava `listing_type` por igualdade; `ListRecommendations` aceitava
`listing_type = tipo OR available_for ? tipo`. Um imóvel marcado como disponível
para venda **e** locação aparecia na recomendação e desaparecia da busca.

**Correção:** a busca passou a usar a mesma condição. O `listing_type` devolvido
na linha é o da **finalidade consultada** (o preço é dela) — antes vinha o do
cadastro, que podia contradizer o valor exibido.

### A4 — Recomendação apontando para imóvel ilegível (corrigido)

`SetRecommendedProperty` chamava `GetPropertyByID` e **ignorava o erro**: id
inexistente, excluído ou de **outra imobiliária** ficava gravado no lead, sem
snapshot. O cliente via uma recomendação que o portal não conseguia descrever (e
o Dashboard do portal lia `rec.title` de `undefined` — guarda adicionada na tela).

**Correção:** a recomendação **falha fechada**
(`ErrRecommendedPropertyUnreadable`, 400 "imóvel não encontrado na sua carteira")
e só persiste id + snapshot depois de ler o imóvel com sucesso.

### A5 — Cada tela descrevia o valor do seu jeito (corrigido)

Cinco telas do portal e o card do operador montavam o preço com regras
diferentes: `sale_price || rent_price` (valor errado com rótulo de venda),
`formatCurrencyBRL` (com centavos) em umas e `formatCurrencyBRL0` em outras, e
nenhuma dizia se o número era **venda** ou **aluguel** — aluguel sem "/mês".

**Correção:** um contrato único, `describeListingPrice(preço, finalidade)`
(`shared/utils/listingPrice.ts`), aplicado em: Buscar, Meus Imóveis, Dashboard
(recomendação, matches e sugestões), Detalhe do imóvel, Negócio do portal e
`MatchedPropertiesCard` (operador). Regras: rótulo "Venda"/"Aluguel", "/mês" só
em aluguel, "Preço sob consulta" quando não há valor, sem centavos.

### A6 — Cliente olhando o outro mercado sem saber (corrigido)

A aba "Para alugar/Para comprar" já abria pela finalidade do negócio, mas ao
trocar para o outro mercado nada indicava isso — e um aluguel podia ser lido como
preço de compra. **Correção:** aviso "Fora do seu negócio de locação/compra —
mostrando compra/locação".

### A7 — Snapshot da recomendação envelhece (registrado, **não** corrigido)

O portal exibe o **snapshot** gravado quando o operador recomendou (preço, fotos,
título). Se o preço mudar depois — ou o imóvel for vendido — o cliente continua
vendo o valor antigo. O snapshot existe por um motivo real (o cliente não tem
token no core), mas nada o atualiza. Caminhos possíveis: (a) refresh do snapshot
quando o operador abre o lead; (b) leitura viva do `core.properties` no
`ClientPortalOverview` — o `toca-crm` já lê `core.*` no `cross_postgres.go`, e a
chave é `tenant_id` do lead, então é factível. Fica registrado como próximo item.

## 3. Testes

| Arquivo | O que trava |
| --- | --- |
| `toca-deal/internal/repositories/portal_property_search_test.go` *(novo, banco descartável `toca_review_qa_portal_imov`)* | busca de venda devolve só o que está disponível; vendido, rascunho e outro tenant ficam fora; imóvel só de locação **não** aparece com o aluguel como preço de venda; `available_for` entra nas duas buscas; preço de cada finalidade; finalidade padrão vem do tipo do negócio |
| `toca-crm/internal/service/lead_recommended_property_p1_test.go` *(novo)* | recomendação de imóvel ilegível **não** persiste id nem snapshot (e 404/400 no handler); caminho feliz grava snapshot com valor e finalidade |
| `toka/src/shared/utils/listingPrice.test.ts` *(novo)* | venda sem periodicidade e sem centavos; aluguel com "/mês"; zero/ausente ⇒ "Preço sob consulta" (nunca `R$ 0` nem o valor da outra finalidade); rótulo independente da tela |

Prova por mutação (banco de QA): reintroduzir o SQL antigo faz o teste falhar
apontando exatamente os dois defeitos — `busca de venda devolveu 5 imóveis`
(inclui `status=sold` e `status=draft`) e `venda sem preço definido exibiu
9000.00 — valor do ALUGUEL apresentado como preço de venda`.

Verificação de runtime no stack local (`portal-imoveis-probe.txt`, com o
`toca-deal` reconstruído e uma identidade de cliente descartável): busca de
compra e de aluguel devolvem **0 imóveis** — coerente com o portfólio real
(2 imóveis, um vendido e um alugado). Antes, a mesma consulta devolvia os dois.

## 4. O que **não** foi feito

1. **A7 (snapshot envelhecido)** — descrito acima com os caminhos possíveis.
2. **`PortalImoveis` usa apenas o primeiro lead do overview** (`ov?.[0]`): um
   cliente com dois atendimentos vê só os imóveis do primeiro. O detalhe já
   procura em todos os leads; a lista precisa acompanhar.
3. **Portal sem negócio ativo** continua sem busca de vitrine: a busca é
   `deal-scoped` (`/client-portal/deals/:id/properties`). Um cliente convidado
   sem negócio aberto navega apenas pelas sugestões do lead.
4. **Imóvel compartilhado entre imobiliárias (parcerias)** não entra na vitrine:
   `Search`/`ListRecommendations` filtram `tenant_id` estrito. Se o produto quiser
   vitrine compartilhada, é decisão de arquitetura (o `core.partnerships` já
   existe para outros fluxos).
