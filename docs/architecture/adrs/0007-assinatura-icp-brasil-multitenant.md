# ADR 0007 — Manter Clicksign; rejeitar DocuSeal como provider principal

- **Status**: Accepted
- **Data**: 2026-11-12
- **Decisão confirmada**: 2026-11-12
- **Owners**: Plataforma, Segurança, Jurídico
- **Plano relacionado**: [docuseal-migration-plan.md](../plans/docuseal-migration-plan.md)

## Contexto

A avaliação de substituir o Clicksign pelo DocuSeal self-hosted foi motivada
por custo/controle/open source. Durante a revisão ficaram explícitos dois
requisitos eliminatórios:

1. **ICP-Brasil:** contratos que exigem assinatura eletrônica qualificada
   precisam de certificado ICP-Brasil, política de assinatura, carimbo de tempo
   e validação jurídica compatíveis.
2. **Multi-tenant:** documentos, credenciais, webhooks, logs e evidências de
   cada imobiliária precisam estar isolados; uma credencial/instalação
   compartilhada não é suficiente sem uma decisão formal de segurança/LGPD.

O Clicksign atual já suporta ICP-Brasil (certificado em nuvem ou token), oferece
widget embedded, biometria/selfie, WhatsApp e outros métodos, e o
`toca-signature` já resolve credenciais por tenant.

O DocuSeal open source não oferece assinatura qualificada ICP-Brasil no núcleo;
selfie/documento/WhatsApp não têm equivalente nativo; embedded, SMS, HTML API,
field tags e white-label são recursos Pro. A API key e os webhooks são de
conta/instalação, sem escopo de tenant documentado. Rodar uma instância por
tenant é possível, mas não resolve o ICP-Brasil e aumenta muito o custo
operacional.

## Decisão

> **Confirmada em 12/11/2026:** manter o Clicksign como provider de produção.

**Não migrar para o DocuSeal como provider principal.** Manter o Clicksign e
o desenho multi-tenant atual enquanto não houver uma alternativa que comprove,
em PoC e parecer jurídico, os dois requisitos.

O plano de migração DocuSeal fica registrado como análise histórica e **no-go**.
Uma eventual retomada exige os gates:

- **G-ICP:** política por tipo de contrato, certificado, timestamp e validação;
- **G-Tenant:** API key, webhook, storage, logs e documentos isolados;
- **G-Produto:** embedded, selfie, WhatsApp, SMS e white-label com equivalente
  ou decisão explícita de remoção;
- **G-Operação:** cancelamento invalida link, SLA, backup, restore e retenção.

## Alternativas consideradas

1. **Clicksign (atual)** — melhor encaixe imediato; mantém ICP e multi-tenant.
2. **LibreSign self-hosted (Nextcloud)** — open source, ICP-Brasil/SES/AES/QES,
   API OCS; multi-tenant via instância/conta Nextcloud. Candidato a PoC, não é
   drop-in e exige validar isolamento, operação e integração.
3. **Lacuna Rest PKI Core/PKI Express + serviço próprio** — resolve o motor de
   assinatura ICP, mas o e-sign, multi-tenant, UX, evidências e operação seriam
   construídos por nós.
4. **Outro provider gerenciado com ICP** — RFP comparando Clicksign, D4Sign,
   Bird ID e outros; validar ICP, isolamento por conta, API, webhooks, embedded
   e custo.

## Consequências

- **Positivas:** evita regressão jurídica/contratual, mantém o fluxo atual e
  não cria uma segunda plataforma de documentos.
- **Negativas:** custo recorrente do Clicksign; dependência de fornecedor
  permanece; a busca por self-hosted fica limitada a uma PoC separada.
- **Invariante:** nenhum contrato ICP-Brasil pode ser enviado ao DocuSeal; o
  provider de cada envelope deve continuar explícito e auditável.
- **Rollback:** nenhum código foi alterado; o plano DocuSeal não deve ser
  habilitado em produção.

## Próximos passos

1. Manter o Clicksign como provider de produção e encerrar a frente DocuSeal.
2. Validar ponta a ponta o fluxo ICP-Brasil (`icp_brasil`) na Clicksign, incluindo certificado/token, requisito `provide_evidence`, webhook e PDF final.
3. Confirmar isolamento e rotação das credenciais por tenant; manter o webhook HMAC + allowlist.
4. Revisar custo/contrato do Clicksign e observar volumes por tenant.
5. Se self-hosted for obrigatório, executar PoC isolada de LibreSign + ICP com
   um tenant de teste, sem tocar no fluxo de produção.
3. Em paralelo, RFP de providers gerenciados com ICP e isolamento por conta.
4. Manter Clicksign para todos os contratos de produção até decisão contrária.
