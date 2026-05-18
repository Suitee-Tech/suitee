# Contratos & Documentos — BDD

Ciclo de vida de contratos (locação, compra/venda, prestação de serviço),
modelos editáveis em DOCX e o repositório unificado de documentos.

## Rotas cobertas

- `/contratos/:id` — visão e operação sobre um contrato individual.
  → [contract-detail.feature](./contract-detail.feature)
- `/modelos-contrato` — CRUD de templates DOCX com variáveis `{{}}`.
  → [contract-templates.feature](./contract-templates.feature)
- `/documentos` — repositório central de todos os documentos da imobiliária.
  → [documents-repo.feature](./documents-repo.feature)

## Permissões relevantes

- `contracts:read`, `contracts:write`, `contracts:delete`, `contracts:sign`.
- `templates:read`, `templates:write`, `templates:delete`.
- `documents:read`, `documents:write`, `documents:delete`, `documents:validate`.
- `system:view_audit_trail` para histórico.

## Integrações relevantes

- **Clicksign** — criação e polling de envelopes de assinatura (15 s).
- **SuperDoc** — editor DOCX in-browser para templates.
- **Supabase Storage** — persistência de PDF assinado e mídia.
- **toca-deal** + **toca-financial** — geração de parcelas a partir do contrato.

## Pendências para drill-down (próxima rodada)

- Detalhar `Dado/Quando/Então` para cada cenário (mensagens, payloads).
- Cenários de reajuste / aditivo / encerramento antecipado.
- Cenários de signatário externo (recusa, expiração, reenvio).
- Cenários de versionamento de template (republicar não afeta contratos vigentes).
- Cenários de auditoria com `system:view_audit_trail`.
