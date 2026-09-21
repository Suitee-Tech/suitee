# Incidente: corretor abre a conversa com o lead e o cliente convidado não vê a mensagem no portal

**Data:** 2026-09-21 (relatado com screenshots do painel `/mensagens` e do portal `/portal/mensagens`).
**Sintoma:** o corretor abre uma conversa "Direto" com o lead pelo painel da
imobiliária e envia a mensagem; o lead é convidado para o portal e, com acesso, a
tela **Mensagens** mostra "Nenhuma conversa disponível / Suas conversas —
Selecione uma conversa para falar com a imobiliária".
**Módulos tocados:** `toca-comm` (dono do canal) e `toca-deal` (dono da rota
`/client-portal/channels`).

## 1. Causa raiz (duas, independentes)

O canal do relato, lido direto do banco:

```
comm.channels  b78b1caf-8f2b-4bcb-8fe2-2438c9f0468f  "Anúncio Marcelo"  type=direct
  tenant_id    de1c7bb5-b93f-4d4d-86e7-9430f94c404b   (imobiliária)
  participants ["c7f105dd-3e68-435b-a4cc-ea456ea52551",   ← crm.brokers.id (Juliana, corretora)
                "4de1b561-919b-45b8-ad01-432859a7c57a"]   ← crm.leads.id   (Marcelo, o LEAD)
  messages     "Bom dia, Marcelo. Podemos anunciar seu imóvel?" (sender = corretora, 00:19:59)
```

O cliente do portal **não autentica com o id do lead** — autentica com a conta
criada no convite:

```
crm.leads  4de1b561-…  AccountID = 5b11063c-a7df-4a2e-b1fd-cfe9cdab31e6
toca_auth.accounts     5b11063c-…  (criada 00:09:10, o convite; lead atualizado 00:18:21)
```

E `deal.deals` estava **vazio**: o vínculo do proprietário com a imobiliária
existia só no atendimento (lead), nenhum negócio aberto.

| # | Defeito | Onde | Efeito |
| - | - | - | - |
| A | **Identidade do participante**: o painel escolhe o LEAD (`AccountBelongsToTenant` aceita lead por id **ou** por `AccountID`), mas o portal autentica pela CONTA. Nada traduzia um no outro. | `toca-comm` — `AddParticipant`/`CreateChannel`, `checkParticipant`, `ListChannelsByParticipant`, `GetChannelForParticipant` | lista vazia, 404 ao abrir a conversa e 403 ao enviar/ler; sem entrega em tempo real (o hub entrega por `participants`) |
| B | **Tenants derivados só de negócios**: `ListMyChannels` tirava os tenants de `deal.deals`; sem negócio, não consultava o `toca-comm`. | `toca-deal` — `ListMyChannels` | mesmo que o participante estivesse certo, não havia tenant nenhum para listar — "Nenhuma conversa disponível" com o corretor já tendo escrito |

A ordem dos fatos mostra que o defeito A **não** era hipótese de corrida: a conta
do cliente já existia 10 minutos antes de o canal ser criado. O painel apenas
gravou o id que conhece (o lead).

## 2. Correção

Invariante adotada: **participante de canal é a identidade com que o principal
autentica — a conta.** O lead só permanece como participante enquanto o cliente
não foi convidado, e a autorização reconhece o dono quando a conta aparece.

### `toca-comm` (dono do canal)

| Onde | Antes | Depois |
| --- | --- | --- |
| `AddParticipant` / `CreateChannel` | gravava o id recebido (o lead) | `canonicalParticipant`: lead → `lead.AccountID` quando existe (`ClientAccountForLead`); sem conta, mantém o lead |
| `checkParticipant` | igualdade exata de id na lista | resolve as identidades do chamador (`LeadIDsForAccount`) e autoriza pelo conjunto; ao autorizar por lead, **cura** o canal (`ReplaceChannelParticipant`, atômico no SQL) trocando o lead pela conta |
| `ListChannelsByParticipant` | `participants ? $2` | `participants ?| $2::text[]` com o conjunto {conta} ∪ {leads da conta} |
| `GetChannelForParticipant` | exigia o id exato | mesma comparação por conjunto (fallback do cliente do portal, cujo token não traz o tenant da imobiliária) |
| `resolveChannel` | passava só o account | passa o conjunto de identidades (sem recorte de tenant — só as identidades do próprio chamador) |

A autorização **não** foi afrouxada: a identidade de lead só é aceita quando
`crm.leads.metadata->>'AccountID'` aponta para a conta autenticada — o mesmo
principal. Canal de outro cliente continua inacessível (teste
`TestCheckParticipant_DoesNotAuthorizeOtherClientsLeadChannel` + caso de banco).

