# Suitte Intelligence — De Chatbot If-Based para AI Contextual

## Contexto

A Suitte Intelligence já está conectada ao DeepSeek (function calling nativo) e ao toca-mcp (45 tools, 8 domínios) com isolamento por tenant via RLS. O problema: a camada de orquestração ainda é majoritariamente baseada em regras, não em raciocínio do modelo. O sistema parece um buscador inteligente, não um agente.

Pontos onde isso fica claro hoje:

- **Roteamento por keyword no backend** ([chat_service.go:637-731](toca-ai/internal/service/chat_service.go:637)): `autoToolForUserMessage` substitui o function calling do DeepSeek por `strings.Contains(m, "lead")`. Cobre apenas 4 tools (de 45), em pt-BR, e quebra com sinônimos. Curtocircuita o LLM antes mesmo de ele decidir.
- **Renderização de cards no backend** ([chat_service.go:858-1077](toca-ai/internal/service/chat_service.go:858)): 220 linhas de switch-case extraem campos por chave (`firstString(m, "id", "name", "title")`) e montam blocos `suitee_cards`. Quebra a cada novo schema e força o mesmo formato pra qualquer pergunta sobre o mesmo domínio.
- **Filtro de boilerplate em dois lados** ([chat_service.go:792-855](toca-ai/internal/service/chat_service.go:792) + [AIChat.tsx:130-200](toka/src/app/components/ai/AIChat.tsx:130)): 13 substring matches em pt-BR tentando consertar o output do modelo depois do fato. Frágil a mudança de modelo, idioma ou versão.
- **Confirmação por texto literal** ([chat_service.go:435-442](toca-ai/internal/service/chat_service.go:435)): match em `"CONFIRMAR"` em vez de evento estruturado. Sem possibilidade de editar argumentos antes de confirmar.
- **Detecção read/write por prefixo do nome** ([chat_service.go:444-451](toca-ai/internal/service/chat_service.go:444)): `add_lead_note` é write mas só não passou como read-only por sorte (não bate nenhum prefixo). `toolIsReadOnly` é uma heurística, não um contrato.
- **Sugestões hardcoded** ([AIChat.tsx:62-94](toka/src/app/components/ai/AIChat.tsx:62)): 5 sugestões fixas + algumas por path. Não considera role do usuário, atividade recente, nem contexto da conversa.
- **Sem streaming** ([deepseek_client.go:96](toca-ai/internal/service/deepseek_client.go:96)): `Stream: false` — toda resposta espera o buffer completo, mata o "feel" agentic.
- **MCP sem ACL no listing**: as 45 tools são listadas igualmente para qualquer usuário autenticado; permissão é cobrada só lá embaixo no gateway. AI sugere, usuário tenta, recebe 403.

A meta é trocar scaffolding por confiança no modelo + protocolo estruturado + UX agentic, mantendo o que está bom (isolamento por tenant, function calling nativo, custom blocks, persistência).

## Approach

Três trilhas paralelas, cada uma divisível em fases.

**Fase 1 (foundation)** — A1, A2, A3, A4 + B1: virar a chave de "if-based" para "AI-driven" sem afundar UX. Risco: maior, porque tira muletas. Mitigado por melhor prompt e few-shot.

**Fase 2 (feel)** — A5, A6 + C1, C2, C3: streaming + UX agentic. Onde aparece o "salto" pro usuário.

**Fase 3 (polish & safety)** — B2-B5 + C4-C8: ACL granular, audit, atalhos, sugestões dinâmicas, modo full-screen.

Pode-se entregar fase a fase ou consolidado. A separação ajuda a fazer rollback se algo regredir.

---

## Trilha A — Backend toca-ai: confiar no modelo

### A1. Remover keyword router

