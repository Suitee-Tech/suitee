  
**TOKA**

**Sistema de Inteligência Imobiliária**

*Descrição das Principais Aplicações do Sistema*

| Módulos documentados neste arquivo 1\. Gerenciamento de Estoque de Imóveis 2\. CRM de Leads 3\. Roleta de Distribuição de Leads 4\. Comunicação em Tempo Real 5\. Negociação, Proposta e Contrato 5.1  Regulação da Posse 6\. Módulo Financeiro 7\. Administração da Locação 8\. Interfaces das Partes Envolvidas 9\. Interface do Corretor |
| ----- |

Versão 1.0  —  2025

# **1\. Gerenciamento de Estoque de Imóveis**

| Partes envolvidas:  Imobiliária   ·   Corretor Captador   ·   Gestor   ·   Backoffice   ·   Proprietário |
| :---- |

O módulo de estoque é o núcleo operacional da TOKA. Ele centraliza todas as informações dos imóveis em portfólio, controla o estado de cada unidade em tempo real e garante visibilidade completa para corretores, gestores e backoffice.

|  | Visão geral — o imóvel como entidade viva |
| :---- | :---- |

Cada imóvel possui um estado corrente que reflete exatamente o momento em que se encontra dentro do ciclo de negócio. Qualquer movimentação — uma proposta recebida, um contrato assinado, uma rescisão iniciada — atualiza o estado automaticamente e em tempo real para todos os usuários com permissão de acesso.

## **1.1 Funcionalidades do Módulo**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Cadastro Completo** | Registro de todos os atributos do imóvel: tipo, endereço, área, características físicas, documentação, fotos, vídeos e plantas. |
| **Estado em Tempo Real** | O status do imóvel (Em Captação, Anunciado, Em Proposta, Alugado…) é atualizado automaticamente a cada evento do sistema, sem necessidade de edição manual. |
| **Histórico de Movimentações** | Linha do tempo completa de cada imóvel: quem alterou, quando, de qual estado para qual estado e por qual motivo. |
| **Vínculo com Partes** | Associação direta entre o imóvel e proprietário, locador, captador e imobiliária responsável, com rastreabilidade de cada relação. |
| **Gestão de Documentos** | Upload, organização e controle de validade de documentos do imóvel (matrícula, IPTU, habite-se, procurações, etc.). |
| **Avaliação de Mercado** | Registro de valor de mercado, histórico de precificações e comparativos para subsidiar negociações. |
| **Filtros e Busca Avançada** | Pesquisa por tipo, bairro, faixa de valor, status, corretor responsável, data de captação e qualquer atributo cadastrado. |
| **Exclusividade e Parceria** | Controle de imóveis captados com exclusividade ou em parceria com outra imobiliária, refletindo regras de comissão correspondentes. |
| **Integração com Portais** | Publicação automática em portais imobiliários (OLX, Viva Real, Zap, etc.) a partir do cadastro central, sem retrabalho. |
| **Dashboard do Estoque** | Painéis com totais por status, tempo médio no portfólio, taxa de conversão por tipo de imóvel e alertas de imóveis parados. |

## **1.2 Estados do Imóvel — Atualização em Tempo Real**

A tabela a seguir resume os estados possíveis e o que os aciona:

| Estado | Gatilho que define o estado | Visível para |
| :---- | :---- | :---- |
| **Em Captação** | Corretor registra prospecção | Gestor, Corretor Captador |
| **Em Portfólio** | Autorização de anúncio assinada | Equipe interna |
| **Anunciado** | Publicação ativada nos canais | Todos \+ Portais externos |
| **Em Atendimento** | Lead atribuído ao imóvel | Corretor, Gestor |
| **Em Negociação** | Cliente manifesta intenção de fechar | Corretor, Backoffice |
| **Em Proposta** | Proposta formal registrada | Corretor, Backoffice, Partes |
| **Em Análise** | Proposta aceita, análise de crédito iniciada | Backoffice, Crédito |
| **Em Contrato** | Análise aprovada, contrato gerado | Backoffice, Jurídico, Partes |
| **Alugado/Vendido** | Contrato assinado por todas as partes | Todos os envolvidos |
| **Em Adm. Locação** | Início da gestão recorrente pós-posse | Adm. Locação, Proprietário |
| **Em Rescisão** | Pedido de rescisão ou fim de contrato | Adm. Locação, Partes |
| **Disponível** | Rescisão concluída e quitada | Equipe interna |

