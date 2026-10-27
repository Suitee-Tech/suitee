# Diagnóstico de UX — Portal do Cliente

**Data:** 27/10/2026  
**Escopo:** portal do cliente (Toka), jornada lead-only, negócios em andamento, múltiplos leads/negócios, multiempresa e integração com o site da imobiliária.  
**Método:** revisão de código, análise heurística, teste real do cliente Dieggo Santos em produção local, simulação de múltiplos leads e comparação entre telas.

## Veredito executivo

O portal já tem uma base acima da média para o estágio do produto:

- vocabulário por persona (comprador, locatário, vendedor, locador, fiador etc.);
- lead-only com recomendação, corretor, visita e chat;
- negócio com stepper, próxima ação, documentos e site da imobiliária;
- busca de imóveis e links para a vitrine pública;
- tratamento de erro parcial e estados de carregamento.

O problema principal não é falta de tela nem falta de dados. É **falta de contexto persistente de relacionamento**. Quando o cliente tem mais de um lead, mais de um negócio ou mais de uma imobiliária, o portal trata tudo como se houvesse um único contexto ativo. Isso gera ambiguidade justamente nos momentos de decisão:

- “Busca 1” e “Busca 2” não dizem qual imóvel, imobiliária ou etapa;
- “Transação #abc123” não diz de qual imobiliária nem de qual imóvel é o negócio;
- o cliente com negócio perde a visão dos outros atendimentos;
- a identidade da imobiliária aparece no detalhe do negócio, mas não na home lead-only, no switcher ou nos atalhos;
- o menu e a navegação mudam de vocabulário conforme a persona do contexto ativo, sem deixar claro qual contexto está ativo.

**Prioridade recomendada:** resolver o contexto (imobiliária + relacionamento + etapa) antes de adicionar novas features.

![Home lead-only no desktop](assets/lead-only-desktop.png)

## Personas e estados considerados

| Persona / estado | O que o portal já faz | Principal risco de UX |
|---|---|---|
| Comprador com lead, sem negócio | Recomendação, match, corretor, visita, chat, busca | Não sabe em que etapa do atendimento está; a “busca” não tem nome |
| Locatário com lead, sem negócio | Busca inicial em locação, recomendações | Mesma falta de etapa/identidade; pode ver labels de compra |
| Proprietário/vendedor com lead | Vocabulário “Meus imóveis”, sem “Explorar imóveis” | Se o papel vier vazio, cai em texto neutro e perde a leitura de lado |
| Locador com lead | Foco em locação/repasses | Ainda não vê claramente a imobiliária e o corretor no topo |
| Cliente com negócio em negociação/proposta/análise/contrato | Stepper, próxima ação, documentos, site | O switcher não identifica imobiliária/imóvel; outros leads somem |
| Cliente com múltiplos negócios | DealSwitcher | Todos são “Transação #...” e a escolha não tem contexto visual |
| Cliente com múltiplas imobiliárias | Dados cross-tenant no backend | A interface não mostra a empresa; parece um único relacionamento |
| Múltiplos leads + negócios simultâneos | Nenhuma visão unificada | O overview de leads é desligado quando existe negócio |
| Fiador/testemunha | Texto neutro/por papel | A persona não deixa clara a função e a próxima ação |
| Pós-negócio (locação/financeiro) | Financeiro, repasses, locações | Cards usam IDs e não agrupam por imobiliária/imóvel |

## O que já está bom e deve ser preservado

1. **Persona no texto.** O dicionário central em `portalPersona.ts` evita o texto genérico que existia antes. Comprador, locatário, vendedor e locador têm vocabulário próprio.
2. **Lead-only não é um estado vazio.** A home apresenta jornada, recomendação, corretor, visita e chat.
3. **Negócio tem hierarquia de ação.** O detalhe do negócio combina stepper, “Próxima ação”, documentos e acesso rápido.
4. **Integração com o site.** Existe link “Ver anúncio no site” por imóvel e cartão “Site da imobiliária” no detalhe do negócio.
5. **Erros parciais.** O detalhe do negócio não derruba a tela inteira quando um recurso falha.
6. **Mobile-first.** A navegação inferior, os cartões e os alvos de toque funcionam bem no celular.
7. **Privacidade e isolamento.** As consultas do portal são deliberadamente cross-tenant por posse da conta/e-mail, com o tenant da imobiliária vindo do lead/negócio. A correção de UX não pode quebrar esse modelo.