Apagar:
- [chat_service.go:637-746](toca-ai/internal/service/chat_service.go:637) — `autoToolForUserMessage`, `extractLeadStatus`, `extractPropertyStatus`, `extractPropertyType`, `extractSmallInt`.
- [chat_service.go:129-211](toca-ai/internal/service/chat_service.go:129) — bloco `if canCallTools { if toolName, args := autoToolForUserMessage(...) }` e flags `autoTriggered`, `autoForce`, `autoSummary`.

**Por quê**: DeepSeek já tem `ToolChoice: "auto"` ([deepseek_client.go:93](toca-ai/internal/service/deepseek_client.go:93)) e o loop principal ([chat_service.go:214-356](toca-ai/internal/service/chat_service.go:214)) já cobre o caso com paralelismo. O auto-router atual cobre 4 de 45 tools com matching de substring — para tudo o resto, o LLM já decide melhor.

### A2. Remover summarizeToolResult; cards via prompt

Apagar [chat_service.go:858-1131](toca-ai/internal/service/chat_service.go:858) — `summarizeToolResult`, `firstString`, `mustSuiteeCards`, `intFromAny`, structs `suiteeCardItem` / `suiteeCardsBlock`, `minInt`.

Mover spec do bloco `suitee_cards` para o system prompt, com schema explícito e dois exemplos:

```
Quando responder uma listagem (leads, imóveis, eventos, deals, charges, etc.),
inclua um bloco ```suitee_cards``` único com este schema:
{
  "title": "<rótulo da seção>",
  "items": [{
    "key": "<id estável>",
    "title": "<título principal>",
    "subtitle": "<contexto>",
    "badges": ["<status>", "<atributo>"],
    "open_path": "/<rota>",
    "copy": "<texto pra copiar>",
    "action_prompt": "<prompt sugerido>"
  }]
}
```

**Por quê**: a switch atual sempre mapeia os mesmos campos, independente da pergunta. O modelo sabe escolher quais campos importam ("leads sem corretor" ⇒ destacar `assignee_name`; "leads agendados hoje" ⇒ destacar `next_appointment`). E novos tools ganham cards de graça, sem PR no toca-ai.

### A3. Remover filtros de boilerplate; consertar o prompt

Apagar:
- [chat_service.go:225-234, 397-422](toca-ai/internal/service/chat_service.go:225) — `nonGenericFirstTurnReply`, `screenLabelFromContext`, `isFirstTurn` e suas chamadas.
- [chat_service.go:792-856](toca-ai/internal/service/chat_service.go:792) — `looksLikeGenericAssistantReply` e `stripAssistantBoilerplate`.
- [AIChat.tsx:130-200](toka/src/app/components/ai/AIChat.tsx:130) — `stripBoilerplate` no frontend.

Reforçar [prompt_builder.go](toca-ai/internal/service/prompt_builder.go):
- Manter as regras existentes (sem cumprimento, sem listar capacidades, sem expor IDs internos, sem emojis).
- Adicionar 2 exemplos curtos contrastando resposta ruim vs boa.
- Spec do bloco `suitee_cards` (A2) e do bloco `suitee_action` (A4 abaixo).
- Variantes de prompt por estado de conversa (primeira mensagem vs em curso) compostas em runtime.

**Por quê**: filtros pós-hoc são tratamento de sintoma. Resposta genérica acontece quando o prompt deixa espaço — fechar esse espaço com instruções e few-shot é mais robusto.

### A4. Confirmação por evento estruturado, action editável

**Backend**:
- Adicionar tipo `domain.ActionConfirmRequest { ConversationID string; ActionID string; Inputs map[string]any }`.
- Aceitar campo opcional `confirm` no POST `/ai/chat` request: `{ conversation_id, action_id, inputs }`. Quando presente, dispara `tryExecutePendingToolCalls` ([chat_service.go:497-589](toca-ai/internal/service/chat_service.go:497)) usando `inputs` como sobrescrita dos args originais da tool call pendente.
- Apagar `isConfirmationMessage` ([chat_service.go:435-442](toca-ai/internal/service/chat_service.go:435)) e `ensureActionBlock` ([chat_service.go:470-495](toca-ai/internal/service/chat_service.go:470)).
- Atualizar struct `suiteeAction` para incluir `action_id` (UUID), `tool_name`, `inputs_schema` (JSON Schema das args da tool — derivado do `Function.Parameters` da DeepseekTool), e `inputs_default` (args propostos pelo modelo). Remover `confirm_message` e `prefill`.
- O LLM emite o bloco populando `action_id` (gerado server-side antes de emitir), `inputs_default` com os args que ele escolheu, e `inputs_schema` herdado da tool.

