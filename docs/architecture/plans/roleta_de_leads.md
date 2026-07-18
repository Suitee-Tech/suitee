# Especificação Técnica: Roleta de Leads, SLA e Escalação

> **Status:** especificação histórica parcialmente implementada; confirme o estado canônico em `docs/TODO.md` e no código atual.

## 1. Visão Geral da Arquitetura

O sistema de Roleta de Leads é responsável por distribuir leads de forma inteligente, automática e justa entre os corretores da imobiliária, respeitando regras de negócio (filtros), limites de capacidade e acordos de nível de serviço (SLA). 

A solução é distribuída através de microsserviços:
- **`toca-crm`**: Gerencia as regras da roleta, executa os algoritmos de distribuição e monitora quebras de SLA.
- **`toca-comm`**: Consome eventos de atribuição e escalação para notificar corretores e gerentes (Push, WhatsApp, Email).
- **`toka` (Frontend)**: Interface de configuração para o administrador e recepção em tempo real (WebSockets/SSE) para o corretor.

---

## 2. Motor de Distribuição (`toca-crm`)

O motor de distribuição será implementado no [lead_roulette_service.go](file:///Users/macbookair/toca/toca-crm/internal/service/lead_roulette_service.go). O fluxo de entrada ocorre quando um evento `lead.created` é consumido ou a API de criação de lead é chamada sem um `assigned_broker_id`.

### 2.1. Pipeline de Elegibilidade (Filtros)
Antes de aplicar o algoritmo de distribuição, o motor deve filtrar o pool de corretores (`ActiveBrokers` ou `StageBrokerPools`).

1. **`RespectSpecialty`**: Verifica as tags/categorias do lead (ex: "Locação", "Comercial") e cruza com o array de especialidades do corretor.
2. **`RespectRegion`**: Usa indexação geoespacial ou match de strings entre o bairro/cidade de interesse do lead e as áreas de atuação do corretor.
3. **`RespectSchedule`**: Valida se `time.Now()` está dentro da grade de horários de expediente configurada no perfil do corretor. Corretores offline ou em pausa manual são ignorados.
4. **`AutoCapLimit`**: Conta a quantidade de leads em status ativo (ex: `NEW`, `IN_PROGRESS`) associados ao corretor. Se `count >= max_active_leads`, o corretor é removido do pool elegível para esta rodada.

### 2.2. Algoritmos de Distribuição (`DistMethod`)
Após o filtro, aplica-se a estratégia definida na configuração (`RouletteConfig` em [roulette.go](file:///Users/macbookair/toca/toca-crm/internal/domain/lead/roulette.go)):

- **`sequential` (Round-Robin)**: 
  - Utiliza o `LastIndex` do tenant (ou `StageLastIndex[stage]`) persistido no banco (Postgres/JSONB).
  - O próximo corretor é `Pool[ (LastIndex + 1) % len(Pool) ]`.
  - Atualiza o `LastIndex` atomicamente.
- **`load_balance` (Balanceamento de Carga)**:
  - Executa uma query de agregação buscando o corretor do pool elegível com a **menor** contagem de leads ativos no momento.
- **`weighted` (Peso Ponderado)**:
  - Lê a propriedade `Weight` ou `ConversionRate` do perfil do corretor.
  - Implementa um algoritmo de seleção aleatória ponderada (ex: roleta viciada), onde corretores com maior peso têm intervalos maiores de probabilidade.
- **`priority` (Prioridade por Especialidade)**:
  - Cria um sub-pool apenas com corretores marcados como "Especialistas Top" para a característica do lead.
  - Tenta distribuir sequencialmente neste sub-pool. Se vazio (todos ocupados ou offline), faz o *fallback* para o pool geral.

---

## 3. Motor de SLA e Escalação (`toca-crm`)

O controle de tempo será gerenciado pelo [lead_sla_service.go](file:///Users/macbookair/toca/toca-crm/internal/service/lead_sla_service.go), transformado em um Worker/Cron.

### 3.1. Estrutura de Dados do Lead
O modelo de Lead precisará dos seguintes campos adicionais para controle de estado da roleta:
- `status`: Deve suportar o estado `PENDING_ACCEPTANCE`.
- `assigned_at`: Timestamp de quando o lead foi roteado para o corretor atual.
- `expires_at`: Timestamp exato de quando o SLA atual expira.
- `roulette_retries`: Inteiro contando quantas vezes o lead foi rejeitado ou expirou.
- `escalation_level`: Inteiro indicando o passo atual na cadeia de escalação.

### 3.2. Worker de Monitoramento (Cron)
- Executa a cada 1 minuto.
- Busca leads com `status == "PENDING_ACCEPTANCE"` e `expires_at <= time.Now()`.
- **Ação Pos-Expirado**:
  - Remove o `assigned_broker_id`.
  - Avalia o `SLATier` aplicado ao lead. Se `actions.autoPauseBroker == true`, atualiza o status do corretor no banco para `PAUSED_BY_SLA`.
  - Incrementa `roulette_retries`.
  - Se `roulette_retries < maxRetries`: Reenvia para a roleta (aciona o `LeadRouletteService` ignorando o corretor anterior).
  - Se `roulette_retries >= maxRetries`: Inicia o fluxo de Escalação.

### 3.3. Cadeia de Escalação (`EscalationStep`)
Baseado no array de `Escalation` configurado, o motor agenda e dispara eventos para a fila do RabbitMQ:
- Publica o evento `lead.escalated` com payload contendo a ação exigida:
  - `notify_manager`: Dispara notificação para os gestores da equipe.
  - `redirect_team`: Altera o pool de distribuição para uma equipe de plantão de emergência.
  - `notify_whatsapp`: Envia alerta urgente via WhatsApp.
  - `auto_assign_supervisor`: Atribui diretamente (forçado) ao ID do supervisor e atualiza o lead para `ACCEPTED`.

---

## 4. Mensageria e Notificações (`toca-comm`)

Quando o `toca-crm` atribui um lead ou executa uma escalação, ele não interage com APIs externas diretamente.
1. O CRM publica eventos no EventBus (RabbitMQ): `lead.assigned`, `lead.sla_expired`, `lead.escalated`.
2. O `toca-comm` consome estes eventos.
3. Ele consulta as permissões de notificação (`NotifChannels` de `RouletteConfig` ou preferências do corretor).
4. **Canais Suportados**:
   - **WhatsApp**: Integração com API (ex: Z-API, Twilio, Meta) para enviar template "Você tem um novo lead de [Nome], responda em [X] minutos".
   - **Push App**: Integração com Firebase Cloud Messaging (FCM) para enviar notificação *Silent* ou *Heads-up* para o app mobile do corretor.

---

## 5. Frontend, UI e UX (`toka`)

A interface de configuração já existe em [SLARulesConfig.tsx](file:///Users/macbookair/toca/toka/src/app/components/SLARulesConfig.tsx). A especificação foca nas novas implementações de teste e feedback real-time.

### 5.1. Simulador de Distribuição (Painel Admin)
- **Endpoint Backend**: `POST /api/v1/leads/roulette/simulate` já definido na documentação e mapeado no API Gateway. Deve rodar o motor em modo *Dry-Run* (transação com *rollback* ou in-memory).
- **UI**: Modal em [LeadRoulette.tsx](file:///Users/macbookair/toca/toka/src/app/pages/LeadRoulette.tsx) que permite criar um "Lead Fake" escolhendo Tags (Ex: Locação, VIP) e Origem.
- **Visualização**: Exibir uma timeline de execução. Exemplo de output do simulador:
  - *Filtro Schedule*: 2 corretores removidos (offline).
  - *Filtro Cap Limit*: 1 corretor removido (atingiu limite).
  - *Algoritmo (Weighted)*: Sorteado corretor "João Silva" (Peso 1.5).
  - *SLA Aplicado*: Nível "VIP" (1 minuto para aceite).

### 5.2. Recepção de Leads (Workspace do Corretor)
- **WebSockets / Server-Sent Events (SSE)**: O gateway da API precisa manter conexões persistentes com o frontend autenticado (`toka`).
- Ao receber o evento `lead.assigned` do RabbitMQ que corresponda ao `broker_id` do usuário logado:
  - Envia payload via WS para o cliente.
  - O React dispara um Modal overlay (bloqueando a tela se necessário) com os botões **"Aceitar Lead"** (verde) e **"Recusar"** (vermelho).
  - Um cronômetro decrescente (`timeLimitMin`) roda visualmente na tela.
  - Toca um efeito sonoro (se o navegador permitir) para capturar a atenção imediata.

---

## 6. Segurança e Permissões (`toca-auth`)

- As rotas de configuração (`PUT /leads/roulette`, `POST /leads/roulette/simulate`) no `toca-crm` devem manter a verificação estrita do middleware de permissão `leads:configure_roulette`.
- Apenas usuários com `Role == ADMIN` ou `Role == MANAGER` no escopo do Tenant terão permissão de leitura/escrita nestas configurações.
- **Auditoria**: O endpoint `PUT /leads/roulette` deve gerar uma entrada no `RouletteHistoryRepository` toda vez que a configuração for alterada, armazenando o diff das alterações e o ID do usuário que fez a modificação, para fins de auditoria.
