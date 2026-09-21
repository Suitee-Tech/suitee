# Incidente: "Erro ao falar com imobiliária" no portal (403 no canal do corretor)

**Data:** 2026-09-20 (relatado com screenshot + console).
**Sintoma:** ao clicar em **Falar com a imobiliária** no portal do cliente, o
toast mostra "Erro ao falar com imobiliária ou falar com corretor" e o console
registra `POST /api/v1/client-portal/leads/<lead>/channel → 403`.
**Módulo tocado:** `toka` (portal do cliente).

## 1. Causa raiz

O canal direto é **por LEAD**, e lead tem dono: a checagem de posse
(`visitLead(..., client=true)`) aceita apenas quem casa com o **`account_id`** ou
o **e-mail** daquele lead. A tela do negócio abria o canal com
`deal.customer_id` — o lead do **cliente do negócio** (locatário/comprador).

Para quem é o **proprietário** — que também é cliente, também vê o negócio no
portal e tem lead próprio — isso mandava o lead do OUTRO lado para a checagem, e
o servidor respondia 403 corretamente. O log do `toca-crm` mostra exatamente a
troca de identidade:

```
status=403  path=/api/v1/client-portal/leads/2c649fd5-…/channel
            user_id=efe32696-…  (Patrícia, proprietária)
status=200  path=/api/v1/client-portal/leads/2c649fd5-…/channel
            user_id=7f8bfca2-…  (Vanessa, locatária — dona do lead)
```

Ou seja: a autorização estava certa; **o cliente certo era a tela que não
escolhia**. O mesmo padrão existia em outros dois pontos que passaram a existir
com a vitrine nova (`/client-portal/properties`), onde o imóvel **não tem lead**:
abrir canal com lead vazio e agendar visita sem oportunidade.

## 2. Correção

| Onde | Antes | Depois |
| --- | --- | --- |
| `PortalDealDetail` (Falar com a imobiliária) | `openDirectChannel(deal.customer_id)` | resolve o **lead do próprio assinante** (`my_party_id` → `parties[].lead_id`, com o primeiro party como fallback documentado do payload do portal); sem lead próprio, vai para **/portal/mensagens**, que resolve os canais por participante no servidor |
| `PortalImovelDetail` (Falar com o corretor) | chamava o endpoint mesmo com lead vazio | exige lead com dono; sem ele, vai para a lista de conversas |
| `PortalBuscar` (Agendar em item de vitrine) | tentava agendar e falhava com "não foi possível identificar a oportunidade" | botão **desabilitado** com explicação ("Fale com a imobiliária pelo chat para agendar uma visita"); `Ver detalhes` continua levando ao imóvel, onde o chat funciona |

A regra de posse **não** foi afrouxada: quem não é dono do lead continua levando
403 (provado no probe, caso C).

## 3. Testes

`toka/src/apps/portal/pages/PortalDealDetail.test.tsx` (2 casos novos):

| Caso | Trava |
| --- | --- |
| proprietário abrindo o canal | chama `openDirectChannel` com o **lead dele**, e **não** com o `customer_id` do negócio |
| assinante sem lead próprio | navega para a lista de conversas e **não** chama o endpoint com lead alheio |

Suíte do portal + utils: **24 arquivos / 187 testes ok**; `tsc --build` limpo.

## 4. Verificação de runtime

`scripts/review/portal_canal_probe.sh` (transcrição: `portal-canal-probe.txt`) —
o mesmo lead do relato, três identidades:

| Identidade | Resultado |
| --- | --- |
| dona do lead (`7f8bfca2…`, o caso do navegador da cliente) | **200** `Canal aberto` + `channel_id` |
| dona do lead com tenant da imobiliária | **200** (o tenant do token não participa da checagem de posse do portal) |
| outro cliente da mesma imobiliária | **403** `Você não tem acesso a esta oportunidade.` (posse preservada) |

Imagem do frontend reconstruída e `healthy` — **hard refresh no portal** e o
botão volta a funcionar para os dois lados do negócio (locatário e proprietário).

## 5. Continuação registrada

O 403 chegava à tela como toast genérico ("Erro ao falar com imobiliária"),
mesmo quando a causa era o cliente tentar falar sobre um atendimento que não é
dele (caso C). Vale a interface distinguir 403 (sem acesso àquele atendimento)
de falha de rede — o texto do servidor já vem claro
("Você não tem acesso a esta oportunidade.").