**Frontend**: ver C2.

**Por quê**: "CONFIRMAR" como texto polui a conversation, impede multi-actions simultâneas e não permite editar argumentos antes de confirmar.

### A5. Streaming nativo (DeepSeek + SSE)

- [deepseek_client.go](toca-ai/internal/service/deepseek_client.go): novo método `ChatStream(ctx, messages, tools, maxTokens, onDelta func(DeepseekDelta), onToolCall func(DeepseekToolCall), onDone func(DeepseekChatUsage)) error`. `Stream: true`, parser SSE de `data: {...}\n\n` consumindo `choices[0].delta`.
- [chat_service.go:215](toca-ai/internal/service/chat_service.go:215): substituir `s.deepseek.Chat(...)` por `ChatStream` quando não for confirmação. Buffer da mensagem em curso + emissão em chunks.
- Novo evento SSE `message_delta` ([events.go](toca-ai/internal/domain/events.go)): `{ conversation_id, content }` com pedaço de texto.
- Manter evento `message` para o final agregado (compatibilidade + persistência).
- `sanitizeAssistantOutput` ([chat_service.go:756-779](toca-ai/internal/service/chat_service.go:756)) passa a rodar só no fim sobre o conteúdo agregado; a remoção de emoji idealmente vira instrução de prompt (já está em `prompt_builder.go:42`), aí o sanitize fica como cinto-suspensório curto.

### A6. Prompt context-aware

`PromptBuilder.SystemPrompt(...)` recebe um `PromptContext` struct:

```go
type PromptContext struct {
    TenantID         string
    AccountID        string
    UserRole         string
    UserPermission   string
    ScreenLabel      string  // injetado por screen_context
    ScreenPath       string
    HasMCP           bool
    AvailableTools   []DeepseekTool        // pra resumir por categoria
    RecentToolCalls  []domain.ToolCall     // últimos 5 da conversa
}
```

O prompt resume tools por domínio em vez de listar nomes ("Você tem 7 tools de CRM, 9 financeiras, 5 de imóveis, 4 de calendário..."), e inclui `recent_tool_calls` quando relevantes (deduz "o usuário está em pleno fluxo de X").

**Por quê**: hoje [chat_service.go:114-121](toca-ai/internal/service/chat_service.go:114) injeta o `screen_context` como mensagem `system` solta. Funciona, mas o LLM trata melhor um system prompt único e estruturado.

---

## Trilha B — MCP toca-mcp: ACL, schemas, segurança

### B1. ACL por role no listing

- Em [toca-mcp/cmd/toca-mcp/main.go](toca-mcp/cmd/toca-mcp/main.go), cada `mcp.NewTool(...)` ganha metadata custom: `tool.Annotations["x-min-role"] = "broker"` (ou `admin`/`owner`/`user`) e `tool.Annotations["x-domain"] = "financial"`.
- O contexto SSE já recebe headers ([toca-mcp/cmd/toca-mcp/main.go](toca-mcp/cmd/toca-mcp/main.go)). Adicionar extração do `user_role` do JWT e armazenar no context.
- Em `ListTools` handler do MCP server, filtrar tools cuja `x-min-role` exija role superior à do usuário.
- `MCPClient.ListTools` ([mcp_client.go:117-149](toca-ai/internal/service/mcp_client.go:117)) recebe a lista já filtrada. Nenhuma mudança no AI service além de propagar o JWT (já propaga).

