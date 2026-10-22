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