## Achados priorizados

### P0 — Contexto de imobiliária e relacionamento ausente

**Evidência**

- A home lead-only diz apenas “Seu atendimento” e “a imobiliária”; não mostra nome, logo, cor ou site da empresa.
- `PortalOverviewLead` traz `tenant_id`, mas não `tenant_name`/identidade.
- `DealDTO` traz `tenant_id`, mas não nome da imobiliária.
- O `DealSwitcher` mostra apenas `Transação #...`, status e papel.
- O cartão `PortalAgencySiteCard` existe, mas só é renderizado no detalhe do negócio.
- Os chips de múltiplos leads mostram “Busca 1”, “Busca 2”, sem empresa, imóvel, bairro ou etapa.

**Impacto**

Em um cenário multiempresa, o cliente não sabe com quem está falando, qual catálogo está vendo ou a qual imobiliária pertence um pedido de visita/chat. A confiança e a sensação de isolamento caem, mesmo que o backend esteja correto.

**Recomendação**

Criar um **cabeçalho de contexto do relacionamento** reutilizado em home, leads, imóveis, financeiro e detalhe:

- logo + nome da imobiliária;
- cor da marca;
- corretor responsável;
- imóvel principal;
- etapa atual;
- link “Site da imobiliária”;
- seletor de contexto agrupado por imobiliária.

### P0 — “Busca 1/2” não é um seletor de relacionamento

**Evidência**

- `PortalDashboard` cria as opções como `Busca ${index + 1}`.
- A seleção não é persistida; ao recarregar, volta para `overview[0]`.
- O chip não informa status, imóvel, bairro, tipo de busca, corretor ou data.
- Em simulação com dois leads, a única diferença visível é o número.

![Múltiplos leads com “Busca 1” e “Busca 2”](assets/multi-lead.png)

**Impacto**

O cliente precisa abrir cada aba e memorizar qual atendimento é qual. Com três ou mais leads, a tela vira tentativa e erro. É um dos pontos mais críticos para o cenário “diversos leads”.

**Recomendação**

Substituir por cartões/abas com:

- título do imóvel ou resumo da busca (“Apartamento em Atibaia”);
- bairro/cidade;
- status do atendimento;
- corretor e imobiliária;
- miniatura;
- última atualização;
- indicação de visita/pendência.

Persistir a seleção por cliente e por imobiliária, não uma chave global.

### P0 — Leads desaparecem quando existe um negócio

**Evidência**

- `usePortalOverview(!isLoading && !activeDeal)` só busca o overview quando **não** existe negócio ativo.
- O branch `if (!activeDeal)` é a única home que exibe leads, recomendações e visitas do lead.
- Com qualquer negócio ativo, a home passa direto para o layout de negócio; não há seção “outros atendimentos” nem contagem de leads.
- `/portal/leads` existe, mas em teste real retornou “Nenhum interesse registrado” enquanto a home mostrava um lead e uma recomendação.

![Página /portal/leads vazia enquanto a home tem lead](assets/leads-empty.png)

**Impacto**

Um cliente que está comprando um imóvel e também tem um atendimento de locação, uma proposta antiga ou outro lead perde a visão desse outro relacionamento. A promessa “quando um negócio for aberto, ele aparece aqui” não cobre “os outros continuam aqui”.

**Recomendação**

A home deve ser uma **visão de relações**, sempre carregando leads e negócios:

- seção “Em andamento” com negócios;
- seção “Atendimentos” com leads sem negócio;
- seção “Concluídos”/histórico;
- filtros por imobiliária e etapa;
- badges de visita/pendência.

Não remover o layout atual de negócio; ele passa a ser um dos blocos.

### P1 — Switcher de negócios sem imóvel, imobiliária ou etapa visual

**Evidência**

- `DealSwitcher` exibe `Transação #display_id`, estágio e papel.
- Não exibe imobiliária, imóvel, bairro, valor, corretor ou data.
- No detalhe do negócio o cliente vê `PortalAgencySiteCard`; no switcher não.

