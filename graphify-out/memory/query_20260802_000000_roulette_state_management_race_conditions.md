---
type: "fix"
date: "2026-08-02T03:00:00.000000+00:00"
question: "Resolução de inconsistências de estado no toggle Retomar/Pausar corretores da roleta e Pausar Distribuição — otimismo, race conditions e replication lag"
contributor: "manual"
outcome: "useful"
source_nodes: ["LeadsContext", "setActiveRouletteAgents", "setIsRouletteEnabled", "fetchRouletteConfig", "rouletteVersionRef", "rouletteMutationRef", "rouletteCooldownUntilRef", "isAbortedError", "retry.ts", "AgentsContext"]
---

# Q: Resolução de inconsistências de estado no toggle Retomar/Pausar corretores da roleta

## Lessons Learned

### 1. React 18 batching: nunca compute valores dentro do updater de setState para uso síncrono
Em React 18, updaters de `setState` são enfileirados e executados quando o React processa o batch — NÃO imediatamente. Se você declara `let computedNext` e a popula dentro do updater, o valor só estará disponível após o batch. Qualquer leitura síncrona logo após o `setState` encontrará `undefined`.
- **Solução**: compute tudo sincronamente a partir de um `useRef` (ex: `activeRouletteAgentsRef.current`) antes de chamar `setState`.

### 2. Anti-padrão: setState dentro do updater de outro setState
Chamar `setTogglingAgents()` dentro do updater de `setActiveRouletteAgentsState()` causa comportamento imprevisível. React processa o setState interno como uma renderização aninhada, podendo perder atualizações em cliques subsequentes.
- **Solução**: mova o `setTogglingAgents` para fora do updater, chamando-o após o `setActiveRouletteAgentsState`.

### 3. Replication lag: o write vai para o primary, o read subsequente bate no replica
Após um `PUT /leads/roulette` bem-sucedido (que retorna o estado correto), o WebSocket dispara um `fetchRouletteConfig` que faz `GET` e retorna dados ANTIGOS (antes da replicação). Isso sobrescreve o estado correto com dados stale.
- **Solução**: `rouletteCooldownUntilRef` — após sucesso da mutation, bloqueia `fetchRouletteConfig` de aplicar resultados por 2 segundos. Após esse prazo, o banco está consistente.

### 4. Unificar tracking de mutations: um único ref para todas as mutations do mesmo recurso
Usar refs separados (`activeAgentsMutationRef` + `rouletteMutationPromiseRef`) para mutations do mesmo endpoint (`PUT /leads/roulette`) faz com que `fetchRouletteConfig` espere apenas por uma delas, enquanto a outra pode estar em voo e ter seu estado otimista sobrescrito pela reconciliação WebSocket.
- **Solução**: unificar em `rouletteMutationRef` que rastreia qualquer mutation de roleta. `fetchRouletteConfig` espera por este ref.

### 5. Placeholder promise para bloquear WS antes de qualquer mudança de estado
Há uma janela entre `++rouletteVersionRef` e `rouletteMutationRef.current = mutationPromise` onde o WS pode disparar, ver mutation ref null, buscar estado antigo e aplicá-lo.
- **Solução**: setar um placeholder promise em `rouletteMutationRef.current` ANTES de qualquer mudança de estado, depois substituir pela mutation real.

### 6. ERR_ABORTED / ERR_NETWORK: unificar detecção de requests abortados
`net::ERR_ABORTED` (Chrome) não era reconhecido por nenhum dos 4 pontos de verificação (`retry.ts`, `AgentsContext`, `api.ts`, `errorToast.ts`). Cada um tinha sua própria lista duplicada de patterns, e nenhum incluía `ERR_NETWORK` ou `ERR_ABORTED`. Requests abortados eram retentados 3 vezes (1.5s de delay).
- **Solução**: função `isAbortedError()` exportada de `retry.ts` e usada em todos os pontos. Inclui `ERR_NETWORK`, `ERR_ABORTED`.

### 7. Usar retorno direto da API em vez de GET extra de confirmação
`PUT /leads/roulette` já retorna o `RouletteConfig` completo. Fazer um `GET` extra após o PUT adiciona latência e cria janela de race condition onde o GET pode retornar dados stale.
- **Solução**: aplicar `config.active_brokers` e `config.enabled` diretamente da resposta do PUT.

## Affected Files
- `toka/src/shared/context/LeadsContext.tsx` — principal: `setActiveRouletteAgents`, `setIsRouletteEnabled`, `fetchRouletteConfig`
- `toka/src/shared/lib/retry.ts` — `isAbortedError()` exportada
- `toka/src/shared/context/AgentsContext.tsx` — usa `isAbortedError()`
- `toka/src/shared/services/api.ts` — usa `isAbortedError()`
- `toka/src/shared/services/errorToast.ts` — usa `isAbortedError()`
- `toka/src/shared/pages/LeadRoulette.tsx` — UI com togglingAgents + Loader2 spinner

## Outcome
- Signal: useful
- Estado do frontend agora responde consistentemente aos toggles Retomar/Pausar e Pausar Distribuição.

## Source Nodes
- LeadsContext
- setActiveRouletteAgents
- setIsRouletteEnabled
- fetchRouletteConfig
- rouletteVersionRef
- rouletteMutationRef
- rouletteCooldownUntilRef
- isAbortedError
- retry.ts
- AgentsContext
