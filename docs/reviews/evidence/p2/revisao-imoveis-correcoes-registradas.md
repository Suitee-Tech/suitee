# Correção dos pontos registrados — acesso a imóveis (A7, vitrine, parcerias)

**Data:** 2026-09-19.
**Contexto:** fecha os quatro itens que a revisão
`revisao-acesso-imoveis-lead-negocio-portal.md` registrou como continuidade.
**Módulos tocados:** `toca-crm` (snapshot vivo + vitrine), `gateway` (roteamento
do portal), `toka` (portal), testes em `toca-deal`.

## 1. A7 — snapshot da recomendação envelhecia (corrigido)

**O que era:** o portal exibia o snapshot gravado no dia em que o operador
recomendou o imóvel. Imóvel **vendido** continuava sugerido e o **valor** exibido
era o daquela data — indefinidamente.

**Correção:** antes de montar a resposta do overview, o serviço lê o estado
**atual** de `core.properties` (tenant do lead, via cross repo já existente):

| Estado atual do imóvel | Antes | Depois |
| --- | --- | --- |
| disponível, valor mudou | valor do snapshot | **valor de hoje** (título, fotos e finalidade também) |
| vendido / alugado / pausado / rascunho | continuava sugerido | **recomendação deixa de aparecer** |
| excluído do portfólio | continuava sugerido | idem |
| leitura indisponível (cross repo off, erro de banco) | — | **mantém o snapshot** (degrada, não apaga) |

A régua de disponibilidade é a mesma da vitrine (`''`, `published`,
`in_portfolio`, `available`) — documentada nos dois módulos e travada por teste
de banco no `toca-deal`.

## 2. Vitrine para o cliente SEM negócio aberto (corrigido)

**O que era:** a busca do portal era `deal-scoped`
(`/client-portal/deals/:id/properties`); quem só tinha **lead** via apenas a
recomendação/match.

**Correção:** novo endpoint `GET /client-portal/properties` no `toca-crm`:

- resolve os **leads do próprio cliente** (por `account_id` e, no fallback do
  convite, por e-mail) e usa os **tenants desses leads** como escopo — a
  autorização é a posse, não um parâmetro do cliente;
- aplica o **mesmo recorte** da busca do negócio: disponibilidade + finalidade
  (`listing_type` ou `available_for`) e valor só da finalidade pedida;
- sem lead nenhum, devolve lista vazia **sem consultar** o portfólio;
- sem cross repo configurado, **falha fechada** (não inventa carteira).

No gateway, `/client-portal/properties` passou a ir para o CRM (o roteador do
portal mandava tudo que não estava na lista para o `toca-deal`, e a tela
receberia 404). A decisão de roteamento virou função pura com teste.

Na interface, `PortalBuscar` usa a vitrine quando não há negócio ativo, mescla
com as sugestões do lead **sem duplicar imóvel** e abre a aba pela **finalidade
do papel do cliente** (`buyer` → comprar, `tenant` → alugar; o papel passou a
acompanhar o overview). Antes a tela abria sempre em "Para alugar".

## 3. `PortalImoveis` olhava só o primeiro lead (corrigido)

Passou a agregar recomendação + matches de **todos** os atendimentos do cliente
(reusa `collectLeadProperties`, que já deduplicava por id). No mesmo passe, a
apresentação deixou de inferir a finalidade pelo campo que tinha valor
(`sale_price ?? rent_price`): agora usa `listing_type` do cadastro — um imóvel de
locação com preço de venda residual não é mais rotulado como venda.

## 4. Imóvel compartilhado entre imobiliárias — **não** entra na vitrine do cliente

A revisão tinha registrado isto como decisão de arquitetura. A decisão, explícita
e com o motivo:

- o escopo `shared_portfolio` das parcerias serve ao **operador** (co-brokeragem e
  as rotas `/partnerships/.../shared-portfolio`), e essas rotas entregam a
  carteira do parceiro **projetada para privacidade** — PII removida e endereço
  arredondado (`toca-core/internal/domain/core/property/privacy.go`). O desenho
  é material para quem opera, não vitrine para cliente de terceiro;
- exibir a carteira do parceiro ao **cliente** de outra imobiliária, com preço e
  endereço, é uma decisão de produto que ninguém tomou — e tomá-la por conta
  própria num incremento de revisão de permissões seria exatamente o oposto do
  que esta revisão vem fazendo;
- o comportamento atual está **travado por teste**: `portal_property_search_test.go`
  falha se um imóvel de outro tenant aparecer na busca do portal.

Se o produto quiser vitrine compartilhada, o caminho é aditivo e explícito: um
sinal por parceria (ex.: `sharing_config.vitrine`) + reuso da projeção de
privacidade do core, sem nunca expor o tenant de origem ao cliente.

## 5. Verificação

| Camada | Resultado |
| --- | --- |
| `toca-crm` (novos testes) | recomendação de imóvel vendido sai do portal; valor/título/fotos vêm do cadastro atual; snapshot é mantido quando a leitura falha; vitrine usa os tenants dos leads (deduplicados), não consulta sem lead e falha fechada sem lookup |
| `toca-deal` (teste de banco, `toca_review_qa_portal_imov`) | recorte de disponibilidade/finalidade/valor da busca — o teste também é a trava do item 4 |
| `gateway` (novo teste) | roteamento do portal: `/properties` e `/overview` → CRM, `/deals/:id/properties` e demais → negócio, `/charges` & cia → financeiro |
| `toka` | `PortalBuscar` usa a vitrine sem negócio (e não repete sugestão), aba padrão pelo papel; 184 arquivos / 1283 testes ok; `tsc --build` limpo |
| Runtime (`portal-vitrine-probe.txt`) | `GET /client-portal/properties` → **200** com `Client portal properties retrieved` (0 imóveis — o portfólio do tenant não tem disponível); `overview` traz `role` (nesta conta, `tenant`); a busca `deal-scoped` continua respondendo no `toca-deal` |
| `make check` | ok (inclui os checkers novos de CI) |

## 6. Continuações

1. **Vitrine sem `q`**: o endpoint novo filtra por finalidade e devolve até 30
   itens; a busca textual é feita no cliente quando não há negócio. Se a carteira
   do parceiro/cliente crescer, o filtro de texto (e paginação) deve ir para o
   servidor — hoje a lista é pequena por natureza (vitrine do portfólio ativo).
2. **`role` no overview**: passou a ser exposto agora; o painel do operador pode
   usar o mesmo campo para ordenar a recomendação por intenção (compra × locação).
