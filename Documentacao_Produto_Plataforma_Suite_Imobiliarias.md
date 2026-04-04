# Documentação de Produto — Plataforma Suite para Imobiliárias

> **Status:** versão base (assunções por melhores práticas)  
> **Público:** misto (Produto, Usuário, Admin, Integrações/API)  
> **Última atualização:** 2026-04-02  
> **Owner:** Equipe de Produto / Operações da Plataforma  
> **Versão da plataforma:** v1.0  
> **Nome do produto (assumido):** Suite Imobiliária 360  

---

## Sumário

1. [Visão geral](#1-visão-geral)  
2. [Proposta de valor e casos de uso](#2-proposta-de-valor-e-casos-de-uso)  
3. [Personas, perfis e permissões](#3-personas-perfis-e-permissões)  
4. [Arquitetura funcional (módulos)](#4-arquitetura-funcional-módulos)  
5. [Jornadas e fluxos end-to-end](#5-jornadas-e-fluxos-end-to-end)  
6. [Guia do usuário (operações)](#6-guia-do-usuário-operações)  
7. [Guia do administrador (configuração e governança)](#7-guia-do-administrador-configuração-e-governança)  
8. [Integrações e API](#8-integrações-e-api)  
9. [Segurança, privacidade e conformidade (LGPD)](#9-segurança-privacidade-e-conformidade-lgpd)  
10. [Observabilidade e auditoria](#10-observabilidade-e-auditoria)  
11. [Operação, suporte e SLAs](#11-operação-suporte-e-slas)  
12. [FAQ e troubleshooting](#12-faq-e-troubleshooting)  
13. [Glossário](#13-glossário)  
14. [Assunções adotadas (para esta versão)](#14-assunções-adotadas-para-esta-versão)  

---

## 1. Visão geral

### 1.1 O que é

Plataforma **suite** para imobiliárias gerirem a operação completa de **captação, compra e venda de imóveis**, com múltiplos perfis (usuários internos, corretores, parceiros/stakeholders, clientes finais) e integrações com serviços externos (CRM, banking, validação documental, comunicação/mensageria e upload/gestão de documentos).

### 1.2 Objetivos do produto

- Centralizar ponta a ponta do ciclo de vida do imóvel e do cliente (lead → visita → proposta → contrato → pós-venda).
- Aumentar produtividade comercial e reduzir retrabalho operacional.
- Padronizar processos com governança, auditoria e trilhas de aprovação.
- Aumentar conversão com automações e integrações (comunicação, documentos, dados, pagamentos).

### 1.3 Não objetivos (fora de escopo)

Para evitar expectativas incorretas, esta documentação assume que o produto **não** tem como objetivo:

- Ser um **ERP contábil/fiscal** completo (em geral, integra com ERPs/contabilidade).
- **Substituir integralmente** CRMs de mercado (o caminho padrão é **integrar** e/ou oferecer um CRM interno “suficiente”).
- Ser um **marketplace público** de anúncios; o padrão é operar como **backoffice** e integrar com portais/canais quando necessário.

### 1.4 Conceitos-chave

- **Imobiliária (tenant):** unidade organizacional isolada dentro da plataforma (multi-tenant).
- **Imóvel (asset):** entidade central do inventário/estoque.
- **Lead / Oportunidade:** interesse de cliente com potencial de **compra, venda e locação**, evoluindo em um pipeline.
- **Pipeline:** etapas do processo comercial.
- **Documento:** artefatos (identidade, comprovantes, contratos, laudos, etc.).
- **Stakeholder/Parceiro:** terceiros (bancos, despachantes, validadores, etc.).

---

## 2. Proposta de valor e casos de uso

### 2.1 Proposta de valor

1. **Operação integrada:** um único lugar para gerenciar pessoas, imóveis, etapas comerciais, documentos e integrações.
2. **Governança e rastreabilidade:** permissões por papel, trilhas de auditoria, logs e aprovações.
3. **Automação e velocidade:** comunicação omnichannel, tarefas automáticas e integrações para reduzir tempo de ciclo.
4. **Compliance por padrão:** princípios de privacidade, retenção e controle de acesso.

### 2.2 Casos de uso (alto nível)

- **Captação de imóvel** (proprietário → avaliação → fotos/docs → publicação/estoque).
- **Compra e venda** (lead comprador → qualificação → visita → proposta → análise documental → contrato → pagamento).
- **Gestão de corretores** (carteira, performance, comissionamento _se aplicável_).
- **Onboarding de imobiliária** (configurações, equipe, pipeline, integrações).
- **Integrações** (envio de leads para CRM, validação documental, pagamentos/Banking, notificações, assinaturas).

---

## 3. Personas, perfis e permissões

### 3.1 Personas (exemplos)

- **Gestor/Owner da imobiliária:** visão de performance, governança, decisões, configuração.
- **Coordenador comercial:** gestão do time, metas, funil, distribuição de leads.
- **Corretor:** pipeline, contatos, visitas, propostas, documentos e comunicação.
- **Operações/Backoffice:** conferência documental, cadastro, formalização de contratos.
- **Parceiro/Stakeholder:** execução de uma etapa (ex.: validação de docs, banking, assinaturas) com acesso restrito.
- **Cliente final (comprador/vendedor):** acompanhar status, enviar documentos, assinar, realizar etapas do processo.

### 3.2 Modelo de acesso (RBAC/ABAC)

Assumimos o modelo recomendado para este tipo de plataforma: **RBAC + ABAC**.

- **RBAC (Role-Based Access Control):** permissões por papel (Admin, Gestor, Corretor etc.).
- **ABAC (Attribute-Based):** restrições por atributos/escopo:
  - *ownership* (ex.: “corretor vê somente leads atribuídos”)
  - equipe/unidade/carteira
  - etapa do pipeline (ex.: somente Operações valida documentos em “Formalização”)
  - relacionamento com o recurso (parceiro só vê casos atribuídos; cliente só vê seus próprios dados)

### 3.3 Papéis padrão (assumidos)

| Papel | Descrição | Acessos típicos |
|---|---|---|
| Admin da imobiliária | Configurações e governança | Tudo no tenant, inclusive integrações e auditoria |
| Gestor comercial | Gestão do funil e equipe | Leads, distribuição, relatórios, aprovações comerciais |
| Corretor | Execução comercial | Leads atribuídos, agenda, propostas, comunicação |
| Operações/Compliance | Formalização e validações | Documentos, validações, contratos, checklists |
| Financeiro | Cobranças e repasses | Banking/pagamentos, conciliação, relatórios financeiros |
| Marketing | Captação e campanhas | Templates/campanhas, listas, relatórios de engajamento |
| Leitor/Auditor | Consulta sem ação | Visualização de dados e relatórios, sem edição |
| Parceiro | Etapa terceirizada | Apenas recursos compartilhados/atribuídos |
| Cliente final | Autoatendimento | Upload/assinatura, acompanhamento do status |

### 3.4 Matriz de permissões (assumida)

> Convenção: **⚠️** = permitido apenas no escopo (ex.: seus leads / sua equipe / itens atribuídos).

| Recurso | Ações | Admin | Gestor | Corretor | Operações | Financeiro | Parceiro | Cliente |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Usuários & Papéis | CRUD | ✅ | ⚠️ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Times/Carteiras | CRUD | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Imóveis | CRUD | ✅ | ✅ | ⚠️ | ✅ | ⚠️ | ❌ | ❌ |
| Leads/Oportunidades | CRUD | ✅ | ✅ | ⚠️ | ⚠️ | ❌ | ❌ | ❌ |
| Agenda/Atividades | CRUD | ✅ | ✅ | ✅ | ⚠️ | ❌ | ❌ | ❌ |
| Propostas | Criar/Editar/Aprovar | ✅ | ✅ | ⚠️ | ⚠️ | ⚠️ | ❌ | ❌ |
| Contratos/Assinaturas | Criar/Enviar/Assinar | ✅ | ⚠️ | ⚠️ | ✅ | ⚠️ | ⚠️ | ✅ |
| Documentos | Upload/Download/Validar | ✅ | ⚠️ | ⚠️ | ✅ | ⚠️ | ⚠️ | ✅ |
| Banking/Pagamentos | Criar/Conciliar/Ver | ✅ | ⚠️ | ❌ | ⚠️ | ✅ | ⚠️ | ⚠️ |
| Comunicação | Enviar/Template | ✅ | ✅ | ✅ | ⚠️ | ❌ | ❌ | ⚠️ |
| Relatórios | Visualizar/Exportar | ✅ | ✅ | ⚠️ | ⚠️ | ✅ | ❌ | ❌ |
| Integrações/Webhooks | Configurar | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Auditoria/Logs | Visualizar/Exportar | ✅ | ⚠️ | ❌ | ⚠️ | ⚠️ | ❌ | ❌ |

Legenda: ✅ permitido / ❌ não permitido / ⚠️ depende de escopo ou configuração

---

## 4. Arquitetura funcional (módulos)

Estrutura de menu **assumida** (padrão de mercado para suite de operação imobiliária):

- **Dashboard**
- **Leads & Contatos**
- **Imóveis (Estoque)**
- **Agenda**
- **Propostas**
- **Contratos & Assinaturas**
- **Documentos**
- **Clientes (Portal do Cliente)**
- **Parceiros**
- **Comunicação**
- **Relatórios**
- **Configurações**
- **Integrações**
- **Auditoria**

### 4.1 Cadastro e organização

- **Imobiliárias (tenants):** criação, planos/limites, configurações.
- **Usuários e times:** convites, papéis, equipes, unidades/filiais (quando houver).
- **Parceiros/stakeholders:** cadastro, vínculo, escopos de acesso.

### 4.2 Inventário de imóveis (estoque)

- Cadastro de imóvel (endereço, características, status, proprietário).
- Mídias (fotos, vídeos, tours) e documentos do imóvel.
- Histórico de alterações e status (captação → disponível → proposta → vendido).

### 4.3 CRM / Pipeline comercial

- Gestão de leads e contatos.
- Pipeline configurável (etapas, SLAs, automações).
- Atividades: ligações, tarefas, e-mails, mensagens, visitas e follow-ups.
- Distribuição/roteamento de leads (regras por time/carteira).

### 4.4 Propostas, negociação e formalização

- Proposta: condições, anexos, aprovações.
- Checklist de documentos por etapa.
- Contratos (geração, assinatura eletrônica, anexos).  
  **Assunção:** assinatura via provedor externo (ex.: Clicksign/DocuSign/Autentique) com registro do *audit trail*.

### 4.5 Banking / Pagamentos (se aplicável)

Assunção (melhores práticas): “Banking” cobre **cobranças e recebimentos** relacionados ao processo, tipicamente via PSP/parceiro:

- Emissão de cobrança (PIX / boleto / cartão — conforme parceiro).
- Status de pagamento (pendente, pago, cancelado, estornado).
- Conciliação e comprovantes.
- Regras de repasse (ex.: taxas, comissões) quando aplicável.

- Criação de cobranças/recebimentos.
- Conciliação e status.
- Comprovantes e trilha.

### 4.6 Validação de documentos (compliance)

- Upload pelo cliente/operador.
- Validações automáticas via parceiro (KYC, OCR, prova de vida/face match, antifraude) **e** validação manual por Operações quando necessário.
- Aprovação/reprovação, comentários e reenvio.

### 4.7 Comunicação e mensageria

- Templates e campanhas (se houver).
- Notificações transacionais (e-mail, SMS, WhatsApp e push quando aplicável).
- Registro de conversas/contatos (timeline).

### 4.8 Relatórios e inteligência operacional

- Funil (conversão por etapa), produtividade por corretor/time.
- Tempo de ciclo por jornada.
- Compliance (pendências documentais) e taxas de reprovação.

---

## 5. Jornadas e fluxos end-to-end

### 5.1 Jornadas suportadas (assumidas)

- **Captação** (entrada do imóvel no estoque).
- **Venda** (vendedor/proprietário + comprador).
- **Compra** (visão do comprador; em geral é a mesma jornada de venda sob outra ótica).
- **Locação** (quando aplicável; comum em operações imobiliárias completas).

### 5.2 Fluxo macro (compra/venda)

```mermaid
flowchart LR
  A[Lead] --> B[Qualificação]
  B --> C[Visita / Match com imóvel]
  C --> D[Proposta]
  D --> E[Documentos / Validação]
  E --> F[Contrato / Assinatura]
  F --> G[Pagamento / Banking]
  G --> H[Conclusão / Pós-venda]
```

### 5.2 Jornada: captação de imóvel (template)

1. Cadastro do proprietário e do imóvel  
2. Coleta de informações e mídia  
3. Upload de documentos necessários  
4. Aprovação interna (se aplicável)  
5. Publicação no estoque / disponibilização para corretores  

### 5.3 Jornada: cliente final (autoatendimento)

- Recebe link/convite para área do cliente.
- Envia documentos solicitados.
- Acompanha status (pendente / em validação / aprovado / reprovado).
- Assina documentos quando necessário.

### 5.4 Fluxo macro (locação — assumido)

```mermaid
flowchart LR
  A[Lead Inquilino] --> B[Qualificação]
  B --> C[Visita]
  C --> D[Proposta de Locação]
  D --> E[Análise cadastral / crédito]
  E --> F[Contrato / Assinatura]
  F --> G[Garantias / Pagamento inicial]
  G --> H[Entrega de chaves / Vistoria]
```

---

## 6. Guia do usuário (operações)

> Este guia é propositalmente “agnóstico de UI”. Quando você me passar nomes de telas/menus, eu ajusto com instruções passo a passo e prints.

### 6.1 Primeiro acesso

- **Convite:** e-mail/SMS com link e criação de senha.
- **Login:** e-mail/telefone + senha / SSO (_se houver_).
- **Recuperação de senha:** fluxo e políticas.

### 6.2 Trabalhando com leads/oportunidades

- Criar/importar lead.
- Enriquecer dados (contatos, preferências, orçamento).
- Movimentar pelo pipeline.
- Registrar atividades e próxima ação.
- Agendar e registrar visitas.

### 6.3 Trabalhando com imóveis

- Criar/editar imóvel.
- Associar proprietário.
- Atualizar status (disponível, em negociação, indisponível, vendido).
- Gerenciar mídia e documentos do imóvel.

### 6.4 Propostas e negociação

- Criar proposta vinculada a lead e imóvel.
- Definir condições e anexos.
- Submeter para aprovação (quando necessário).
- Registrar contra-propostas e histórico.

### 6.5 Documentos (upload e pendências)

- Entender checklist por etapa.
- Solicitar documentos ao cliente final.
- Receber uploads, revisar e comentar.
- Reprovar e solicitar reenvio.

### 6.6 Comunicação

- Enviar mensagens a partir do lead/contato.
- Usar templates (quando disponível).
- Ver histórico de comunicação na timeline.

---

## 7. Guia do administrador (configuração e governança)

### 7.1 Configurações do tenant (imobiliária)

- Dados da imobiliária, unidades/filiais (_se houver_).
- Branding (logo, cores, domínio) (_se houver_).
- Políticas de senha, MFA (_se houver_).

### 7.2 Usuários, papéis e equipes

- Convidar usuários e definir papéis.
- Criar times e regras de acesso (carteiras, unidades).
- Desativar usuários e revisar permissões.

### 7.3 Pipeline e regras de negócio

- Configurar etapas do funil e motivos de perda/ganho.
- Definir SLAs por etapa (tempo máximo).
- Automação por gatilho (ex.: mudança de etapa → notificação).

### 7.4 Checklists e documentos exigidos

- Definir checklists por jornada/etapa.
- Tipos de documento aceitos, tamanho máximo, formatos.
- Regras de aprovação e reenvio.

### 7.5 Integrações (alto nível)

- Conectar serviços de CRM, banking, validação de documentos, comunicação, storage.
- Configurar chaves e webhooks.
- Validar ambientes (sandbox/produção) e logs de falha.

---

## 8. Integrações e API

> Objetivo desta seção: padronizar como integrar, autenticar, testar e operar integrações.

### 8.1 Catálogo de integrações (assumido por melhores práticas)

| Categoria | Integração | Finalidade | Direção | Criticidade |
|---|---|---|---|---|
| CRM | HubSpot / Salesforce / Pipedrive | Sincronizar leads/contatos/negócios | Bi-direcional | Alta |
| Portais imobiliários | ZAP+ / VivaReal / OLX / Imovelweb | Publicação e atualização de anúncios | Plataforma → Portais | Alta |
| Banking/Pagamentos | Pagar.me / Stripe / Mercado Pago / Gerencianet | Cobranças/recebimentos e status | Plataforma → PSP | Alta |
| Assinatura eletrônica | Clicksign / DocuSign / Autentique | Assinatura de contratos e anexos | Plataforma ↔ Provedor | Alta |
| Validação documental (KYC) | idwall / Unico / Serpro / ClearSale | KYC/OCR/antifraude | Plataforma ↔ Provedor | Alta |
| Comunicação (WhatsApp) | Meta WhatsApp Business API | Conversas e notificações | Plataforma ↔ Canal | Alta |
| Comunicação (SMS) | Twilio / Zenvia | Notificações e OTP | Plataforma ↔ Canal | Média |
| E-mail transacional | AWS SES / SendGrid | Notificações e convites | Plataforma ↔ Canal | Média |
| Storage/Upload | Amazon S3 / Google Cloud Storage | Armazenar documentos com política de retenção | Plataforma → Storage | Alta |
| Mapas/Geocoding | Google Maps | Endereços, geolocalização e rotas | Plataforma → Provedor | Média |
| Analytics/CDP | Segment / GA4 | Eventos de produto e funil | Plataforma → Analytics | Baixa |

### 8.2 Padrões de integração (recomendado)

- **Idempotência:** operações de criação devem aceitar `Idempotency-Key`.
- **Retries:** com backoff exponencial e limiar de desistência (ex.: 5 tentativas).
- **Timeouts:** curtos para chamadas síncronas; processos longos via assíncrono.
- **Dead-letter / reprocessamento:** fila para falhas definitivas.
- **Observabilidade:** correlation ID em requests e eventos.

### 8.3 Autenticação (API)

Padrão **assumido**:

- **Usuários (web/app):** OpenID Connect (OIDC) sobre OAuth 2.0, com **tokens JWT** curtos e *refresh tokens*.
- **Integrações servidor-a-servidor:** OAuth 2.0 **Client Credentials** (preferencial) ou **API Keys** com escopos.
- **SSO corporativo (imobiliária):** SAML 2.0 ou OIDC (quando exigido por clientes enterprise).
- **mTLS:** opcional para integrações críticas (ambientes enterprise).

- Método: OIDC/OAuth2 + JWT; API Key para casos simples; mTLS opcional  
- Escopos: por recursos (ex.: `leads:read`, `leads:write`, `documents:read`, `documents:write`, `webhooks:manage`)  
- Rotação de credenciais: obrigatória (ex.: a cada 90 dias) + revogação imediata em incidente  

Controles adicionais recomendados:

- **Rate limiting** por tenant e por token.
- **Audit log** de criação/uso de credenciais.
- **IP allowlist** opcional para chaves de integrações.

### 8.4 Webhooks (eventos)

Eventos **assumidos** (base mínima recomendada):

**Exemplos de eventos:**
- `lead.created`
- `lead.stage_changed`
- `document.uploaded`
- `document.validated`
- `proposal.created`
- `contract.signed`
- `payment.status_changed`

**Boas práticas:**
- Assinatura do webhook (HMAC) e verificação do timestamp.
- Reentrega automática com política de retries.
- Endpoint de health/check e painel de entregas.

### 8.5 Referência de endpoints (template)

Assunção: a plataforma publica **OpenAPI** e **Swagger UI**:

- `GET /openapi.json` (ou `/openapi.yaml`)
- `GET /docs` (Swagger UI)

Padrão recomendado de erros:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Campo obrigatório ausente",
    "details": [{ "field": "email", "reason": "required" }],
    "correlation_id": "01J..."
  }
}
```

#### Leads
- `GET /leads`
- `POST /leads`
- `GET /leads/{id}`
- `PATCH /leads/{id}`

#### Imóveis
- `GET /properties`
- `POST /properties`
- `GET /properties/{id}`

#### Documentos
- `POST /documents` (upload)
- `GET /documents/{id}`
- `POST /documents/{id}/validate`

---

## 9. Segurança, privacidade e conformidade (LGPD)

### 9.1 Princípios

- **Minimização:** coletar apenas o necessário por etapa.
- **Finalidade:** deixar explícito para que o dado será usado.
- **Controle de acesso:** menor privilégio e segregação por tenant.
- **Rastreabilidade:** auditoria de ações e acessos a dados sensíveis.

### 9.2 Dados pessoais e sensíveis (inventário — assumido)

| Tipo de dado | Onde aparece | Base legal (exemplos) | Retenção (recomendação) | Observações |
|---|---|---|---|---|
| Documentos de identificação (RG/CPF/CNH) | Upload de docs | Execução de contrato / procedimentos preliminares | 5 anos após encerramento (ou conforme obrigação legal/contratual) | Criptografia, controle de acesso e trilha de auditoria |
| Dados de contato (telefone/e-mail) | Lead/cliente | Legítimo interesse (venda) / consentimento (marketing) | 2 anos sem atividade (ou até solicitação de exclusão) | Opt-out e preferências de comunicação |
| Dados financeiros (cobranças) | Banking/pagamentos | Execução de contrato / obrigação legal | 5–10 anos (conforme regras do parceiro e obrigações) | Minimizar e tokenizar quando possível |
| Logs de acesso | Auditoria | Legítimo interesse / segurança | 6–12 meses | Mascaramento e retenção mínima |

### 9.3 Direitos do titular (processo operacional)

Processos recomendados:

- **Acesso e transparência:** exportar dados do titular (leads/contratos/documentos quando aplicável).
- **Retificação:** corrigir dados inconsistentes mediante solicitação e validação.
- **Exclusão (quando aplicável):** anonimização/remoção respeitando obrigações legais e contratuais.
- **Portabilidade:** exportação em formato estruturado (CSV/JSON) quando aplicável.

Contato do encarregado (template): `privacidade@SEU-DOMINIO.com`

### 9.4 Controles recomendados

- **Criptografia em trânsito:** TLS.
- **Criptografia em repouso:** storage e banco de dados.
- **MFA/SSO:** quando disponível.
- **Segregação multi-tenant:** isolamento lógico e testes de segurança.
- **Mascaramento:** logs sem dados sensíveis.

---

## 10. Observabilidade e auditoria

### 10.1 Auditoria (o que registrar)

- Login/logout, mudanças de senha.
- Alteração de permissões e papéis.
- Download/visualização de documentos.
- Mudanças de etapa no pipeline e aprovações.
- Ações administrativas (integrações, webhooks, configurações).

### 10.2 Logs e métricas (template)

- **Métricas de negócio:** conversão, tempo por etapa, reprovação documental.
- **Métricas técnicas:** latência, erro por endpoint, filas e retries, disponibilidade.
- **Alertas:** quedas de integrações críticas, backlog de validação documental, falhas de webhooks.

---

## 11. Operação, suporte e SLAs

### 11.1 Ambientes

- **Sandbox:** para integrações (dados sintéticos), com chaves separadas
- **Homologação/Staging:** espelho de produção para validação
- **Produção:** ambiente final (multi-tenant)

### 11.2 Suporte

Modelo recomendado:

- **Canais:** portal de suporte + e-mail; chat (opcional); telefone/plantão (premium).
- **Horário padrão:** 8x5 (dias úteis), com opção de 24x7 para clientes premium.

Severidades (exemplo):

| Severidade | Exemplo | Primeiro resposta | Mitigação/contorno |
|---|---|---:|---:|
| S1 Crítica | Plataforma indisponível / perda de dados | 30 min | 2 h |
| S2 Alta | Função crítica degradada (pagamentos, assinatura, validação) | 2 h | 8 h |
| S3 Média | Bug com workaround | 8 h | 5 dias úteis |
| S4 Baixa | Dúvida/ajuste menor | 1 dia útil | sob demanda |

### 11.3 SLAs/SLOs (assumidos)

| Item | Meta | Medição |
|---|---:|---|
| Disponibilidade | 99,9% | mensal |
| Latência P95 (API) | ≤ 500 ms | por endpoint |
| Tempo de entrega de webhook | ≤ 60 s | por evento |
| RPO (perda máxima de dados) | ≤ 15 min | por incidente |
| RTO (tempo de recuperação) | ≤ 4 h | por incidente |

---

## 12. FAQ e troubleshooting

### 12.1 Problemas comuns (exemplos)

- **Não consigo acessar minha conta** → verificar convite, e-mail correto, reset de senha, bloqueio por política.
- **Documento “reprovado”** → revisar motivo, reenviar arquivo legível, checar formato/tamanho.
- **Integração parou de enviar eventos** → validar credenciais, status do webhook, logs de entrega.

### 12.2 Checklist de diagnóstico (admin)

- Usuário está ativo e com papel correto?
- O lead/imóvel pertence ao escopo do usuário (time/carteira)?
- Há pendências de documentos na etapa atual?
- Há falhas recentes em integrações críticas?

---

## 13. Glossário

- **Tenant:** organização isolada (imobiliária) dentro da plataforma.
- **Lead:** potencial cliente/contato ainda em qualificação.
- **Oportunidade:** lead já qualificado em processo ativo.
- **Pipeline/Funil:** etapas do processo comercial.
- **KYC:** Know Your Customer (verificação de identidade).
- **Webhook:** notificação HTTP disparada por eventos.

---

## 14. Assunções adotadas (para esta versão)

Nesta versão, os seguintes pontos foram **assumidos** com base em melhores práticas para suites imobiliárias:

1. **Nome do produto:** “Suite”.
2. **Jornadas:** captação + compra/venda + locação.
3. **Acesso:** RBAC + ABAC com escopo (leads atribuídos, times/carteiras, itens atribuídos a parceiros, cliente final só vê seus dados).
4. **Integrações:** CRM, portais imobiliários, pagamentos, assinatura eletrônica, KYC/validação, comunicação (WhatsApp/SMS/e-mail) e storage.
5. **API:** OpenAPI/Swagger + OAuth2/OIDC (JWT) e Client Credentials para integrações.
6. **Aprovações críticas (padrão recomendado):**
   - proposta acima de alçada → aprovação de Gestor/Admin;
   - contrato → aprovação/assinatura com trilha de auditoria;
   - documentos → validação automática + revisão manual quando sinalizado/obrigatório.
7. **LGPD:** inventário de dados + retenção mínima + processo de direitos do titular (acesso, retificação, exclusão/anônimização, portabilidade quando aplicável).
8. **Suporte e SLA:** severidades S1–S4 + disponibilidade 99,9% + metas de API/webhook.
