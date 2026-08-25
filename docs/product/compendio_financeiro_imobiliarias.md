# Compêndio Financeiro para Imobiliárias

## Intermediação, administração, corretagem, repasses, parcerias, royalties, conciliação e arquitetura financeira

**Versão:** 1.5
**Data de referência:** 22 de agosto de 2026
**Escopo:** operações imobiliárias no Brasil
**Objetivo:** servir como referência operacional, financeira e de produto para imobiliárias que atuam com intermediação de compra, venda e locação, administração de imóveis, distribuição de corretagem, parcerias, repasses, royalties e serviços relacionados.

> **Nota de escopo:** este material é um compêndio operacional e de arquitetura financeira. Não substitui parecer jurídico, orientação contábil ou planejamento tributário. Regras fiscais, municipais, contratuais e regulatórias devem ser validadas com profissionais responsáveis pela operação.

## Nota de revisão — versão 1.5

Esta revisão fecha a reversão pós-pagamento de contas administradas. Um
pagamento `PAID` ou `RECONCILED` pode ser estornado por comando de alta
confiança sem apagar a tentativa anterior: o journal original é compensado, o
valor retorna simultaneamente aos bolsões total e reservado do proprietário e
a obrigação volta a `APPROVED` para permitir uma nova tentativa. Referência,
motivo, atores, conciliação anterior, comprovante e lançamentos permanecem em
trilha append-only; retry exato não duplica efeitos e a identidade econômica
do journal exige exatamente um lançamento compensatório por original e tenant
no mesmo commit.

## Nota de revisão — versão 1.4

Esta revisão fecha o terceiro recorte verificável do caso-guia: ao confirmar o
repasse ao proprietário, `OwnerTransfer.Process` passa a registrar, na mesma
transação do estado `PROCESSED`, a baixa imutável `owner_payable ↔ cash` pelo
valor efetivamente disponível. A identidade do lançamento é determinística,
retries exatos não duplicam estado, histórico, journal ou evento e registros
processados antes do recorte não recebem backfill silencioso. A entrega não
equivale a conciliação bancária e não acrescenta, por si só, linhas de
`ManagedBill` ao `OwnerStatement`.

## Nota de revisão — versão 1.3

Esta revisão preserva a referência conceitual da versão 1.2, corrige pontos em
que a arquitetura-alvo poderia ser confundida com produto disponível e
acrescenta uma linha de base verificável de implementação (seção 54). O
primeiro recorte vertical operacionaliza o caso-guia da seção 53 desde o item
da cobrança até alocação, ledger de recebimento, saldo do proprietário, cálculo
do repasse, DRE e rastreabilidade na interface. O segundo materializa e liquida
as contas administradas reservadas. O restante do roadmap continua
explicitamente planejado; presença conceitual neste compêndio não significa
disponibilidade automática no produto.

## Nota de revisão — versão 1.2

Esta revisão aprofunda a versão 1.1 sem remover conteúdo existente. As principais adições são:

- **Especificação de dados:** campos tipados, obrigatoriedade e exemplos estruturados (JSON) para as entidades centrais do modelo de dados (seção 37) e tabelas de transição explícitas para cada máquina de estado (seção 38).
- **Indicadores com fórmula:** todo indicador citado na seção 42 passa a ter fórmula de cálculo, e não apenas o nome.
- **Consistência ponta a ponta:** novo estudo de caso integrado (seção 53) que segue um único contrato de locação, com os mesmos valores, do fechamento do negócio até o fechamento contábil, DRE e DIMOB — amarrando as seções anteriormente independentes.
- **Atualização regulatória (2026):** detalhamento do cronograma da Reforma Tributária do Consumo, incluindo o mecanismo de *split payment* (seção 31), prazos e penalidades da DIMOB (seção 32) e rotina de comunicação ao COAF/COFECI (seção 33), com data de consulta em agosto de 2026.
- **Novos temas operacionais:** Pix Automático em cobrança recorrente (seção 9), locação por temporada (seção 7), modalidades alternativas de garantia locatícia (seção 12), estorno/*clawback* de comissão (seção 13), índices de reajuste (seção 26) e critérios de principal versus agente conforme CPC 47 (seção 28).
- **Governança e antipadrões:** matriz de permissões por perfil (seção 36) e antipadrões reescritos com causa, consequência e correção (seção 47), em vez de apenas o nome do erro.
- Numeração de seções existentes preservada; novas subseções foram inseridas com sufixo decimal (ex.: 7.3, 9.5) para não quebrar referências.

> Como no restante do documento, os pontos regulatórios aqui adicionados refletem o entendimento público disponível até a data de referência e **devem ser revalidados** com contador, advogado e o compliance da imobiliária antes de qualquer decisão operacional — a Reforma Tributária, em especial, ainda está em regulamentação infralegal.

---

# Sumário

1. Visão executiva
2. Princípios fundamentais
3. O que é receita e o que é dinheiro de terceiros
4. Participantes da operação financeira
5. Estrutura econômica da imobiliária
6. Intermediação de compra e venda
7. Intermediação de locação
8. Administração imobiliária recorrente
9. Cobrança mensal da locação
10. Conta corrente do proprietário
11. Repasses
12. Cauções e garantias locatícias
13. Distribuição de corretagem
14. Planos de comissão
15. Parcerias entre imobiliárias e corretores
16. Royalties, franquias e fundos de marketing
17. Serviços adicionais e receitas acessórias
18. Waterfall de distribuição financeira
19. Ledger financeiro
20. Contas a receber
21. Contas a pagar
22. Conciliação bancária
23. Estornos, devoluções e ajustes
24. Inadimplência, juros, multas e acordos
25. Manutenção, despesas e reembolsos
26. Reajustes, renovações e rescisões
27. Competência, caixa e reconhecimento
28. Principal versus agente
29. Plano de contas gerencial
30. DRE, fluxo de caixa e posição financeira
31. Fiscal, tributário e Reforma Tributária
32. DIMOB e obrigações imobiliárias
33. Prevenção à lavagem de dinheiro
34. LGPD e dados financeiros
35. Governança e segregação de funções
36. Perfis de acesso e alçadas
37. Modelo de dados
38. Máquinas de estado
39. Integrações financeiras
40. Automação operacional
41. Relatórios e demonstrativos
42. Indicadores financeiros e operacionais
43. Rotina diária, semanal e mensal
44. Fechamento financeiro mensal
45. Cenários completos
46. Exceções e casos especiais
47. Antipadrões
48. Arquitetura recomendada de produto
49. Roadmap de implantação
50. Checklist de controles
51. Glossário
52. Referências normativas
53. Estudo de caso integrado de ponta a ponta
54. Linha de base de implementação

---

# 1. Visão executiva

A área financeira de uma imobiliária não deve ser modelada como um simples conjunto de contas a pagar e receber.

Uma imobiliária pode:

- receber valores pertencentes ao proprietário;
- receber comissão de intermediação;
- reter taxa de administração;
- cobrar encargos do locatário;
- pagar fornecedores;
- dividir corretagem entre profissionais;
- repartir comissão com outra imobiliária;
- recolher royalties;
- administrar cauções;
- receber multas e juros;
- efetuar descontos;
- realizar estornos;
- efetuar repasses;
- receber valores que não constituem receita própria.

Por isso, a arquitetura correta precisa responder a cinco perguntas para **cada centavo movimentado**:

1. **De onde veio?**
2. **A que contrato, imóvel ou negócio pertence?**
3. **Qual é a natureza econômica do valor?**
4. **Quem é o beneficiário econômico?**
5. **Quando e como ele deve ser liquidado?**

A unidade básica do financeiro não deve ser somente o pagamento bancário.

A unidade básica deve ser o **evento econômico vinculado a um contrato ou negócio**, que posteriormente pode gerar:

- um recebível;
- um recebimento;
- múltiplas apropriações;
- múltiplos pagamentos;
- obrigações fiscais;
- lançamentos gerenciais;
- prestação de contas;
- conciliação bancária.

A lógica central é:

```text
NEGÓCIO / CONTRATO
        ↓
EVENTO FINANCEIRO
        ↓
COBRANÇA OU DIREITO A RECEBER
        ↓
RECEBIMENTO
        ↓
CLASSIFICAÇÃO
        ↓
DISTRIBUIÇÃO
        ↓
OBRIGAÇÕES
        ↓
PAGAMENTOS / REPASSES
        ↓
CONCILIAÇÃO
        ↓
PRESTAÇÃO DE CONTAS
        ↓
CONTÁBIL / FISCAL / GERENCIAL
```

---

# 2. Princípios fundamentais

## 2.1. Recebimento não é sinônimo de receita

Esse é o princípio mais importante.

Se um locatário paga R$ 6.000 à imobiliária, isso não significa que a imobiliária faturou R$ 6.000.

Exemplo:

| Componente | Valor | Dono econômico |
|---|---:|---|
| Aluguel | R$ 5.000 | Proprietário |
| Condomínio | R$ 600 | Condomínio / reembolso |
| IPTU | R$ 400 | Proprietário / ente arrecadador, conforme fluxo |
| Total recebido | R$ 6.000 | Vários beneficiários |

Se a taxa de administração for de 10% do aluguel:

- R$ 500 podem constituir remuneração da imobiliária;
- R$ 4.500 continuam pertencendo economicamente ao proprietário;
- os demais valores seguem a destinação prevista no contrato.

Portanto:

> **Movimentação financeira é diferente de receita contábil, faturamento fiscal e margem econômica.**

---

## 2.2. Todo valor precisa ter um dono econômico

Um lançamento financeiro deve possuir uma dimensão de titularidade econômica.

Exemplos:

- imobiliária;
- proprietário;
- locatário;
- corretor;
- imobiliária parceira;
- franqueadora;
- fornecedor;
- seguradora;
- condomínio;
- ente tributante;
- outro terceiro.

Isso permite separar:

```text
Saldo bancário
≠
Caixa disponível da imobiliária
```

Uma conta bancária pode conter R$ 300 mil, mas R$ 260 mil podem estar comprometidos com terceiros.

---

## 2.3. O sistema deve distinguir quatro datas

Para qualquer lançamento, é recomendável separar:

### Data de competência

Quando economicamente a receita, despesa ou obrigação pertence.

### Data de vencimento

Quando deve ser paga.

### Data de pagamento

Quando efetivamente ocorreu a liquidação.

### Data de conciliação

Quando o sistema confirmou a correspondência com a movimentação bancária.

Exemplo:

```text
Aluguel de agosto
Competência: 08/2026
Vencimento: 10/08/2026
Pagamento: 12/08/2026
Conciliação: 12/08/2026
```

---

## 2.4. Nenhum lançamento financeiro relevante deve ser apagado

Correções devem ocorrer por:

- estorno;
- reversão;
- ajuste;
- lançamento complementar.

Isso cria trilha de auditoria.

Um sistema que permite apagar pagamentos, repasses ou comissões sem histórico perde a capacidade de explicar o passado.

---

## 2.5. Regra contratual deve ser parametrizada

Taxa de administração, comissão, parceria e royalty não devem ficar gravados diretamente no código.

Devem existir como objetos de regra.

Exemplo:

```text
Regra: Administração Residencial Padrão
Base: aluguel efetivamente recebido
Percentual: 8%
Mínimo mensal: R$ 150
Incide sobre multa: não
Incide sobre juros: não
Vigência: 01/01/2026 a 31/12/2026
```

---

## 2.6. Toda operação financeira deve ser idempotente

Webhooks bancários, retornos de PSP, reprocessamentos manuais e falhas de rede podem entregar o **mesmo evento mais de uma vez**.

Se o motor financeiro tratar cada notificação recebida como um novo lançamento, um único Pix pode gerar dois créditos, dois repasses ou duas baixas de comissão.

Por isso, cada evento externo relevante precisa carregar uma **chave de idempotência** — normalmente derivada do identificador da transação na origem — e o sistema deve recusar ou apenas confirmar (sem duplicar) uma chave já processada.

Exemplo:

```text
Chave de idempotência: pix:E00000000202608161200abcdef123
Primeira ocorrência  → cria lançamento, aplica regras, retorna sucesso
Segunda ocorrência   → identifica chave já processada, não duplica,
                         apenas confirma o status já existente
```

### Fontes típicas de duplicidade

- reenvio de webhook por timeout do consumidor;
- reprocessamento manual de arquivo de retorno;
- dupla leitura do mesmo extrato em importações sobrepostas;
- retentativa automática de integração após erro 5xx que, na verdade, já havia sido processado no servidor.

### Consequência de não tratar idempotência

- repasse em duplicidade ao proprietário;
- comissão paga duas vezes ao corretor;
- saldo de terceiros divergente do saldo bancário sem causa aparente;
- conciliação que nunca fecha, pois o sistema cria mais lançamentos do que o banco reporta.

A chave de idempotência deve ser armazenada junto ao `LedgerEntry` (seção 37) e verificada **antes** de qualquer efeito colateral (criação de recebível, baixa, repasse ou notificação).

---

# 3. O que é receita e o que é dinheiro de terceiros

Uma imobiliária normalmente trabalha com três categorias econômicas.

## 3.1. Receita própria

Valores que remuneram serviço prestado pela imobiliária.

Exemplos:

- corretagem de venda;
- corretagem de locação;
- taxa de administração;
- taxa de renovação, se contratualmente prevista;
- serviços de vistoria próprios;
- assessoria documental;
- receitas de serviços adicionais;
- remunerações de parceiros comerciais, quando configurarem receita da empresa.

---

## 3.2. Valores transitórios de terceiros

Valores que passam pela operação da imobiliária, mas pertencem economicamente a outra parte.

Exemplos:

- aluguel pertencente ao proprietário;
- condomínio;
- IPTU arrecadado para posterior destinação;
- caução;
- valores de seguro;
- valores destinados a fornecedores;
- participação de imobiliária parceira;
- comissões de corretores quando a operação contratual assim estabelecer.

A classificação contábil definitiva deve ser validada com a contabilidade da empresa.

---

## 3.3. Receitas compartilhadas

Algumas operações exigem avaliação mais sofisticada.

Uma comissão de R$ 50.000 pode ser:

```text
R$ 50.000 de comissão contratada
- R$ 20.000 de parceiro
- R$ 12.000 de corretor
= R$ 18.000 de resultado econômico antes dos demais custos
```

Mas isso não determina, sozinho, se a demonstração contábil apresentará R$ 50 mil de receita e custos correspondentes ou apenas uma parcela líquida.

A apresentação depende da substância do contrato e, entre outros aspectos, da avaliação de **principal versus agente**.

Na prática, isso significa que o motor financeiro deve **guardar os R$ 50.000 e cada parcela separadamente**, mesmo que a contabilidade decida apresentar apenas o líquido — porque a decisão contábil pode mudar (reclassificação, auditoria, mudança de contrato) e o dado bruto não pode depender de reconstrução manual. Os indicadores concretos usados nessa avaliação estão detalhados na seção 28.

---

# 4. Participantes da operação financeira

Uma mesma transação imobiliária pode possuir dezenas de partes.

## 4.1. Proprietário

Pode ser:

- pessoa física;
- pessoa jurídica;
- espólio;
- múltiplos coproprietários;
- usufrutuário, conforme instrumento;
- representante legal.

O sistema precisa saber:

- titularidade;
- percentual de participação;
- conta de pagamento;
- dados fiscais;
- regras de retenção;
- bloqueios;
- documentos;
- procurações;
- vigência.

---

## 4.2. Locatário

É normalmente o pagador recorrente.

Pode pagar:

- aluguel;
- encargos;
- condomínio;
- tributos previstos em contrato;
- seguro;
- multas;
- juros;
- despesas de consumo;
- outras obrigações contratuais.

---

## 4.3. Comprador e vendedor

Na compra e venda, a obrigação de corretagem deve seguir o contrato e a configuração específica da operação.

---

## 4.4. Corretor

Pode atuar como:

- captador;
- corretor vendedor;
- corretor locador;
- angariador;
- corretor associado;
- corretor parceiro externo;
- líder;
- gestor;
- especialista em determinada operação.

---

## 4.5. Imobiliária parceira

Pode participar:

- na captação;
- na venda;
- na locação;
- na indicação;
- no atendimento;
- na distribuição de leads;
- em rede ou franquia.

---

## 4.6. Franqueadora ou rede

Pode receber:

- royalty;
- taxa de tecnologia;
- fundo de propaganda;
- taxa fixa;
- taxa de leads;
- participação em transação;
- outras remunerações previstas contratualmente.

---

## 4.7. Fornecedores

Exemplos:

- vistoriadora;
- seguradora;
- garantidora;
- empresa de manutenção;
- despachante;
- cartório;
- fotógrafo;
- portal imobiliário;
- empresa de assinatura;
- provedor de cobrança.

---

# 5. Estrutura econômica da imobiliária

A imobiliária pode operar simultaneamente quatro motores financeiros.

```text
                   IMOBILIÁRIA
                        │
        ┌───────────────┼────────────────┐
        ↓               ↓                ↓
 INTERMEDIAÇÃO     ADMINISTRAÇÃO      SERVIÇOS
        │               │                │
        ↓               ↓                ↓
 Receita pontual   Receita recorrente  Receita adicional
        │
        ↓
 Distribuição de corretagem
```

E uma camada transversal:

```text
Parcerias
Royalties
Tributos
Repasses
Conciliação
Comissionamento
Fornecedores
Prestação de contas
```

---

# 6. Intermediação de compra e venda

A intermediação é atividade própria do corretor de imóveis e também pode ser exercida por pessoa jurídica regularmente inscrita.

O Código Civil disciplina a corretagem e estabelece, entre outros pontos, que a remuneração pode ser ajustada entre as partes e que, havendo mais de um corretor na intermediação, a remuneração será dividida em partes iguais salvo ajuste em contrário.

## 6.1. Evento econômico

Exemplo:

```text
Valor do imóvel: R$ 1.000.000
Corretagem: 5%
Comissão contratada: R$ 50.000
```

O sistema deve criar uma obrigação de corretagem associada ao negócio.

### Campos mínimos

- negócio;
- imóvel;
- vendedor;
- comprador;
- base de cálculo;
- percentual;
- comissão nominal;
- pagador;
- beneficiário;
- evento de exigibilidade;
- vencimento;
- plano de distribuição;
- condição de cancelamento;
- documentos vinculados.

---

## 6.2. Momento da exigibilidade

Não deve ser determinado exclusivamente por uma etapa visual do CRM.

O sistema precisa obedecer ao contrato e às regras jurídicas aplicáveis.

Possíveis gatilhos operacionais:

- assinatura da proposta;
- assinatura de compromisso;
- pagamento de sinal;
- celebração do contrato;
- escritura;
- ocorrência do resultado contratado;
- outro evento convencionado.

Por isso:

```text
status do negócio
≠
automaticamente status da comissão
```

### Cláusulas que deslocam o gatilho

O mesmo negócio pode gerar comissões exigíveis em momentos diferentes conforme cláusulas comuns em contratos imobiliários brasileiros. O sistema deve tratar cada uma como uma configuração do negócio, não como exceção:

| Cláusula | Efeito sobre a exigibilidade |
|---|---|
| Condição suspensiva (ex.: aprovação de financiamento) | Direito à comissão só nasce, ou só se torna exigível, após implemento da condição — o negócio pode ficar "aprovado" no CRM sem que a comissão seja exigível ainda. |
| Arras confirmatórias | Reforçam a obrigação; normalmente não antecipam, por si só, a exigibilidade da corretagem, salvo previsão contratual. |
| Arras penitenciais | Admitem arrependimento mediante perda/devolução em dobro do sinal; se o negócio se desfizer dentro do prazo de arrependimento, a comissão pode não chegar a ser devida — o sistema não deve reconhecer a comissão como certa antes desse prazo expirar. |
| Distrato | Pode extinguir, reduzir ou manter a obrigação de comissão conforme o que foi pactuado e o estágio em que ocorreu; o sistema deve permitir registrar o distrato como evento próprio, vinculado ao negócio original, e recalcular o direito à comissão a partir dele — nunca apagando o negócio original. |
| Trato sucessivo (ex.: permuta, loteamento com pagamento diferido) | Pode gerar exigibilidade fracionada, acompanhando o recebimento das parcelas do preço, se assim pactuado. |

Cada uma dessas hipóteses deve ser validada com o time jurídico da imobiliária antes da parametrização, pois a qualificação jurídica exata (e seus efeitos) depende do texto contratual e da jurisprudência aplicável ao caso concreto.

---

## 6.3. Recebimento da corretagem

Exemplo:

```text
Comissão: R$ 50.000
Pagamento:
- R$ 20.000 no sinal
- R$ 30.000 na escritura
```

O sistema deve suportar:

- parcelamento;
- recebimento parcial;
- inadimplência;
- renegociação;
- antecipação;
- estorno.

---

## 6.4. Distribuição

Exemplo:

| Beneficiário | Regra | Valor |
|---|---:|---:|
| Imobiliária parceira | 30% | R$ 15.000 |
| Corretor captador | 10% | R$ 5.000 |
| Corretor vendedor | 20% | R$ 10.000 |
| Imobiliária | residual | R$ 20.000 |

O sistema não deve calcular esses valores somente no momento do pagamento.

Idealmente deve manter:

```text
Comissão esperada
→ comissão apurada
→ comissão elegível
→ comissão aprovada
→ comissão paga
```

---

# 7. Intermediação de locação

A locação costuma possuir uma receita inicial de intermediação e, posteriormente, uma receita recorrente de administração.

A Lei do Inquilinato estabelece que as taxas de administração imobiliária e de intermediações são obrigação do locador.

## 7.1. Exemplo

```text
Aluguel mensal: R$ 4.000
Intermediação acordada: equivalente a R$ 4.000
```

Distribuição:

```text
Intermediação: R$ 4.000
- Corretor: R$ 2.000
- Imobiliária: R$ 2.000
```

Esse é apenas um exemplo comercial.

A regra real deve vir do contrato.

---

## 7.2. Primeiro aluguel não deve ser tratado como exceção improvisada

O sistema deve permitir:

- taxa equivalente a percentual do aluguel;
- valor fixo;
- múltiplo de aluguel;
- desconto;
- parcelamento;
- compartilhamento com parceiro;
- antecipação;
- cobrança separada;
- compensação em repasse.

---

## 7.3. Locação por temporada

A locação por temporada (uso residencial mobiliado por prazo determinado, tipicamente até 90 dias, para fins de lazer, negócios, tratamento de saúde ou outros previstos em lei) é disciplinada pelos arts. 48 a 50 da Lei nº 8.245/1991 e possui dinâmica financeira distinta da locação residencial tradicional, o que justifica tratá-la como uma variante de produto e não como uma simples locação de prazo curto.

### Diferenças financeiras relevantes

| Dimensão | Locação tradicional | Locação por temporada |
|---|---|---|
| Periodicidade da receita | Mensal, recorrente, mesmo valor | Por reserva, valor variável por diária/período |
| Cobrança de garantia | Caução/fiança limitada por lei | Pagamento antecipado integral ou parcial é prática comum |
| Intermediação | Corretagem/administração continuada | Frequentemente via plataformas (marketplace) com comissão própria |
| CNAE típico | 6821-8/02, 6822-6/00 | Pode se aproximar de atividades de hospedagem, conforme a estrutura de negócio — validar enquadramento com contador |
| Repasse ao proprietário | Mensal, ligado ao aluguel do mês | Por reserva concluída, líquido de comissões de plataforma e da imobiliária |
| Cancelamento | Regras de rescisão contratual | Políticas de cancelamento por reserva (reembolso total, parcial ou nenhum, conforme antecedência) |

### Modelo financeiro mínimo

```text
Reserva confirmada
        ↓
Cobrança ao hóspede (integral ou sinal + saldo)
        ↓
Retenção de comissão de plataforma (se houver)
        ↓
Retenção de comissão/taxa da imobiliária
        ↓
Reserva de valores para eventual cancelamento/reembolso
        ↓
Liberação ao proprietário após check-in ou prazo contratual
        ↓
Repasse
```

O sistema deve tratar cada **reserva** como o evento econômico central (análogo ao "negócio" da seção 1), com seu próprio ciclo de cobrança, cancelamento, reembolso e repasse — em vez de forçar reservas dentro do mesmo modelo de cobrança mensal recorrente usado na locação tradicional.

Quando a operação envolve plataformas de terceiros (marketplaces de hospedagem), aplica-se a mesma lógica de **principal versus agente** da seção 28: a imobiliária deve determinar se controla o serviço de hospedagem antes de repassá-lo ao hóspede ou se apenas o intermedeia em nome do proprietário.

---

# 8. Administração imobiliária recorrente

A administração transforma a operação em um fluxo mensal contínuo.

O contrato de administração deve definir:

- taxa;
- base de incidência;
- data de repasse;
- tratamento da inadimplência;
- autorização para despesas;
- limite de manutenção;
- política de descontos;
- responsabilidade sobre encargos;
- forma de prestação de contas;
- condições de rescisão;
- serviços adicionais.

---

## 8.1. Bases possíveis para taxa de administração

O sistema deve suportar múltiplas bases.

### Sobre aluguel nominal

```text
Aluguel: R$ 5.000
Taxa: 8%
Administração: R$ 400
```

### Sobre aluguel efetivamente recebido

Se apenas R$ 2.500 forem pagos:

```text
Administração: 8% × R$ 2.500 = R$ 200
```

### Sobre total arrecadado

Pode existir contratualmente, mas deve ser explicitamente parametrizado.

### Com mínimo mensal

```text
8% do aluguel ou mínimo de R$ 200
```

### Valor fixo

```text
R$ 350/mês
```

---

## 8.2. Incidência por componente

Uma regra completa deve dizer se incide sobre:

| Componente | Incidência |
|---|---|
| Aluguel | Sim |
| Multa | configurável |
| Juros | configurável |
| Condomínio | normalmente não, mas parametrizar |
| IPTU | normalmente não, mas parametrizar |
| Seguro | configurável |
| Acordo | configurável |
| Indenização | configurável |

O objetivo é não presumir.

---

## 8.3. Administração com pagamento de contas pela imobiliária

Em algumas carteiras, a imobiliária não apenas recebe o aluguel e desconta sua taxa de administração. Ela também assume operacionalmente a responsabilidade de **controlar vencimentos, reter valores do fluxo do proprietário e efetuar pagamentos de contas vinculadas ao imóvel**, como:

- condomínio;
- IPTU;
- água;
- esgoto;
- seguros;
- taxas municipais;
- manutenção recorrente;
- outras despesas previstas no contrato de administração.

Esse modelo exige separar três conceitos:

```text
RESPONSÁVEL ECONÔMICO
Quem deve suportar o custo.

PAGADOR OPERACIONAL
Quem efetivamente executa o pagamento.

ORIGEM DO RECURSO
De qual saldo o dinheiro será retirado.
```

A imobiliária pode ser somente o **pagador operacional**, sem se tornar responsável economicamente pela despesa.

Exemplo:

```text
Condomínio: R$ 700

Responsável econômico: proprietário
Pagador operacional: imobiliária
Origem do recurso: saldo do proprietário
```

Nesse caso, o fluxo correto é:

```text
Conta recebida / obrigação identificada
        ↓
Validação do imóvel e competência
        ↓
Definição do responsável econômico
        ↓
Reserva do valor no subledger do proprietário
        ↓
Redução do saldo disponível para repasse
        ↓
Criação de conta a pagar
        ↓
Aprovação conforme alçada
        ↓
Pagamento ao condomínio / fornecedor / ente público
        ↓
Conciliação bancária
        ↓
Baixa da obrigação
        ↓
Prestação de contas ao proprietário
```

A despesa **não deve ser reconhecida automaticamente como despesa da imobiliária**, pois a empresa pode estar apenas administrando recursos do proprietário.

---

## 8.4. Modelos possíveis para encargos administrados

O sistema deve suportar pelo menos quatro modelos.

### Modelo A — proprietário suporta e a imobiliária paga

Exemplo:

```text
Aluguel recebido:               R$ 5.000
Administração:                  R$   400
Condomínio pago pela imobiliária: R$ 700
IPTU pago pela imobiliária:     R$   300
Repasse ao proprietário:        R$ 3.600
```

Fluxo:

```text
R$ 5.000 recebidos
├─ R$ 400 → receita de administração
├─ R$ 700 → obrigação condomínio
├─ R$ 300 → obrigação IPTU
└─ R$ 3.600 → proprietário
```

A imobiliária retém os valores antes do repasse e paga as respectivas obrigações.

### Modelo B — locatário suporta e a imobiliária arrecada e paga

Exemplo:

```text
Aluguel:      R$ 5.000
Condomínio:   R$   700
IPTU:         R$   300
Água:         R$   150
Cobrança:     R$ 6.150
```

Se o contrato atribuir esses encargos ao locatário e a imobiliária centralizar a liquidação, o fluxo pode ser:

```text
Locatário paga R$ 6.150
        ↓
R$ 5.000 → componente aluguel
R$   700 → valor destinado ao condomínio
R$   300 → valor destinado ao IPTU
R$   150 → valor destinado à água
        ↓
Imobiliária liquida cada obrigação
        ↓
Somente a remuneração contratual da imobiliária
é tratada como receita própria
```

Os R$ 1.150 de encargos arrecadados não se tornam receita apenas porque passaram pela conta bancária da imobiliária.

### Modelo C — proprietário paga, mas locatário deve reembolsar

Pode ocorrer de a obrigação vencer antes da cobrança ao locatário.

Exemplo:

```text
05/08 → imobiliária paga condomínio: R$ 700 com saldo do proprietário
10/08 → locatário paga cobrança contendo reembolso de condomínio
```

O ledger deve registrar duas etapas:

```text
1. Débito temporário no saldo do proprietário
2. Crédito de reembolso quando o locatário pagar
```

Assim o proprietário não perde economicamente o valor quando o encargo é contratualmente do locatário.

### Modelo D — saldo insuficiente para pagar a obrigação

Exemplo:

```text
Saldo disponível do proprietário: R$ 300
IPTU a vencer:                    R$ 900
Déficit:                          R$ 600
```

O sistema deve aplicar uma política explícita:

```text
Opção 1 → solicitar aporte ao proprietário
Opção 2 → aguardar próximo recebimento, se contratualmente permitido
Opção 3 → utilizar reserva previamente constituída
Opção 4 → registrar adiantamento da imobiliária, se autorizado
```

Se a imobiliária usar recursos próprios:

```text
Adiantamento da imobiliária: R$ 600
```

esse valor deve gerar um **crédito da imobiliária contra o proprietário**, e não desaparecer no repasse.

---

## 8.5. Agenda de contas administradas

Cada contrato pode possuir uma agenda de obrigações.

| Conta | Periodicidade | Vencimento | Responsável econômico | Pagador |
|---|---|---|---|---|
| Condomínio | mensal | dia 08 | proprietário ou locatário, conforme contrato | imobiliária |
| IPTU | mensal/anual | variável | conforme contrato | imobiliária |
| Água | mensal | variável | conforme contrato/consumo | imobiliária |
| Seguro | anual/mensal | variável | conforme contrato | imobiliária |

O produto deve permitir:

- cadastro manual;
- importação de boleto/fatura;
- leitura de código de barras;
- integração com fornecedor;
- recorrência;
- alertas de vencimento;
- anexos;
- comprovante de pagamento;
- detecção de duplicidade;
- vínculo com competência;
- rateio entre unidades quando aplicável.

---

## 8.6. Responsabilidade por multa e juros de atraso

Multa e juros precisam ter causa identificada.

Exemplos:

```text
Atraso causado pelo locatário
→ encargo pode ser atribuído ao locatário conforme relação contratual e legal.

Atraso causado por falta de saldo do proprietário
→ encargo pode permanecer na conta do proprietário.

Atraso causado por falha operacional da imobiliária
→ deve existir fluxo de exceção e apuração de responsabilidade.
```

O sistema deve guardar:

- vencimento original;
- data de disponibilização da conta;
- data de aprovação;
- disponibilidade de saldo;
- data de pagamento;
- responsável pelo atraso;
- valor original;
- multa;
- juros;
- decisão de quem suporta o acréscimo.

---

## 8.7. SLAs operacionais recomendados

Grande parte do risco descrito nas seções 8.3 a 8.6 é, na prática, risco de **prazo**: uma conta paga tarde, um repasse liberado tarde, uma manutenção aprovada tarde. É recomendável que a imobiliária declare, por política interna (parametrizável, não fixa em código), metas de prazo por etapa. Valores abaixo são ilustrativos:

| Etapa | Meta sugerida | Observação |
|---|---:|---|
| Conciliação de recebimento identificado | até D+1 útil | Pix e boleto costumam permitir D+0. |
| Tratamento de transação bancária não identificada | até D+2 úteis | Após isso, escalar para revisão manual prioritária. |
| Aprovação de despesa dentro da alçada | até 24h úteis | Alçadas maiores podem levar mais tempo por exigirem dupla aprovação (seção 36.1). |
| Liberação de repasse ao proprietário após conciliação | até D+1 ou D+2 úteis | Deve ser compatível com o que está no contrato de administração. |
| Emissão de demonstrativo de repasse | junto ao repasse, nunca depois | Repasse sem demonstrativo é antipadrão (seção 47.10). |
| Resposta a contestação de proprietário/corretor | até 2 dias úteis para primeira resposta | Não precisa resolver no prazo, mas precisa responder. |

Esses SLAs devem ser mensuráveis (viram indicadores — seção 42) e, quando violados sistematicamente, devem gerar alerta de governança, não apenas frustração informal do cliente.

---

# 9. Cobrança mensal da locação

A cobrança deve ser formada por **itens**, e não apenas por um valor total.

Exemplo:

```text
Cobrança agosto/2026
├─ Aluguel                  R$ 5.000
├─ Condomínio               R$   650
├─ IPTU                     R$   320
├─ Seguro incêndio          R$    55
└─ Total                    R$ 6.025
```

Cada item possui:

- origem;
- competência;
- beneficiário;
- regra de reajuste;
- regra de multa;
- regra de juros;
- natureza;
- tratamento de repasse.

---

## 9.1. Pagamento parcial

Exemplo:

```text
Cobrança: R$ 6.025
Pagamento: R$ 4.000
```

O sistema deve saber como apropriar os R$ 4.000.

Isso precisa seguir uma regra explícita, por exemplo:

- proporcional;
- ordem contratual;
- prioridade por componente;
- decisão manual autorizada.

Nunca deve ficar implícito.

---

## 9.2. Cobrança com contas que serão pagas pela imobiliária

Quando a imobiliária arrecada encargos para posteriormente liquidá-los, cada item da cobrança deve gerar uma **destinação financeira própria**.

Exemplo:

```text
Cobrança do locatário
├─ Aluguel                 R$ 5.000
├─ Condomínio              R$   700
├─ IPTU                    R$   300
├─ Água                    R$   150
└─ Total                   R$ 6.150
```

Após o pagamento:

```text
Pagamento recebido: R$ 6.150
        ↓
ALLOCAÇÃO
├─ R$ 5.000 → aluguel
├─ R$   700 → obrigação condomínio
├─ R$   300 → obrigação IPTU
└─ R$   150 → obrigação água
```

Esses valores devem permanecer **reservados** até a liquidação das contas.

O sistema deve impedir que recursos reservados para encargos sejam indevidamente incluídos no repasse ou tratados como caixa livre.

---

## 9.3. Conta vencendo antes do recebimento do aluguel

Esse é um cenário operacional relevante.

Exemplo:

```text
Condomínio vence: 05/08
Aluguel vence:    10/08
```

Se a imobiliária tem obrigação contratual de pagar o condomínio no vencimento, o motor financeiro deve decidir a origem do recurso antes da data.

Possibilidades:

```text
Reserva já existente do proprietário
↓
Saldo anterior do proprietário
↓
Aporte solicitado ao proprietário
↓
Adiantamento autorizado da imobiliária
```

O pagamento nunca deve ocorrer “sem dono” no ledger.

---

## 9.4. Liquidação direta versus reembolso

O produto deve distinguir:

```text
LIQUIDAÇÃO DIRETA
A imobiliária paga a conta ao credor.

REEMBOLSO
Uma parte já pagou e recebe de volta da outra.

COMPENSAÇÃO
O valor é descontado de saldo futuro.

ARRECADAÇÃO
A imobiliária recebe o valor antes de pagar o credor.
```

Essas quatro operações produzem eventos financeiros diferentes.

---

## 9.5. Pix Automático e cobrança recorrente

O Pix Automático, funcionalidade do Banco Central lançada em 2025 e em adoção ampliada a partir de 2026, permite que o locatário autorize **uma única vez** a cobrança recorrente do aluguel, com débito programado a cada competência, sem depender de boleto, cartão de crédito recorrente ou reenvio manual de cobrança.

Isso muda a arquitetura de cobrança em relação ao boleto tradicional:

```text
MODELO BOLETO / PIX AVULSO
Cobrança gerada a cada competência
        ↓
Envio ao locatário
        ↓
Pagamento manual (ação do locatário todo mês)
        ↓
Conciliação por linha digitável / identificador Pix

MODELO PIX AUTOMÁTICO
Autorização de recorrência concedida uma vez
        ↓
Imobiliária envia a cobrança recorrente ao banco do locatário
        na competência (ex.: D-5 do vencimento)
        ↓
Débito automático na data definida, sujeito a saldo disponível
        ↓
Confirmação/recusa via webhook
        ↓
Conciliação pelo identificador de recorrência + end-to-end ID
```

### O que o sistema precisa suportar

- cadastro do consentimento/autorização de recorrência por contrato (com valor máximo, periodicidade e vigência, conforme regras definidas pelo pagador no aplicativo do próprio banco);
- reenvio da cobrança recorrente a cada competência, refletindo eventuais mudanças de valor (reajuste, encargos variáveis do mês);
- tratamento de recusa por saldo insuficiente, retentativa (quando suportada pelo arranjo) e conversão para cobrança avulsa como contingência;
- cancelamento da recorrência pelo locatário a qualquer momento — o sistema não pode presumir que a recorrência autorizada permanece válida indefinidamente sem confirmação do status;
- distinção clara entre **Pix Automático** (cobrança recorrente iniciada pelo recebedor, mediante autorização prévia) e **Pix agendado/recorrente programado pelo próprio pagador**, que tem workflow e garantias diferentes — ver glossário.

O Pix Automático não elimina a necessidade da cobrança por itens (seção 9), da alocação (seção 9.2) ou da reserva de valores para contas administradas (seção 10.1.1); ele apenas substitui o meio de disparo e liquidação da cobrança mensal consolidada.

---

# 10. Conta corrente do proprietário

A conta corrente do proprietário é uma das estruturas mais importantes da administração imobiliária.

Ela funciona como um subledger.

## 10.1. Exemplo

| Data | Evento | Crédito | Débito | Saldo |
|---|---|---:|---:|---:|
| 05/08 | Aluguel recebido | 5.000 |  | 5.000 |
| 05/08 | Administração |  | 400 | 4.600 |
| 06/08 | Condomínio reservado |  | 700 | 3.900 |
| 06/08 | IPTU reservado |  | 300 | 3.600 |
| 08/08 | Condomínio pago |  | 0* | 3.600 |
| 09/08 | IPTU pago |  | 0* | 3.600 |
| 10/08 | Repasse |  | 3.600 | 0 |

\* O débito econômico já ocorreu no momento da reserva. O pagamento posterior liquida a obrigação reservada e movimenta banco/conta a pagar sem debitar novamente o proprietário.

---

## 10.1.1. Subsaldo de despesas administradas

É recomendável separar o saldo do proprietário em bolsões:

```text
Saldo total do proprietário
├─ Disponível para repasse
├─ Reservado para condomínio
├─ Reservado para IPTU
├─ Reservado para água
├─ Reservado para manutenção
└─ Bloqueado
```

Exemplo:

```text
Saldo total:                       R$ 5.000
(-) Administração:                R$   400
(-) Condomínio reservado:         R$   700
(-) IPTU reservado:               R$   300
--------------------------------------------
Disponível para repasse:          R$ 3.600

Passivos a liquidar:
Condomínio                         R$   700
IPTU                              R$   300
```

Isso evita pagar R$ 3.600 ao proprietário e, depois, descobrir que não há saldo para quitar as contas sob responsabilidade operacional da imobiliária.

---

## 10.2. Saldo disponível versus saldo comprometido

É útil separar:

```text
Saldo contábil do proprietário
Saldo bloqueado
Saldo reservado
Saldo disponível para repasse
```

Exemplo:

```text
Saldo total: R$ 8.000
Reserva para manutenção: R$ 1.000
Bloqueio judicial/operacional: R$ 2.000
Disponível: R$ 5.000
```

---

## 10.3. Múltiplos imóveis

Um proprietário pode ter:

```text
Proprietário
├─ Imóvel A
├─ Imóvel B
├─ Imóvel C
└─ Imóvel D
```

O sistema pode gerar:

- extrato por imóvel;
- consolidado por proprietário;
- consolidado por carteira;
- repasse único ou separado.

---

# 11. Repasses

Repasse é a liquidação de uma obrigação da imobiliária perante um beneficiário.

Não deve ser tratado apenas como transferência bancária.

## 11.1. Fórmula conceitual

```text
Valor pertencente ao proprietário
+ créditos e reembolsos
- administração
- contas sob responsabilidade econômica do proprietário
- valores temporariamente adiantados e recuperáveis
- despesas autorizadas
- reservas para contas ainda não vencidas
- compensações
- retenções
= valor disponível para repasse
```

Quando a imobiliária é responsável por pagar água, IPTU, condomínio ou outras contas, o cálculo do repasse deve considerar tanto obrigações **já pagas** quanto obrigações **reservadas para vencimento futuro próximo**.

Exemplo:

```text
Aluguel recebido                    R$ 5.000
(-) Administração                   R$   400
(-) Condomínio a pagar              R$   700
(-) IPTU a pagar                    R$   300
---------------------------------------------
Disponível para repasse             R$ 3.600
```

Depois:

```text
Repasse proprietário                R$ 3.600
Pagamento condomínio                R$   700
Pagamento IPTU                      R$   300
Receita administração               R$   400
Total destinado                     R$ 5.000
```

---

## 11.2. Status recomendado

```text
PENDENTE
↓
EM APURAÇÃO
↓
BLOQUEADO ou LIBERADO
↓
APROVADO
↓
AGENDADO
↓
PAGO
↓
CONCILIADO
```

---

## 11.3. Demonstrativo

Todo repasse deveria produzir um demonstrativo.

Exemplo:

```text
Imóvel: Rua Exemplo, 100
Competência: agosto/2026

Aluguel recebido                    R$ 5.000
(-) Administração                   R$   400
(-) Condomínio pago                 R$   700
(-) IPTU pago                       R$   300
(-) Água paga                       R$   150
(+) Reembolso de água do locatário  R$   150
---------------------------------------------
Repasse líquido                     R$ 3.600
```

O demonstrativo deve indicar, para cada conta:

- competência;
- vencimento;
- valor original;
- beneficiário/credor;
- responsável econômico;
- situação: reservado, pago, reembolsado ou pendente;
- comprovante;
- eventual multa e juros.

---

## 11.4. Repasse antecipado

Se a imobiliária paga ao proprietário antes de receber do locatário, isso muda a natureza econômica.

Passa a existir exposição de crédito da imobiliária.

O produto precisa diferenciar:

```text
Repasse de valor recebido
```

de

```text
Adiantamento ao proprietário
```

Adiantamento não deve ser mascarado como repasse normal.

---

# 12. Cauções e garantias locatícias

A Lei nº 8.245/1991 prevê modalidades de garantia locatícia e veda, em regra, mais de uma modalidade de garantia no mesmo contrato.

Entre elas:

- caução;
- fiança;
- seguro-fiança;
- cessão fiduciária de quotas de fundo de investimento.

## 12.1. Caução em dinheiro

A lei estabelece que:

- a caução em dinheiro não pode exceder o equivalente a três meses de aluguel;
- deve ser depositada em caderneta de poupança;
- as vantagens decorrentes do depósito revertem ao locatário quando do levantamento.

Logo, o sistema não deve tratar caução como receita.

---

## 12.2. Modelo financeiro da caução

```text
Caução recebida
↓
Passivo / valor de terceiro
↓
Aplicação ou conta vinculada
↓
Rendimento
↓
Encerramento da locação
↓
Apuração de débitos
↓
Devolução ou compensação
```

---

## 12.3. Campos necessários

- valor original;
- data;
- modalidade;
- conta vinculada;
- rendimento;
- saldo atualizado;
- bloqueio;
- autorizações;
- compensações;
- devolução;
- documentos.

---

## 12.4. Modalidades alternativas de garantia e seu tratamento financeiro

A Lei nº 8.245/1991 admite mais de uma modalidade de garantia locatícia, mas veda, em regra, a cumulação de mais de uma no mesmo contrato. Cada modalidade tem implicação financeira própria para a imobiliária — nem toda garantia gera saldo de terceiros para administrar.

| Modalidade | A imobiliária guarda o valor? | Evento financeiro típico | Observação |
|---|---|---|---|
| Caução em dinheiro | Sim, até 3 aluguéis, em caderneta de poupança vinculada | Entrada de passivo de terceiro; rendimento pertence ao locatário | Nunca é receita (seção 12.1). |
| Fiança | Não | Nenhum valor transita pela imobiliária no ato; a garantia só é acionada em inadimplência, via fiador | Sistema deve guardar dados do fiador e vigência da fiança, não um saldo. |
| Seguro-fiança | Não, mas há prêmio a intermediar | Cobrança do prêmio ao locatário (ou proprietário, conforme pactuado) e repasse à seguradora | Pode gerar comissão de intermediação de seguro para a imobiliária — receita própria, separada da apólice. |
| Cessão fiduciária de quotas de fundo de investimento | Não | Garantia é externa à imobiliária; sinistro aciona o fundo garantidor | Sistema registra referência ao instrumento, não custodia valor. |
| Título de capitalização | Não, tipicamente | Similar à cessão fiduciária | Validar tratamento com a instituição emissora. |

O ponto de arquitetura relevante: **apenas a caução em dinheiro cria, tipicamente, um saldo de terceiros dentro do subledger da imobiliária.** As demais modalidades ainda exigem cadastro, vigência, documentos e alertas de vencimento/renovação, mas não devem aparecer no relatório de "posição de terceiros" (seção 30.3) como saldo em caixa, sob pena de superestimar o passivo de terceiros administrado.

---

# 13. Distribuição de corretagem

Distribuição de corretagem é diferente de folha de pagamento.

Ela deve ser vinculada ao negócio que originou o direito.

## 13.1. Árvore típica

```text
COMISSÃO TOTAL
     │
     ├─ Parceria externa
     │
     └─ Quota da imobiliária
            │
            ├─ Corretor captador
            ├─ Corretor vendedor
            ├─ Líder
            ├─ Coordenador
            └─ Imobiliária
```

---

## 13.2. Critérios possíveis

- percentual da comissão;
- percentual da parcela da imobiliária;
- valor fixo;
- valor por papel;
- faixas;
- bônus;
- mínimo;
- teto;
- residual.

---

## 13.3. Regra residual

É útil permitir:

```text
Corretor captador: 10%
Corretor vendedor: 25%
Gestor: 5%
Imobiliária: residual
```

Assim a imobiliária recebe automaticamente o saldo após os demais participantes.

No lançamento que materializa essa distribuição, o residual da imobiliária não
deve ser tratado como mais um participante selecionável. Apenas corretores e
parceiros com beneficiário real geram obrigação de comissão; o sistema calcula
automaticamente `100% - soma dos participantes`, mostra essa parcela como
retenção da imobiliária e conserva o total efetivo em 100%.

O comando financeiro deve transportar o residual de forma explícita e
idempotente (por exemplo, `commission_retention`, com percentual e valor em
centavos), mas não criar para ele uma `Commission` nem uma linha `comissao`.
Isso evita tanto bloquear uma divisão válida — como 30% + 50% para corretores e
20% para a imobiliária — quanto normalizar indevidamente os 80% dos corretores
para 100% do valor disponível.

---

## 13.4. Estorno e *clawback* de comissão já paga

Um dos cenários mais delicados da distribuição de corretagem é o **negócio que se desfaz depois que a comissão já foi paga** ao corretor, ao parceiro ou a ambos — por distrato, inadimplência do comprador, decisão judicial ou desistência dentro do prazo de arrependimento (seção 6.2).

O sistema precisa suportar a recuperação (*clawback*) sem reescrever o histórico:

```text
Comissão paga ao corretor         R$ 10.000
Negócio desfeito em 30/09
        ↓
Lançamento de estorno da comissão  - R$ 10.000  (novo lançamento, não edição do original)
        ↓
Situação do corretor com a imobiliária: débito de R$ 10.000
        ↓
Política de recuperação (parametrizável):
   Opção 1 → desconto integral na próxima comissão a pagar
   Opção 2 → parcelamento do débito
   Opção 3 → cobrança direta, se o corretor for pessoa jurídica parceira
   Opção 4 → perdão contratualmente previsto (ex.: corretor já cumpriu a obrigação)
```

### Campos mínimos do evento de clawback

- comissão original (referência, nunca apagada);
- motivo do estorno;
- data do fato gerador do estorno;
- valor a recuperar;
- beneficiário devedor;
- política de recuperação aplicada;
- status: pendente, em desconto, parcelado, quitado, perdoado, incobrável.

### Por que isso não é o mesmo que o estorno da seção 23

O estorno genérico (seção 23) corrige um lançamento. O *clawback* de comissão tem uma característica adicional: **o dinheiro já saiu da imobiliária e está na posse de um terceiro** (corretor ou parceiro), então o estorno contábil por si só não recupera caixa — ele apenas registra o direito de crédito da imobiliária contra esse terceiro, que precisa de um plano de cobrança próprio, análogo ao adiantamento descrito na seção 8.4 (Modelo D).

---

# 14. Planos de comissão

Uma estrutura madura possui planos versionados.

## 14.1. Exemplo

```yaml
plano: Venda Residencial 2026
vigencia_inicio: 2026-01-01
vigencia_fim: 2026-12-31

distribuicao:
  captador: 15%
  vendedor: 25%
  gestor: 5%
  imobiliaria: residual

base:
  tipo: comissao_liquida_parcerias

pagamento:
  gatilho: recebimento_da_comissao
  proporcional_ao_recebido: true
```

---

## 14.2. Versionamento

Nunca altere retroativamente a regra de negócio já fechada.

Se a política muda:

```text
Plano 2026 v1 → encerrado
Plano 2026 v2 → vigente
```

Negócios existentes preservam a política aplicável quando contratados, salvo alteração formal.

---

# 15. Parcerias entre imobiliárias e corretores

A Lei nº 6.530/1978 admite associação entre corretor e imobiliária mediante contrato específico e prevê ajuste de critérios de partilha dos resultados da corretagem.

O Código Civil também admite divisão da remuneração entre múltiplos corretores, salvo ajuste em contrário.

## 15.1. Tipos de parceria

- compartilhamento de captação;
- compartilhamento de lead;
- co-brokerage;
- corretor externo;
- imobiliária captadora;
- imobiliária vendedora;
- indicação;
- rede;
- franquia;
- marketplace.

---

## 15.2. Exemplo

```text
Corretagem: R$ 60.000
Parceiro A: 40%
Imobiliária B: 60%
```

Resultado:

```text
Parceiro A: R$ 24.000
Quota B: R$ 36.000
```

Depois a quota B pode ser distribuída internamente:

```text
Corretor B: R$ 18.000
Imobiliária B: R$ 18.000
```

---

## 15.3. Parceria deve ter contrato financeiro

Campos:

- parceiro;
- percentual;
- base;
- tipo de operação;
- território;
- imóvel;
- vigência;
- responsável;
- gatilho de pagamento;
- documento fiscal;
- regras de estorno;
- retenções;
- dados bancários;
- status de compliance.

---

# 16. Royalties, franquias e fundos de marketing

Na franquia, a Lei nº 13.966/2019 exige transparência na Circular de Oferta de Franquia sobre taxas periódicas, bases de cálculo e finalidade.

Isso reforça a necessidade de um motor de royalty auditável.

## 16.1. Bases possíveis

### Receita bruta elegível

```text
Royalty = 6% da receita elegível
```

### Receita líquida de parceiros

```text
Receita de corretagem
- quota de imobiliária parceira
= base
```

### Valor fixo

```text
R$ 3.000/mês
```

### Híbrido

```text
5% ou mínimo de R$ 2.500
```

### Faixas

```text
Até R$ 100 mil: 5%
R$ 100 mil a R$ 300 mil: 4%
Acima de R$ 300 mil: 3%
```

---

## 16.2. O que precisa estar gravado

Nunca grave somente:

```text
Royalty = R$ 8.700
```

Grave:

```text
Competência
Contrato
Base bruta
Exclusões
Base elegível
Percentual
Mínimo
Ajustes
Valor calculado
Versão da regra
```

---

## 16.3. Fundo de marketing

Deve ser separado do royalty quando contratualmente distinto.

Exemplo:

```text
Royalty: 5%
Fundo de marketing: 2%
Tecnologia: R$ 500/mês
```

Isso melhora:

- prestação de contas;
- auditoria;
- DRE;
- conferência contratual.

---

## 16.4. Extrato de royalty

Assim como o repasse ao proprietário exige demonstrativo (seção 11.3), a cobrança de royalty à unidade franqueada deveria produzir um extrato análogo — é comum que redes cobrem royalty apenas com um valor final, o que dificulta a conferência pela unidade e fragiliza a transparência exigida pela Lei de Franquias.

Campos mínimos do extrato de royalty:

```text
Unidade: Imobiliária Exemplo Ltda. — Filial Centro
Competência: agosto/2026

Receita bruta elegível                      R$  90.000
(-) Exclusões contratuais                   R$  10.000
--------------------------------------------------------
Base elegível                               R$  80.000

Royalty (5% da base elegível)               R$   4.000
Fundo de marketing (2% da base elegível)    R$   1.600
Taxa de tecnologia (fixa)                   R$     500
--------------------------------------------------------
Total cobrado da unidade                    R$   6.100

Regra aplicada: Royalty Rede 2026 v1
Vigência da regra: 01/01/2026 a 31/12/2026
```

O extrato deve permitir que a unidade franqueada reconstrua a receita bruta elegível a partir de seus próprios negócios do período — se isso não for possível, o royalty vira uma "caixa-preta" análoga ao antipadrão descrito na seção 47.10, só que na direção franqueadora → franqueado.

---

# 17. Serviços adicionais e receitas acessórias

Uma imobiliária pode possuir ecossistema de serviços.

Exemplos:

- vistoria;
- seguros;
- garantia locatícia;
- fotografia;
- documentação;
- mudança;
- manutenção;
- avaliação;
- correspondente;
- concierge.

Para cada serviço, o sistema precisa definir se a imobiliária:

1. presta o serviço;
2. revende;
3. intermedeia;
4. recebe comissão de indicação;
5. apenas cobra por conta do terceiro.

Essa distinção afeta:

- receita;
- tributação;
- documento fiscal;
- responsabilidade;
- margem.

---

# 18. Waterfall de distribuição financeira

O motor de waterfall é o coração do sistema.

## 18.1. Conceito

Um recebimento é dividido em uma sequência de destinações.

```text
RECEBIMENTO
    ↓
Classificação
    ↓
Parceria
    ↓
Comissão
    ↓
Royalty
    ↓
Taxas
    ↓
Repasses
    ↓
Resultado da imobiliária
```

A ordem depende da operação.

---

## 18.2. Exemplo completo

```text
Corretagem recebida: R$ 100.000

1. Parceiro externo 30%
   = R$ 30.000

2. Base interna
   = R$ 70.000

3. Corretor interno 30% da base interna
   = R$ 21.000

4. Royalty 5% da base definida em contrato
   = R$ 3.500

5. Resultado bruto remanescente
   = R$ 45.500
```

Se o royalty incidir sobre outra base, o resultado muda.

Por isso a ordem precisa fazer parte da regra.

---

## 18.3. Execução algorítmica do waterfall

Para que a ordem seja de fato parte da regra (e não uma sequência implícita no código), o motor de waterfall pode ser modelado como uma lista ordenada de **passos**, cada um consumindo o saldo remanescente do passo anterior:

```text
função executar_waterfall(evento_financeiro, plano_de_regras):
    saldo_remanescente = evento_financeiro.valor_bruto
    resultados = []

    para cada passo em plano_de_regras.passos_ordenados:
        base = calcular_base(passo.tipo_de_base, evento_financeiro, saldo_remanescente)
        valor = aplicar_regra(passo.regra, base)
        valor = aplicar_minimo_e_teto(valor, passo.regra)

        registrar(resultados, passo.beneficiario, valor, passo.regra.versao)
        saldo_remanescente = saldo_remanescente - valor

        se saldo_remanescente < 0:
            levantar_excecao("waterfall gerou saldo negativo — revisar regras")

    resultado_final_imobiliaria = saldo_remanescente
    registrar(resultados, "imobiliaria", resultado_final_imobiliaria, "residual")

    retornar resultados   # cada item auditável individualmente
```

### Propriedades que a implementação real deve garantir

- **Determinismo:** a mesma entrada, com a mesma versão do plano, sempre produz a mesma saída — por isso o plano precisa ser versionado (seção 14.2) e a versão aplicada precisa ficar registrada em cada resultado.
- **Auditabilidade por passo:** cada linha de `resultados` vira um `LedgerEntry` (seção 19) rastreável até a regra que a gerou, não apenas o valor final.
- **Falha explícita, não silenciosa:** um waterfall que "não fecha" (saldo negativo, base indefinida, regra sem vigência para a competência) deve interromper e sinalizar, nunca aproximar ou zerar silenciosamente a diferença.
- **Separação entre cálculo e pagamento:** executar o waterfall apura o direito de cada beneficiário; isso é diferente de pagar — o resultado alimenta o estado `accrued`/`eligible` da máquina de estado da comissão (seção 38.2), não o estado `paid`.

Esse mesmo algoritmo serve, com planos de regra diferentes, tanto para o waterfall de corretagem (seção 13), quanto para o de royalty (seção 16) e para o cálculo de repasse (seção 11.1) — a diferença está inteiramente no plano de regras, não na estrutura do motor.

---

# 19. Ledger financeiro

Um ERP imobiliário robusto deve possuir um **ledger imutável ou fortemente auditável**.

## 19.1. O que é ledger

É o livro de eventos financeiros do sistema.

Cada evento deve possuir:

- identificador;
- origem;
- débito;
- crédito;
- conta;
- contraparte;
- valor;
- moeda;
- competência;
- data;
- referência;
- status;
- usuário/sistema originador;
- versão.

---

## 19.2. Exemplo: recebimento de aluguel

Locatário paga R$ 5.000.

Taxa de administração: R$ 500.

Lógica gerencial simplificada:

```text
D Banco                               5.000
C Obrigação com proprietário          4.500
C Receita de administração              500
```

Depois:

```text
D Obrigação com proprietário          4.500
C Banco                               4.500
```

A contabilidade oficial deve validar o plano e a apresentação aplicáveis.

---

## 19.3. Subledgers

É recomendável separar:

- proprietário;
- corretor;
- parceiro;
- contrato;
- imóvel;
- cliente;
- fornecedor;
- franquia.

Assim o razão financeiro consegue responder:

> Por que devemos R$ 37.420 ao proprietário X?

---

# 20. Contas a receber

Recebível é o direito esperado de receber determinado valor.

## 20.1. Tipos

- aluguel;
- corretagem;
- administração;
- serviço;
- reembolso;
- multa;
- acordo;
- cobrança extraordinária.

---

## 20.2. Status

```text
RASCUNHO
ABERTO
PARCIALMENTE PAGO
PAGO
VENCIDO
EM NEGOCIAÇÃO
RENEGOCIADO
CANCELADO
BAIXADO
```

---

## 20.3. Baixa

A baixa deve informar:

- valor pago;
- desconto;
- juros;
- multa;
- abatimento;
- forma de pagamento;
- data;
- transação bancária;
- saldo restante.

---

# 21. Contas a pagar

Tipos comuns:

- repasse proprietário;
- comissão corretor;
- parceiro;
- royalty;
- fornecedor;
- tributo;
- reembolso;
- restituição.

## 21.1. Fluxo recomendado

```text
GERADO
↓
VALIDADO
↓
APROVADO
↓
AGENDADO
↓
PAGO
↓
CONCILIADO
```

---

# 22. Conciliação bancária

Conciliação é o processo de provar que o financeiro do sistema corresponde ao banco.

## 22.1. Regra fundamental

```text
Pagamento registrado
≠
Pagamento conciliado
```

Só depois da confirmação bancária deve existir status definitivo de liquidação, conforme arquitetura adotada.

---

## 22.2. Matching

O sistema pode casar por:

- identificador Pix;
- nosso número;
- linha digitável;
- end-to-end ID;
- valor;
- data;
- CPF/CNPJ;
- identificador interno;
- referência bancária.

---

## 22.3. Exceções

- valor recebido diferente;
- duplicidade;
- Pix sem identificação;
- chargeback;
- tarifa bancária;
- transferência agrupada;
- pagamento parcial;
- pagamento em nome de terceiro.

---

## 22.4. Particularidades do Pix na conciliação

Como o Pix é hoje o meio dominante de recebimento de aluguel e comissão no Brasil, a conciliação deve tratar seus identificadores como cidadãos de primeira classe, e não como um caso especial do "boleto":

| Identificador | Uso na conciliação |
|---|---|
| `endToEndId` | Chave primária de conciliação de uma transação Pix específica — deve ser único no ledger (seção 2.6). |
| `txid` | Identificador da cobrança (quando gerada via Pix Cobrança/QR Code dinâmico) — liga a cobrança emitida ao pagamento recebido. |
| Identificador de recorrência (Pix Automático) | Liga múltiplos pagamentos futuros à mesma autorização (seção 9.5); permite distinguir cancelamento da recorrência de uma simples falha pontual. |
| CPF/CNPJ do pagador | Útil quando o `txid` não foi usado (Pix avulso, chave manual) — mas não deve ser o único critério, pois um mesmo pagador pode ter múltiplos contratos. |

### Casos de exceção específicos do Pix

- **Pix recebido sem `txid`** (o locatário pagou por chave, não pela cobrança emitida): exige matching por valor + data + pagador, com revisão humana quando ambíguo.
- **Devolução de Pix (MED — Mecanismo Especial de Devolução):** deve gerar um evento de estorno específico, distinto de um estorno solicitado pela própria imobiliária, pois é iniciado pelo arranjo de pagamentos.
- **Recorrência do Pix Automático recusada por saldo insuficiente:** deve alimentar o mesmo fluxo de inadimplência da seção 24, e não ficar apenas como "pagamento pendente" sem causa registrada.

---

# 23. Estornos, devoluções e ajustes

## 23.1. Estorno

Reverte um lançamento anterior.

## 23.2. Ajuste

Corrige uma diferença sem excluir histórico.

## 23.3. Devolução

Representa saída financeira para restituição.

---

## 23.4. Regra

Nunca:

```text
editar R$ 5.000 para R$ 4.500
```

Preferir:

```text
Original: + R$ 5.000
Ajuste:   - R$   500
Saldo:      R$ 4.500
```

---

# 24. Inadimplência, juros, multas e acordos

O módulo precisa separar principal e acréscimos.

Exemplo:

```text
Aluguel       R$ 4.000
Multa         R$   400
Juros         R$    80
Total         R$ 4.480
```

Cada componente possui beneficiário e regra de distribuição.

---

## 24.1. Acordo

Ao renegociar:

```text
Dívida original
↓
Composição
↓
Descontos
↓
Novo principal
↓
Parcelamento
↓
Novos recebíveis
```

A dívida original não deve desaparecer.

Ela deve ficar vinculada ao acordo.

---

## 24.2. Recuperação

Indicadores:

- inadimplência nominal;
- inadimplência financeira;
- recuperação;
- aging;
- atraso médio;
- taxa de acordos;
- quebra de acordos.

---

## 24.3. Especificação do cálculo de multa e juros de mora

O sistema não deve tratar "multa" e "juros" como dois campos livres preenchidos manualmente. Cada um tem natureza jurídica e forma de cálculo distintas, e é comum confundi-los:

| Componente | Natureza | Base de cálculo usual | Observação jurídica |
|---|---|---|---|
| Multa moratória (cláusula penal) | Penalidade contratual pelo atraso | Percentual fixo sobre o valor em atraso (prática de mercado comum: até 10%) | O Código Civil (art. 413) permite ao juiz **reduzir equitativamente** a cláusula penal manifestamente excessiva; não há, na Lei do Inquilinato, um teto legal específico para multa de aluguel residencial — o percentual é o que foi pactuado, sujeito a esse controle judicial. |
| Juros de mora | Compensação pelo tempo de atraso | Percentual ao mês, pro rata die, sobre o saldo em atraso (prática de mercado comum: próxima de 1% a.m.) | Na ausência de taxa convencionada, aplica-se a taxa legal de mora do art. 406 do Código Civil. |
| Multa de condomínio (quando repassada) | Penalidade específica de condomínio, não de aluguel | — | **Não confundir com a multa do aluguel:** o Código Civil (art. 1.336, §1º) limita a multa por atraso de cota condominial a 2%, salvo deliberação em contrário da assembleia dentro dos limites legais. Se a imobiliária repassa cobrança de condomínio ao locatário, esse teto pertence ao condomínio, não ao contrato de locação. |

### Regra de cálculo pro rata

```text
Aluguel em atraso:        R$ 4.000
Dias de atraso:           12
Multa (10%, incidência única, não pro rata): R$ 400
Juros (1% a.m. = 0,0333%/dia × 12 dias):      R$  16
Total de acréscimos:                          R$ 416
```

A multa tipicamente incide uma única vez sobre o valor em atraso (não é diária), enquanto os juros são calculados pro rata pelo tempo decorrido. O sistema deve manter essas duas lógicas de cálculo separadas e nunca aplicar a fórmula de uma ao campo da outra.

> Os percentuais de mercado citados acima (10% de multa, 1% a.m. de juros) são práticas comuns, não valores legalmente obrigatórios para locação residencial — devem ser parametrizados por contrato (seção 2.5) e revisados com o time jurídico, especialmente à luz do art. 413 do Código Civil.

---

# 25. Manutenção, despesas e reembolsos

O sistema precisa saber:

- quem solicitou;
- quem autorizou;
- quem é responsável pelo custo;
- limite de autorização;
- fornecedor;
- orçamento;
- nota;
- forma de pagamento;
- se descontará do repasse.

---

## 25.1. Exemplo

```text
Reparo: R$ 800
Responsável: proprietário
```

Fluxo:

```text
Ordem de manutenção
↓
Aprovação
↓
Execução
↓
Contas a pagar fornecedor
↓
Débito na conta do proprietário
↓
Redução do próximo repasse
```

---

## 25.2. Reserva de caixa do proprietário

Pode existir contratualmente uma reserva mínima.

Exemplo:

```text
Reserva operacional: R$ 1.000
```

O sistema deve diferenciar:

- saldo disponível;
- saldo reservado;
- saldo bloqueado.

---

# 26. Reajustes, renovações e rescisões

Esses eventos geram efeitos financeiros.

## 26.1. Reajuste

Altera:

- aluguel;
- comissão, se calculada sobre o aluguel vigente;
- taxa, se vinculada à base;
- projeção financeira.

### Índices de reajuste

A Lei do Inquilinato exige intervalo mínimo de 12 meses entre reajustes e que o índice aplicável esteja definido em contrato — não existe índice legalmente obrigatório. Os mais usados no mercado brasileiro, e que o sistema deve suportar como opções parametrizáveis (nunca hardcoded):

| Índice | Órgão calculador | Uso típico |
|---|---|---|
| IGP-M | FGV | Historicamente o mais usado em locação residencial e comercial; sujeito a maior volatilidade. |
| IPCA | IBGE | Índice oficial de inflação ao consumidor; ganhou espaço após períodos de forte oscilação do IGP-M. |
| INPC | IBGE | Usado com menos frequência; maior estabilidade relativa. |
| IGP-DI | FGV | Variante do IGP-M com metodologia de coleta diferente. |
| IVAR | FGV | Índice mais recente, focado especificamente na variação de valores de novos contratos de aluguel residencial; ainda pouco usado frente ao IGP-M/IPCA, mas previsto contratualmente em número crescente de contratos. |

O sistema deve armazenar, por contrato: índice pactuado, data-base (aniversário do contrato), último reajuste aplicado e próxima data elegível — e nunca aplicar reajuste antes de decorridos os 12 meses, exceto por aditivo formal assinado pelas partes.

### Revisão judicial de aluguel

A Lei do Inquilinato (art. 19) permite que, decorridos três anos sem acordo sobre o valor do aluguel, qualquer das partes peça revisão judicial para ajustá-lo ao valor de mercado. Isso é distinto do reajuste anual por índice: o reajuste é automático e contratual; a revisão é uma via excepcional, judicial, para recompor uma defasagem que o índice contratual não corrigiu adequadamente. O sistema deve permitir registrar uma ação revisional como evento próprio, sem confundi-la com um reajuste ordinário.

---

## 26.2. Renovação

Pode gerar:

- nova taxa;
- intermediação;
- comissão;
- custo documental.

Somente se previsto e juridicamente aplicável.

---

## 26.3. Rescisão

Pode gerar:

- multa;
- proporcionalidade;
- saldo;
- reparos;
- retenções;
- caução;
- devoluções;
- comissão final.

---

# 27. Competência, caixa e reconhecimento

Um dashboard financeiro deve permitir duas visões.

## Competência

Mostra desempenho econômico no período.

## Caixa

Mostra dinheiro efetivamente movimentado.

Exemplo:

```text
Corretagem fechada em julho: R$ 100 mil
Recebida em agosto: R$ 100 mil
```

Dependendo da política contábil e do contrato:

```text
Competência econômica ≠ entrada de caixa
```

---

# 28. Principal versus agente

O CPC 47 estabelece avaliação entre principal e agente quando outra parte participa do fornecimento de bens ou serviços ao cliente.

Em termos simplificados:

- **principal:** controla o bem ou serviço antes de transferi-lo ao cliente;
- **agente:** organiza para que outro forneça o bem ou serviço.

Quando atua como agente, a receita tende a refletir a taxa ou comissão a que a entidade tem direito pela intermediação, conforme a aplicação contábil da norma.

Isso é particularmente relevante para:

- parceiros;
- seguros;
- serviços terceirizados;
- marketplaces;
- franquias;
- comissões compartilhadas.

---

## 28.1. Indicadores de controle usados na avaliação

O CPC 47/IFRS 15 não pede uma decisão binária arbitrária: ele orienta a análise por indicadores de **controle** sobre o bem ou serviço antes da transferência ao cliente. Os indicadores mais usados na prática contábil, de forma simplificada, incluem se a entidade:

1. é a **principal responsável** por entregar o que foi prometido ao cliente (ex.: quem o cliente aciona se algo der errado?);
2. assume **risco de estoque ou de execução** antes ou depois da transferência (ex.: quem responde se o serviço não for prestado a contento?);
3. tem **discricionariedade para definir o preço** cobrado do cliente final;
4. tem **exposição a risco de crédito** pelo valor total da operação, e não apenas pela sua comissão;
5. recebe remuneração **estruturada como comissão** (percentual fixo sobre o valor da transação), o que é um indicativo — não uma prova isolada — de atuação como agente.

Nenhum indicador isolado é decisivo; a análise é do conjunto, aplicada ao contrato e à operação concretos. O papel do sistema não é decidir a classificação contábil — é **preservar os dados brutos** (valor total transacionado, parcela de terceiros, parcela própria, papel contratual de cada parte) para que essa análise possa ser feita e refeita pela contabilidade sem depender de reconstrução manual.

---

## 28.2. Por que isso importa na prática

O fato de R$ 100 mil entrarem na conta bancária da imobiliária **não prova** que sua receita contábil é R$ 100 mil.

A conclusão exige análise contratual e contábil — e pode até mudar ao longo do tempo, se o contrato ou o modelo operacional mudar, sem que o dado bruto precise ser diferente.

---

# 29. Plano de contas gerencial

## 29.1. Receitas

```text
1. Receita de intermediação
   1.1 Compra e venda
   1.2 Locação
   1.3 Lançamentos

2. Receita de administração
   2.1 Administração residencial
   2.2 Administração comercial

3. Serviços
   3.1 Vistoria
   3.2 Documentação
   3.3 Avaliação
   3.4 Outros
```

---

## 29.2. Custos diretamente vinculados

```text
4. Custos diretos
   4.1 Comissões
   4.2 Parcerias
   4.3 Royalties
   4.4 Taxas de rede
   4.5 Fornecedores diretamente relacionados
```

---

## 29.3. Despesas operacionais

```text
5. Despesas operacionais
   5.1 Pessoal
   5.2 Marketing
   5.3 Portais
   5.4 Tecnologia
   5.5 Escritório
   5.6 Jurídico
   5.7 Contabilidade
   5.8 Serviços bancários
```

---

## 29.4. Passivos de terceiros

```text
6. Passivos de terceiros (não integram o resultado da imobiliária)
   6.1 Proprietários a repassar
   6.2 Corretores a pagar
   6.3 Parceiros a pagar
   6.4 Cauções
   6.5 Fornecedores (pagos por conta de terceiros)
   6.6 Tributos a recolher por conta de terceiros
   6.7 Outros valores transitórios
```

A codificação acima é **gerencial e sugerida**, não uma exigência normativa. O objetivo é permitir que cada `LedgerEntry` (seção 37) referencie um `account_code` estável, independentemente de reorganizações posteriores do plano de contas — e que a classe 6 nunca seja somada à receita ou ao resultado da imobiliária nos relatórios gerenciais (ela é, por definição, dinheiro de terceiros — seção 2.2).

---

# 30. DRE, fluxo de caixa e posição financeira

## 30.1. DRE gerencial

```text
Receita de corretagem
+ Receita de administração
+ Serviços
--------------------------------
Receita operacional
- Comissões
- Parcerias
- Royalties
--------------------------------
Margem de contribuição
- Marketing
- Pessoal
- Tecnologia
- Estrutura
--------------------------------
Resultado operacional
```

---

## 30.2. Fluxo de caixa

Separar:

- operacional próprio;
- valores de terceiros;
- investimentos;
- financiamentos.

Uma imobiliária saudável não deve usar valores pertencentes a proprietários como fonte de capital de giro.

---

## 30.3. Posição de terceiros

Relatório essencial:

```text
Saldo bancário
(-) valores de proprietários
(-) cauções
(-) comissões
(-) parceiros
(-) fornecedores
--------------------------------
Caixa economicamente livre
```

---

# 31. Fiscal, tributário e Reforma Tributária

A configuração tributária depende de:

- natureza jurídica;
- regime;
- município;
- atividade;
- estrutura contratual;
- natureza do serviço;
- momento da operação.

O sistema deve evitar regras tributárias rígidas.

---

## 31.1. CNAEs relevantes

Segundo a classificação CNAE/CONCLA:

- **6821-8/01:** corretagem na compra e venda e avaliação de imóveis;
- **6821-8/02:** corretagem no aluguel de imóveis;
- **6822-6/00:** gestão e administração da propriedade imobiliária.

A configuração concreta do CNPJ deve ser validada com contador.

---

## 31.2. Reforma Tributária em 2026

O Brasil está em fase de transição do novo modelo de tributação do consumo, instituído pela Emenda Constitucional nº 132/2023 e regulamentado principalmente pela Lei Complementar nº 214/2025. Como o cronograma é público e escalonado até 2033, um sistema construído agora deve ser projetado para acompanhar mudanças de alíquota e de mecanismo de cobrança **sem alteração de código**, apenas de parâmetro.

### Cronograma de referência (sujeito a regulamentação infralegal adicional)

| Período | O que muda | Relevância para a imobiliária |
|---|---|---|
| 2026 (fase de testes) | CBS e IBS aparecem nos documentos fiscais eletrônicos com alíquotas simbólicas (referência amplamente reportada: 0,9% CBS + 0,1% IBS), compensáveis com PIS/COFINS; ICMS, ISS, PIS, COFINS e IPI continuam plenamente vigentes. A partir de agosto de 2026, o preenchimento correto dos campos de CBS/IBS na NF-e/NFS-e deixa de ser tolerante a erro. | Emissão de documento fiscal (seção 31.3) precisa contemplar os novos campos mesmo sem cobrança efetiva adicional. |
| 2027 | Extinção de PIS e COFINS; CBS passa a incidir em alíquota plena; início de teste facultativo do *split payment* (seção 31.4), inicialmente para operações entre empresas e meios de pagamento selecionados (Pix, boleto, TED). | Serviços de intermediação/administração prestados a pessoas jurídicas podem ser os primeiros a conviver com retenção automática do tributo na liquidação. |
| 2029–2032 | Transição gradual de ICMS e ISS para o IBS. | Impacto indireto (tributos municipais sobre serviço, como o ISS, migrando progressivamente). |
| 2033 | Sistema definitivo; extinção de ICMS e ISS. | Consolidação do modelo. |

Por isso um sistema desenvolvido agora deve tratar tributo como objeto parametrizado, nunca como constante:

```text
Tributo
Regime
Alíquota
Base
Redução
Crédito
Município
Competência inicial
Competência final
Referência normativa/versão da regra
```

Não deve existir código como:

```javascript
const TAXA = 0.06
```

espalhado pelo produto.

---

## 31.3. Documento fiscal

O sistema financeiro deve possuir um objeto próprio para documento fiscal.

Campos:

- emissor;
- tomador;
- serviço;
- base;
- tributos;
- competência;
- número;
- status;
- cancelamento;
- vínculo com receita;
- integração municipal/nacional aplicável.

---

## 31.4. *Split payment* e arquitetura financeira

O mecanismo de *split payment*, previsto nos arts. 31 a 35 da Lei Complementar nº 214/2025 e detalhado por regulamentação infralegal ao longo de 2026, é a mudança da Reforma Tributária com maior impacto potencial sobre a arquitetura descrita neste compêndio.

### O que é

No momento da liquidação financeira de uma operação (Pix, boleto, TED e, depois, outros meios), o próprio sistema de pagamentos segrega automaticamente a parcela de CBS/IBS devida e a direciona ao Fisco — o beneficiário final recebe apenas o valor líquido do tributo, em vez de recolher o tributo depois, com o dinheiro já em caixa.

### Por que isso importa especificamente para uma imobiliária

O waterfall descrito na seção 18 já lida com a ideia de que "o valor recebido não é integralmente da imobiliária" — ele é dividido entre proprietário, corretor, parceiro, franqueadora e a própria imobiliária. O *split payment* adiciona **mais um beneficiário automático e não negociável a esse waterfall: o Fisco**, e o faz na origem, antes mesmo de o valor líquido chegar à conta.

```text
WATERFALL ATUAL (seção 18)
Recebimento bruto
   → parceria → comissão → royalty → repasse → resultado

WATERFALL COM SPLIT PAYMENT ATIVO (a partir de 2027, conforme cronograma)
Recebimento bruto
   → tributo segregado automaticamente na liquidação (CBS/IBS)
   → valor líquido chega à conta da imobiliária
   → parceria → comissão → royalty → repasse → resultado
```

### Implicações de produto

- **Fluxo de caixa:** a imobiliária deixa de reter temporariamente o valor do tributo até o recolhimento — o chamado "capital de giro tributário" tende a desaparecer nas operações em escopo, o que deve ser considerado no planejamento de caixa (seção 30.2), especialmente porque comissões e repasses são hoje calculados sobre o valor bruto recebido.
- **Base de cálculo de comissão e repasse:** será preciso decidir — com apoio contábil e jurídico — se planos de comissão (seção 14) e regras de administração (seção 8.1) devem incidir sobre o valor bruto ou líquido de tributo, e ajustar a parametrização de acordo, sem reescrever o motor de regras.
- **Conciliação:** o extrato bancário passa a poder mostrar um valor líquido de tributo já na entrada, exigindo que a conciliação (seção 22) reconheça esse novo componente do lançamento em vez de tratá-lo como divergência.
- **Fase atual:** em 2026, o *split payment* ainda está em fase de teste operacional restrita, sem ativação geral nas operações das empresas — não há ação obrigatória imediata além de acompanhar a regulamentação, mas o modelo de dados (seção 37) já deve reservar espaço para um componente de tributo segregado por lançamento, para não exigir uma reescrita estrutural quando a obrigatoriedade avançar.

> Este é o tópico regulatório mais sujeito a mudança neste compêndio. Trate o cronograma acima como direção, não como data-limite operacional — acompanhe as publicações do Comitê Gestor do IBS e da Receita Federal antes de qualquer implementação.

---

# 32. DIMOB e obrigações imobiliárias

A DIMOB — Declaração de Informações sobre Atividades Imobiliárias — é uma obrigação relevante para empresas do setor.

Segundo a Receita Federal, nela são informadas, entre outras:

- operações de intermediação de aquisições e alienações;
- pagamentos decorrentes de locação;
- sublocação;
- intermediação de locação.

Isso significa que o sistema deve preservar dados estruturados durante todo o ano.

## 32.1. Campos que não podem ser reconstruídos manualmente em fevereiro

- partes;
- CPF/CNPJ;
- imóvel;
- contrato;
- valores mensais;
- rendimento bruto;
- comissão;
- datas;
- participação em parceria.

---

## 32.2. Parcerias

Há orientação da Receita Federal para operações em que duas sociedades imobiliárias atuam conjuntamente, com informações proporcionais à participação estabelecida no contrato de intermediação.

Isso reforça a necessidade de guardar a participação contratual individualmente.

---

## 32.3. Prazo e penalidades

A DIMOB é entregue anualmente e sempre reporta o **ano-calendário anterior** — a declaração transmitida em determinado ano descreve as operações do ano imediatamente anterior, nunca do ano corrente.

| Item | Regra geral |
|---|---|
| Prazo de entrega | Até o último dia útil de fevereiro do ano seguinte ao ano-calendário declarado. |
| Penalidade por atraso — pessoa jurídica (regra geral) | Multa mensal por mês-calendário ou fração de atraso, com valor diferenciado para empresas em início de atividade, imunes, isentas, do lucro presumido ou do Simples Nacional, conforme o art. 57 da Medida Provisória nº 2.158-35. |
| Penalidade por atraso — demais pessoas jurídicas | Valor mensal superior ao da faixa anterior, pelas mesmas regras. |
| Penalidade — pessoa física obrigada | Valor mensal específico, tipicamente inferior ao das pessoas jurídicas. |
| Retificação | Admitida por meio de declaração retificadora, substituindo integralmente a anterior. |

> Os valores exatos de multa e o programa gerador vigente mudam de tempo em tempo — confirme sempre na página oficial da Receita Federal sobre a DIMOB antes de operacionalizar penalidades no produto ou orientar clientes.

O ponto de arquitetura relevante é o mesmo da seção 32.1: como a declaração de fevereiro descreve o ano inteiro anterior, qualquer lacuna de dado estruturado durante o ano (contrato sem CPF/CNPJ da contraparte, participação de parceria não registrada, rendimento não vinculado ao imóvel correto) só é descoberta tarde demais para ser corrigida com facilidade — a qualidade do dado precisa ser garantida no momento do evento, não na apuração anual.

---

# 33. Prevenção à lavagem de dinheiro

O setor imobiliário possui obrigações relacionadas à prevenção à lavagem de dinheiro (PLD/FT).

Corretores de imóveis e empresas de promoção imobiliária ou de compra e venda de imóveis estão listados como sujeitos obrigados pelo art. 9º, inciso X, da Lei nº 9.613/1998, e o COFECI regulamenta o cumprimento dessa obrigação por meio da Resolução-COFECI nº 1.336/2014.

Uma arquitetura financeira moderna deve suportar:

- identificação de clientes;
- registros de operações;
- histórico;
- documentação;
- alertas;
- trilha de decisão;
- evidências;
- comunicação conforme obrigação aplicável;
- declaração de não ocorrência quando exigida.

---

## 33.1. Alertas operacionais possíveis

Sem transformar o produto em um sistema autônomo de acusação, podem existir indicadores:

- pagamentos de terceiros sem relação evidente;
- fracionamento incomum;
- valores incompatíveis;
- múltiplas devoluções;
- troca frequente de beneficiário;
- pagamentos em excesso;
- origem de recursos não identificada.

Alertas devem gerar revisão humana e seguir política de compliance.

---

## 33.2. Rotina anual de comunicação

A Resolução-COFECI nº 1.336/2014 estabelece uma rotina anual que o produto pode apoiar operacionalmente:

| Obrigação | Janela | Canal |
|---|---|---|
| Comunicação de Não Ocorrência | 1º a 31 de janeiro de cada ano, referente ao ano civil anterior | Site do COFECI |
| Comunicação de Operação Suspeita (COS) | Até 24 horas da operação ou proposta suspeita | COAF, conforme critérios da Resolução COFECI nº 1.336/2014 e normas do COAF aplicáveis |
| Registro de transações em espécie de valor elevado | Conforme regulamentação do COAF vigente à época da operação | Registro interno e, quando aplicável, comunicação ao COAF |

Pontos de especificação relevantes para o produto:

- se **nenhuma** operação ou proposta suspeita ocorreu no ano civil, a comunicação de não ocorrência ainda é obrigatória dentro da janela de janeiro — "nada a declarar" não dispensa a declaração;
- comunicações feitas de boa-fé ao COAF têm proteção de confidencialidade e não geram, por si só, responsabilização do declarante — mas o sistema não deve prometer sigilo absoluto em qualquer circunstância, pois isso depende do enquadramento legal de cada caso;
- o sistema deve manter um calendário de compliance (análogo ao de fechamento mensal, seção 44) que sinalize a janela de janeiro com antecedência, junto com a lista de alertas do período (seção 33.1) pendentes de revisão.

> A regulamentação específica de PLD/FT do setor pode ser revisada pelo COFECI/COAF; confirme sempre a resolução vigente antes de codificar prazos ou thresholds como regra fixa.

---

# 34. LGPD e dados financeiros

A operação imobiliária trata dados pessoais de:

- proprietários;
- locatários;
- compradores;
- vendedores;
- fiadores;
- corretores;
- representantes.

A LGPD se aplica ao tratamento realizado por pessoas jurídicas privadas nas hipóteses legais pertinentes.

## 34.1. Princípios de produto

- minimização;
- finalidade;
- controle de acesso;
- rastreabilidade;
- retenção;
- segurança;
- segregação.

---

## 34.2. Dados sensíveis operacionalmente

Mesmo quando não enquadrados juridicamente como “dados pessoais sensíveis” na definição legal, informações como:

- renda;
- dados bancários;
- documentos;
- score;
- histórico de pagamento;

merecem controles elevados de segurança.

---

# 35. Governança e segregação de funções

Uma pessoa não deveria controlar sozinha todas as etapas críticas.

Exemplo:

```text
Usuário A cria fornecedor
Usuário B aprova despesa
Usuário C libera pagamento
Sistema concilia
```

---

## 35.1. Eventos de alto risco

- alteração de conta bancária;
- pagamento manual;
- estorno;
- desconto elevado;
- mudança de beneficiário;
- bloqueio de repasse;
- antecipação;
- alteração de comissão;
- cancelamento após pagamento.

Esses eventos devem gerar log reforçado.

---

# 36. Perfis de acesso e alçadas

Visão simplificada:

| Perfil | Permissões |
|---|---|
| Corretor | visualizar própria comissão |
| Gestor | aprovar comissão |
| Financeiro | preparar pagamento |
| Tesouraria | executar pagamento |
| Administrador | configurar regras |
| Auditor | leitura completa |
| Contabilidade | exportação contábil |

---

## 36.1. Matriz de permissões por recurso

A visão simplificada acima esconde a distinção mais importante para segregação de funções (seção 35): **quem pode preparar** uma ação não deveria, na maioria dos casos, ser a mesma pessoa que **aprova** ou **executa** a mesma ação. A matriz abaixo especifica isso por recurso:

| Perfil | Comissão | Repasse | Pagamento manual | Cadastro bancário de terceiro | Regras e planos | Estorno / clawback | Trilha de auditoria |
|---|---|---|---|---|---|---|---|
| Corretor | Ler (própria) | — | — | — | — | Solicitar | — |
| Gestor | Ler (equipe) + Aprovar | Aprovar | — | Ler | Ler | Aprovar | Ler (equipe) |
| Financeiro | Ler | Preparar | Preparar | Atualizar (com trilha reforçada) | Ler | Preparar | Ler |
| Tesouraria | Ler | Executar | Executar | Ler | — | Executar | Ler |
| Administrador | Ler total | Ler total | — | Ler total | Criar / editar / versionar | — | Ler total |
| Auditor | Ler total | Ler total | Ler total | Ler total | Ler total | Ler total | Ler total |
| Contabilidade | Ler total (exportação) | Ler total (exportação) | Ler total (exportação) | — | Ler | Ler total | Ler total |

Regra de leitura da matriz: nenhum perfil isolado reúne "preparar + aprovar + executar" para os recursos de maior risco (repasse, pagamento manual, cadastro bancário, estorno) — essa separação em pelo menos três papéis é o que torna a fraude ou o erro unilateral operacionalmente mais difícil, não apenas uma política escrita.

---

## 36.2. Alçada financeira

```text
Até R$ 1.000 → aprovação simples
R$ 1.000 a R$ 10.000 → gestor
Acima de R$ 10.000 → dupla aprovação
```

Valores são exemplos e devem ser parametrizados.

A alçada deve ser combinada com a matriz de 36.1: um valor acima do teto não deve apenas exigir "mais um clique" da mesma pessoa — deve exigir um segundo perfil distinto na cadeia de aprovação.

---

# 37. Modelo de dados

## 37.1. Entidades principais

```text
Party
Property
Business
Contract
Receivable
Charge
ChargeItem
ManagedBill
ManagedExpense
Payment
Allocation
Payable
Payout
Commission
CommissionPlan
Partnership
RoyaltyRule
LedgerEntry
BankAccount
BankTransaction
Reconciliation
FiscalDocument
OwnerStatement
Settlement
Adjustment
AuditEvent
```

---

## 37.2. Relação conceitual

```text
Property
   ↓
Contract
   ↓
Financial Event
   ↓
Receivable
   ↓
Payment
   ↓
Allocation
   ├── Revenue
   ├── Owner Payable
   ├── Commission Payable
   ├── Partner Payable
   └── Royalty Payable
```

---

## 37.3. Campos essenciais de um lançamento

```text
id
company_id
branch_id
contract_id
business_id
property_id
party_id
economic_owner_id
event_type
account_code
competence_date
due_date
payment_date
amount
currency
direction
status
source
parent_entry_id
bank_transaction_id
created_by
created_at
reversed_entry_id
```

---

## 37.4. Especificação de campos por entidade

As seções 37.1 a 37.3 definem **quais** entidades existem e **quais nomes de campo** aparecem. Esta subseção especifica **tipo, obrigatoriedade e significado**, para as entidades mais centrais — o nível de detalhe necessário para efetivamente implementar, e não apenas desenhar, o modelo.

Os exemplos usam um **caso-guia único**, reaproveitado no restante do documento (e detalhado de ponta a ponta na seção 53) para que os valores sejam rastreáveis entre seções: imóvel na Rua das Palmeiras, 245, apto 62, São Paulo/SP; proprietária Marisa Andrade Ferreira; locatário Pedro Henrique Lima Costa; corretor responsável pela administração Rafael Souza Martins; aluguel R$ 5.000; taxa de administração 8%; condomínio R$ 700 e IPTU R$ 300 sob responsabilidade econômica da proprietária, pagos pela imobiliária (Modelo A, seção 8.4); competência agosto/2026 — os mesmos números já usados nas seções 8.3, 8.4, 10.1, 11.1, 11.3 e no Cenário H (seção 45).

### `Receivable` (recebível)

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `id` | UUID | sim | Identificador único. |
| `company_id` | UUID | sim | CNPJ operante, para arquitetura multi-empresa/multi-filial. |
| `contract_id` | UUID | sim | Contrato de origem. |
| `property_id` | UUID | sim | Imóvel relacionado. |
| `payer_party_id` | UUID | sim | Quem deve pagar (ex.: locatário). |
| `economic_owner_id` | UUID | sim | Dono econômico do valor esperado (ex.: proprietário, para o componente aluguel). |
| `receivable_type` | enum | sim | `aluguel`, `corretagem`, `administracao`, `servico`, `reembolso`, `multa`, `acordo`, `extraordinaria`. |
| `competence_date` | date | sim | Competência econômica (seção 2.3). |
| `due_date` | date | sim | Vencimento. |
| `gross_amount` | decimal(12,2) | sim | Soma dos `ChargeItem` vinculados. |
| `currency` | string(3) | sim | Default `BRL`. |
| `status` | enum | sim | Ver máquina de estado (seção 38.1). |
| `items` | array&lt;ChargeItem&gt; | sim | Ver seção 9 (cobrança por itens). |
| `idempotency_key` | string | não | Ver seção 2.6, quando o recebível se origina de evento externo. |

### `ChargeItem` (item da cobrança)

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `id` | UUID | sim | Identificador único. |
| `receivable_id` | UUID | sim | Recebível ao qual pertence. |
| `component` | enum | sim | `aluguel`, `condominio`, `iptu`, `agua`, `seguro`, `multa`, `juros`, `outro`. |
| `amount` | decimal(12,2) | sim | Valor do item. |
| `economic_owner_id` | UUID | sim | Pode divergir do `economic_owner_id` do recebível (ex.: condomínio pertence a destinação distinta do aluguel). |
| `settlement_mode` | enum | sim | `liquidacao_direta`, `reembolso`, `compensacao`, `arrecadacao` (seção 9.4). |
| `managed_bill_id` | UUID | não | Referência à conta administrada (seção 8.5), quando aplicável. |

### `Allocation` (alocação de um pagamento)

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `id` | UUID | sim | Identificador único. |
| `payment_id` | UUID | sim | Pagamento de origem. |
| `charge_item_id` | UUID | sim | Item da cobrança sendo quitado. |
| `amount` | decimal(12,2) | sim | Valor alocado a este item (suporta pagamento parcial — seção 9.1). |
| `allocation_type` | enum | sim | `revenue`, `owner_payable`, `commission_payable`, `partner_payable`, `royalty_payable`, `tax_withheld`. |
| `beneficiary_party_id` | UUID | sim | Quem tem direito a este valor. |
| `rule_version_id` | UUID | sim | Versão da regra aplicada (seção 14.2) — nunca implícita. |

### `Commission` (comissão)

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `id` | UUID | sim | Identificador único. |
| `business_id` | UUID | sim | Negócio de origem (seção 6.1). |
| `plan_id` | UUID | sim | `CommissionPlan` aplicado, com versão (seção 14). |
| `beneficiary_party_id` | UUID | sim | Corretor, parceiro ou imobiliária. |
| `beneficiary_role` | enum | sim | `captador`, `vendedor`, `gestor`, `parceiro_externo`, `imobiliaria`. |
| `base_amount` | decimal(12,2) | sim | Base sobre a qual o percentual incide. |
| `percentage_applied` | decimal(5,2) | não | Nulo quando o valor é fixo, não percentual. |
| `calculated_amount` | decimal(12,2) | sim | Resultado do waterfall (seção 18.3). |
| `status` | enum | sim | Ver máquina de estado (seção 38.2). |
| `clawback_reference_id` | UUID | não | Preenchido apenas se esta comissão foi objeto de estorno/*clawback* (seção 13.4). |

### `OwnerStatement` (demonstrativo do proprietário)

| Campo | Tipo | Obrigatório | Descrição |
|---|---|---|---|
| `id` | UUID | sim | Identificador único. |
| `owner_party_id` | UUID | sim | Proprietário. |
| `property_id` | UUID | sim | Imóvel (ou lista, se consolidado — seção 10.3). |
| `competence_month` | string (`YYYY-MM`) | sim | Competência do demonstrativo. |
| `gross_rent_received` | decimal(12,2) | sim | Valor bruto recebido no período. |
| `deductions` | array&lt;{type, amount, reference_id}&gt; | sim | Cada dedução (administração, contas pagas, manutenção) com referência ao lançamento de origem. |
| `net_amount_transferred` | decimal(12,2) | sim | Valor líquido repassado. |
| `transfer_date` | date | não | Preenchido quando o repasse é executado. |
| `transfer_bank_transaction_id` | UUID | não | Referência à transação bancária conciliada (seção 22). |

### Exemplo estruturado (caso-guia, competência agosto/2026)

```json
{
  "receivable": {
    "id": "rcv_2026-08_plm245",
    "contract_id": "ctr_plm245",
    "property_id": "prop_plm245",
    "payer_party_id": "party_pedro_lima",
    "economic_owner_id": "party_marisa_ferreira",
    "receivable_type": "aluguel",
    "competence_date": "2026-08-01",
    "due_date": "2026-08-10",
    "gross_amount": 6000.00,
    "currency": "BRL",
    "status": "paid",
    "items": [
      { "component": "aluguel",     "amount": 5000.00, "settlement_mode": "arrecadacao" },
      { "component": "condominio",  "amount": 700.00,  "settlement_mode": "liquidacao_direta" },
      { "component": "iptu",        "amount": 300.00,  "settlement_mode": "liquidacao_direta" }
    ]
  },
  "allocations": [
    { "charge_item": "aluguel",    "amount": 4600.00, "allocation_type": "owner_payable",      "beneficiary_party_id": "party_marisa_ferreira" },
    { "charge_item": "aluguel",    "amount": 400.00,  "allocation_type": "revenue",             "beneficiary_party_id": "imobiliaria_estrela" },
    { "charge_item": "condominio", "amount": 700.00,  "allocation_type": "owner_payable",       "beneficiary_party_id": "party_marisa_ferreira" },
    { "charge_item": "iptu",       "amount": 300.00,  "allocation_type": "owner_payable",       "beneficiary_party_id": "party_marisa_ferreira" }
  ]
}
```

Note que os R$ 700 (condomínio) e R$ 300 (IPTU) permanecem classificados como `owner_payable` mesmo após arrecadados — eles só mudam de status quando a conta a pagar correspondente (`ManagedBill`) é efetivamente liquidada, conforme a máquina de estado da seção 38.4. O JSON acima é o retrato estrutural exato do demonstrativo em texto já apresentado na seção 11.3.

---

# 38. Máquinas de estado

Estados são essenciais para evitar ambiguidades.

## 38.1. Recebível

```text
draft
open
partially_paid
paid
overdue
renegotiated
cancelled
written_off
```

## 38.2. Comissão

```text
estimated
accrued
eligible
approved
scheduled
paid
reversed
```

## 38.3. Repasse

```text
pending
calculating
blocked
ready
approved
scheduled
paid
reconciled
reversed
```

## 38.4. Conta administrada

```text
scheduled
received
validated
reserved
approved
scheduled_for_payment
paid
reconciled
overdue
cancelled
reimbursed
```

Uma conta pode ser marcada como `reimbursed` quando o proprietário suportou temporariamente o custo e o locatário posteriormente reembolsou o valor.

Na linha de base implementada, a reversão de um pagamento não cria um estado
terminal que impediria nova tentativa. Ela registra o evento auditável
`payment_reversed` e executa a transição compensatória:

```text
paid ────────────┐
                 ├─ payment_reversed → approved → paid
reconciled ──────┘
```

O retorno a `approved` preserva a aprovação original, arquiva a tentativa
anterior e recompõe a reserva. Anular a obrigação é uma decisão diferente:
depois do estorno, usa-se o cancelamento explícito, que libera a reserva apenas
enquanto o repasse de origem ainda permite essa correção.

## 38.5. Conciliação

```text
unmatched
suggested
matched
confirmed
exception
```

---

# 39. Integrações financeiras

## 39.1. Banco

- extrato;
- Pix;
- boleto;
- transferência;
- webhooks;
- arquivos de retorno;
- API.

## 39.2. PSP

Pode ajudar em:

- cobranças;
- Pix;
- boleto;
- split, quando suportado e juridicamente adequado;
- conciliação.

A imobiliária deve validar o perímetro regulatório e preferir infraestrutura financeira autorizada quando a operação exigir serviços regulados.

---

## 39.3. Contabilidade

Exportação:

- plano de contas;
- centros de custo;
- históricos;
- débitos/créditos;
- fornecedores;
- clientes;
- competência;
- documentos.

---

## 39.4. Fiscal

- emissão;
- consulta;
- cancelamento;
- eventos;
- exportação.

---

# 40. Automação operacional

O objetivo não é automatizar cegamente pagamentos.

É automatizar o que pode ser provado.

## 40.1. Automação segura

```text
Pagamento confirmado
↓
Conciliação automática
↓
Aplicação das regras
↓
Cálculo do repasse
↓
Validações
↓
Liberação conforme alçada
```

---

## 40.2. Bloqueios automáticos

Exemplos:

- conta bancária alterada recentemente;
- contrato suspenso;
- saldo insuficiente;
- disputa;
- ordem judicial;
- documento expirado;
- divergência cadastral;
- repasse superior ao saldo econômico.

---

# 41. Relatórios e demonstrativos

## Proprietário

- extrato;
- demonstrativo mensal;
- repasse;
- despesas;
- carteira;
- inadimplência.

## Corretor

- comissão esperada;
- comissão elegível;
- paga;
- pendente;
- estornada.

## Gestão

- DRE;
- fluxo de caixa;
- valores de terceiros;
- aging;
- inadimplência;
- receita recorrente;
- margem.

## Financeiro

- conciliação;
- pagamentos pendentes;
- exceções;
- saldos.

---

# 42. Indicadores financeiros e operacionais

## Receita

- receita de corretagem;
- receita de administração;
- receita por unidade;
- receita por corretor;
- receita por imóvel;
- receita recorrente mensal.

## Margem

```text
Receita
- comissão
- parceria
- royalty
- custo direto
= margem de contribuição
```

## Administração

- imóveis administrados;
- aluguel sob gestão;
- taxa média;
- receita por contrato;
- churn de proprietários.

## Tesouraria

- saldo de terceiros;
- saldo livre;
- prazo médio de repasse;
- pagamentos pendentes;
- conciliação automática.

## Inadimplência

- overdue;
- aging;
- percentual de contratos;
- valor;
- recuperação.

---

# 43. Rotina diária, semanal e mensal

## Diariamente

- importar banco;
- conciliar;
- identificar não conciliados;
- processar recebimentos;
- liberar repasses;
- pagar compromissos;
- revisar exceções.

## Semanalmente

- aging;
- saldo de terceiros;
- comissões;
- inadimplência;
- divergências;
- pagamentos falhos.

## Mensalmente

- fechamento;
- DRE;
- conciliação total;
- extratos;
- royalties;
- tributos;
- documentos fiscais;
- relatórios contábeis.

---

# 44. Fechamento financeiro mensal

Checklist conceitual:

1. Fechar recebimentos.
2. Conciliar bancos.
3. Resolver transações sem identificação.
4. Apurar taxas.
5. Apurar comissões.
6. Apurar parcerias.
7. Apurar royalties.
8. Processar repasses.
9. Validar cauções.
10. Apurar contas a pagar.
11. Emitir documentos fiscais.
12. Exportar contabilidade.
13. Fechar competência.
14. Gerar DRE.
15. Congelar período.

---

## 44.1. Período fechado

Após fechamento:

- alteração direta proibida;
- correção por ajuste;
- reabertura somente com permissão especial.

---

# 45. Cenários completos

## Cenário A — venda com parceria

```text
Valor imóvel: R$ 1.200.000
Corretagem: 5%
Comissão: R$ 60.000

Parceiro: 40%
Imobiliária: 60%
```

Distribuição:

```text
Parceiro              24.000
Quota imobiliária     36.000
```

Dentro da imobiliária:

```text
Corretor 50% da quota      18.000
Imobiliária                 18.000
```

O ledger mantém todas as camadas.

---

## Cenário B — locação com administração

```text
Aluguel: 5.000
Administração: 8%
```

Recebimento:

```text
Banco                         +5.000
Receita administração           400
Proprietário a repassar        4.600
```

Repasse:

```text
Banco                         -4.600
Passivo proprietário          -4.600
```

---

## Cenário C — manutenção

```text
Aluguel recebido: 5.000
Administração: 400
Manutenção: 600
```

Repasse:

```text
5.000 - 400 - 600
= 4.000
```

---

## Cenário D — royalty

```text
Receita elegível: 80.000
Royalty: 5%
Fundo marketing: 2%
```

```text
Royalty: 4.000
Marketing: 1.600
```

---

## Cenário E — locatário paga parcialmente

```text
Cobrança: 6.000
Pagamento: 4.000
```

O sistema:

1. registra pagamento;
2. executa regra de apropriação;
3. mantém saldo aberto;
4. calcula atraso sobre saldo aplicável;
5. atualiza repasse de acordo com o efetivamente recebido.

---

## Cenário F — dois proprietários

```text
Aluguel líquido: R$ 8.000

Proprietário A: 60%
Proprietário B: 40%
```

```text
A: R$ 4.800
B: R$ 3.200
```

Cada um possui subledger e repasse.

---

## Cenário G — comissão paga antes de receber

Se a imobiliária paga comissão antes do recebimento do cliente, isso é uma antecipação financeira.

O sistema deve mostrar:

```text
Comissão apurada: 10.000
Recebida do cliente: 0
Paga ao corretor: 10.000

Exposição de caixa: -10.000
```

Não esconder esse risco.

---

## Cenário H — imobiliária desconta e paga condomínio e IPTU

```text
Aluguel recebido:          R$ 5.000
Administração:             R$   400
Condomínio:                R$   700
IPTU:                      R$   300
```

No recebimento:

```text
R$ 5.000
├─ R$ 400 → receita de administração
├─ R$ 700 → reserva condomínio
├─ R$ 300 → reserva IPTU
└─ R$ 3.600 → disponível ao proprietário
```

Depois:

```text
Conta a pagar condomínio   R$ 700 → paga e conciliada
Conta a pagar IPTU         R$ 300 → paga e conciliada
Repasse proprietário     R$ 3.600 → pago e conciliado
```

O extrato do proprietário mostra os três destinos e seus comprovantes.

---

## Cenário I — água é paga pela imobiliária e reembolsada pelo locatário

A água vence antes do aluguel:

```text
Água: R$ 180
Responsável econômico: locatário
Pagador operacional: imobiliária
Fonte temporária: saldo do proprietário
```

Etapa 1:

```text
Conta do proprietário
- R$ 180 → adiantamento temporário para água
```

Etapa 2:

```text
Imobiliária paga concessionária
R$ 180
```

Etapa 3:

A próxima cobrança do locatário inclui:

```text
Reembolso água: R$ 180
```

Quando recebido:

```text
+ R$ 180 → conta do proprietário
```

O sistema encerra o ciclo de reembolso.

---

## Cenário J — conta vence sem saldo suficiente

```text
Saldo proprietário:      R$ 250
Condomínio a pagar:      R$ 800
Déficit:                 R$ 550
```

A obrigação não deve ser simplesmente paga com caixa próprio sem registro.

Fluxo:

```text
Conta validada
↓
Saldo insuficiente
↓
Bloqueio / exceção
↓
Solicitação de aporte OU uso de reserva
↓
Se houver adiantamento da imobiliária:
   crédito a recuperar do proprietário = R$ 550
↓
Pagamento
↓
Compensação em repasses futuros
```

---

# 46. Exceções e casos especiais

O produto precisa prever:

- múltiplos proprietários;
- espólio;
- troca de proprietário;
- cessão do contrato;
- pagamento por terceiro;
- pagamento em duplicidade;
- saldo negativo do proprietário;
- contrato encerrado com dívida;
- comissão contestada;
- parceiro sem documentação;
- repasse bloqueado;
- conta bancária encerrada;
- falha de pagamento;
- valor não identificado;
- pagamento em espécie, quando admitido e conforme controles;
- imóvel vendido durante locação;
- carteira transferida entre unidades.

---

# 47. Antipadrões

## 47.1. Tratar todos os recebimentos como receita

Erro grave.

## 47.2. Calcular repasse em planilha paralela

Perde rastreabilidade.

## 47.3. Apagar lançamento

Destrói auditoria.

## 47.4. Alterar comissão retroativamente

Cria conflito e inconsistência.

## 47.5. Misturar saldo do proprietário com caixa operacional

Cria risco financeiro.

## 47.6. Usar apenas “pago/não pago”

É insuficiente.

## 47.7. Não separar competência de caixa

Distorce resultado.

## 47.8. Não versionar contratos e regras

Impossibilita reconstruir o passado.

## 47.9. Royalty hardcoded

Torna qualquer mudança contratual um problema técnico.

## 47.10. Repasse sem demonstrativo

Transforma o financeiro em caixa-preta.

---

# 48. Arquitetura recomendada de produto

Uma arquitetura moderna pode ser organizada em domínios.

```text
┌──────────────────────────────────────────┐
│ CRM / NEGÓCIOS                           │
└───────────────────┬──────────────────────┘
                    ↓
┌──────────────────────────────────────────┐
│ CONTRATOS                                │
└───────────────────┬──────────────────────┘
                    ↓
┌──────────────────────────────────────────┐
│ MOTOR DE EVENTOS FINANCEIROS             │
└───────┬──────────┬───────────┬───────────┘
        ↓          ↓           ↓
 Recebíveis    Comissões    Repasses
        │          │           │
        └──────────┼───────────┘
                   ↓
┌──────────────────────────────────────────┐
│ LEDGER                                   │
└───────────────────┬──────────────────────┘
                    ↓
┌──────────────────────────────────────────┐
│ TESOURARIA / PAGAMENTOS / COBRANÇAS      │
└───────────────────┬──────────────────────┘
                    ↓
┌──────────────────────────────────────────┐
│ CONCILIAÇÃO                              │
└──────────────┬───────────────┬───────────┘
               ↓               ↓
            Fiscal         Contabilidade
               ↓               ↓
        Relatórios / BI / Auditoria
```

---

## 48.1. Motor de regras

Tipos:

```text
CommissionRule
AdministrationFeeRule
PartnershipRule
RoyaltyRule
RepasseRule
PenaltyRule
TaxRule
```

Todos devem ter:

- vigência;
- prioridade;
- versão;
- condição;
- base;
- resultado;
- histórico.

---

# 49. Roadmap de implantação

## Fase 1 — Fundamentos

- contratos;
- recebíveis;
- pagamentos;
- ledger;
- repasses;
- taxa de administração;
- conciliação.

## Fase 2 — Comercial

- corretagem;
- comissão;
- parceria;
- planos;
- estornos.

## Fase 3 — Administração avançada

- despesas;
- manutenção;
- caução;
- múltiplos proprietários;
- inadimplência;
- acordos.

## Fase 4 — Governança

- alçadas;
- auditoria;
- fechamento;
- LGPD;
- compliance.

## Fase 5 — Fiscal e inteligência

- documentos;
- contabilidade;
- DIMOB;
- BI;
- previsão de caixa;
- anomalias.

---

# 50. Checklist de controles

## Recebimentos

- [ ] Toda entrada possui origem identificada.
- [ ] Todo pagamento está vinculado a recebível ou exceção.
- [ ] Pagamentos parciais são suportados.
- [ ] Pagamentos duplicados são detectados.

## Proprietários

- [ ] Existe conta corrente individual.
- [ ] Saldo disponível é separado de saldo reservado.
- [ ] Contas administradas possuem responsável econômico definido.
- [ ] Obrigações futuras podem reservar saldo antes do repasse.
- [ ] Pagamento de água, IPTU, condomínio e similares possui comprovante.
- [ ] Reembolsos entre locatário e proprietário são rastreáveis.
- [ ] Repasse possui demonstrativo.
- [ ] Alteração bancária gera controle adicional.

## Corretagem

- [ ] Comissão possui negócio de origem.
- [ ] Plano é versionado.
- [ ] Existe gatilho de elegibilidade.
- [ ] Estorno é suportado.

## Parcerias

- [ ] Existe contrato/regra.
- [ ] Base de cálculo está registrada.
- [ ] Participação é auditável.
- [ ] Documento fiscal é controlado.

## Royalties

- [ ] Base está definida.
- [ ] Exclusões estão definidas.
- [ ] Competência está definida.
- [ ] Fundo de marketing é separado quando aplicável.

## Bancos

- [ ] Conciliação diária.
- [ ] Transações não identificadas são tratadas.
- [ ] Saldos de terceiros são monitorados.
- [ ] Não há baixa apenas por ação manual sem evidência.

## Governança

- [ ] Trilhas de auditoria.
- [ ] Alçadas.
- [ ] Segregação de funções.
- [ ] Fechamento mensal.
- [ ] Ajustes após fechamento são controlados.

---

# 51. Glossário

**Aging**  
Distribuição dos valores vencidos por faixas de atraso.

**Alocação**  
Distribuição de um pagamento entre componentes ou beneficiários.

**Comissão**  
Remuneração relacionada à intermediação.

**Competência**  
Período econômico ao qual um evento pertence.

**Conciliação**  
Correspondência entre o registro financeiro interno e a movimentação externa.

**Conta corrente do proprietário**  
Subledger que mostra créditos, débitos e repasses de cada proprietário.

**Ledger**  
Registro estruturado e auditável dos eventos financeiros.

**Payable**  
Obrigação a pagar.

**Payout**  
Execução financeira de um pagamento ou repasse.

**Receivable**  
Direito de receber.

**Repasse**  
Transferência de valor economicamente devido a terceiro.

**Royalty**  
Remuneração periódica prevista em franquia/licenciamento/rede conforme contrato.

**Settlement**  
Liquidação de uma obrigação financeira.

**Split**  
Divisão de determinado recebimento ou direito econômico entre beneficiários.

**Subledger**  
Razão auxiliar por entidade, contrato ou beneficiário.

**Waterfall**  
Sequência ordenada de regras de distribuição financeira.

---

# 52. Referências normativas e técnicas

As referências abaixo foram consultadas para a elaboração deste compêndio. A legislação e a regulamentação podem ser alteradas; valide a versão vigente no momento da utilização.

## Profissão e corretagem

**Lei nº 6.530/1978 — regulamentação da profissão de Corretor de Imóveis**  
https://www.planalto.gov.br/ccivil_03/leis/l6530.htm

**Código Civil — Lei nº 10.406/2002, arts. 722 a 729 — corretagem**  
https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm

## Locação

**Lei nº 8.245/1991 — Lei do Inquilinato**  
https://www.planalto.gov.br/ccivil_03/leis/l8245.htm

Pontos especialmente relevantes:

- art. 22: obrigações do locador, incluindo taxas de administração e intermediação;
- art. 23: obrigações do locatário;
- arts. 37 e 38: garantias e caução;
- art. 43: cobranças vedadas.

## Franquias e royalties

**Lei nº 13.966/2019 — Lei de Franquias**  
https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2019/lei/l13966.htm

## Contabilidade

**CPC 47 — Receita de Contrato com Cliente / IFRS 15**  
Material oficial disponibilizado pelo Comitê de Pronunciamentos Contábeis e órgãos reguladores.

Tema relevante: avaliação de principal versus agente.

## CNAE

**CONCLA/IBGE — CNAE 6821-8/01**  
Corretagem na compra e venda e avaliação de imóveis.

**CONCLA/IBGE — CNAE 6821-8/02**  
Corretagem no aluguel de imóveis.

**CONCLA/IBGE — CNAE 6822-6/00**  
Gestão e administração da propriedade imobiliária.

https://concla.ibge.gov.br/

## DIMOB

**Receita Federal — Declaração de Informações sobre Atividades Imobiliárias**  
https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/declaracoes-e-demonstrativos/dimob

## Reforma Tributária do Consumo

**Receita Federal — Reforma Tributária do Consumo**  
https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/reforma-tributaria-do-consumo

**Lei Complementar nº 214/2025**  
Marco legal do IBS, CBS e Imposto Seletivo.

## Prevenção à lavagem de dinheiro

**COFECI — informações COAF e Resolução-COFECI nº 1.336/2014**  
https://www.cofeci.gov.br/informacoes-coaf

## Proteção de dados

**Lei nº 13.709/2018 — LGPD**  
https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm

---

# 53. Estudo de caso integrado de ponta a ponta

Este estudo conecta, em um único fluxo rastreável, os conceitos distribuídos ao longo do compêndio: cobrança por itens (seção 9), conta corrente do proprietário (seção 10), repasse (seção 11), waterfall (seção 18), ledger (seção 19), contas administradas (seções 8.5 e 38.4) e demonstrativo (seção 11.3). Ele reutiliza o **caso-guia** definido na seção 37.4, com os mesmos valores, para que cada número possa ser rastreado até sua origem.

## 53.1. Premissas do caso-guia

| Atributo | Valor |
|---|---|
| Imóvel | Rua das Palmeiras, 245, apto 62, São Paulo/SP |
| Proprietária | Marisa Andrade Ferreira (`party_marisa_ferreira`) |
| Locatário | Pedro Henrique Lima Costa (`party_pedro_lima`) |
| Corretor responsável pela administração | Rafael Souza Martins |
| Imobiliária (CNPJ operante) | Imobiliária Estrela (`imobiliaria_estrela`) |
| Contrato | `ctr_plm245` |
| Aluguel | R$ 5.000,00 |
| Taxa de administração | 8% = R$ 400,00 |
| Condomínio | R$ 700,00 — responsabilidade econômica da proprietária (Modelo A, seção 8.4) |
| IPTU | R$ 300,00 — responsabilidade econômica da proprietária (Modelo A, seção 8.4) |
| Competência | agosto/2026 (vencimento 10/08/2026) |

Como a proprietária é a responsável econômica pelo condomínio e pelo IPTU, mas a imobiliária centraliza a arrecadação e o pagamento desses encargos, eles aparecem como itens da cobrança mensal ao locatário (modelo itemizado, seção 37.4). O locatário paga, portanto, R$ 6.000,00 no total, e não apenas o aluguel. Economicamente, o resultado para a proprietária é o mesmo do Modelo A da seção 8.4 — ela suporta R$ 1.000,00 de encargos — mas, por terem sido arrecadados como itens próprios, esses R$ 1.000,00 não são descontados do aluguel antes do repasse, como ocorreria no demonstrativo simplificado da seção 11.3.

## 53.2. Configuração do contrato e das regras

No fechamento, o sistema registra:

- o contrato de locação `ctr_plm245`, com aluguel de R$ 5.000,00, vencimento no dia 10 e vigência a partir de 01/08/2026;
- a regra de administração de 8% sobre o aluguel, com vigência para a competência agosto/2026 (regra parametrizada, seção 2.5);
- a classificação econômica dos encargos: condomínio e IPTU como responsabilidade da proprietária, sob o Modelo A (seção 8.4);
- os itens de condomínio (R$ 700,00) e IPTU (R$ 300,00), com titular econômico
  e modo de liquidação próprios. Na linha de base atual, o `ManagedBill` usa a
  descrição do item como credor e o vencimento da cobrança como vencimento da
  obrigação; credor e vencimento próprios por item ainda são arquitetura-alvo.
  O `ManagedBill` concreto nasce quando o pagamento integral torna real a
  reserva; a configuração do contrato não antecipa uma obrigação ainda não
  arrecadada.

Na arquitetura-alvo, taxa e responsabilidade econômica vêm integralmente de
regras versionadas. Na linha de base atual, a taxa de 8% é configurável, mas o
gerador de locação ainda usa uma política de compatibilidade que classifica
condomínio e IPTU como responsabilidade da proprietária e liquidação direta.
Tornar os modelos A–D configuráveis por contrato permanece no roadmap
(antipadrão da seção 47).

## 53.3. Geração da cobrança mensal

Na competência agosto/2026, a rotina de cobrança (seção 40) gera o recebível `rcv_2026-08_plm245`, com três itens:

```text
Recebível: rcv_2026-08_plm245 (gross R$ 6.000,00, venc. 10/08/2026)
├─ aluguel      R$ 5.000,00  settlement_mode = arrecadacao
├─ condominio   R$   700,00  settlement_mode = liquidacao_direta
└─ iptu         R$   300,00  settlement_mode = liquidacao_direta
```

Cada item carrega o `economic_owner_id` da proprietária (seção 37.4). O `settlement_mode` distingue o destino do valor: o aluguel é **arrecadado** para a proprietária; o condomínio e o IPTU são **liquidados diretamente** pela imobiliária junto ao credor. A geração é idempotente (seção 2.6), de modo que repetir a rotina não duplica o recebível.

## 53.4. Pagamento e alocação (waterfall)

Em 10/08/2026, Pedro paga R$ 6.000,00. O pagamento (`Payment`, seção 20) dispara a alocação via waterfall (seção 18):

```text
Pagamento: R$ 6.000,00
├─ aluguel      R$ 4.600,00 → owner_payable      → Marisa Andrade Ferreira
├─ aluguel      R$   400,00 → revenue             → Imobiliária Estrela
├─ condominio   R$   700,00 → owner_payable      → Marisa Andrade Ferreira
└─ iptu         R$   300,00 → owner_payable      → Marisa Andrade Ferreira
```

Para este caso de administração de locação, o waterfall é simples: classificação por item + taxa de administração. Em um negócio de compra e venda, a mesma estrutura de passos ordenados incluiria também parceria, comissão e royalty (seção 18.2), com a diferença concentrada inteiramente no plano de regras — nunca na estrutura do motor.

Cada alocação (`Allocation`, seção 37.4) registra o beneficiário, o tipo (`owner_payable`/`revenue`/…) e a **versão da regra** aplicada, tornando-a auditável individualmente (seção 18.3).

## 53.5. Lançamentos no ledger

Na linha de base atual, o recebimento alocado, os pagamentos das contas
administradas e o repasse ao proprietário produzem as seguintes entradas
imutáveis no ledger de partidas dobradas (seção 19):

```text
1. Recebimento do locatário
   Débito:  Caixa/Banco                        R$ 6.000,00
   Crédito: Receita de administração            R$   400,00
   Crédito: Obrigação da proprietária           R$ 5.600,00

2. Pagamento do condomínio (conta administrada)
   Débito:  Obrigação da proprietária           R$   700,00
   Crédito: Caixa/Banco                        R$   700,00

3. Pagamento do IPTU (conta administrada)
   Débito:  Obrigação da proprietária           R$   300,00
   Crédito: Caixa/Banco                        R$   300,00

4. Repasse líquido à proprietária
   Débito:  Obrigação da proprietária           R$ 4.600,00
   Crédito: Caixa/Banco                        R$ 4.600,00
```

Depois dos dois encargos, o journal carrega obrigação de R$ 4.600,00 e caixa
líquido de R$ 5.000,00. `OwnerTransfer.Process` liquida exatamente o valor
disponível — não os R$ 5.600,00 totais originalmente destinados à proprietária
— e persiste a mudança de estado e o quarto lançamento na mesma transação. O
resultado final é obrigação `owner_payable` zero e caixa líquido de R$ 400,00,
igual à receita da imobiliária.

O lançamento do repasse usa `source_event_id` determinístico por tenant e
transfer, `operation_id` igual ao `transfer_id` e registra `transfer_id` e
beneficiário em cada perna. Uma repetição exata valida a entrada canônica e não
publica novo histórico ou evento. Isso ainda representa confirmação manual da
saída: sem `BankTransaction`, referência externa ou matching, o lançamento não
é apresentado como conciliado. Qualquer reversão posterior deve ocorrer por
novo lançamento, nunca por edição do original (seção 23).

## 53.6. Liquidação das contas administradas

Na arquitetura-alvo, as contas de condomínio e IPTU seguem a máquina de estado
da seção 38.4; a linha de base atual começa em `reserved`:

```text
scheduled → received → validated → reserved → approved → paid → reconciled
```

Quando o banco ou o credor devolve um pagamento já registrado, a linha de base
executa `paid|reconciled → payment_reversed → approved`: compensa o journal,
restaura a reserva e conserva a tentativa anterior antes de aceitar uma nova
referência de pagamento.

A imobiliária arrecada os R$ 1.000,00 junto com o aluguel, os mantém como `owner_payable` (não como receita), paga o condomínio e o IPTU e registra cada pagamento como `reconciled` apenas após a confirmação junto ao credor. Enquanto não pagos, os valores permanecem **reservados** no subledger da proprietária — nunca como receita da imobiliária (seção 3).

## 53.7. Repasse e demonstrativo do proprietário

Na arquitetura-alvo, o demonstrativo da proprietária (`OwnerStatement`, seção
37.4) consolida a competência com a itemização completa abaixo:

```text
Imóvel: Rua das Palmeiras, 245, apto 62
Competência: agosto/2026

Aluguel recebido                       R$ 5.000,00
(-) Taxa de administração (8%)         R$   400,00
Aluguel líquido                        R$ 4.600,00
(+) Condomínio arrecadado              R$   700,00
(+) IPTU arrecadado                    R$   300,00
Total destinado à proprietária         R$ 5.600,00
(-) Condomínio pago                    R$   700,00
(-) IPTU pago                          R$   300,00
-----------------------------------------------
Repasse líquido                        R$ 4.600,00
```

Na linha de base atual, o `OwnerStatement` expõe os agregados do repasse e os
bolsões autoritativos do `OwnerBalance`, enquanto o painel de contas
administradas mostra cada `ManagedBill`. A incorporação de condomínio/IPTU
pagos como linhas do demonstrativo consolidado ainda é um recorte futuro; a
tabela acima não deve ser interpretada como a apresentação já disponível.

O repasse líquido de R$ 4.600,00 reflete o fato de condomínio e IPTU terem sido arrecadados como itens próprios. Caso o contrato os descontasse do aluguel (demonstrativo simplificado da seção 11.3), o repasse líquido seria R$ 3.600,00 — a diferença é apenas de apresentação, não de resultado econômico para a proprietária.

## 53.8. Resultado da imobiliária (DRE)

Na competência agosto/2026, a imobiliária reconhece como receita própria somente a taxa de administração:

```text
Receita de administração     R$ 400,00
(-) Custos/despesas diretas  R$   0,00
Resultado da imobiliária     R$ 400,00
```

Os R$ 5.600,00 destinados à proprietária e os R$ 1.000,00 de encargos não transitam como receita da imobiliária — são dinheiro de terceiros administrado (seções 3 e 30). Se houvesse repartição interna da taxa com o corretor responsável (Rafael), ela entraria pelo plano de comissão (seção 14), gerando lançamento de despesa de comissão e, por consequência, um resultado menor.

## 53.9. Obrigações acessórias e rastreabilidade

- **DIMOB (seção 32):** a operação de locação alimenta a declaração — imóvel, proprietária, locatário e valor mensal de aluguel — sem afetar o resultado financeiro da imobiliária.
- **Rastreabilidade (seção 19):** o recebimento de R$ 6.000,00 pode ser
  reconstruído por `Payment → Allocation → LedgerEntry`; as mesmas alocações
  chegam à criação e ao cálculo do `OwnerTransfer`, e o pagamento pode seguir
  por `OwnerTransfer → LedgerEntry` de liquidação usando `transfer_id`,
  `operation_id` e `source_event_id`. A ausência de referência bancária ainda
  impede chamar esse último lançamento de conciliação externa.
- **Auditoria (seção 35):** no recebimento, as alocações preservam origem e
  versão da regra; no pagamento de `ManagedBill`, o journal é correlacionado
  por `managed_bill_id` e o ator permanece no histórico da obrigação. A trilha
  combinada é append-only e nenhum valor é alterado retroativamente.

---

# 54. Linha de base de implementação

Esta seção distingue a arquitetura-alvo do que está efetivamente materializado
no produto. O compêndio permanece a referência normativa; a implementação é
entregue por recortes verticais que precisam conservar centavos e produzir a
mesma explicação em cobrança, ledger, repasse, demonstrativo e relatórios.

## 54.1. Titularidade econômica implementada em 20/08/2026

O primeiro recorte fecha `ChargeItem → Payment → Allocation → LedgerEntry →
OwnerBalance → OwnerTransfer → DRE` para cobranças de locação itemizadas:

- todo novo item de aluguel recorrente recebe identidade determinística,
  `economic_owner_id`, `settlement_mode` e `rule_version_id`;
- cada pagamento da cobrança itemizada é distribuído por
  `proportional_v1`, inclusive em pagamentos parciais, com critério de maior
  resto para conservar exatamente os centavos;
- a taxa de administração incide somente sobre `rental_base`; condomínio e
  IPTU não compõem a base, e uma taxa já cobrada como item próprio não é retida
  novamente;
- cada alocação registra item, pagamento, beneficiário, tipo econômico e versão
  de regra, e gera uma perna rastreável no journal imutável;
- o repasse deriva das alocações: `arrecadacao` e `reembolso` ficam disponíveis,
  enquanto `liquidacao_direta` e `compensacao` ficam reservados;
- a DRE soma somente alocações `revenue`; o fluxo de caixa continua mostrando o
  recebimento bruto;
- API e interface preservam e exibem titularidade, modo de liquidação, regra,
  pagamentos, alocações e os bolsões autoritativos do proprietário.

O caso-guia da seção 53 é o teste de aceite do recorte:

| Medida | Valor esperado |
|---|---:|
| Caixa recebido | R$ 6.000,00 |
| Receita de administração | R$ 400,00 |
| Obrigação total do proprietário | R$ 5.600,00 |
| Reservado para condomínio e IPTU | R$ 1.000,00 |
| Disponível e transferível | R$ 4.600,00 |

O pagamento e seus efeitos são persistidos na mesma transação PostgreSQL. O
`payment_id` e o `source_event_id` do journal tornam o retry idempotente: repetir
o comando não adiciona caixa, alocação, lançamento ou repasse.

## 54.2. Contas administradas implementadas em 20/08/2026

O segundo recorte vertical materializa cada item de `liquidacao_direta` ou
`compensacao`, pertencente economicamente ao proprietário, como um
`ManagedBill` normalizado assim que a cobrança é integralmente paga. A conta
recorrente configurada (`UtilityAccount`) e a obrigação concreta continuam
entidades diferentes.

O recorte implementado cobre:

- identidade única por tenant, repasse de origem e item da cobrança, com FKs
  compostas que impedem vínculos entre tenants;
- estados `RESERVED → APPROVED → PAID → RECONCILED`, com cancelamento permitido
  apenas em `RESERVED` ou `APPROVED` e enquanto o repasse de origem permanece
  `PENDING`;
- reversão de `PAID` ou `RECONCILED` para `APPROVED` por tentativa de pagamento
  append-only: a tentativa arquiva referências, atores, datas e conciliação;
  o journal exato recebe lançamento espelhado e o pagamento anterior nunca é
  reescrito; um índice único por tenant e `reversal_of` impede dois espelhos,
  ainda que writers privilegiados concorram com IDs de comando diferentes, e
  uma constraint diferida impede confirmar `REVERSED` sem um único espelho no
  commit;
- compare-and-swap por `version`, histórico append-only, comprovante opcional
  no pagamento, referência de conciliação e motivo de cancelamento, RLS por
  tenant e ausência de operação de exclusão no ciclo normal;
- segregação mínima: o usuário que aprovou não pode registrar o pagamento e o
  usuário que pagou não pode estornar a própria tentativa; o estorno exige a
  permissão de alta confiança usada em aprovações de transferência;
- pagamento com referência obrigatória e comprovante opcional, gerando o
  lançamento `débito owner_payable ↔ crédito cash`, rastreado por
  `managed_bill_id`;
- conciliação manual da obrigação e do lançamento exato que registrou seu
  pagamento; `PAID` não é apresentado como `RECONCILED`;
- consumo/liberação como movimentos imutáveis no `OwnerTransfer`. Reprocessar o
  pagamento da cobrança com a mesma base recompõe essa base e reaplica os
  movimentos, sem ressuscitar uma reserva já paga ou cancelada; se a base
  econômica divergir depois de um movimento, o processamento falha fechado;
- restauração compensatória pareada à tentativa: o estorno devolve o valor aos
  bolsões total e reservado; uma nova tentativa o consome novamente, e nenhum
  par `consume_reserved/restore_reserved` pode ser repetido ou trocado;
- falha fechada sem unidade transacional, com autoria e timestamp integrantes
  da identidade de retry; no banco, pernas nulas, valor fora de `int64`,
  `DELETE` não delimitado e `TRUNCATE` do journal são rejeitados;
- API tenant-scoped para listar, consultar, aprovar, pagar, conciliar, estornar
  e cancelar, e painel operacional separado da configuração de contas
  recorrentes.

No caso-guia, pagar primeiro o condomínio de R$ 700,00 produz:

| Bolsão do proprietário | Antes | Depois |
|---|---:|---:|
| Total a pagar | R$ 5.600,00 | R$ 4.900,00 |
| Reservado | R$ 1.000,00 | R$ 300,00 |
| Disponível | R$ 4.600,00 | R$ 4.600,00 |

O pagamento do IPTU consome os R$ 300,00 restantes e deixa total/disponível em
R$ 4.600,00, sem alterar o valor transferível. Cancelar uma obrigação antes do
pagamento reduz somente o reservado e libera o mesmo valor para o disponível.
Os snapshots de bolsões só são exibidos quando `coverage_complete=true`; isso
evita apresentar como autoritativo um subledger parcialmente materializado.

Este recorte começa em `RESERVED`. Os estados normativos anteriores
`scheduled → received → validated`, a importação/leitura de boletos, a ligação
automática com `UtilityAccount` e a alçada por faixa de valor permanecem fora
dele. A reversão aqui é operacional e manual; não equivale a refund de PSP nem
a conciliação bancária automática.

## 54.3. Baixa do repasse implementada em 22/08/2026

O terceiro recorte fecha a obrigação remanescente do caso-guia quando um
repasse aprovado é confirmado como processado:

- para transfers allocation-aware, o valor em centavos precisa coincidir com
  `OwnerBalance.AvailableCents()`; divergência entre líquido e disponível falha
  fechado, e um valor nulo ou negativo não pode ser processado;
- um transfer manual ou legado sem `OwnerBalance` allocation-aware não pode
  baixar `owner_payable`: exige backfill explícito que prove a cobertura do
  passivo antes do processamento;
- o compare-and-swap do `OwnerTransfer` e o lançamento
  `débito owner_payable ↔ crédito cash` pertencem à mesma transação PostgreSQL;
  conflito ou falha no journal restaura o estado anterior;
- o lançamento usa identidade determinística por tenant/transfer, valor em
  centavos, `ProcessedAt` persistido, `operation_id=transfer_id`, beneficiário e
  `transfer_id` em ambas as pernas;
- retry após commit valida a entrada canônica e retorna o mesmo resultado sem
  duplicar histórico, journal, auditoria ou `transfer.processed`; concorrentes
  convergem para uma única transição;
- um transfer legado já `PROCESSED` sem a identidade e a entrada canônica falha
  explicitamente, em vez de receber uma saída de caixa retroativa;
- no barramento produtivo, o evento é gravado no outbox dentro da mesma
  transação; falha do outbox também restaura status e journal. Observadores só
  recebem o evento depois do commit.

Aplicado ao caso-guia completo:

| Conta | Antes do repasse | Depois do repasse |
|---|---:|---:|
| `owner_payable` | R$ 4.600,00 credor | R$ 0,00 |
| `cash` líquido do fluxo | R$ 5.000,00 devedor | R$ 400,00 devedor |
| `revenue` | R$ 400,00 credor | R$ 400,00 credor |

O recorte não cria `BankTransaction`, referência PIX/TED, comprovante ou
conciliação automática. Também não muda a fonte do `OwnerStatement`, que
continua agregando `OwnerTransfer`; a itemização de contas administradas no
demonstrativo segue futura.

## 54.4. Compatibilidade e falha segura

O recorte usa os documentos JSONB já persistidos para `Charge`, `Payment`,
`Allocation`, `JournalEntry` e `OwnerTransfer`. O `ManagedBill`, por sua vez, é
persistido em tabela relacional própria, com constraints, índices e RLS. A
normalização dos demais subledgers e índices por beneficiário continua no
roadmap.

- pagamentos legados sem `allocations` permanecem identificados como legados e
  conservam o comportamento histórico; não recebem classificação retroativa
  silenciosa;
- uma cobrança que já possua pagamento legado não mistura esse histórico com
  uma regra nova sem backfill explícito;
- uma cobrança itemizada cujo valor pago exceda os itens — por exemplo, multa
  ou juros sem regra econômica definida — falha explicitamente na alocação, em
  vez de atribuir o residual a um beneficiário por aproximação;
- registros legados sem `owner_balance` não entram no resumo de bolsões; a
  interface informa cobertura parcial em vez de fabricar saldos, e o repasse
  não pode ser processado no journal produtivo até um backfill auditável provar
  o passivo disponível;
- cobranças legadas sem item, allocation ou reserva não recebem `ManagedBill`
  retroativo; o backfill precisa ser explícito e auditável.

## 54.5. Próximos recortes

1. **Regras versionadas completas:** vigência e política para multa, juros,
   desconto, mínimo/teto da administração, repasse, tributos e royalties.
2. **Agenda completa de contas administradas:** estados `scheduled`, `received`
   e `validated`, recorrência, vínculo com `UtilityAccount`, boleto/fatura,
   credor e vencimento próprios por obrigação, modelos A–D configuráveis,
   duplicidade, multa/juros e alçadas por valor.
3. **Subledger normalizado do proprietário:** entries por
   proprietário/contrato/imóvel,
   backfill auditável e constraints que impeçam cobertura incompleta.
4. **Ciclo contábil:** competência, fechamento de período, reversão conectada
   da baixa do repasse e conciliação do journal com a transação bancária.
5. **Integrações externas:** PSP, cobrança Pix/boleto, extrato bancário, matching
   e conciliação automática após decisão de fornecedor e segurança.
6. **Governança e fiscal:** alçadas por valor, NFS-e, tributos parametrizados e
   controles PLD/COAF.

Mesmo com o terceiro recorte concluído, `UtilityAccount` não deve ser
interpretado como `ManagedBill`, o relatório de integridade não deve ser
chamado de conciliação bancária e `owner_balance` não deve ser apresentado como
saldo bancário.

---

# Conclusão

A operação financeira de uma imobiliária moderna não deve ser pensada como:

```text
entrada → saída
```

Ela deve ser pensada como:

```text
contrato
→ evento econômico
→ recebível
→ recebimento
→ classificação
→ apropriação
→ obrigação
→ distribuição
→ pagamento
→ conciliação
→ prestação de contas
→ fiscal
→ contábil
→ gestão
```

O princípio que organiza todo o restante é simples:

> **Todo dinheiro precisa ter origem, natureza, competência, contrato, beneficiário e destino explicáveis.**

Quando essa estrutura existe, a imobiliária consegue crescer sem transformar o financeiro em uma coleção de planilhas, exceções e memórias individuais.

Ela passa a ter uma infraestrutura capaz de suportar:

- dezenas ou milhares de contratos;
- múltiplas filiais;
- redes de corretores;
- franquias;
- parceiros;
- carteiras de administração;
- repasses automáticos;
- governança;
- auditoria;
- integrações bancárias;
- inteligência financeira.

E, principalmente, consegue responder a qualquer momento:

> **De quem é esse dinheiro e por que ele está aqui?**

Essa é a pergunta que um bom sistema financeiro imobiliário nunca pode deixar sem resposta.