# **2\. CRM de Leads**

| Partes envolvidas:  Corretor   ·   Gestor   ·   Backoffice   ·   Lead / Interessado |
| :---- |

O CRM de Leads da TOKA gerencia todo o ciclo de vida de um potencial cliente — desde o primeiro contato até a conversão em negócio. O sistema centraliza leads de todos os canais, organiza o pipeline por estágio e garante que nenhum oportunidade seja perdida por falta de acompanhamento.

## **2.1 Captura Multicanal**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Portais Imobiliários** | Leads originados de OLX, Viva Real, Zap Imóveis e outros portais são importados automaticamente via integração de API. |
| **Site da Imobiliária** | Formulários de interesse no site geram leads diretamente no CRM, vinculados ao imóvel que gerou o interesse. |
| **WhatsApp** | Mensagens recebidas via WhatsApp Business são capturadas e transformadas em leads com histórico de conversa preservado. |
| **Telefone / Ligação** | Registro manual ou automático (integração CTI) de ligações recebidas como novos leads. |
| **Visita Presencial** | Corretor registra o cliente atendido presencialmente diretamente no CRM via app. |
| **Indicação** | Lead originado por indicação de cliente ou parceiro, com rastreabilidade da fonte. |
| **Campanha de Marketing** | Leads gerados por campanhas pagas (Google, Meta, etc.) são rastreados com UTM e importados automaticamente. |

## **2.2 Pipeline e Estágios**

O pipeline é organizado em estágios configuráveis. Cada lead avança conforme as interações registradas pelo corretor:

| Estágio | O que acontece | Ação esperada do corretor |
| :---- | :---- | :---- |
| **Novo** | Lead recém capturado, aguardando atendimento | Contato inicial em até X horas (SLA configurável) |
| **Contatado** | Primeiro contato realizado pelo corretor | Qualificar interesse e perfil do cliente |
| **Qualificado** | Perfil, necessidade e capacidade financeira confirmados | Sugerir imóveis e agendar visita |
| **Visita Agendada** | Data e horário de visita confirmados | Realizar visita e registrar feedback |
| **Visita Realizada** | Cliente conheceu o imóvel | Avaliar interesse e iniciar negociação |
| **Em Negociação** | Cliente manifesta intenção de fechar negócio | Registrar proposta formal |
| **Proposta Enviada** | Proposta formal submetida ao módulo de negociação | Acompanhar resposta das partes |
| **Convertido** | Contrato assinado — negócio fechado | Registrar fechamento e comissão |
| **Perdido** | Cliente desistiu ou optou por outra opção | Registrar motivo da perda |

## **2.3 Funcionalidades Adicionais do CRM**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Histórico Completo** | Todas as interações com o lead ficam registradas: ligações, mensagens, visitas, propostas e observações do corretor. |
| **Perfil do Cliente** | Ficha consolidada com dados pessoais, preferências de imóvel, capacidade financeira e histórico em negócios anteriores. |
| **SLA de Atendimento** | Alertas automáticos quando um lead fica sem interação por mais tempo do que o limite configurado pela imobiliária. |
| **Motivos de Perda** | Cadastro e relatório de motivos de perda de leads, permitindo análise e melhoria contínua do processo comercial. |
| **Relatórios e Funil** | Visualização do funil de conversão por corretor, canal, tipo de imóvel e período, com taxa de conversão em cada estágio. |
| **Reativação de Leads** | Identificação de leads perdidos ou inativos que podem ser reabordados com base em novos imóveis disponíveis. |

# **3\. Roleta de Distribuição de Leads**

| Partes envolvidas:  Gestor   ·   Corretor   ·   Imobiliária |
| :---- |

A distribuição de leads é um dos processos mais sensíveis da operação imobiliária. A TOKA oferece um motor configurável de distribuição que garante equidade, transparência e rastreabilidade em cada atribuição.

