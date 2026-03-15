  
**TOKA**

**Sistema de Inteligência Imobiliária**

*Documento de Arquitetura e Estrutura de Produto*

| Conteúdo deste documento 1\. Arquitetura de Módulos 2\. Domínios de Negócio (DDD) 3\. Modelo de Entidades Principais 4\. Máquina de Estados do Imóvel |
| ----- |

Versão 1.0  —  2025

# **1\. Arquitetura de Módulos da TOKA**

A plataforma TOKA é composta por módulos independentes e integrados, cobrindo todo o ciclo de vida do negócio imobiliário — desde a captação até a administração de locação. Cada módulo possui seu próprio domínio de responsabilidade e pode ser comercializado de forma modular conforme o perfil da imobiliária.

## **1.1 Mapa de Módulos**

| M01 — CRM & Leads |
| :---- |
| *Gestão completa do relacionamento com clientes e distribuição inteligente de leads* |
| Captura de leads multicanal (portais, site, WhatsApp, telefone) Distribuição por roleta, captador, performance ou região Pipeline de atendimento com estágios configuráveis Histórico de interações por cliente Qualificação e scoring de leads Alertas de follow-up e SLA de atendimento |

| M02 — Portfólio & Imóveis |
| :---- |
| *Cadastro, gestão e avaliação do estoque de imóveis da imobiliária* |
| Cadastro completo de imóveis com atributos dinâmicos Vínculo com proprietário, locador e captador Avaliação de mercado e precificação Gestão de fotos, plantas e materiais de divulgação Histórico de negócios por imóvel Integração com portais imobiliários (OLX, Viva Real, Zap, etc.) |

| M03 — Captação |
| :---- |
| *Prospecção e formalização do imóvel no portfólio da imobiliária* |
| Registro de prospecções e contatos com proprietários Geração de autorização de anúncio Definição de condições comerciais com o proprietário Controle de exclusividade e parceria de captação Atribuição do corretor captador |

| M04 — Negociação & Propostas |
| :---- |
| *Gestão do processo de oferta, contraproposta e fechamento* |
| Registro de propostas formais Fluxo de contraproposta entre partes Definição de condições especiais e garantias Aprovação interna por hierarquia Histórico completo de negociação |

| M05 — Análise de Crédito & Documentação |
| :---- |
| *Análise documental e de crédito de compradores, locatários e fiadores* |
| Checklist de documentação por perfil (PF / PJ) Análise de crédito integrada com bureaus Análise de fiador e garantias locatícias Integração com seguro-fiança Workflow de aprovação / reprovação Histórico de análises por cliente |

| M06 — Contratos |
| :---- |
| *Geração, gestão e assinatura digital de contratos* |
| Templates de contrato configuráveis por tipo de negócio Geração automática de contrato pós-proposta aprovada Assinatura digital integrada Gestão de anexos e documentos complementares Controle de validade, renovação e rescisão Suporte a procuradores e representantes legais |

| M07 — Financeiro & Comissões |
| :---- |
| *Gestão financeira da operação e distribuição automática de comissões* |
| Emissão de cobranças (venda e locação) Controle de parcelas e financiamentos Cálculo automático de comissões por corretor Distribuição para imobiliárias parceiras Repasse de royalties para franquias Conciliação financeira e relatórios |

| M08 — Vistoria |
| :---- |
| *Gestão de vistorias de entrada e saída do imóvel* |
| Agendamento de vistoria Registro fotográfico com geolocalização Relatório técnico estruturado Comparação entrada x saída Integração com empresas terceirizadas Assinatura digital do laudo |

| M09 — Administração de Locação |
| :---- |
| *Gestão recorrente de contratos de locação ativos* |
| Emissão mensal de boletos e cobranças Repasse automático ao proprietário Gestão de reajustes contratuais (IGP-M, IPCA) Atendimento a inquilinos e proprietários Controle de manutenção e chamados Gestão de garantias e seguros Relatórios de adimplência e inadimplência |

| M10 — Anúncios & Marketing |
| :---- |
| *Publicação e gestão de anúncios nos canais de divulgação* |
| Publicação automática em portais integrados Gestão de campanhas digitais Controle de performance por canal Landing pages de imóveis Geração de materiais (flyers, posts) Integração com redes sociais |

| M11 — Parceiros & Franquias |
| :---- |
| *Gestão de imobiliárias parceiras e rede de franquias* |
| Compartilhamento de portfólio entre imobiliárias Controle de acordos de parceria Divisão automática de comissões em coparticipação Gestão de royalties por franquia Relatórios consolidados por unidade Hierarquia franqueador / franqueado |

