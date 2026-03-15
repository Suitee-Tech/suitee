  
**DOCUMENTO DE REQUISITOS DE PRODUTO**

**Plataforma de Gestão Imobiliária**

CRM • Esteira Digital • Financeiro • Locação

| Versão 1.0   •   Junho 2025 Status: Draft para Revisão |
| :---: |

# **1\. Visão Geral do Produto**

Este documento descreve os requisitos funcionais e não funcionais da Plataforma de Gestão Imobiliária — um sistema integrado que cobre todo o ciclo de vida de uma transação imobiliária, desde a captação do lead até a gestão de contratos ativos de locação e o relacionamento pós-venda.

## **1.1 Objetivo**

Consolidar em uma única plataforma todas as operações críticas de uma imobiliária ou rede de franquias imobiliárias, eliminando a fragmentação de dados entre ferramentas isoladas (CRM, planilhas, WhatsApp, e-mail, sistemas financeiros legados) e garantindo rastreabilidade, automação e inteligência de negócio em cada etapa.

## **1.2 Público-Alvo**

| Perfil Principal | Imobiliárias de pequeno a grande porte, redes de franquias (RE/MAX, Keller Williams, etc.), corretores autônomos MEI/PJ. |
| :---- | :---- |
| **Usuários do Sistema** | Gestores, corretores, equipe administrativa/financeira, jurídico, marketing e clientes (inquilinos, compradores, proprietários). |
| **Mercado** | Mercado imobiliário brasileiro — compra, venda e locação residencial e comercial. |

## **1.3 Escopo dos Módulos**

A plataforma é composta por seis módulos principais, detalhados nas seções seguintes:

| Módulo 1 — CRM de Vendas Captura, qualificação, distribuição e gestão do funil de leads. Pipeline visual com cruzamento de perfil e automações de follow-up. |
| :---- |

| Módulo 2 — Esteira Digital (Propostas e Contratos) Geração de propostas, coleta digital de documentos, due diligence, assinatura eletrônica e arquivo digital seguro. |
| :---- |

| Módulo 3 — Gestão de Imóveis (Carteira) Cadastro unificado de imóveis ativos, inativos, reservados e vendidos. Integração com portais e site da imobiliária. |
| :---- |

| Módulo 4 — Financeiro e Comissionamento Emissão de cobranças, conciliação bancária, cálculo de splits, royalties, repasse a parceiros e obrigações fiscais (DIMOB). |
| :---- |

| Módulo 5 — Administração de Locação Cobrança mensal recorrente, repasse ao proprietário, gestão de encargos, manutenção, reajustes e rescisões. |
| :---- |

| Módulo 6 — Pós-Venda e Relacionamento NPS, gestão de garantias de obra, régua de fidelização, programa de indicação e Customer Success. |
| :---- |

# **2\. Módulo 1 — CRM de Vendas**

## **2.1 Captura e Centralização de Leads**

Objetivo: Garantir que nenhum contato seja perdido, centralizando todas as origens em um único banco de dados.

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-CRM-001 | Integração via API com portais (Zap Imóveis, Viva Real, OLX, Imovelweb) para importação automática de leads. | Must Have | Alta | Webhook ou polling configurável por portal. |
| RF-CRM-002 | Formulários embarcáveis (embed) para o site da imobiliária, com rastreamento UTM. | Must Have | Média | Passagem automática de parâmetros de campanha. |
| RF-CRM-003 | Integração com Meta Ads (Facebook/Instagram Lead Ads) e Google Ads. | Should Have | Alta |  |
| RF-CRM-004 | Captura de conversas do WhatsApp Business via API oficial. | Should Have | Alta | Exige conta WhatsApp Business API. |
| RF-CRM-005 | Deduplicação automática de leads por CPF, e-mail ou telefone. | Must Have | Média | Alerta de duplicata com merge opcional. |
| RF-CRM-006 | Registro manual de leads com upload de origem e mídia de captação. | Must Have | Baixa |  |