## **3.1 Modos de Distribuição**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Roleta Simples** | Distribuição sequencial e igualitária entre todos os corretores ativos. Cada corretor recebe um lead por vez, em rotação. |
| **Roleta por Peso** | Corretores de maior performance ou nível hierárquico recebem proporcionalmente mais leads. Peso configurável por gestor. |
| **Corretor Captador** | Lead de interesse em imóvel captado é automaticamente atribuído ao corretor que realizou a captação daquele imóvel. |
| **Por Especialização** | Lead é direcionado ao corretor especialista no tipo de imóvel (residencial, comercial, alto padrão) ou no bairro de interesse. |
| **Por Carga de Trabalho** | Lead é atribuído ao corretor com menor número de leads ativos no momento, evitando sobrecarga de atendimento. |
| **Atribuição Manual** | Gestor pode atribuir manualmente qualquer lead a qualquer corretor, com registro do motivo. |
| **Fila de Espera** | Corretores podem entrar e sair da fila de distribuição (ex: em férias, fora do horário), e o sistema respeita a disponibilidade. |

## **3.2 Regras e Controles**

| Transparência Cada corretor visualiza sua posição na fila Histórico completo de cada distribuição Motivo registrado em atribuições manuais Relatório de leads recebidos por período Proteção do Captador Lead no imóvel captado sempre vai para o captador Regra de exclusividade configurável Proteção de cliente por período definido |  | Controles do Gestor Ativar / pausar corretores na fila Redistribuir leads de corretores inativos Definir horários de disponibilidade por corretor Configurar regras por canal de origem do lead Alertas Automáticos Notificação imediata ao corretor ao receber lead Escalada para gestor se lead não for atendido Relatório diário de leads sem contato |
| :---- | :---- | :---- |

# **4\. Sistema de Comunicação em Tempo Real**

| Partes envolvidas:  Corretor   ·   Gestor   ·   Backoffice   ·   Proprietário   ·   Comprador   ·   Locatário   ·   Fiador |
| :---- |

A TOKA centraliza a comunicação de todas as partes envolvidas em um negócio imobiliário em uma única plataforma. O objetivo é eliminar a fragmentação de conversas entre WhatsApp pessoal, e-mail, telefone e outros canais, garantindo rastreabilidade total e contexto sempre disponível.

## **4.1 Canais e Tipos de Comunicação**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Chat Interno** | Mensagens em tempo real entre colaboradores da imobiliária — corretores, backoffice, gestor, jurídico e financeiro — vinculadas ao contexto de um negócio ou imóvel específico. |
| **Chat com Clientes** | Canal direto de comunicação entre corretor e cliente (comprador, locatário, vendedor ou proprietário), com histórico persistente vinculado ao lead ou negócio. |
| **Notificações Automáticas** | Alertas disparados automaticamente pelo sistema para todas as partes em eventos críticos: proposta recebida, documento aprovado, contrato gerado, vencimento de boleto, etc. |
| **Linha do Tempo do Negócio** | Registro cronológico de todas as comunicações e eventos de um negócio específico, visível para todos os participantes autorizados. |
| **Integração WhatsApp** | Mensagens enviadas e recebidas via WhatsApp Business são espelhadas dentro da plataforma, mantendo o histórico centralizado. |
| **E-mail Integrado** | Envio e recebimento de e-mails a partir da plataforma, com vinculação automática ao lead, negócio ou contrato correspondente. |
| **Assinatura por Notificação** | Partes são notificadas e direcionadas para assinar documentos digitalmente a partir de notificações por e-mail, WhatsApp ou push. |
| **Grupos por Negócio** | Criação de grupos de comunicação por negócio, reunindo todas as partes (corretor, comprador, vendedor, backoffice) em um único contexto. |

## **4.2 Controles de Acesso na Comunicação**

Nem todas as partes devem ter acesso ao mesmo nível de comunicação. A plataforma controla o que cada perfil pode ver e com quem pode se comunicar:

| Perfil | Pode se comunicar com | Acesso ao histórico |
| :---- | :---- | :---- |
| **Gestor** | Todos os colaboradores e partes | Total — todos os negócios |
| **Corretor** | Seu cliente, backoffice, gestor | Seus próprios negócios |
| **Backoffice** | Corretor, jurídico, financeiro, cliente | Negócios em análise / contrato |
| **Proprietário** | Corretor responsável, adm. locação | Apenas seus imóveis |
| **Comprador** | Corretor atribuído | Apenas seu negócio |
| **Locatário** | Corretor, adm. locação | Seu contrato ativo |
| **Fiador** | Backoffice (durante análise) | Apenas documentação |

# **5\. Módulo de Negociação, Proposta e Contrato**

| Partes envolvidas:  Corretor   ·   Comprador / Locatário   ·   Proprietário / Locador   ·   Backoffice   ·   Jurídico |
| :---- |

Este módulo formaliza e controla todo o processo de fechamento de um negócio imobiliário — da primeira oferta ao contrato assinado. Ele garante rastreabilidade de cada negociação, formalidade nas propostas e agilidade na geração e assinatura de contratos.

## **5.1 Negociação**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Registro de Interesse** | Corretor registra o interesse formal do cliente em um imóvel específico, iniciando o processo de negociação vinculado ao lead e ao imóvel. |
| **Definição de Condições** | Registro das condições desejadas pelo demandante: valor, forma de pagamento, prazo, índice de reajuste, benfeitorias incluídas, etc. |
| **Comunicação com Proprietário** | Canal interno para o corretor levar a oferta ao proprietário ou locador e registrar a resposta, sem depender de canais externos. |
| **Histórico de Negociação** | Linha do tempo de todas as ofertas, contrapropostas e decisões, com data, hora e responsável por cada movimentação. |
| **Simulação de Cenários** | Ferramenta para simular diferentes valores de comissão, condições de financiamento e impacto no repasse ao proprietário. |

## **5.2 Proposta**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Proposta Formal** | Geração de documento de proposta com valor acordado, condições, garantias e identidade das partes, para aceite formal. |
| **Fluxo de Contraproposta** | Proprietário pode aceitar, recusar ou contra-propor diretamente pela plataforma, com notificação automática ao corretor. |
| **Aprovação Interna** | Propostas acima de determinado desconto ou fora das condições padrão passam por aprovação de gestor antes de seguirem. |
| **Validade da Proposta** | Prazo de validade configurável. Proposta expirada retorna ao status anterior automaticamente com notificação às partes. |
| **Reserva Temporária** | Durante a vigência de uma proposta, o imóvel pode ser sinalizado como 'Reservado' para evitar sobreposição de negociações. |

## **5.3 Contrato**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Templates Configuráveis** | Modelos de contrato personalizados por tipo de negócio (compra e venda, locação residencial, locação comercial), com variáveis preenchidas automaticamente. |
| **Geração Automática** | Com proposta aprovada e análise de crédito concluída, o sistema gera o contrato automaticamente sem necessidade de redação manual. |
| **Assinatura Digital** | Todas as partes assinam digitalmente pela plataforma, com validade jurídica (ICP-Brasil ou plataformas homologadas). |
| **Gestão de Assinaturas** | Controle de quais partes já assinaram, quais estão pendentes e envio de lembretes automáticos para signatários atrasados. |
| **Procuradores e Representantes** | Suporte a assinatura por procurador ou representante legal com validação dos poderes outorgados. |
| **Versionamento** | Controle de versões do contrato em caso de alterações pós-geração, com registro de cada mudança e nova rodada de assinaturas. |
| **Anexos e Adendos** | Gestão de documentos complementares: laudo de vistoria, inventário de móveis, procurações, comprovantes e outros anexos contratuais. |
| **Arquivo e Consulta** | Todos os contratos ficam arquivados digitalmente, pesquisáveis por imóvel, parte, período e status, sem dependência de pastas físicas. |

# **5.1 Módulo de Regulação da Posse**

| Partes envolvidas:  Backoffice   ·   Jurídico   ·   Proprietário   ·   Comprador / Locatário   ·   Corretor |
| :---- |