**Recomendação**

Evoluir para “Meus negócios” com cartões ricos e busca/filtro. Manter o switcher rápido no topo, mas com contexto mínimo: imobiliária, imóvel, etapa e papel.

### P1 — Lead-only sem etapa, status ou próxima ação

**Evidência**

- O lead real do teste aparece como “Seu atendimento” e “Bem-vindo(a) à sua jornada”.
- O status `CONTACTED` existe no CRM, mas não aparece na home.
- Não há timeline “contato → visita → proposta → negócio”.
- A recomendação aparece antes de o cliente entender em que ponto do atendimento está.
- O card de recomendação usa “Sugestões do seu corretor” no plural mesmo com uma única sugestão.

![Home lead-only: recomendação e visita, mas sem etapa do atendimento](assets/lead-only-mobile.png)

**Recomendação**

Adicionar um bloco compacto de jornada:

1. Contato recebido;
2. Em atendimento;
3. Visita;
4. Proposta/negócio.

Com status atual, data da última interação e **próxima ação** (“Confirmar visita”, “Falar com corretor”, “Aguardar proposta”). O CTA principal deve ser um só por etapa, não dois botões equivalentes no topo.

### P1 — `/portal/leads` é uma lista técnica, não uma experiência de cliente

**Evidência**

- A página mostra `ID: {l.id}`, badge com status cru e, no máximo, título/localização.
- Não tem imagem, preço, etapa, corretor, imobiliária, última interação, CTA de visita/chat ou link para o atendimento.
- O estado vazio diz “Seus imóveis favoritos e interesses aparecerão aqui”, misturando favoritos com leads.
- No teste real, a página estava vazia embora a home tivesse um lead.

**Recomendação**

Transformar em “Meus atendimentos” e reutilizar o mesmo card de relacionamento da home. Se a página não tiver dados confiáveis, ela deve ser **removida da navegação** até ser corrigida, sem remover o fluxo de leads da home.

### P1 — `/portal/imoveis` achata leads e imobiliárias

**Evidência**

- `collectLeadProperties` junta propriedades de todos os leads em uma lista única.
- O card não informa de qual atendimento/imobiliária veio.
- Com dois leads, as sugestões ficam misturadas; o cliente não sabe qual corretor fez cada sugestão.
- Cards de locação usam `Imóvel #{r.property_id.slice(0, 8)}` na seção do proprietário.

![Imóveis do atendimento com um único lead](assets/imoveis-atendimento.png)

**Recomendação**

Agrupar por atendimento/imobiliária, com cabeçalho do corretor e origem (“Sugestão de Marina · Imobiliária X”). Manter a lista plana como opção “Todos”, mas com chips de origem.

### P1 — Busca do portal não tem a paridade prometida com o site

**Evidência**

- A busca lead-only permite texto e alternância venda/locação; não tem cidade, bairro, tipo de imóvel, quartos ou faixa de preço na interface.
- O site já tem filtros, coleções dinâmicas (`/venda`, `/aluguel`, `/apartamentos` etc.) e contadores.
- A busca do portal mostra até 30 itens e não tem paginação.
- O texto “Seleções para você” pode sugerir curadoria mesmo quando a lista é a vitrine completa.

![Busca lead-only: texto e venda/locação, sem filtros do site](assets/buscar-lead.png)

**Recomendação**

Levar os filtros do site para o portal ou abrir a vitrine com contexto de retorno. No mínimo: tipo de imóvel, cidade/bairro, faixa de preço e ordenação. Exibir a origem de cada resultado.

### P1 — Persona global muda a navegação sem o cliente perceber

**Evidência**

- `usePortalPersona` usa o negócio ativo; sem negócio, usa o papel do primeiro/ativo lead.
- O rótulo da aba “Imóveis” muda entre “Imóveis” e “Meus imóveis” conforme a persona.
- Menu financeiro e textos de “boletos/repasses” também mudam.
- Com um cliente comprador e outro proprietário, a troca de contexto altera a navegação inteira.

**Impacto**