**Por quê**: o LLM nunca vê o que não pode chamar. Evita "AI sugeriu, deu 403". Defense-in-depth: gateway continua validando, mas a UX para de quebrar.

### B2. Annotations explícitas read/write/destructive

- Cada tool em [toca-mcp/cmd/toca-mcp/main.go](toca-mcp/cmd/toca-mcp/main.go) declara `mcp.WithToolAnnotation(mcp.ToolAnnotation{ReadOnlyHint: ptrBool(true)})` ou `DestructiveHint: ptrBool(true)`. SDK `mark3labs/mcp-go` já suporta nativamente.
- [chat_service.go:444-460](toca-ai/internal/service/chat_service.go:444): `toolIsReadOnly` e `requiresConfirmation` passam a ler a annotation que vem no `ListTools` response, não o nome.
- Adicionar campo `ReadOnly bool` em `DeepseekTool` (não vai pro modelo, é metadata interna do AI service) populado no [mcp_client.go:128-148](toca-ai/internal/service/mcp_client.go:128).

**Por quê**: `add_lead_note` ([toca-mcp/cmd/toca-mcp/main.go](toca-mcp/cmd/toca-mcp/main.go)) é write mas escapa do `toolIsReadOnly` por não bater prefixo. Nome ≠ contrato. Annotation = contrato.

### B3. dry_run em writes

- Cada tool de write em toca-mcp aceita arg booleano opcional `dry_run`. Quando true, faz validação completa contra o gateway mas com flag `?dry_run=true` (gateway responde 200 com o que aconteceria, sem persistir). Se gateway ainda não suportar, o handler do MCP simula a validação local + retorna preview.
- Frontend usa para popular o "preview" em `ActionCard` editável (C2) antes de confirmar.

**Por quê**: confirma sem assumir compromisso. Especialmente importante para `update_deal_status`, `create_contract`, `create_inspection`.

### B4. Audit log de tool calls

- Migration nova em [supabase/migrations/](supabase/migrations/): tabela `ai.tool_invocations(id, conversation_id, tenant_id, account_id, tool_name, args jsonb, result_preview text, success bool, has_error bool, duration_ms int, created_at timestamptz)`. RLS por tenant_id.
- Em [chat_service.go:303-336](toca-ai/internal/service/chat_service.go:303) e [chat_service.go:515-557](toca-ai/internal/service/chat_service.go:515), gravar uma linha por `s.mcp.CallTool` com timing.
- Repositório novo `ToolInvocationRepository` em [internal/repository/](toca-ai/internal/repository/) (mesmo padrão de `ConversationRepository`).

**Por quê**: `ai.messages` com `role=tool` tem o output mas não tem timing, sucesso/falha estruturado, nem é fácil de query por tool. Audit é P0 quando AI cria contratos.

### B5. Permission scoping no MCP server

- Cada handler em [toca-mcp/cmd/toca-mcp/main.go](toca-mcp/cmd/toca-mcp/main.go) (especialmente os de write) valida `user_role` + `user_permission` do contexto **antes** de chamar o gateway. Hoje delega 100% — defense-in-depth quebra.
- Helper em [pkg/context/context.go](pkg/context/context.go) para asserções comuns: `RequireMinRole(ctx, "broker")`.

---

## Trilha C — Frontend toka: agentic UX

### C1. Streaming render

