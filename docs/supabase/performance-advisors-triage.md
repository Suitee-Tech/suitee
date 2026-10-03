# Triagem dos advisors de performance do Supabase (P2-08)

Data da triagem: 03/10/2026, contra o banco vivo do **beta**
(`ubmfdrpghhfepziroxow`). As observações valem como snapshot; decisões de
remoção exigem a janela descrita abaixo — **nada é removido
automaticamente**.

## 1. FK sem índice — `ai.tool_invocations.conversation_id`

**Achado**: `conversation_id` referencia `ai.conversations(id)` com
`ON DELETE CASCADE`, e o único índice era
`(tenant_id, conversation_id, created_at DESC)` — começa por `tenant_id`,
então o cascade de uma conversa e os joins conversation→invocations
fariam **seq scan**.

**Ação**: migration `20261003220000` cria
`idx_ai_tool_invocations_conversation_id (conversation_id)`.

**Verificação pós-deploy**: `EXPLAIN DELETE FROM ai.conversations WHERE
id = ...` deve usar o novo índice no cascade (Index Scan em
`conversation_id`), não um Seq Scan.

## 2. Índices sem uso — snapshot e janela de observação

Snapshot do beta: **362** índices com `idx_scan = 0`
(`pg_stat_user_indexes`). O número é maior que os 114 do advisor porque o
beta acumula as **partições mensais de auditoria**
(`audit.events_YYYY_MM.*`) — cada partição nasce com seus índices e eles
só são varridos quando alguém consulta aquele mês. Esses **não são
candidatos a remoção**: fazem parte do desenho de particionamento.

### Procedimento de janela representativa

1. Capturar o baseline: `SELECT * FROM pg_stat_user_indexes` para arquivo
   (snapshot A).
2. Deixar passar **uma janela de negócio completa** (recomendado 14 dias
   cobrindo ao menos um ciclo de faturamento — o beta não tem tráfego
   real; a janela relevante é **produção**).
3. Capturar o snapshot B e comparar `idx_scan` de A para B.
4. Só então considerar remoção dos índices com `idx_scan = 0` nas duas
   pontas **e fora das partições de auditoria** — um por um, com
   `DROP INDEX CONCURRENTLY` em janela de baixa carga e revertendo se o
   plano de alguma query mudar.

### Candidatos reais (fora das partições)

| Índice | Observação |
|---|---|
| `ai.tool_invocations.idx_ai_tool_invocations_tenant_conversation_created_at` | 0 scans no beta; pode ser cedo demais (IA recém-ativa). **Manter** até a janela de produção. |
| `ai.tool_invocations_pkey` | 0 scans = nenhuma leitura por id ainda; manter (PK). |

> Conclusão: nenhum índice de tabela quente com zero scans justifica ação
> imediata. A remoção fica condicionada à janela de produção descrita
> acima — registrar o resultado aqui antes de qualquer `DROP INDEX`.

## 3. Pool do Auth — alocação fixa

Estado: `toca-auth` roda com `DATABASE_MAX_POOL_SIZE=5`
(`DATABASE_MIN_POOL_SIZE=1`), sobre a `DATABASE_URI` do projeto (passa
pelo pooler hospedado do Supabase). Os demais serviços têm valores
próprios (1–5).

**Avaliação**: 5 conexões é conservador para auth (login é bursty, mas
cada request é curto). O risco real não é o pool do toca-auth e sim o
**orçamento de conexões do projeto hospedado** (o pooler do Supabase
conta toda conexão direta de todos os serviços somados: auth 5 + core 5 +
crm… ≈ 40-50).

**Recomendações**:

1. **Não aumentar o pool do Auth agora.** Medir primeiro: saturação
   (`pg_stat_activity` por usuário/database) e tempo de espera do pooler
   (`pg_stat_statements` / latência p99 do toca-auth no Prometheus).
2. Subir o pool **só com evidência** de espera (filas no pooler com
   latência p99 subindo) e em degraus (+2), porque cada conexão consome
   orçamento do projeto inteiro.
3. Quando o pico de login for um problema recorrente, preferir reduzir o
   custo por login (cache de JWKS/sessão) em vez de mais conexões.

Acompanhar: métricas `auth.*` existentes no Prometheus + query ocasional:

```sql
SELECT usename, application_name, state, count(*)
FROM pg_stat_activity
WHERE datname = current_database()
GROUP BY 1, 2, 3
ORDER BY 4 DESC;
```