O cliente pode achar que perdeu uma funcionalidade quando troca de relação, ou agir no contexto errado.

**Recomendação**

Manter o vocabulário por persona, mas **exibir o contexto ativo** e não mudar a estrutura global silenciosamente. Em contextos mistos, usar rótulos neutros (“Imóveis”, “Financeiro”) e adaptar o conteúdo interno.

### P2 — Hierarquia e repetição de CTAs na home lead-only

**Evidência**

- “Falar com meu corretor” aparece no card de boas-vindas e novamente no card de recomendação.
- “Ver imóveis do atendimento” e “Ver imóvel” competem com a recomendação principal.
- A mensagem “Assim que um negócio for aberto...” fica no rodapé, longe do topo onde o cliente procura status.

**Recomendação**

Um CTA primário por etapa, ações secundárias em menu/“Ver detalhes” e status no topo.

### P2 — Estados vazios e de erro sem saída

**Evidência**

- `/portal/imoveis` sem itens mostra “Nenhum imóvel no seu atendimento”, mas não oferece CTA para busca/chat.
- `/portal/leads` vazio não oferece ação.
- Erro do overview pode conviver com recomendações carregadas sem explicar o que está desatualizado.
- A busca lead-only depende de duas fontes; uma falha pode esconder a outra.

**Recomendação**

Todo estado vazio deve ter uma ação: “Falar com corretor”, “Explorar imóveis” ou “Tentar novamente”. Separar visualmente “não há dados” de “não foi possível carregar”.

### P2 — Status crus, IDs e terminologia inconsistente

**Evidência**

- `/portal/leads` mostra `CONTACTED`/status técnico e `ID`.
- Locações mostram `Locação #{id}` e `Imóvel #{id}`.
- Recomendações usam “Sugestões” (plural) e “match”/“compatível” em pontos diferentes.
- A home usa “atendimento”, “jornada”, “busca” e “interesses” para o mesmo lead.

**Recomendação**

Criar um vocabulário único de cliente:

- “Atendimento” para o lead;
- “Negócio” para a esteira;
- “Imobiliária” e “Corretor” sempre explícitos;
- status traduzidos e com ícone/cor;
- nunca exibir UUID/ID técnico.

### P2 — Financeiro e locações sem contexto de imobiliária/imóvel

**Evidência**

- `PortalRentals` usa `Locação #{id.slice(0,8)}` e agrupa apenas por “locatário/locador”.
- `PortalFinance` usa o `DealSwitcher` sem imobiliária/imóvel.
- `PortalImoveis` na seção de locações usa `Imóvel #{property_id.slice(0,8)}`.

**Recomendação**

Todo item financeiro/locação deve mostrar imobiliária, imóvel (título/endereço), papel e status. Agrupar por imobiliária quando houver mais de uma.

### P3 — Acessibilidade e detalhes de interação

- A navegação inferior fixa cobre conteúdo em screenshots de página inteira, embora o layout reserve padding; revisar `scroll-margin` e foco ao navegar por âncoras.
- Chips “Busca 1/2” têm rótulo insuficiente para leitor de tela; usar `aria-label` com imobiliária/imóvel/etapa.
- Botões de card concorrentes (“Agendar” e “Ver detalhes”) precisam de hierarquia visual e foco previsível.
- Toasts sobrepõem o conteúdo no mobile; posicionar acima da bottom nav.
- Garantir que a troca de contexto anuncie a mudança (`aria-live`) e restaure o foco no título do atendimento.

## Arquitetura de informação recomendada

```text
Portal
├── Início (Minhas relações)
│   ├── Em andamento (negócios)
│   ├── Atendimentos (leads)
│   ├── Histórico
│   └── Filtros: imobiliária, etapa, papel
├── Atendimento / Negócio (contexto)
│   ├── Cabeçalho: imobiliária + corretor + imóvel + etapa
│   ├── Próxima ação
│   ├── Jornada/status
│   ├── Imóveis, visitas, mensagens
│   └── Site da imobiliária
├── Imóveis (busca)
├── Mensagens
├── Financeiro
└── Menu
```

### Componente central proposto: `RelationshipContext`

Um único objeto de contexto para todas as telas:

```ts
type RelationshipContext = {
  kind: "lead" | "deal";
  id: string;
  tenantId: string;
  tenantName: string;
  tenantLogoUrl?: string;
  propertyTitle?: string;
  propertyLocation?: string;
  roleLabel: string;
  stageLabel: string;
  brokerName?: string;
  lastActivityAt?: string;
  nextAction?: { label: string; href: string };
};
```

A home, o switcher, o cabeçalho, o financeiro e o detalhe passam a consumir esse contrato. Isso evita que cada tela invente seu próprio rótulo e preserva a lógica de persona já existente.

## Roadmap sugerido

### Sprint 1 — Correções P0, sem remover telas

- incluir `tenant_name`, `tenant_logo`, `status`, `stage` e `last_activity` no overview e no `DealDTO` (ou endpoint agregado);
- sempre buscar overview, mesmo com negócio ativo;
- home com seções “Em andamento” e “Atendimentos”;
- trocar “Busca 1/2” por cards ricos com imobiliária/imóvel/etapa;
- exibir identidade da imobiliária no topo do atendimento lead-only;
- persistir o contexto selecionado por cliente.

**Critério de aceite:** com 1 negócio + 2 leads, o cliente identifica os três contextos na primeira dobra e acessa cada um sem perder o outro.

### Sprint 2 — Consolidação da navegação

- criar a rota `/portal/atendimentos/:id` ou transformar `/portal/leads` em hub de relacionamento;
- unificar card de lead e card de negócio;
- DealSwitcher com imobiliária, imóvel, etapa e busca;
- agrupar `/portal/imoveis` por atendimento/imobiliária;
- tornar o site da imobiliária um cartão de contexto em todo relacionamento.

**Critério de aceite:** cliente com duas imobiliárias e três relações entende a origem de cada chat, visita e imóvel.

### Sprint 3 — Paridade e polimento

- filtros do site no portal (tipo, cidade/bairro, preço, quartos);
- estados vazios com CTA;
- status localizados, IDs removidos, labels plurais corrigidos;
- toasts/scroll/foco/acessibilidade;
- telemetria de troca de contexto e conclusão de próxima ação.

## Funcionalidades que não podem ser perdidas

- Chat por lead e por negócio.
- Solicitação, alteração, cancelamento e `.ics` de visitas.
- Recomendações e match.
- Busca de imóveis, favoritos e links para a vitrine.
- Stepper, próxima ação, documentos, checklist, propostas e assinatura no negócio.
- Financeiro, boletos, repasses, informe de rendimentos e locações.
- Notificações, suporte, perfil, LGPD e termos.
- Isolamento de dados cross-tenant por posse da conta/e-mail.
- Navegação inferior e vocabulário por persona.

## Métricas para validar a evolução

- tempo até identificar a relação correta;
- percentual de sessões com mais de uma relação em que o contexto é trocado sem erro;
- cliques em CTA errado por engano de imobiliária;
- conclusão de “próxima ação” por etapa;
- chamados de suporte do tipo “não sei de qual imobiliária é”;
- abandono em `/portal/leads` e `/portal/imoveis`;
- tarefas concluídas em cenário multiempresa.

## Referências de código

- Home e lead-only: `toka/src/apps/portal/pages/PortalDashboard.tsx`
- Switcher de negócios: `toka/src/apps/portal/components/DealSwitcher.tsx`
- Contexto e dados: `toka/src/apps/portal/context/PortalDealsContext.tsx`
- Persona e dicionário: `toka/src/apps/portal/lib/portalPersona.ts`
- Lista de leads: `toka/src/apps/portal/pages/PortalLeads.tsx`
- Imóveis do atendimento: `toka/src/apps/portal/pages/PortalImoveis.tsx`
- Busca: `toka/src/apps/portal/pages/PortalBuscar.tsx`
- Navegação: `toka/src/apps/portal/navigation.ts`
- Detalhe do negócio: `toka/src/apps/portal/pages/PortalDealDetail.tsx`
- Site da imobiliária no portal: `toka/src/apps/portal/components/PortalAgencySiteCard.tsx`
- Backend do overview: `toca-crm/internal/service/lead_service.go`