| M12 — Configurações & Administração |
| :---- |
| *Configuração da conta, usuários, permissões e parametrizações* |
| Gestão de usuários e papéis Controle de permissões por módulo Configuração de unidades e departamentos Parametrização de regras de negócio Configuração de templates de documentos Logs de auditoria e segurança |

# **2\. Domínios de Negócio (DDD)**

A arquitetura da TOKA é organizada em domínios de negócio bem definidos, seguindo os princípios de Domain-Driven Design. Cada domínio possui suas próprias entidades, agregados, repositórios e serviços, garantindo baixo acoplamento e alta coesão entre as partes do sistema.

## **2.1 Mapa de Domínios**

| Domínio | Responsabilidade Principal | Módulos Relacionados |
| :---- | :---- | :---- |
| Identidade & Acesso | Usuários, papéis, permissões, autenticação | M12 |
| Imóvel | Ciclo de vida e atributos do imóvel | M02, M03 |
| Parte (Person) | Proprietários, compradores, inquilinos, fiadores | M02, M05 |
| Captação | Prospecção e entrada do imóvel no portfólio | M03 |
| Portfólio | Gestão do estoque ativo da imobiliária | M02 |
| Marketing & Anúncios | Publicação e performance de anúncios | M10 |
| Lead & CRM | Gestão de interessados e relacionamento | M01 |
| Negociação | Propostas, contrapropostas e acordos | M04 |
| Crédito & Análise | Aprovação documental e de crédito | M05 |
| Contrato | Geração, assinatura e gestão de contratos | M06 |
| Financeiro | Cobranças, repasses, comissões | M07 |
| Vistoria | Laudos técnicos de entrada e saída | M08 |
| Locação (Adm.) | Administração recorrente de locações ativas | M09 |
| Parceria & Franquia | Acordos, coparticipação e royalties | M11 |

## **2.2 Detalhamento dos Domínios Principais**

### **Domínio: Imóvel**

Entidade central de todo o sistema. Concentra todas as informações físicas, jurídicas e comerciais de um imóvel.

| Entidades e Agregados |  | Estrutura |
| :---- | :---- | :---- |
| Entidades |  | Agregados |
| Imóvel |  | Imóvel (raiz) |
| Endereço |  | CaracterísticasImóvel |
| Fotos & Mídia |  | PortfólioItem |
| Características |  | MídiaImóvel |
| Avaliação |  |  |
| Histórico de Negócios |  |  |

### **Domínio: Parte (Person)**

Representa qualquer pessoa física ou jurídica envolvida em um negócio imobiliário.

| Tipo de Parte | Papel no Negócio | Atributos Específicos |
| :---- | :---- | :---- |
| Proprietário | Dono do imóvel ofertado para venda ou locação | Documentos, procurador, regime conjugal |
| Locador | Proprietário que oferta imóvel para locação | Condições de locação, conta de repasse |
| Comprador | Interessado em adquirir imóvel | Capacidade financeira, aprovação de crédito |
| Locatário (Inquilino) | Interessado em alugar imóvel | Renda, histórico, análise de crédito |
| Fiador | Garantidor de contrato de locação | Bens declarados, análise patrimonial |
| Procurador | Representa outra parte por procuração | Poderes, validade da procuração |
| Cônjuge | Participa do negócio por vínculo matrimonial | Regime de casamento, anuência |
| Garantidora | Empresa de garantia locatícia | CNPJ, apólice, cobertura |

### **Domínio: Lead & CRM**

Gerencia o ciclo de vida de um potencial cliente desde o primeiro contato até a conversão em negócio.

| Estágio do Lead | Descrição | Gatilho de Avanço |
| :---- | :---- | :---- |
| Novo | Lead recém capturado, aguardando distribuição | Atribuição ao corretor |
| Em Atendimento | Corretor iniciou contato | Primeiro contato realizado |
| Qualificado | Perfil e interesse confirmados | Necessidade identificada |
| Visita Agendada | Imóvel será visitado | Data e hora confirmadas |
| Em Negociação | Cliente manifestou intenção de fechar | Proposta iniciada |
| Proposta Enviada | Proposta formal em análise | Proposta submetida |
| Convertido | Negócio fechado | Contrato assinado |
| Perdido | Cliente desistiu ou optou por outro | Motivo de perda registrado |

# **3\. Modelo de Entidades Principais**

O modelo de entidades define as estruturas de dados centrais da plataforma, seus atributos essenciais e os relacionamentos entre elas. Este modelo serve como base para o design do banco de dados e das APIs do sistema.

## **3.1 Entidade: Imóvel**