A regulação da posse é o conjunto de atividades que formalizam a transferência física e jurídica do imóvel ao novo ocupante. Este módulo controla todas as etapas entre o contrato assinado e a efetiva entrega das chaves.

| Funcionalidade | Descrição |
| :---- | :---- |
| **Checklist de Posse** | Lista de itens obrigatórios antes da entrega das chaves: vistoria realizada, documentação quitada, condomínio notificado, contas de consumo transferidas. |
| **Agendamento da Entrega** | Controle da data e horário de entrega das chaves, com confirmação de todas as partes e corretor presente. |
| **Termo de Entrega de Chaves** | Geração do documento formal de entrega das chaves com identificação das partes, data, estado do imóvel e assinatura digital. |
| **Transferência de Contas** | Registro e acompanhamento da transferência de titularidade de energia elétrica, gás, água e internet para o novo ocupante. |
| **Notificação ao Condomínio** | Comunicado formal ao síndico ou administradora do condomínio sobre a mudança de ocupante, com registro na plataforma. |
| **Registro em Cartório** | Para vendas: acompanhamento do processo de registro da escritura em cartório, com upload do registro lavrado e atualização do status jurídico do imóvel. |
| **Atualização do Estado** | Com a posse regularizada, o sistema atualiza automaticamente o estado do imóvel para Alugado, Vendido ou Em Administração. |

# **6\. Módulo Financeiro**

| Partes envolvidas:  Financeiro   ·   Gestor   ·   Proprietário   ·   Corretor   ·   Backoffice   ·   Franqueador |
| :---- |

O módulo financeiro da TOKA centraliza todas as operações de cobrança, repasse, comissão e distribuição de receita da imobiliária. Ele elimina planilhas paralelas, garante cálculos automáticos e oferece visibilidade financeira em tempo real para todos os perfis autorizados.

## **6.1 Cobranças — Locação**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Geração de Boletos** | Emissão automática de cobranças mensais para o locatário com vencimento, multas e juros configuráveis. |
| **Gestão de Inadimplência** | Identificação, alerta e fluxo de cobrança para aluguéis em atraso, com histórico de ocorrências. |
| **Reajustes Contratuais** | Aplicação automática de índices de reajuste (IGP-M, IPCA, INPC) na data prevista em contrato. |
| **Cobranças Avulsas** | Lançamento de cobranças extraordinárias: multas contratuais, taxas de reforma, serviços avulsos. |
| **Repasse ao Proprietário** | Cálculo e transferência automática do valor líquido ao proprietário (aluguel menos taxas e comissão da imobiliária), com comprovante. |
| **Extrato do Proprietário** | Relatório mensal detalhado enviado ao proprietário com receitas, deduções, comissões e saldo repassado. |

## **6.2 Cobranças — Venda e Financiamento**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Controle de Parcelas** | Gestão de pagamentos parcelados direto com a imobiliária ou com o proprietário, com alerta de vencimentos. |
| **Acompanhamento de Financiamento** | Integração com linha do tempo do financiamento bancário: simulação, aprovação, liberação de crédito e registro de quitação. |
| **Recibo de Sinal** | Emissão de recibo formal para pagamento de sinal / arras no momento da proposta. |
| **Quitação e Baixa** | Registro da quitação integral do negócio com emissão de declaração para as partes. |

## **6.3 Comissões e Distribuição de Receita**

A TOKA calcula e distribui automaticamente as comissões geradas em cada negócio fechado, de acordo com as regras configuradas pela imobiliária:

| Funcionalidade | Descrição |
| :---- | :---- |
| **Cálculo Automático** | Com o negócio fechado, o sistema calcula a comissão total com base no valor do contrato e no percentual configurado. |
| **Divisão Corretor / Imobiliária** | Distribuição configurável entre corretor responsável pela venda/locação e a imobiliária, respeitando hierarquias. |
| **Comissão do Captador** | Parte da comissão é automaticamente reservada ao corretor que realizou a captação do imóvel, conforme regras definidas. |
| **Parceria entre Imobiliárias** | Em negócios com coparticipação, a comissão é dividida entre as imobiliárias parceiras conforme o acordo registrado. |
| **Royalties de Franquia** | Para redes franqueadas, o sistema calcula e repassa automaticamente os royalties ao franqueador com base nos negócios fechados pelas unidades. |
| **Extrato do Corretor** | Cada corretor visualiza seu painel de comissões: pendentes, a receber e já pagas, por negócio e período. |
| **Aprovação de Pagamento** | Gestor ou financeiro aprova o pagamento das comissões antes da liberação, com controle de fluxo de caixa. |