### `toca-deal` (dono da listagem do portal)

`ListMyChannels` passou a derivar os tenants de **negócios E atendimentos**
(`LeadRepository.ClientLeadTenants`, leitura cross-schema de `crm.leads` pelo
mesmo padrão piloto já usado por `GetInterest`/`Exists`). A falha ao ler
atendimentos não apaga os canais dos negócios e só vira erro quando é a única
explicação para a lista vazia (mantém o estado de erro da tela).

Nada mudou no frontend: a resolução de nome do participante já cobre as duas
identidades (`GetParticipantProfiles` casa `id` **ou** `AccountID`), então o
painel continua mostrando "Marcelo Henrique Tavares" — agora com **2**
participantes em vez de 2 ids do mesmo cliente.

## 3. Testes

| Suíte | Casos |
| --- | --- |
| `toca-comm/internal/service` (`message_service_lead_identity_test.go`) | listagem leva o conjunto de identidades (com e sem tenant); dono do lead é autorizado **e** o canal é curado para a conta; conta sem vínculo **não** entra; fallback por id resolve canal de outro tenant pelo lead; `AddParticipant` grava a conta (e mantém o lead quando não há conta) |
| `toca-comm/internal/repository` (`channel_participant_identity_p1_test.go`, banco descartável `toca_review_qa_*`) | prova o SQL: `ClientAccountForLead` (e o recorte de tenant), `LeadIDsForAccount`, `?|` achando o canal nomeado pelo lead **sem** vazar o canal de outro cliente, `GetChannelForParticipant` por conjunto, cura sem perder participantes e idempotente, cura que não atravessa o tenant |
| `toca-deal/internal/services` | tenant derivado do atendimento sem nenhum negócio (o caso do relato); sem vínculo nenhum não consulta o `toca-comm`; falha de leitura dos atendimentos não vira "você não tem canais" |

`go test ./...` verde em `toca-comm` e `toca-deal`; o teste de banco foi rodado de
verdade contra `toca_review_qa_comm_ident` (6/6 subcasos). Cada defeito foi
reintroduzido sozinho (mutações em `incidente-portal-mensagens-lead-mutacoes.txt`)
para provar que o teste correspondente o pega: `?|` → `? ($2::text[])[1]`,
`checkParticipant` sem o vínculo do lead e `clientTenants` sem os atendimentos
falham exatamente os casos do incidente e voltam a passar revertidos.

## 4. Verificação de runtime (dados reais do relato)

Imagens `toca-comm`/`toca-deal` reconstruídas e containers recriados
(`healthy`). `scripts/review/portal_mensagens_lead_probe.sh` monta a credencial
do portal com a conta real do cliente (`5b11063c…`) e percorre o que a tela
percorre — transcrição em `portal-mensagens-lead-probe.txt`:

| Passo | Resultado |
| --- | --- |
| `GET /api/v1/client-portal/channels` | **200** com `Anúncio Marcelo` (antes: lista vazia) |
| `GET /api/v1/channels/{id}/messages` | **200** com "Bom dia, Marcelo. Podemos anunciar seu imóvel?" |
| `POST /api/v1/channels/{id}/read` | **200** `Messages marked as read` (autorização por participação) |
| `comm.channels` depois | `["5b11063c…" (conta do portal), "c7f105dd…" (corretora)]` — o lead foi curado para a conta |
| Painel (corretora) `GET /api/v1/channels` | o canal continua na lista dela, com `participant_profiles` nomeando os dois lados |

Depois da cura o cliente também volta a receber em tempo real: o hub entrega por
`participants`, que agora traz a conta com que o WebSocket do portal se registra.

## 5. Continuação registrada

- Canais antigos que ainda nomeiam o lead de um cliente **já convidado** ficam
  corretos na primeira leitura autorizada (a cura é por acesso). Um passe único
  em `comm.channels` continua valendo para quem quiser normalizar tudo de uma vez
  sem esperar o primeiro acesso.
- Notificações in-app geradas **antes** desta correção para participantes que
  eram lead id seguem endereçadas a um id que o portal não lê (o cliente nunca as
  vê). É lixo de notificação, não perda de mensagem.
- Vale o mesmo tratamento para outros vínculos que hoje gravam id de domínio em
  `participants` (ex.: `crm.brokers.id` para corretor cujo login é uma conta
  distinta): aqui os dois coincidem, mas a invariante "participante = conta
  autenticável" deveria valer para todos.