| Atributo | Tipo | Descrição |
| :---- | :---- | :---- |
| id | UUID | Identificador único do imóvel |
| tipo | Enum | Apartamento, Casa, Terreno, Sala, Galpão… |
| finalidade | Enum | Residencial, Comercial, Industrial, Misto |
| status | Enum | Estado atual na máquina de estados |
| endereco | Object | Logradouro, número, complemento, bairro, CEP, cidade, UF |
| caracteristicas | Object | Área, quartos, vagas, andar, mobília, etc. |
| proprietario\_id | UUID → Parte | Vínculo com a parte proprietária |
| captador\_id | UUID → Usuário | Corretor responsável pela captação |
| imobiliaria\_id | UUID → Imobiliária | Imobiliária que detém o portfólio |
| valor\_venda | Decimal | Valor de venda definido |
| valor\_locacao | Decimal | Valor de locação mensal |
| exclusividade | Boolean | Indica se a captação é exclusiva |
| data\_captacao | Date | Data de entrada no portfólio |
| created\_at / updated\_at | Timestamp | Controle de auditoria |

## **3.2 Entidade: Parte (Person)**

| Atributo | Tipo | Descrição |
| :---- | :---- | :---- |
| id | UUID | Identificador único |
| tipo\_pessoa | Enum | Física (PF) ou Jurídica (PJ) |
| nome / razao\_social | String | Nome completo ou razão social |
| cpf / cnpj | String | Documento principal |
| email | String | E-mail principal |
| telefone | String | Telefone / WhatsApp |
| papel | Enum\[\] | Proprietário, Locador, Comprador, Locatário, Fiador… |
| estado\_civil | Enum | Solteiro, Casado, Divorciado, Viúvo, União Estável |
| conjuge\_id | UUID → Parte | Vínculo com cônjuge quando aplicável |
| documentos | Object\[\] | RG, CNH, Comprovante de Renda, etc. |
| score\_credito | Integer | Score obtido em análise de crédito |
| created\_at / updated\_at | Timestamp | Controle de auditoria |

## **3.3 Entidade: Negócio (Deal)**

| Atributo | Tipo | Descrição |
| :---- | :---- | :---- |
| id | UUID | Identificador único |
| tipo | Enum | Venda, Locação, Financiamento |
| status | Enum | Em negociação, Proposta, Análise, Contrato, Concluído, Cancelado |
| imovel\_id | UUID → Imóvel | Imóvel envolvido no negócio |
| ofertante\_id | UUID → Parte | Proprietário / Locador |
| demandante\_id | UUID → Parte | Comprador / Locatário |
| corretor\_id | UUID → Usuário | Corretor responsável pelo negócio |
| imobiliaria\_id | UUID → Imobiliária | Imobiliária gestora |
| valor\_acordado | Decimal | Valor final do negócio |
| comissao\_total | Decimal | Comissão total calculada |
| data\_proposta | Date | Data da proposta formal |
| data\_assinatura | Date | Data de assinatura do contrato |
| data\_posse | Date | Data de entrega das chaves |

## **3.4 Diagrama de Relacionamentos (Resumo)**

| Entidade A | Relação | Entidade B | Cardinalidade |
| :---- | :---: | :---- | ----- |
| **Imobiliária** | *possui* | **Imóveis** | **1 : N** |
| **Imobiliária** | *possui* | **Usuários / Corretores** | **1 : N** |
| **Imóvel** | *pertence a* | **Parte (Proprietário)** | **N : 1** |
| **Negócio (Deal)** | *envolve* | **Imóvel** | **N : 1** |
| **Negócio (Deal)** | *envolve* | **Parte (Ofertante)** | **N : 1** |
| **Negócio (Deal)** | *envolve* | **Parte (Demandante)** | **N : 1** |
| **Negócio (Deal)** | *gerenciado por* | **Corretor** | **N : 1** |
| **Lead** | *origina* | **Negócio (Deal)** | **1 : 1** |
| **Contrato** | *vinculado a* | **Negócio (Deal)** | **1 : 1** |
| **Contrato** | *possui* | **Partes contratantes** | **N : N** |
| **Imobiliária** | *parceria com* | **Imobiliária** | **N : N** |
| **Imobiliária** | *franquia de* | **Franqueador** | **N : 1** |

# **4\. Máquina de Estados do Imóvel**

O imóvel é a entidade central da operação imobiliária. Seu ciclo de vida é controlado por uma máquina de estados que define as transições válidas, os gatilhos que causam cada transição e as responsabilidades de cada área nesse processo.

## **4.1 Estados e Descrições**

