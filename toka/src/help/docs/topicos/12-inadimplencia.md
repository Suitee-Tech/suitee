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
sozinho.

A tela abre com os indicadores calculados pelo servidor — **Total em Atraso**,
**Em Cobrança**, **Garantias Acionadas**, **Processos Judiciais** — e o **aging**
da carteira por faixa de atraso (0–30, 31–60, 61–90, 90+). Esses números são do
total da carteira: filtrar a tabela ou buscar um inquilino não muda o que está no
topo. A tabela mostra contrato, inquilino, valor em atraso, dias de atraso e
status, com paginação do servidor (20 casos por página) e as abas
**Inadimplentes**, **Cobrança**, **Garantias** e **Judicial**, que filtram de
verdade por status.

## Passo a passo: registrar uma cobrança

1. Na tabela, localize a linha do contrato pelo inquilino ou pelo contrato (a
   busca filtra os casos da página carregada).
2. Clique no ícone de telefone (**Procedimento de Cobrança**).
3. No painel, escolha o tipo (**Ligação Telefônica**, **Mensagem WhatsApp**,
   **E-mail** ou **Notificação Extrajudicial**) e descreva a resposta obtida.
4. Clique em **Registrar Procedimento**. A ação entra na timeline do caso — no
   painel e na aba **Cobrança** — com data, autor e descrição.

## Passo a passo: negociar uma dívida

1. Clique em **Negociação de Dívida** na linha do cliente que propôs acordo.
2. Informe o **Valor Negociado** e a **Data da Negociação**.
3. Registre as observações do acordo: se o caso já tiver observações, o texto
   novo é anexado sem apagar o que existia.
4. Clique em **Propor Negociação**: o status do caso vira **Negociado**.

## Escalando a recuperação

- **Acionar Garantia**: escolha a modalidade (**Seguro Fiança**, **Fiador** ou
  **Depósito Caução**), informe o valor a acionar e o motivo. O painel mostra o
  protocolo, a seguradora e a resposta do garantidor; use **Registrar Resposta**
  para atualizar o status do acionamento (aberto, aceito, recusado, pago ou
  cancelado).
- **Processo Judicial**: informe o **número do processo no padrão CNJ**
  (0000000-00.0000.0.00.0000 ou os 20 dígitos) e a **vara/comarca** — os dois são
  obrigatórios —, além do advogado (nome, OAB, e-mail e telefone), o valor da
  causa, o andamento e a data da próxima audiência.
- **Rescisão de Contrato**: o resumo do encerramento usa os dados reais do
  contrato — cobranças em aberto até a data, saldo devedor, cobranças futuras a
  cancelar e a devolução de caução apurada pelo servidor. Quando um dado não está
  disponível, o campo aparece como “—”.

Depois de um processo, use a rescisão de contrato; o imóvel volta ao portfólio
para uma nova locação.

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