# **7\. Módulo de Administração da Locação**

| Partes envolvidas:  Adm. Locação   ·   Proprietário   ·   Locatário (Inquilino)   ·   Financeiro   ·   Jurídico |
| :---- |

A administração de locação é a operação recorrente e de maior valor no longo prazo para a imobiliária. Este módulo gerencia o contrato de locação ao longo de toda a sua vigência — da assinatura até a rescisão — com automação de cobranças, repasses, atendimento e controle documental.

## **7.1 Gestão do Contrato Ativo**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Painel de Contratos** | Visão centralizada de todos os contratos ativos, com status, vencimento, próximo reajuste, inadimplência e alertas. |
| **Calendário de Vencimentos** | Visualização dos vencimentos do mês (aluguéis, seguros, vistorias, renovações) para planejamento proativo. |
| **Renovação de Contrato** | Fluxo de renovação com geração de aditivo, negociação de novo valor e re-assinatura digital pelas partes. |
| **Gestão de Reajustes** | Aplicação automática de reajuste na data prevista, com notificação prévia ao locatário e ao proprietário. |
| **Controle de Garantias** | Acompanhamento das garantias locatícias vigentes (fiador, seguro-fiança, título de capitalização), com alertas de vencimento. |

## **7.2 Relacionamento com Inquilino**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Portal do Inquilino** | Interface dedicada para o locatário: segunda via de boleto, histórico de pagamentos, solicitações e comunicação com a administradora. |
| **Chamados e Manutenção** | Registro de chamados de manutenção pelo inquilino, com acompanhamento de status, orçamentos e conclusão. |
| **Comunicados ao Inquilino** | Envio de notificações formais sobre reajustes, vistorias, regras de condomínio e encerramento de contrato. |
| **Vistoria Periódica** | Agendamento e registro de vistorias de acompanhamento durante a locação, com relatório fotográfico. |

## **7.3 Relacionamento com Proprietário**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Portal do Proprietário** | Interface dedicada para o locador: extrato mensal, comprovante de repasse, status do contrato e histórico do imóvel. |
| **Repasse Mensal** | Cálculo e liberação automática do repasse ao proprietário após confirmação de recebimento do aluguel, com dedução de taxas. |
| **Relatório de Desempenho** | Visão consolidada do desempenho do imóvel: histórico de inquilinos, períodos vagos, valor médio de aluguel e evolução. |
| **Notificação Proativa** | Proprietário é avisado sobre inadimplência, solicitações de manutenção relevantes e eventos que exijam sua anuência. |

## **7.4 Rescisão de Contrato**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Solicitação de Rescisão** | Registro formal da solicitação de rescisão pelo inquilino ou pelo proprietário, com cálculo de multa por quebra antecipada. |
| **Vistoria de Saída** | Agendamento e execução da vistoria de saída, comparando com o laudo de entrada, com registro de danos e reparos devidos. |
| **Acerto Financeiro** | Cálculo do acerto final: saldo devedor, multas, ressarcimento de reparos, caução a devolver e valores a compensar. |
| **Encerramento Documental** | Geração do termo de rescisão, distrato e recibo de devolução de chaves, com assinatura digital das partes. |
| **Retorno ao Portfólio** | Com a rescisão concluída, o imóvel retorna automaticamente ao portfólio como Disponível para nova locação ou venda. |

# **8\. Interfaces das Partes Envolvidas**

A TOKA oferece portais e interfaces dedicados para cada tipo de parte envolvida no ecossistema imobiliário. Cada interface exibe apenas o que é relevante para aquele perfil, com o nível de acesso e ações correspondentes ao seu papel.