- [ai.service.ts](toka/src/app/services/ai.service.ts): adicionar `message_delta` ao discriminated union `ChatStreamEvent` ([linha 47-53](toka/src/app/services/ai.service.ts:47)).
- [AIChat.tsx](toka/src/app/components/ai/AIChat.tsx): nova prop `streaming` no `Message`. Em `message_delta`, agrega no buffer da última message do role assistant (ou cria uma nova com `streaming: true`). Em `message`, substitui pela versão final. Em `done`, marca `streaming: false`.
- Cursor pulsante (caret) no fim do texto enquanto `streaming: true`.
- Parser dos blocos `suitee_action`/`suitee_cards` só corre quando o conteúdo tem ` ``` ` final fechado. Enquanto não fechou, renderiza só o texto antes do fence.

### C2. Action cards editáveis

- [ActionCard.tsx](toka/src/app/components/ai/ActionCard.tsx): expandir `SuiteeAction` com `action_id`, `tool_name`, `inputs_schema?` (JSON Schema), `inputs_default?` (record).
- Quando `inputs_schema` presente: renderiza form inline gerado a partir do schema usando `react-hook-form` + `zod` (deps já em [toka/package.json](toka/package.json)). Builder simples (string → Input, number → Input type=number, enum → Select, boolean → Switch). Fora de escopo: arrays/objects aninhados — fallback para textarea JSON.
- Botão "Executar" envia via novo `confirmAction(action_id, inputs)` em [ai.service.ts](toka/src/app/services/ai.service.ts) que faz POST `/ai/chat` com campo `confirm` (não cria nova mensagem do user).
- Ao confirmar: animação de loading no card, espera o `done`, vira "Concluído" com link pro recurso criado.
- Compatibilidade: se `inputs_schema` ausente (mensagem antiga), comporta como hoje (botão envia "CONFIRMAR" via texto).

### C3. Slash commands

- Novo [src/app/components/ai/SlashMenu.tsx](toka/src/app/components/ai/SlashMenu.tsx) e [src/app/components/ai/slashCommands.ts](toka/src/app/components/ai/slashCommands.ts).
- Ao digitar `/` na primeira posição do input, abre dropdown com comandos curados, navegáveis com setas + Enter:
  - `/leads [filtro]`, `/imoveis [filtro]`, `/agenda`, `/pipeline`, `/financeiro`, `/inadimplencia`
  - `/criar lead`, `/criar agendamento`, `/criar deal`
  - `/help`, `/clear` (nova conversa, reusa `handleNewConversation` existente em [AIChat.tsx:381-388](toka/src/app/components/ai/AIChat.tsx:381))
- Cada comando expande para um prompt completo (ex: `/leads novos` → `"Liste os 10 leads mais recentes com status novo, mostrando nome, telefone e corretor."`).
- Reuso de [shadcn Command](toka/src/app/components/ui/) (já no projeto via `cmdk`).

### C4. Cmd/Ctrl+K para abrir o panel

- [Layout.tsx](toka/src/app/components/Layout.tsx): listener `keydown` global. `Cmd/Ctrl+K` → `setIsAIPanelOpen(true)` + foco no input do panel (passar ref ou ID estável).
- `Esc` no panel já fecha via X — adicionar listener para fechar com `Esc` quando focado em qualquer lugar do panel.
- Hint visual no input do header: badge "⌘K" no botão da Sparkle.

### C5. Sidebar de conversas (modo expandido)

- Em modo expandido (600px), painel esquerdo de 200px com lista de conversations (já tem `listConversations` em [ai.service.ts:130](toka/src/app/services/ai.service.ts:130)).
- Itens mostram título + última hora. Hover revela ações: pin (toggle `metadata.pinned`), delete (já tem `deleteConversation`).
- Search por título client-side.
- Click muda `currentConversationId` + recarrega `listMessages`.

### C6. AI-generated suggestions (substituir hardcoded)

- Apagar lista hardcoded em [AIChat.tsx:62-94](toka/src/app/components/ai/AIChat.tsx:62).
- Backend: novo endpoint `GET /ai/suggestions?screen_label=...&recent_n=3` em [chat_handler.go](toca-ai/internal/api/v1/handlers/chat_handler.go). Faz uma chamada barata (`ChatNoTools`, max_tokens=200) pedindo 3-5 sugestões dinâmicas como JSON. Cache 30s no servidor por `(tenant_id, screen_label)`.
- Resposta: `{ suggestions: [{ label, prompt }] }`. Frontend renderiza no mesmo lugar do empty state.
- Fallback: se a chamada falhar, mostra 2-3 sugestões padrão (constante mínima, não mais 5+ contextuais).

### C7. Result cards v2

- [ResultCards.tsx](toka/src/app/components/ai/ResultCards.tsx): item ganha campos opcionais:
  - `status_color?: "green" | "yellow" | "red" | "gray"` — primeira badge ganha tom.
  - `metadata?: { kind: "currency" | "date" | "phone" | "duration"; value: string }[]` — frontend formata (R$ X, "em 2h", "há 3 dias", máscara de telefone).
  - `details?: { label, value }[]` — linha expandível por chevron com mais campos.
- O LLM popula esses campos quando relevante (instrução adicional no prompt do A2).
- Compatibilidade total com cards antigos (todos os campos opcionais).

### C8. Modo full-screen (rota dedicada)

- Nova rota `/inteligencia` em [main.tsx](toka/src/app/main.tsx) renderizando `AIChatFullPage` (wrapper que reusa `AIChat` em layout `max-w-3xl mx-auto` sem o sidebar do app).
- Header do painel em modo sidebar: novo botão "Abrir em tela cheia" → `navigate("/inteligencia")`.
- Em rota dedicada: input fica fixo no rodapé estilo ChatGPT, mensagens scrollam.

---

## Arquivos a modificar

### Backend (toca-ai)
- [internal/service/chat_service.go](toca-ai/internal/service/chat_service.go) — remoções (~500 linhas: A1, A2, A3, A4) + refator do loop principal para streaming (A5) + endpoint confirm (A4) + ProgressContext build (A6) + audit (B4).
- [internal/service/prompt_builder.go](toca-ai/internal/service/prompt_builder.go) — `PromptContext` struct (A6), few-shot examples (A3), spec dos blocos `suitee_action` editável (A4) e `suitee_cards` enriquecido (A2, C7).
- [internal/service/deepseek_client.go](toca-ai/internal/service/deepseek_client.go) — novo `ChatStream` (A5).
- [internal/service/mcp_client.go](toca-ai/internal/service/mcp_client.go) — propagar `ReadOnly` annotation pro `DeepseekTool` interno (B2), filtro por role (B1).
- [internal/api/v1/handlers/chat_handler.go](toca-ai/internal/api/v1/handlers/chat_handler.go) — novo evento `message_delta` (A5), aceita campo `confirm` no body (A4).
- [internal/api/v1/handlers/suggestions_handler.go](toca-ai/internal/api/v1/handlers/suggestions_handler.go) — novo (C6).
- [internal/domain/events.go](toca-ai/internal/domain/events.go) — `MessageDeltaEvent`.
- [internal/domain/chat_request.go](toca-ai/internal/domain/chat_request.go) — campo `Confirm *ActionConfirm` (A4).
- [internal/repository/tool_invocation_postgres.go](toca-ai/internal/repository/tool_invocation_postgres.go) — novo (B4).
- migration nova: `ai.tool_invocations` com RLS (B4).

### MCP (toca-mcp)
- [toca-mcp/cmd/toca-mcp/main.go](toca-mcp/cmd/toca-mcp/main.go) — annotations `ReadOnlyHint`/`DestructiveHint` em todas as tools (B2), `x-min-role`/`x-domain` (B1), arg `dry_run` em writes (B3), permission scoping nos handlers (B5).

### Frontend (toka)
- [src/app/components/ai/AIChat.tsx](toka/src/app/components/ai/AIChat.tsx) — streaming render (C1), remoção do `stripBoilerplate` (A3), sugestões dinâmicas (C6), conversation sidebar em modo expandido (C5), botão pra full-screen (C8), atalho Cmd+K (C4 via Layout), slash menu (C3).
- [src/app/components/ai/ActionCard.tsx](toka/src/app/components/ai/ActionCard.tsx) — form editável a partir de `inputs_schema` (C2).
- [src/app/components/ai/ResultCards.tsx](toka/src/app/components/ai/ResultCards.tsx) — `status_color`, `metadata` formatados, `details` expansível (C7).
- [src/app/components/ai/SlashMenu.tsx](toka/src/app/components/ai/SlashMenu.tsx) — novo (C3).
- [src/app/components/ai/slashCommands.ts](toka/src/app/components/ai/slashCommands.ts) — novo (C3).
- [src/app/services/ai.service.ts](toka/src/app/services/ai.service.ts) — `message_delta` event, `confirmAction(action_id, inputs)`, `getSuggestions(screen_label)` (A5, A4, C6).
- [src/app/components/Layout.tsx](toka/src/app/components/Layout.tsx) — atalho Cmd+K (C4), rota `/inteligencia` (C8).
- [src/app/main.tsx](toka/src/app/main.tsx) — registrar rota `/inteligencia` (C8).

## Reuso (não criar do zero)

- [shadcn Command](toka/src/app/components/ui/) (`cmdk`) já presente — base do SlashMenu (C3).
- [react-hook-form + zod](toka/package.json) já são deps — form do ActionCard editável (C2).
- [sonner toast](toka/package.json) — erros (já em uso).
- [pkg/context/context.go](pkg/context/context.go) — `RequireUserRole`, `RequireUserPermission` para B1, B5.
- [domain.MessageStartEvent / ToolEvent / ToolEndEvent / ErrorEvent](toca-ai/internal/domain/events.go) — novo `MessageDeltaEvent` no mesmo padrão.
- [mark3labs/mcp-go](toca-ai/internal/service/mcp_client.go) — `mcp.ToolAnnotation` já tem `ReadOnlyHint`, `DestructiveHint`, `IdempotentHint`, `OpenWorldHint`. Não precisa custom annotation pra B2.
- `tryExecutePendingToolCalls` ([chat_service.go:497](toca-ai/internal/service/chat_service.go:497)) — reusar com pequena adaptação para receber `inputs` sobrescritos (A4).
- `parseSuiteeActions` / `parseSuiteeCards` ([AIChat.tsx:96-128](toka/src/app/components/ai/AIChat.tsx:96)) — manter para retro-compatibilidade com mensagens antigas.

## Verificação

1. **Setup local**: lembrar do `go mod tidy` em toca-ai e toca-mcp + `pnpm install` em toka antes do `docker-compose up -d` (regra de memória registrada).
2. **Smoke test manual** com user owner (gino@cutia.tech):
   - **A1 (sem keyword router)**: na rota `/imoveis`, perguntar "qual o status atual do meu inventário?" — deve chamar `search_properties` por decisão do LLM, não keyword. Conferir nos logs do toca-ai.
   - **A2 (cards via prompt)**: pedir "liste 5 leads novos com nome e telefone" e "liste 5 leads novos sem corretor" — os campos do card devem variar entre os dois cenários.
   - **A3 (sem boilerplate filter)**: nova conversa em `/agenda`, perguntar "?" — não deve aparecer cumprimento; se aparecer, problema é no prompt, não no filtro.
   - **A4 + C2 (action editável)**: pedir "criar um lead chamado João" — action card mostra form com nome="João", email vazio, telefone vazio. Editar email e clicar Executar → tool dispara com inputs editados, sem texto "CONFIRMAR" na conversation.
   - **A5 + C1 (streaming)**: qualquer pergunta longa — texto aparece progressivamente, com cursor pulsante. Cards aparecem só quando o ` ``` ` fecha.
   - **B1 (ACL)**: criar usuário role=`user`, abrir o panel — `listTools` não deve incluir tools de admin. AI não pode sugerir o que ele não pode chamar.
   - **B2 (annotations)**: `add_lead_note` agora dispara confirmação (antes pulava por causa do prefixo).
   - **B4 (audit)**: após criar lead, `select * from ai.tool_invocations order by created_at desc limit 1` mostra registro com `tool_name`, `args`, `duration_ms`, `success`.
   - **C3 (slash)**: digitar `/` no input — menu aparece, navega com setas, Enter expande prompt.
   - **C4 (Cmd+K)**: pressionar Cmd+K em qualquer rota — panel abre com input focado.
   - **C5 (sidebar)**: expandir o panel → lista de conversas anteriores aparece à esquerda.
   - **C6 (sugestões dinâmicas)**: abrir o panel em telas diferentes (`/financeiro`, `/imoveis`, `/agenda`) — sugestões variam, não são as mesmas 5 hardcoded.
   - **C7 (cards v2)**: pedir "minhas charges em atraso" — first badge "atrasado" vem em vermelho; valor formatado em R$.
   - **C8 (full-screen)**: clicar "Abrir em tela cheia" no header → navega para `/inteligencia`, layout largo.
