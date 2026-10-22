# Relatórios emitidos — empresa real no cabeçalho

Data: 21/10/2026. O extrato mensal do proprietário imprimia **“Emitido por
Toca”** e o UUID do proprietário, mesmo com a imobiliária configurada.

## Causa

- `OwnerStatementHandler.respondStatement` chamava o renderer só com
  `Statement`; não passava `OrgName` nem `OwnerName`.
- `RenderMonthlyOwnerStatementPDF` tinha fallback fixo `"Toca"` quando
  `OrgName` vinha vazio.
- O mesmo handler não consultava o CRM para nome/documento do proprietário.

## Correção

- Handler agora resolve o nome da imobiliária com o mesmo
  `tenantCompanyLookup` usado em recibos de cobrança e repasse.
- Handler resolve nome e documento do proprietário via CRM (best-effort; a
  falha não impede o PDF).
- Renderer deixou de inventar marca: sem `OrgName`, imprime apenas
  “Emitido em …”; com o nome real, “Emitido por {imobiliária} em …”.
- Teste unitário fixa as duas formas da linha de emissor.

## Auditoria dos demais PDFs

| Documento | Emissor |
| --- | --- |
| Recibo de cobrança | já resolvia `OrgName` no handler; neutro sem ele |
| Recibo/demonstrativo de repasse | já resolvia `OrgName`; neutro sem ele |
| Extrato mensal do proprietário | **corrigido nesta release** |
| Informe de rendimentos | não imprime emissor; sem marca fixa |
| Recibo de assinatura da plataforma | documento da plataforma, não da imobiliária |

## Deploy

| Ambiente | Release | Rollback |
| --- | --- | --- |
| Beta | `43fe5fb03961f7da7d8c580ce2aca6cedeed9e7d` | `9667b138` |
| Produção | `43fe5fb03961f7da7d8c580ce2aca6cedeed9e7d` | `9667b138` |

- 0 migrations pendentes.
- 25 imagens por digest; rolling update concluído.
- Smoke: frontend, gateway, core e webhook 200/403 esperados.
- Testes Go: `./internal/services` e `./internal/handlers` passaram.

## Validação funcional

Baixar novamente o extrato do proprietário e conferir:

- cabeçalho com o nome real da imobiliária;
- nome do proprietário no lugar do UUID;
- nenhuma ocorrência de “Toca” no documento.