## **8.1 Interface do Comprador**

| Partes envolvidas:  Comprador |
| :---- |

| Funcionalidade | Descrição |
| :---- | :---- |
| **Busca de Imóveis** | Pesquisa com filtros avançados (tipo, localização, faixa de preço, características) no portfólio da imobiliária. |
| **Favoritos** | Salvar imóveis de interesse para comparação e acompanhamento. |
| **Acompanhamento do Negócio** | Visualização do status atual da proposta e do contrato em tempo real, com linha do tempo dos eventos. |
| **Documentos Pessoais** | Upload de documentação exigida para análise de crédito diretamente pela interface, com status de cada documento. |
| **Comunicação com Corretor** | Chat direto com o corretor responsável pelo atendimento. |
| **Assinatura Digital** | Assinatura de proposta e contrato diretamente na interface, com notificação de documentos pendentes. |
| **Histórico de Negócios** | Acompanhamento de negócios anteriores e em andamento. |

## **8.2 Interface do Locatário (Inquilino)**

| Partes envolvidas:  Locatário |
| :---- |

| Funcionalidade | Descrição |
| :---- | :---- |
| **Busca de Imóveis para Alugar** | Pesquisa de imóveis disponíveis para locação com filtros de bairro, valor, tipo e características. |
| **Segunda Via de Boleto** | Geração de segunda via do aluguel a qualquer momento, sem necessidade de contato com a imobiliária. |
| **Histórico de Pagamentos** | Extrato completo de pagamentos realizados, com status de cada competência. |
| **Chamados de Manutenção** | Abertura, acompanhamento e encerramento de chamados de problemas no imóvel. |
| **Documentos do Contrato** | Acesso ao contrato de locação, laudo de vistoria e todos os documentos vinculados. |
| **Comunicação** | Canal de mensagens com a administradora e com o corretor. |
| **Solicitação de Rescisão** | Formalização do pedido de rescisão com cálculo informativo de multa. |
| **Notificações** | Recebimento de alertas de vencimento, reajuste, vistorias programadas e comunicados do condomínio. |

## **8.3 Interface do Vendedor / Proprietário / Locador**

| Partes envolvidas:  Proprietário   ·   Vendedor   ·   Locador |
| :---- |

| Funcionalidade | Descrição |
| :---- | :---- |
| **Portfólio dos Meus Imóveis** | Visão de todos os imóveis cadastrados com a imobiliária, status atual e histórico de cada um. |
| **Propostas Recebidas** | Visualização e resposta a propostas de compra ou locação diretamente na plataforma. |
| **Extrato Financeiro** | Relatório de repasses recebidos, taxas deduidas e projeção de recebimentos futuros. |
| **Documentos** | Acesso a contratos, laudos, adendos e documentos do imóvel. |
| **Comunicação com Corretor** | Canal direto com o corretor captador e com a equipe de administração. |
| **Autorização de Anúncio** | Assinatura digital da autorização de divulgação do imóvel. |
| **Status em Tempo Real** | Acompanhamento do estágio atual de negociação ou da locação em andamento. |
| **Solicitação de Rescisão** | Formalização do pedido de retomada do imóvel com justificativa e cálculo de prazo legal. |

## **8.4 Interface do Fiador / Garantidora**

| Partes envolvidas:  Fiador   ·   Garantidora |
| :---- |

| Funcionalidade | Descrição |
| :---- | :---- |
| **Envio de Documentação** | Upload dos documentos exigidos para a análise de fiança: RG, CPF, comprovante de renda, declaração de IR, matrícula de imóvel próprio. |
| **Status da Análise** | Acompanhamento do andamento da análise de crédito e documentação pelo backoffice. |
| **Assinatura do Contrato** | Assinatura digital do contrato de locação na condição de fiador, com ciência das obrigações assumidas. |
| **Notificações de Inadimplência** | Alerta formal em caso de inadimplência do locatário, conforme obrigações contratuais. |
| **Documentos do Contrato** | Acesso ao contrato e aos termos de fiança assinados. |

# **9\. Interface do Corretor**

