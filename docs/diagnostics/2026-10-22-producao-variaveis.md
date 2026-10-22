# Produção — variáveis, Ajuda e auditoria

Data: 22/10/2026. Publicação em produção do pacote de variáveis de contrato e
da documentação correspondente.

| Item | Resultado |
| --- | --- |
| Release | `e24e69e58165af77ba62db9b0ef197fb2a784b57` |
| Rollback | `43fe5fb03961f7da7d8c580ce2aca6cedeed9e7d` |
| Migrations | 0 pendentes; ledger reconciliado |
| Imagens | 25 por digest |
| Rollout | 15 serviços com gêmeo pronto; frontend e core recriados |
| Smoke | gateway 200, core 200, frontend 200, webhook 403 esperado |
| `env.js` | `VITE_APP_VERSION=e24e69e5...-prod` |
| Build | 311,7 KiB gzip, 90 chunks |
| Core | `TZDATA_EMBEDDED` |
| Help | chunk contém “Variáveis de Contrato”, “Tabela completa de variáveis” e “Solução de problemas” |
| Login | 200, “Entrar · suitee”, sem erros de console |

## Conteúdo

- Painel de variáveis com busca contextual, categorias recolhíveis, abas
  acessíveis, cópia explícita, fixadas/recentes, redimensionamento e gaveta
  mobile.
- Catálogo ampliado: objetos/listas por papel, `sellers`, `landlords`,
  `signers` e `company_*`.
- Correção de categoria de variáveis escalares e detecção unida ao DOCX.
- Central de Ajuda com tabela completa e guia de uso.
- Core com tzdata embutido (correção do salvamento de Configurações).

Produção não teve alteração de schema nesta release.

## Correção de overflow das tabelas — 22/10/2026

Release `cc7358a1c7c51cf77f55c5c566df7d59ffacee9c` publicada em beta e
produção; rollback `e24e69e5`.

- Tabelas Markdown da Ajuda agora têm `overflow-x-auto`, `max-w-full` e
  `min-w-[560px]`; a rolagem fica contida no wrapper, sem vazar a página.
- Células usam `break-words`.
- E2E em 390 px valida que o documento não tem overflow e que a rolagem
  acontece dentro da tabela.
- Chunk `Help` de produção contém `overflow-x-auto`, `min-w-[560px]` e
  `break-words`.
- 0 migrations; 25 imagens; smoke frontend/core 200 e webhook 403 esperado.
