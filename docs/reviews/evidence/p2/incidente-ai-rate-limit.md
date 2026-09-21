# Incidente: resposta interrompida no assistente (429 no `/ai/chat`)

**Data:** 2026-09-19 (relatado depois da correção do "MCP desconectado").
**Sintoma:** o painel *Suitee Intelligence* responde
"Não consegui concluir essa solicitação agora. Tente novamente." e, quando já
havia texto na tela, marca a bolha com "(resposta interrompida — a conexão caiu
no meio; envie de novo para completar)".
**Módulo tocado:** `gateway` (rate limit da borda) + `toka` (interface do painel).

## 1. Causa raiz

O bucket estrito da borda cobria **todo** `/api/v1/ai/*` com **30 tokens por
HORA** por IP:

```go
if strings.HasPrefix(path, "/api/v1/ai/") {
    limit    = aiRateLimit   // 30
    interval = time.Hour     // 1 hora
}
```

Só que o painel é conversacional e barulhento: abrir a aba dispara `/ai/tools` e
`/ai/conversations` (e às vezes `/ai/conversations/:id/messages` e
`/ai/suggestions`), e cada mensagem é um `/ai/chat`. Com o teto compartilhado,
**abrir o painel já gastava cota de conversa** e uma sessão normal de uso
esgotava os 30 tokens em poucos minutos. O `/ai/chat` seguinte recebia 429 e a
interface mostrava falha genérica de conexão — que é indistinguível, para o
usuário, de "a resposta foi cortada no meio".

O log da borda do momento do relato:

```
01:34:10 | 429 | GET  "/api/v1/ai/conversations?limit=1"
01:34:15 | 429 | POST "/api/v1/ai/chat"
```

Agravantes encontrados no caminho:

1. **`Retry-After: 60` fixo** (e o mesmo número no corpo). Com a janela de uma
   hora, o valor mentia por até ~59 minutos: o cliente repetia em 60s e tomava
   429 de novo.
2. **A interface tratava 429 como falha de conexão** — inclusive marcando a
   resposta anterior como interrompida, quando nenhuma inferência havia
   começado naquela tentativa.

## 2. Correção

### Borda (`gateway/internal/middleware/rate_limit.go`)

| Antes | Depois |
| --- | --- |
| Bucket estrito em todo `/api/v1/ai/*` | Bucket estrito **só nas rotas que chamam o modelo**: `/api/v1/ai/chat` e `/api/v1/ai/suggestions`. `/ai/tools`, `/ai/conversations*` e `/ai/health` caem no bucket geral (3000/min) — são leitura barata |
| 30 tokens **por hora** | **120 tokens por 5 minutos** (recarga suave: ~1 token a cada 2,5s) |
| `Retry-After: 60` fixo | Calculado da janela real (`interval/limit`), no header e no corpo |
| — | Configurável por ambiente: `GATEWAY_AI_RATE_LIMIT` (tokens por janela) |

O teto continua existindo — e continua sendo por **IP resolvido pela política de
proxies confiáveis** (achado A16), nunca por cabeçalho do cliente.

### Interface (`toka/src/shared/components/ai/AIChat.tsx`, `shared/services/ai.service.ts`)

- `chatStream` anexa o **status HTTP** ao erro lançado (429 deixa de ser
  indistinguível de queda de rede).
- 429 ganha mensagem própria: *"O assistente atingiu o limite de uso por agora.
  Aguarde alguns segundos e envie a mensagem novamente."* e **não** marca a
  bolha anterior como "resposta interrompida" (nenhuma inferência começou).

## 3. Testes

| Arquivo | O que trava |
| --- | --- |
| `gateway/internal/middleware/rate_limit_test.go` — `TestAIRateLimitOnlyCountsModelBackedRoutes` | 200 chamadas de `/ai/tools` + 200 de `/ai/conversations` **não** consomem cota do modelo; `/ai/chat` aceita exatamente o teto da janela e a próxima recebe 429 com `Retry-After` coerente (`2s` para 120 tokens/5min) |

Suíte do `gateway`: 4 pacotes `ok`, 0 falhas. `tsc` limpo e suíte do frontend
verde (o teste de `chatStreamOutcome` cobre o desfecho do stream).

## 4. Verificação de runtime

`scripts/review/incidente_ai_rate_limit_probe.sh`
(transcrição: `incidente-ai-rate-limit-probe.txt`; imagem do `gateway` e do
frontend reconstruídas):

| Cenário | Antes | Depois |
| --- | --- | --- |
| Rajada de abertura do painel: 40× `/ai/tools` + 20× `/ai/conversations` | consumia o bucket do modelo | **0 de 60** respostas 429 |
| 3 conversas seguidas com ferramenta (`Liste os corretores…`) | a 2ª/3ª caíam em 429 | **200 / 200 / 200**, `done` nas três, 348/326/1153 deltas, 0 erros, 7–10s cada |

## 5. Continuações registradas

1. **O teto é por IP, não por usuário.** Em escritório atrás de NAT (ou no stack
   local, onde todos os navegadores saem pelo mesmo IP), a cota é compartilhada.
   O limite por **conta** exigiria o identificador do JWT na chave do bucket —
   viável, mas é decisão de produto (a borda hoje não abre o token).
2. **Custo do modelo** não é medido por requisição: o teto limita chamadas, não
   tokens. Um orçamento por tenant (tokens/minuto) seria o próximo passo se o
   provedor cobrar por volume.