3. **Tests Go** em [toca-ai](toca-ai): `go test ./internal/service/...` cobrindo:
   - `PromptBuilder.SystemPrompt` com `PromptContext` populado (A6).
   - Handler de confirm (caso ação não exista, ação já executada, inputs inválidos).
   - Streaming aggregator (chunks fora de ordem, chunk vazio, tool_call no meio do stream).
4. **Regressão**: abrir conversa antiga (anterior à mudança) e verificar que mensagens com `suitee_action` legacy ainda renderizam ActionCard com botão "Executar" texto-baseado.
5. **Permission test E2E (B1, B5)**: simular header `X-User-Role: user`, chamar `GET /ai/tools` — resposta exclui tools de write `create_*` e `update_*`. Tentar invocar manualmente uma tool de write fora da ACL — gateway recusa.

## Trade-offs e riscos

- **Perda dos guardrails**: ao remover keyword router + summarize + boilerplate filter (A1-A3), a UX fica refém do prompt. Se DeepSeek tiver um dia ruim, qualidade degrada visivelmente. Mitigação: prompt forte com few-shot, monitoring de respostas vazias/genéricas (pode-se manter um detector como observability, sem auto-retry), e canary release apenas para owner antes de generalizar.
- **Streaming + cards**: o bloco ```suitee_cards``` chega em pedaços; só renderiza quando ` ``` ` fecha. Acumulador no frontend trata, mas exige cuidado com edge cases (modelo nunca fechou o bloco, modelo abriu múltiplos blocos). Fallback: se ao `done` o último bloco continua aberto, renderizar como texto.
- **dry_run (B3)**: depende do gateway suportar. Se não suportar agora, MCP simula (validação local + retorno descritivo). Issue separada no toca-gateway pra implementação real.
- **AI-generated suggestions (C6)**: cada abertura do panel vazio = uma chamada DeepSeek. Cache 30s + skip quando há mensagens reduzem custo. Custo estimado: <0.001 USD por sessão.
- **Backwards-compat**: mensagens já persistidas têm `suitee_action`/`suitee_cards` no formato atual. Manter parser de bloco no frontend ([AIChat.tsx:96-128](toka/src/app/components/ai/AIChat.tsx:96)) é suficiente. Action cards antigos (sem `inputs_schema`) caem no caminho legado — botão envia "CONFIRMAR" como texto.
- **A4 mexe no contrato**: API `/ai/chat` ganha campo `confirm` opcional. Não-quebra para clientes existentes (frontend antigo continua mandando texto "CONFIRMAR" e o backend continua aceitando se mantivermos a path legacy por uma fase). Plano: na Fase 1 manter os dois caminhos; remover `isConfirmationMessage` só na Fase 3, depois de o frontend novo estar 100%.
- **B2 muda comportamento de read/write**: `add_lead_note` passa a exigir confirmação (correto, mas é mudança de UX). Comunicar.
- **Expansão grande**: ~500 linhas removidas no backend, ~400 linhas adicionadas no frontend. Conferir cobertura de tests antes de mergear cada fase.