| Partes envolvidas:  Corretor da Imobiliária   ·   Corretor Captador   ·   Corretor Parceiro |
| :---- |

A interface do corretor é o centro de trabalho operacional da TOKA. Ela concentra tudo que o corretor precisa para gerenciar sua carteira de imóveis, atender clientes, acompanhar negociações e controlar sua produtividade — tudo em uma única tela, acessível de qualquer dispositivo.

## **9.1 Dashboard do Corretor**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Resumo do Dia** | Visão imediata dos leads novos, visitas agendadas, propostas pendentes e tarefas do dia ao abrir o aplicativo. |
| **Meus Leads** | Lista de todos os leads ativos sob responsabilidade do corretor, com estágio, última interação e alerta de SLA. |
| **Meus Imóveis** | Portfólio de imóveis captados pelo corretor, com status de cada um e histórico de interesse. |
| **Minhas Negociações** | Negócios em andamento com linha do tempo de cada um e ação pendente. |
| **Minhas Comissões** | Painel financeiro pessoal com comissões a receber, pendentes de aprovação e já pagas por período. |
| **Agenda** | Calendário de visitas, ligações programadas e prazos de follow-up com integração de notificações. |

## **9.2 Gestão de Leads e Atendimento**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Recebimento de Lead** | Notificação imediata ao receber um lead pela roleta, com dados do cliente, imóvel de interesse e histórico de interações anteriores. |
| **Registro de Interações** | Log de cada contato: ligação, mensagem, visita ou e-mail, com data, hora e resultado da interação. |
| **Sugestão de Imóveis** | Ferramenta para sugerir imóveis ao cliente com base no perfil cadastrado, com envio direto pelo chat. |
| **Agendamento de Visita** | Criação e confirmação de visita diretamente no CRM, com notificação automática ao cliente. |
| **Relatório de Visita** | Registro do feedback do cliente após a visita: interesse, objeções e próximos passos. |
| **Transferência de Lead** | Solicitação de transferência de responsabilidade do lead para outro corretor, com aprovação do gestor. |

## **9.3 Captação de Imóveis**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Registro de Prospecção** | Cadastro de imóveis prospectados em campo, com localização por GPS, fotos e informações preliminares do proprietário. |
| **Ficha do Proprietário** | Criação da ficha da parte proprietária vinculada ao imóvel em captação, com dados de contato e condições de negociação. |
| **Autorização de Anúncio** | Envio digital da autorização de anúncio ao proprietário para assinatura, sem necessidade de papel. |
| **Status da Captação** | Acompanhamento de todas as prospecções em andamento e imóveis já no portfólio. |

## **9.4 Negociação e Propostas pelo App**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Registro de Proposta** | Formalização da proposta do cliente diretamente pelo app, com preenchimento de valor, condições e garantias. |
| **Acompanhamento de Resposta** | Notificação em tempo real quando a contraproposta do proprietário ou a aprovação interna é registrada. |
| **Simulação de Comissão** | Cálculo imediato do valor de comissão estimado para cada cenário de negociação. |
| **Encaminhamento ao Backoffice** | Com proposta aceita, corretor encaminha o negócio para análise de crédito e geração de contrato com um clique. |

## **9.5 Performance e Relatórios**

| Funcionalidade | Descrição |
| :---- | :---- |
| **Ranking de Corretores** | Visualização da posição do corretor no ranking da imobiliária por volume de negócios, receita gerada e taxa de conversão. |
| **Histórico de Negócios** | Linha do tempo de todos os negócios fechados, perdidos e em andamento do corretor. |
| **Metas e Indicadores** | Acompanhamento de metas mensais configuradas pelo gestor: leads atendidos, visitas realizadas, propostas enviadas e negócios fechados. |
| **Relatório de Produtividade** | Exportação de relatório pessoal com performance do período para uso próprio ou apresentação ao gestor. |

| Este documento é um artefato vivo da plataforma TOKA e deve ser revisado e expandido conforme o produto evolui. |
| :---- |

*Cada módulo descrito neste documento dará origem a especificações técnicas detalhadas, protótipos de UX e documentação de API durante as próximas etapas de desenvolvimento do produto.*