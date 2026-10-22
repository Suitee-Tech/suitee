# Auditoria de variáveis de contrato

Data: 22/10/2026. Auditoria de compatibilidade entre catálogo, dados reais do
contrato, sintaxe DOCX e painel de variáveis.

## Método

1. Inventário de `CONTRACT_VARIABLES` e comparação com o objeto produzido por
   `buildContractVariableData`.
2. Leitura do resolvedor (`resolveTemplateValue`), loops, caminhos pontuados e
   datas calculadas.
3. Verificação dos testes de DOCX, detecção no editor e preenchimento.
4. Checagem dos dados disponíveis nos DTOs de negócio, empresa, partes e
   signatários.

## Números

| Item | Antes | Depois |
| --- | --- | --- |
| Variáveis catalogadas | 716 | **773** |
| Categoria Partes | 540 | 568 |
| Categoria Pessoas | 23 | 45 |
| Objetos/listas | 15 | **26** |
| Chaves sem valor no builder | 3 datas dinâmicas | 3 datas dinâmicas (resolvidas pelo parser) |

As 3 chaves sem valor literal (`current_date_plus_30_days`,
`current_date_plus_5_business_days`, `contract_start_date_plus_12_months`) são
calculadas por `resolveContractDateVariable`, não são lacunas.

## Problemas encontrados e corrigidos

| Problema | Impacto | Correção |
| --- | --- | --- |
| `buyer_name`, `seller_name` etc. eram reclassificados como “Partes” pelo merge | variável aparecia na categoria errada | merge preserva categoria/label do catálogo base |
| `broker_fechamento_name` duplicado no catálogo | manutenção/ruído | duplicata removida |
| Só existiam objetos para buyer/seller/tenant/landlord | `{{guarantor.name}}`, `{{witness.name}}` etc. não resolviam | objeto para todos os 10 papéis |
| Não havia `sellers`/`landlords` | contrato com múltiplos vendedores/locadores não tinha loop | listas e escalares gerados no builder |
| Não havia lista de signatários | templates não podiam listar quem assina/status | `signers` com nome, email, papel, status, data e obrigatoriedade |
| Não havia dados da imobiliária | contrato não podia imprimir nome/CNPJ/endereço da empresa | 6 variáveis `company_*` vindas do contexto de empresas |
| Detecção do painel olhava só o HTML do SuperDoc | variável em cabeçalho/rodapé podia aparecer como “Nenhuma variável detectada” | detecção une HTML do editor + inspeção do DOCX |
| `property_registration` sempre placeholder | campo nunca vinha do cadastro | mantido como preenchimento manual; requer campo no backend para ser automático |

## Compatibilidade de sintaxe

| Recurso | Situação |
| --- | --- |
| `{{variavel}}` | suportado |
| `{{objeto.campo}}` | suportado |
| `{{#lista}}...{{/lista}}` | suportado, inclusive listas vazias |
| Índice de lista (`{{buyers.0.name}}`) | suportado, um nível, com limite seguro |
| Datas calculadas (`plus/minus`, dias úteis, meses, anos) | suportado e limitado |
| Variável desconhecida fora de loop | identificada como pendente |
| Campo local de loop | não é tratado como variável global |
| Cabeçalho/rodapé DOCX | passou a entrar na detecção do editor |

## Novas variáveis entregues

- `sellers`, `sellers_*`, `seller` (lista/objeto/escalares).
- `landlords`, `landlords_*`, `landlord`.
- Objetos `owner`, `guarantor`, `witness`, `spouse`, `attorney`,
  `legal_representative`, `guardian`, `curator`.
- `signers` (lista com `name`, `email`, `role`, `status`, `signed_at`,
  `is_required`).
- `company_name`, `company_legal_name`, `company_document`, `company_email`,
  `company_phone`, `company_address`.

## Propostas ainda não implementadas

1. **`company_creci`** — existe em `CompanySettings.creci`, mas o builder do
   contrato não recebe as settings da empresa; exige uma leitura adicional ou
   passar o dado pelo contexto.
