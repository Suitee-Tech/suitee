---
title: Inadimplência
summary: Régua de cobrança, cobranças atrasadas e ações de recuperação.
tags: [inadimplência, atraso, cobrança, régua, recuperação]
roles: [admin, operacoes, financeiro]
---

# Inadimplência

## O que é

A Recuperação acompanha as cobranças atrasadas de locação e venda e organiza a
cobrança em etapas: régua automática de avisos, contatos registrados,
negociação de dívida, acionamento de garantias e, no limite, ação judicial.

## Onde fica

Menu **Financeiro → Recuperação**, rota `/inadimplencia`.

![](../img/inadimplencia.png)

*Print: cobranças atrasadas com régua de ações.*

## Como a régua de cobrança funciona

A régua notifica o cliente automaticamente por e-mail e WhatsApp: lembrete 3
dias antes do vencimento, no dia do vencimento e, depois do atraso, avisos com
juros e multa em D+1, D+5, D+15 e D+30. Qualquer pagamento interrompe a régua
sozinho. A tabela mostra contrato, inquilino, imóvel, valor em atraso, dias de
atraso e status, com o KPI **Total em Atraso** no topo.

## Passo a passo: registrar uma cobrança

1. Na tabela, localize a linha do contrato pelo inquilino, imóvel e dias de
   atraso.
2. Clique em **Registrar Cobrança**.
3. No modal **Procedimento de Cobrança**, informe o tipo (**Ligação
   Telefônica** ou **Mensagem WhatsApp**), a data do contato, a pessoa
   contatada e a resposta.
4. Defina a **Próxima Ação** e a **Data Próxima Ação** (ex.: "Verificar
   pagamento" no dia prometido).
5. Clique em **Registrar**. A ação entra na timeline da cobrança.

## Passo a passo: negociar uma dívida

1. Clique em **Negociar** na linha do cliente que propôs acordo.
2. No modal **Negociação de Dívida**, informe o **Valor Negociado** (o desconto
   é calculado sobre o valor original) e o **Número de Parcelas**.
3. Confira o **Plano de Pagamento** gerado e registre as observações do acordo.
4. Clique em **Registrar Negociação**: a régua automática é pausada e o status
   vira **Negociado** até a quitação.

## Escalando a recuperação

- **Acionar Garantia**: para seguro fiança, fiador ou caução, informe o valor
  a acionar, a data e o motivo.
- **Iniciar Judicial**: registre o tipo de processo (**Ação de Despejo**,
  **Execução de Título Extrajudicial** ou **Notificação Extrajudicial**), o
  número do processo, vara/comarca, advogado e valor da causa.

Depois de um processo, use a rescisão de contrato com geração da cobrança do
saldo devedor; o imóvel volta ao portfólio para uma nova locação.

## Exemplo prático

> Gabriela está com a parcela de R$ 3.500 da locação vencida há 3 dias. A régua
> já enviou os avisos e a cobrança aparece na tabela de Eliane como **Em
> Cobrança**. Diego liga e registra a promessa de pagamento até o dia 20. Como
> o prazo não foi cumprido, Eliane abre **Negociar** e registra um acordo de
> R$ 3.300 em 3 parcelas. Gabriela paga as três via PIX, a cobrança é quitada e
> o valor volta ao repasse normal do proprietário Fábio.

## Dicas

- Registre toda tentativa de contato: o histórico sustenta garantia e processo.
- Prefira negociar cedo — um acordo de boa-fé preserva o contrato e pausa a régua.
- Acompanhe o KPI **Total em Atraso** para ver a carteira inteira de uma vez.
- Ao acionar garantia, confira antes o valor coberto pelo seguro ou fiador.

## Perfis e permissões

| Perfil | O que pode |
|---|---|
| `admin`, `financeiro` | Registrar cobranças, negociar, acionar garantias e iniciar processos. |
| `operacoes` | Registrar cobranças e conduzir a recuperação no dia a dia. |
| `gestor`, `auditor` | Visualizar a carteira em atraso. |

## Veja também

- [Financeiro](./11-financeiro.md) — origem das cobranças e baixas.
- [Locação](./08-locacao.md) — contratos e parcelas recorrentes.
- [Portal do Cliente](./18-portal-cliente.md) — onde o cliente paga e vê os avisos.