## **2.2 Qualificação e Distribuição (Roleta)**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-CRM-010 | Formulário de qualificação configurável (orçamento, tipo, urgência, região, finalidade). | Must Have | Média | Campos customizáveis pelo gestor. |
| RF-CRM-011 | Sistema de roleta para distribuição sequencial de leads entre corretores ativos. | Must Have | Média | Pausa automática se corretor está indisponível. |
| RF-CRM-012 | Distribuição por especialidade: segmento (alto padrão, locação, comercial) e região. | Should Have | Alta |  |
| RF-CRM-013 | Distribuição por carga: balanceamento de leads conforme número de ativos por corretor. | Could Have | Alta |  |
| RF-CRM-014 | Notificação imediata ao corretor (push, e-mail e WhatsApp) quando lead é distribuído. | Must Have | Média | SLA de aceite configurável (ex: 5 minutos). |
| RF-CRM-015 | Redirecionamento automático de lead se corretor não aceitar dentro do SLA. | Must Have | Média | Registro de rejeição no histórico. |

## **2.3 Funil de Vendas (Pipeline)**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-CRM-020 | Visualização Kanban do pipeline com etapas configuráveis pelo gestor. | Must Have | Média | Etapas padrão: Novo \> Atendimento \> Visita Agendada \> Visita Realizada \> Proposta \> Negociação \> Fechamento. |
| RF-CRM-021 | Drag-and-drop para movimentação manual entre etapas. | Must Have | Baixa |  |
| RF-CRM-022 | Gatilhos automáticos ao entrar em etapa (ex: enviar e-mail de boas-vindas ao entrar em 'Atendimento'). | Should Have | Alta |  |
| RF-CRM-023 | Métricas de funil por período: taxa de conversão entre etapas, tempo médio por etapa. | Must Have | Alta |  |
| RF-CRM-024 | Alerta de leads 'parados' há mais de X dias em uma etapa (stale deal). | Must Have | Média | X configurável por etapa. |
| RF-CRM-025 | Previsão de fechamento com base na etapa atual e histórico (forecasting). | Could Have | Muito Alta | Requer modelo preditivo. |

## **2.4 Cruzamento de Perfil (Match Imobiliário)**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-CRM-030 | Registro de preferências do lead: tipo, quartos, metragem, bairro, faixa de preço, financiamento. | Must Have | Baixa |  |
| RF-CRM-031 | Algoritmo de match: cruzamento de preferências com carteira de imóveis ativos. | Must Have | Alta | Score de compatibilidade de 0 a 100%. |
| RF-CRM-032 | Sugestão automática de imóveis ao corretor com base no score de match. | Must Have | Alta |  |
| RF-CRM-033 | Alerta ao corretor quando novo imóvel captado coincide com perfil de lead ativo. | Should Have | Média |  |

## **2.5 Follow-up e Histórico de Interações**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-CRM-040 | Timeline de interações por lead: ligações, e-mails, WhatsApp, visitas, anotações. | Must Have | Média |  |
| RF-CRM-041 | Registro automático de envios de e-mail rastreados na timeline. | Should Have | Alta | Integração com Gmail/Outlook via OAuth. |
| RF-CRM-042 | Agendamento de tarefas e lembretes (call-back, envio de proposta, retorno de visita). | Must Have | Baixa |  |
| RF-CRM-043 | Automação de follow-up: sequências de e-mail/WhatsApp configuráveis por etapa. | Should Have | Alta |  |
| RF-CRM-044 | Histórico completo preservado mesmo após saída do corretor. | Must Have | Baixa | Reassignment de carteira ao gestor. |

# **3\. Módulo 2 — Esteira Digital (Propostas e Contratos)**

## **3.1 Gestão de Propostas**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-EST-001 | Geração de proposta padronizada a partir dos dados do CRM (imóvel, valores, partes). | Must Have | Média |  |
| RF-EST-002 | Fluxo de aprovação hierárquico: corretor \> gerente \> proprietário. | Must Have | Alta | Notificações por e-mail e WhatsApp. |
| RF-EST-003 | Contraproposta com histórico de versões e comparativo de valores. | Must Have | Média |  |
| RF-EST-004 | Bloqueio temporário do imóvel no site enquanto proposta está em análise. | Must Have | Média | Duração configurável (ex: 48h). |
| RF-EST-005 | Validade de proposta com expiração automática e notificação às partes. | Must Have | Baixa |  |