| EM CAPTAÇÃO | Imóvel identificado e em processo de negociação com o proprietário para entrada no portfólio. Corretor captador responsável. |
| :---: | :---- |

| EM PORTFÓLIO | Imóvel cadastrado, avaliado e pronto para ser anunciado. Aguarda preparação de material e definição de estratégia comercial. |
| :---: | :---- |

| ANUNCIADO | Imóvel publicado nos canais de divulgação. Visível ao mercado e apto a gerar leads. |
| :---: | :---- |

| EM ATENDIMENTO | Lead qualificado atribuído ao imóvel. Corretor em contato ativo com o interessado. |
| :---: | :---- |

| EM NEGOCIAÇÃO | Interessado manifestou intenção de fechar negócio. Processo de definição de valores e condições em curso. |
| :---: | :---- |

| EM PROPOSTA | Proposta formal registrada no sistema. Aguardando aceite das partes ou contraproposta. |
| :---: | :---- |

| EM ANÁLISE | Documentação e crédito do demandante em análise pelo backoffice. Imóvel reservado temporariamente. |
| :---: | :---- |

| EM CONTRATO | Proposta aprovada, contrato gerado e em processo de assinatura pelas partes. |
| :---: | :---- |

| ALUGADO | Contrato de locação assinado e posse entregue. Imóvel sob administração de locação. |
| :---: | :---- |

| VENDIDO | Escritura lavrada / contrato de compra e venda assinado. Transferência de propriedade concluída. |
| :---: | :---- |

| EM ADMINISTRAÇÃO | Imóvel alugado sob gestão ativa da imobiliária — cobranças, repasses e manutenção. |
| :---: | :---- |

| EM RESCISÃO | Processo de encerramento do contrato em andamento. Vistoria de saída, quitações e documentação. |
| :---: | :---- |

| DISPONÍVEL | Imóvel liberado após rescisão ou fim de contrato. Retorna ao portfólio para nova locação ou venda. |
| :---: | :---- |

| INATIVO | Imóvel retirado do portfólio pelo proprietário, por pendência documental ou decisão comercial. |
| :---: | :---- |

## **4.2 Tabela de Transições**

| Estado Atual | Próximo Estado | Gatilho | Responsável |
| :---- | :---- | :---- | :---- |
| Em Captação | Em Portfólio | Autorização de anúncio assinada | Corretor Captador |
| Em Portfólio | Anunciado | Anúncio publicado nos canais | Imobiliária / Backoffice |
| Anunciado | Em Atendimento | Lead qualificado atribuído ao imóvel | CRM / Corretor |
| Em Atendimento | Em Negociação | Cliente manifesta intenção de compra/aluguel | Corretor |
| Em Negociação | Em Proposta | Proposta formal registrada | Corretor |
| Em Proposta | Em Negociação | Contraproposta enviada | Corretor / Parte |
| Em Proposta | Em Análise | Proposta aceita, análise iniciada | Backoffice |
| Em Análise | Em Contrato | Crédito e documentação aprovados | Backoffice / Jurídico |
| Em Análise | Anunciado | Cliente reprovado, imóvel liberado | Backoffice |
| Em Contrato | Alugado | Contrato assinado — locação | Backoffice |
| Em Contrato | Vendido | Contrato assinado — venda / escritura | Backoffice / Jurídico |
| Alugado | Em Administração | Início da gestão recorrente | Adm. de Locação |
| Em Administração | Em Rescisão | Solicitação de rescisão ou fim de contrato | Adm. de Locação |
| Em Rescisão | Disponível | Vistoria de saída e quitação concluídas | Backoffice |
| Disponível | Em Portfólio | Imóvel reincluído no estoque ativo | Imobiliária |
| Qualquer Estado | Inativo | Retirada pelo proprietário ou decisão interna | Gestor |
| Inativo | Em Portfólio | Reativação do imóvel | Gestor |

## **4.3 Ciclo de Vida Completo**

| Fluxo Principal do Ciclo de Vida EM CAPTAÇÃO  →  EM PORTFÓLIO  →  ANUNCIADO  →  EM ATENDIMENTO ↓ EM NEGOCIAÇÃO  →  EM PROPOSTA  →  EM ANÁLISE  →  EM CONTRATO ↓ ALUGADO  →  EM ADMINISTRAÇÃO  →  EM RESCISÃO  →  DISPONÍVEL *↺  Retorna ao portfólio para novo ciclo* |
| ----- |

*Este documento serve como a base conceitual e arquitetural da plataforma TOKA. Cada módulo, domínio e entidade aqui descrito deve ser detalhado em documentos técnicos específicos durante as etapas de design e desenvolvimento do produto.*