2. **`property_registration` automático** — o DTO de imóvel não tem matrícula.
   Precisa de campo no backend; até lá permanece preenchimento manual.
3. **Ciclo de assinatura**:
   - `contract_signed_at` (maior `signed_at` dos signatários);
   - `contract_signature_status`;
   - `contract_signed_document_url`.
4. **Ciclo do contrato**:
   - `contract_termination_at`, `contract_termination_reason`;
   - `contract_amendment_count`, `contract_adjustment_count`;
   - `contract_signed_at` e `contract_signature_provider` já existe parcialmente
     como `contract_signature_provider`.
5. **Datas ISO/por extenso para negócio**:
   - `deal_created_at_iso/written`, `deal_updated_at_iso/written`,
     `proposal_created_at_iso/written`, `due_diligence_updated_at_iso/written`.
6. **Subcategorias em Partes** — 568 variáveis em uma categoria; a busca e o
   acordeão ajudam, mas o próximo passo é separar `Partes por papel`
   (Compradores, Inquilinos, Proprietários, Fiadores etc.) ou oferecer filtro
   por papel.
7. **Detecção de headers/footers com edição não salva** — a união com o DOCX
   cobre o arquivo; se o usuário editar um header no editor e ainda não salvar,
   a lista pode ficar defasada até o próximo save/export.

## Validação

| Verificação | Resultado |
| --- | --- |
| Vitest completo | **292 arquivos / 2.239 testes** |
| Testes novos | objetos/listas de todos os papéis, signers, empresa e categoria |
| `pnpm lint` | Passou, incluindo piso de texto |
| `pnpm build:ci` | 311,0 KiB gzip |
| Deploy | pendente no beta |

Nenhuma variável existente foi removida; as novas são aditivas.

## Deploy em beta

| Item | Resultado |
| --- | --- |
| Release | `18365da33c8a046a4ccfc36aa703597e8c7e8de2` |
| Rollback | `0724d5ae` |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke | gateway 200, core 200, frontend 200, webhook 403 (handler) |
| `env.js` | `VITE_APP_VERSION=18365da3...-beta` |
| Build | 311,8 KiB gzip |
| Bundle | `company_name` presente no chunk principal |

Produção permanece em `43fe5fb0`; a validação é no beta.

## Documentação publicada

- Referência técnica com tabela completa: [VARIAVEIS-CONTRATO.md](../contratos/VARIAVEIS-CONTRATO.md).
- Tópico da Central de Ajuda: `toka/src/help/docs/topicos/21-variaveis-contrato.md`,
  disponível em **Ajuda → Variáveis de Contrato**.
- O tópico cobre sintaxe, objetos/listas, datas calculadas, empresa, partes,
  signatários, solução de problemas e a tabela completa.
- Teste `helpVariables.test.ts` garante que todas as variáveis do catálogo
  aparecem na Ajuda e na referência e que a tabela não documenta código
  inexistente.

### Deploy da documentação — 22/10/2026

- Release: `145d5d90b098d647957bce0555d67e22bb518013` (beta).
- Rollback: `18365da3`.
- `Help` chunk contém “Variáveis de Contrato”, “Tabela completa de variáveis”
  e a seção de solução de problemas.
- Produção permanece em `43fe5fb0`.

## Correção de overflow das tabelas — 22/10/2026

As tabelas Markdown da Central de Ajuda não tinham contêiner de rolagem e
podiam vazar horizontalmente no mobile, principalmente a tabela completa de
variáveis.

- `HelpMarkdown` agora envolve toda tabela em `overflow-x-auto` com
  `max-w-full`;
- a tabela tem `min-w-[560px]` para leitura e rolagem interna;
- células usam `break-words` para reduzir linhas excessivamente largas;
- o teste Playwright em 390 px confirma que o documento não vaza e que a
  rolagem acontece dentro do wrapper da tabela.