## **3.2 Esteira de Documentação (Checklist Inteligente)**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-EST-010 | Portal seguro para upload de documentos pelo cliente (comprador, vendedor, fiador). | Must Have | Alta | Link individualizado e autenticado. |
| RF-EST-011 | Checklist dinâmico adaptado ao perfil da transação (PF/PJ, financiamento, tipo de garantia). | Must Have | Alta | Motor de regras configurável. |
| RF-EST-012 | OCR para extração e validação básica de dados de documentos enviados. | Should Have | Muito Alta | Ex: validade de CNH, dados do CPF. |
| RF-EST-013 | Alertas automáticos para documentos ilegíveis, vencidos ou faltando. | Must Have | Média |  |
| RF-EST-014 | Gestão de pendências com notificações recorrentes ao cliente e ao responsável. | Must Have | Média |  |

## **3.3 Due Diligence e Análise de Crédito**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-EST-020 | Consulta automatizada de CPF/CNPJ em bureaus de crédito (Serasa, SPC). | Must Have | Alta |  |
| RF-EST-021 | Emissão de certidões via integração com despachantes parceiros. | Should Have | Alta | CNDs federal, estadual, trabalhista. |
| RF-EST-022 | Simulação e envio de crédito imobiliário a correspondentes bancários integrados. | Could Have | Muito Alta |  |
| RF-EST-023 | Área de parecer jurídico com checklist de aprovação e espaço para anotações. | Must Have | Média |  |

## **3.4 Geração e Assinatura de Contratos**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-EST-030 | Autopreenchimento de minutas a partir dos dados consolidados da esteira. | Must Have | Alta | Templates configuráveis (compra, locação, permuta). |
| RF-EST-031 | Controle de revisões com rastreabilidade de alterações por usuário. | Must Have | Média |  |
| RF-EST-032 | Assinatura eletrônica nativa com validade jurídica (MP 2.200-2/2001). | Must Have | Alta | Integração com DocuSign, Clicksign ou ZapSign. |
| RF-EST-033 | Envio para assinatura por e-mail e WhatsApp para todas as partes e testemunhas. | Must Have | Média |  |
| RF-EST-034 | Cofre digital em nuvem para armazenamento de toda a documentação. | Must Have | Média | Criptografia AES-256. Acesso por permissão. |
| RF-EST-035 | Gatilho pós-assinatura: alertas para financeiro, comissões e entrega de chaves. | Must Have | Média |  |

# **4\. Módulo 4 — Financeiro e Comissionamento**

## **4.1 Emissão de Cobranças**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-FIN-001 | Geração de boletos, PIX e links de pagamento (cartão) para sinal, comissões e parcelas. | Must Have | Alta | Gateway: Asaas, Gerencianet ou similar. |
| RF-FIN-002 | Conciliação bancária automática com baixa de pagamento. | Must Have | Alta |  |
| RF-FIN-003 | Régua de cobrança configurável com notificações de vencimento e inadimplência. | Must Have | Média |  |

## **4.2 Splits e Comissionamento**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-FIN-010 | Cálculo automático da comissão total sobre o VGV. | Must Have | Baixa | Percentual configurável por tipo de negócio. |
| RF-FIN-011 | Regras de rateio configuráveis: captador, corretor vendedor, gerente e house. | Must Have | Alta | Editor visual de regras de split. |
| RF-FIN-012 | Divisão com parceiros externos (fifty-fifty/co-brokering) com isolamento de repasse. | Must Have | Alta |  |
| RF-FIN-013 | Dedução automática de custos operacionais antes do rateio. | Should Have | Média | Fotos, placa, portal, etc. |
| RF-FIN-014 | Gestão de adiantamentos e compensações no próximo pagamento. | Should Have | Média |  |
| RF-FIN-015 | Split de pagamento na fonte via gateway bancário para evitar bitributação. | Must Have | Muito Alta | Reduz carga tributária sobre fluxo de caixa. |

## **4.3 Royalties e Franquias**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-FIN-020 | Retenção automática de royalties e fundo de marketing para redes franqueadas. | Must Have | Média | Percentuais configuráveis por contrato de franquia. |
| RF-FIN-021 | Relatório de prestação de contas para franqueadora (VGV, comissões, royalties). | Must Have | Média | Exportação em PDF e XLSX. |

## **4.4 Gestão Fiscal**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-FIN-030 | Emissão fracionada de NF-e: nota da imobiliária sobre sua parte e aviso ao corretor PJ. | Must Have | Alta | Integração com prefeitura via webservice. |
| RF-FIN-031 | Geração automática da DIMOB com todos os dados do exercício. | Must Have | Alta | Formato XML aceito pela Receita Federal. |
| RF-FIN-032 | Controle de retenção de IR sobre comissões conforme tabela vigente. | Must Have | Média |  |

