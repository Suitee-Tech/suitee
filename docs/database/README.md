# Banco de dados da plataforma — visualização DBML

Levantamento em **25/09/2026**, a partir das **89 migrations** de `supabase/migrations/`: **14 schemas, 78 tabelas, 547 colunas, 328 índices e 5 FKs SQL**. O snapshot representa o histórico versionado reconstruído; não confirma quais versões estão aplicadas em produção.

## Arquivos e visualização

- **[platform.dbml](platform.dbml)** — modelo físico completo das tabelas de aplicação, agrupado por schema. Contém tipos, defaults, nulabilidade, PKs simples/compostas, índices e as cinco FKs reais.
- **[platform.logical.dbml](platform.logical.dbml)** — visão complementar de **37 tabelas**, **79 vínculos lógicos** e as **5 FKs físicas**. Mostra o fluxo CRM → negócio → contrato → financeiro, assinatura, operações, comunicação e IA.
- **[inventory.md](inventory.md)** — responsabilidades dos schemas e inventário de tabelas, colunas, PKs e RLS.
- **[relationships.md](relationships.md)** — origem, campo persistido, destino e fonte de cada vínculo lógico.
- **[sources.json](sources.json)** — revisão Git e hashes SHA-256 das migrations usadas.

Abra o [dbdiagram](https://dbdiagram.io/), crie um diagrama e cole o conteúdo de um dos arquivos `.dbml`. Importe cada arquivo em um diagrama separado; ambos reutilizam nomes de tabelas. Os `TableGroup` permitem navegar por domínio. A sintaxe segue a [documentação oficial DBML](https://dbml.dbdiagram.io/docs/).

Comece pela visão lógica para entender os fluxos; consulte a física para confirmar a estrutura SQL. **Não exporte a visão lógica como migration**: os campos `json__*` são projeções documentais de JSONB e as linhas `logical_*` não representam constraints existentes.

## Como interpretar os relacionamentos

O armazenamento combina colunas SQL com agregados serializados em `metadata JSONB`. Por isso, os 79 vínculos lógicos não devem ser confundidos com as cinco chaves estrangeiras do catálogo:

| Origem | Colunas | Destino | Exclusão |
| --- | --- | --- | --- |
| `ai.messages` | `conversation_id` | `ai.conversations.id` | CASCADE |
| `ai.tool_invocations` | `conversation_id` | `ai.conversations.id` | CASCADE |
| `financial.transfer_deduction_claims` | `(tenant_id, transfer_id)` | `financial.transfers.(tenant_id, id)` | RESTRICT |
| `financial.managed_bills` | `(tenant_id, source_transfer_id)` | `financial.transfers.(tenant_id, id)` | RESTRICT |
| `financial.managed_bills` | `(tenant_id, source_charge_id)` | `financial.charges.(tenant_id, id)` | RESTRICT |

Na visão lógica, identificadores usam `text` para facilitar a leitura; os tipos reais, inclusive diferenças entre UUID e TEXT, permanecem na visão física. As relações `>` indicam vários registros de origem apontando para um destino; a presença do campo lógico pode ser opcional. A aplicação deve validar existência, autorização e escopo do tenant.

Pontos relevantes do levantamento:

- `deal.deals.owner_id` e `customer_id` no JSON referem-se a **leads**. A conta do portal é uma projeção associada ao lead; não substitui sua identidade. `crm.leads` persiste campos como `AccountID` e `AssignedBrokerID` com maiúsculas, conforme a serialização e as consultas do repositório.
- `tenant_id` é a chave de isolamento, mas não possui FK para uma tabela central de tenants neste histórico. Nenhuma tabela de tenants foi inventada no DBML. `company_id`, `requester_id`, `target_id`, `payer_tenant` e `payee_tenant` também exigem interpretação de identidade organizacional no código.
- `portal.*` armazena integrações e feeds de portais externos. A experiência do cliente também consome `crm`, `deal`, `comm`, `calendar` e `financial`; ela não equivale apenas ao schema `portal`.
- Cobranças, transações, comissões, repasses, ordens de pagamento e lançamentos do razão são entidades distintas. Vínculos entre elas não provam liquidação bancária ou autorização fiscal. `financial.payments` permanece no modelo físico mesmo com o fluxo V1 congelado; `financial.abacate_webhook_events` foi removida pelo histórico e não aparece.
- `journal_entries.metadata.reversal_of` e `reversed_by` são vínculos de estorno com controles por índices/triggers; não são FKs SQL.
- `signature.envelopes.contract_id`/`deal_id` são vínculos lógicos. `external_envelope_id` pertence ao provedor; webhooks e envelopes não possuem FK entre si.

## Limites da representação

O modelo físico abrange todas as tabelas de aplicação presentes após o replay. O lógico é uma seleção dos vínculos com destino identificável, não uma expansão exaustiva de todos os campos dos agregados.

Arrays e referências polimórficas permanecem nos agregados e não foram convertidos em tabelas fictícias: `deal.deals.metadata.parties`, propostas e signatários; `comm.channels.metadata.participants`; itens/alocações/pagamentos de cobranças; pernas contábeis de `journal_entries`; comentários/anexos de chamados. Campos como `entity_id`, `source_id`, `recipient_id` ou `agent_id` dependem do tipo/contexto e não recebem uma FK presumida. A relação de remetente de mensagem com conta representa mensagens de usuários; identidades de sistema/provedores precisam de tratamento próprio.

Índices parciais e métodos GIN/GiST não são transformados em unicidade global: sua definição SQL integral fica na `Note` da tabela. CHECKs também ficam nas notas. Índices B-tree/hash compatíveis são representados no bloco `indexes`. RLS aparece como informação, não como uma definição de policies; grants, funções e triggers continuam nas migrations. Não use o DBML como substituto de um dump para restauração.

`audit.events` aparece uma vez com sua chave de particionamento; partições mensais dependem da data de execução e foram excluídas da contagem. Schemas internos gerenciados por Supabase (`auth`, `storage`, `realtime`, extensões e ledger de migrations), Redis, filas e object storage não são schemas de aplicação definidos por este histórico e não foram inventariados como tabelas da plataforma.

O bootstrap `scripts/postgres/init.sql` é uma alternativa de compatibilidade local, não foi concatenado com o histórico canônico. As migrations antigas de `toca-core` e `toca-signature`, e o bootstrap de autenticação, foram conferidos como fontes auxiliares; não sobrepõem o estado final das migrations Supabase. Isso evita duplicar tabelas ou reintroduzir definições antigas.

## Método e validação

1. Consulta ao Graphify para orientação, seguida de leitura das migrations e dos modelos/repositórios.
2. Replay das migrations, em ordem de nome, em PostgreSQL 14 descartável e vazio, com fuso UTC. Foram fornecidos papéis de compatibilidade, `pgcrypto`, `uuid-ossp`, funções substitutas `auth.jwt()`/`auth.uid()` e `cron.schedule()`; a criação de `pg_cron` foi substituída apenas na cópia em memória utilizada para documentação.
3. Replay limpo das 89 migrations em um segundo banco descartável: catálogo idêntico ao primeiro. Extração de `pg_catalog` com [catalog.sql](catalog.sql), excluindo partições filhas e schemas internos. A ausência de Storage faz os blocos protegidos por verificações de existência serem ignorados.
4. Geração determinística do modelo físico com [generate_dbml.py](generate_dbml.py), e curadoria da visão lógica com evidências de código.
5. Parse de ambos os arquivos com **`@dbml/core` 10.2.0**: 78 tabelas/5 referências na visão física e 37 tabelas/84 referências na lógica.

Esse procedimento valida o catálogo reconstruído e a sintaxe DBML. As funções substitutas não validam autenticação, execução de cron, políticas de acesso ou comportamento de produção. Nenhuma migration foi aplicada a bancos existentes da plataforma.

## Atualização do modelo físico

Use uma conexão **somente leitura** para um banco já reconstruído com o histórico desejado. O extrator consulta metadados, não dados de usuários:

```sh
psql "$DOCUMENTATION_DATABASE_URL" -X -At -v ON_ERROR_STOP=1 \
  -f docs/database/catalog.sql > /tmp/suitee-catalog.json
python3 docs/database/generate_dbml.py /tmp/suitee-catalog.json
```

Execute da raiz do repositório. A variável deve apontar para o banco escolhido para documentação; não há URI embutida nos arquivos. Revise também o inventário, o manifesto de fontes, as notas de contexto e os vínculos lógicos quando as migrations ou modelos de domínio mudarem. A geração física não atualiza automaticamente essas partes editoriais.