# **5\. Módulo 5 — Administração de Locação**

## **5.1 Cobrança e Repasse Mensal**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-LOC-001 | Geração automática de boleto/PIX mensal para o inquilino com composição de encargos. | Must Have | Alta | Aluguel \+ IPTU \+ Condomínio \+ Seguro. |
| RF-LOC-002 | Baixa automática após compensação bancária. | Must Have | Alta |  |
| RF-LOC-003 | Cálculo e retenção da taxa de administração e IR antes do repasse. | Must Have | Média |  |
| RF-LOC-004 | Geração do extrato de repasse ao proprietário com memória de cálculo detalhada. | Must Have | Média |  |
| RF-LOC-005 | Agendamento do repasse via TED/PIX automático ou manual com aprovação. | Must Have | Alta |  |

## **5.2 Gestão de Encargos e Seguros**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-LOC-010 | Controle de vencimento do Seguro Incêndio obrigatório por contrato. | Must Have | Baixa | Alerta 60/30 dias antes do vencimento. |
| RF-LOC-011 | Gestão de Seguro Fiança, fiador e título de capitalização. | Must Have | Média |  |
| RF-LOC-012 | Monitoramento de IPTU e condomínio com alertas de atraso. | Should Have | Média |  |

## **5.3 Reajustes e Manutenção**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-LOC-020 | Cálculo automático de reajuste por IGPM, IPCA ou índice customizado no aniversário do contrato. | Must Have | Média |  |
| RF-LOC-021 | Notificação ao inquilino e proprietário com 30 dias de antecedência sobre o reajuste. | Must Have | Baixa |  |
| RF-LOC-022 | Portal de abertura de chamados de manutenção pelo inquilino. | Should Have | Alta | Histórico de ordens de serviço por imóvel. |
| RF-LOC-023 | Fluxo de aprovação de orçamentos pelo proprietário antes da execução. | Should Have | Média |  |

## **5.4 Rescisão e Vistoria**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-LOC-030 | Cálculo de multa de rescisão antecipada conforme contrato. | Must Have | Média |  |
| RF-LOC-031 | Laudo de vistoria digital (entrada e saída) com fotos e assinatura eletrônica. | Must Have | Alta | Comparativo automático entrada vs. saída. |
| RF-LOC-032 | Devolução ou desconto do caução com memória de cálculo. | Must Have | Média |  |

# **6\. Módulo 6 — Pós-Venda e Relacionamento**

## **6.1 Pesquisa de Satisfação e NPS**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-POS-001 | Disparo automático de NPS após assinatura do contrato e entrega das chaves. | Must Have | Baixa |  |
| RF-POS-002 | Dashboard de NPS por corretor, período e tipo de negócio. | Must Have | Média |  |
| RF-POS-003 | Alerta automático para gestor em caso de detratores (nota ≤ 6). | Must Have | Baixa |  |

## **6.2 Régua de Fidelização e Indicações**

| ID | Requisito Funcional | Prioridade | Complexidade | Observações |
| :---- | :---- | :---- | :---- | :---- |
| RF-POS-010 | Automações de relacionamento: aniversário do cliente, aniversário de mudança, datas comemorativas. | Should Have | Baixa |  |
| RF-POS-011 | Programa de indicação com rastreamento de cliente indicante e recompensas. | Could Have | Alta |  |
| RF-POS-012 | Gestão de garantias de obra com abertura de chamados e controle de prazos legais. | Should Have | Alta | Lei 8.078/90 — prazos de garantia. |

# **7\. Requisitos Não Funcionais**

## **7.1 Desempenho**

* Tempo de resposta da API: ≤ 300ms para 95% das requisições em condições normais de carga.

* Suporte a pelo menos 500 usuários simultâneos sem degradação de desempenho.

* Disponibilidade mínima (SLA): 99,5% ao mês, excluindo janelas de manutenção programadas.

## **7.2 Segurança**

* Autenticação multifator (MFA) obrigatória para perfis administrativos e financeiros.

* Criptografia em trânsito (TLS 1.2+) e em repouso (AES-256) para todos os dados.

* Conformidade com a Lei Geral de Proteção de Dados — LGPD (Lei 13.709/2018).

* Logs de auditoria imutáveis para todas as ações sobre dados sensíveis (contratos, pagamentos, documentos).

* Controle de acesso baseado em perfis (RBAC): gestor, corretor, financeiro, jurídico, cliente.

## **7.3 Integrações Obrigatórias**

| Categoria | Sistemas / APIs | Prioridade |
| :---- | :---- | :---- |
| Portais Imobiliários | Zap Imóveis, Viva Real, OLX, Imovelweb | Must Have |
| Pagamentos / Gateway | Asaas, Gerencianet, PagSeguro | Must Have |
| Assinatura Eletrônica | Clicksign, DocuSign ou ZapSign | Must Have |
| WhatsApp Business | Meta Business API oficial | Must Have |
| E-mail Marketing | SendGrid, Mailgun ou Amazon SES | Must Have |
| Bureaus de Crédito | Serasa Experian, SPC Brasil | Must Have |
| NF-e / Fiscal | Webservice da prefeitura (NFS-e) | Must Have |
| Declaração DIMOB | Receita Federal — XML estruturado | Must Have |
| Redes Sociais Ads | Meta Ads, Google Ads API | Should Have |
| Bancos / Crédito | Correspondentes bancários parceiros | Could Have |

## **7.4 Usabilidade**

* Interface responsiva: funcional em desktop, tablet e mobile (app ou PWA).

* Onboarding guiado para novos corretores com tour interativo de no máximo 10 minutos.

* Exportação de todos os relatórios em PDF e XLSX com um clique.

# **8\. Arquitetura e Stack Sugerida**

A plataforma deve ser construída sob arquitetura de microserviços ou modular-monólito (Big Modular Monolith), permitindo escala independente de módulos de alta carga (ex: cobrança recorrente de locação vs. matching de leads).

| Frontend | React ou Next.js \+ Tailwind CSS. App mobile via React Native ou PWA. |
| :---- | :---- |
| **Backend** | Node.js (NestJS) ou Python (FastAPI) com comunicação interna via REST/gRPC. |
| **Banco de Dados** | PostgreSQL (relacional principal) \+ Redis (cache e filas) \+ S3-compatible (documentos). |
| **Mensageria** | RabbitMQ ou AWS SQS para processamento assíncrono de eventos (cobranças, notificações). |
| **Infraestrutura** | AWS ou GCP. Docker \+ Kubernetes. CI/CD com GitHub Actions. |
| **Observabilidade** | Sentry (erros), Datadog ou Grafana (métricas), OpenTelemetry (traces). |

# **9\. Roadmap de Entregas (MVP e Fases)**

| Fase | Período | Escopo | Meta |
| :---- | :---- | :---- | :---- |
| MVP | Meses 1–4 | CRM básico (captura, roleta, pipeline Kanban) \+ Carteira de imóveis. | 1ª imobiliária piloto em produção. |
| Fase 2 | Meses 5–7 | Esteira Digital completa (propostas, documentos, assinatura eletrônica). | Eliminar 100% do papel no fechamento. |
| Fase 3 | Meses 8–10 | Módulo Financeiro (splits, comissões, NF-e, DIMOB). | Automação total do financeiro. |
| Fase 4 | Meses 11–13 | Administração de Locação \+ Pós-venda. | Cobrança recorrente automatizada. |
| Fase 5 | Meses 14–18 | Match inteligente (IA), forecasting, app mobile, integração avançada de crédito. | Expansão para redes franqueadas. |

# **10\. Glossário**

| CRM | Customer Relationship Management — sistema de gestão de relacionamento com clientes. |
| :---- | :---- |
| **VGV** | Valor Geral de Venda — soma total das unidades vendidas em um empreendimento ou período. |
| **Lead** | Contato que demonstrou interesse em comprar, vender ou alugar um imóvel. |
| **Pipeline** | Representação visual das etapas do funil de vendas. |
| **Split** | Divisão proporcional de valores entre múltiplos beneficiários. |
| **Royalties** | Taxa periódica paga por franqueados à rede franqueadora sobre a receita gerada. |
| **DIMOB** | Declaração de Informações sobre Atividades Imobiliárias — obrigação acessória à Receita Federal. |
| **Due Diligence** | Processo de verificação e análise de riscos jurídicos e financeiros de uma transação. |
| **NPS** | Net Promoter Score — métrica de lealdade e satisfação de clientes. |
| **LGPD** | Lei Geral de Proteção de Dados Pessoais — Lei 13.709/2018. |

*Fim do Documento — PRD v1.0*