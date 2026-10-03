---
title: Fiscal e Relatórios
summary: DIMOB, NFS-e, informes de rendimentos e relatórios.
tags: [fiscal, dimob, nfs-e, informe, relatório, exportação]
roles: [admin, operacoes, financeiro, auditor]
---

# Fiscal e Relatórios

## O que é

O Fiscal emite os documentos oficiais da imobiliária — DIMOB, NFS-e de
administração e informes de rendimentos — e os Relatórios consolidam a operação
comercial e financeira em painéis exportáveis.

## Onde fica

- **Fiscal**: menu **Financeiro → Fiscal**, rota `/fiscal`.
- **Relatórios**: menu **Inteligência & Expansão → Relatórios**, rota
  `/relatorios`.

![](../img/fiscal.png)

*Print: painel fiscal com DIMOB e informes.*

## Passo a passo: gerar e baixar um documento fiscal

1. Em **Fiscal**, escolha o documento: **DIMOB**, **NFS-e de administração** ou
   **Informe de Rendimentos**.
2. Para NFS-e, clique em **Ir para Emissão**, confirme o serviço (ex.:
   **Intermediação Imobiliária**) e o valor, e emita.
3. Para DIMOB e informes, clique em **Gerar DIMOB** ou **Gerar Informe** e
   aguarde a geração.
4. Depois de gerado, clique em **Baixar** e salve o arquivo.

O download exige sessão autenticada e é baixado pelo navegador: abra o link na
mesma janela em que você está logado na Suitee.

## Passo a passo: exportar um relatório

1. Em **Relatórios**, escolha o relatório: conversão, ranking de agentes,
   comissões geradas, resumo financeiro, entre outros.
2. Ajuste o período e os filtros.
3. Clique em **Exportar** e escolha CSV ou PDF.
4. Salve o arquivo baixado.

## Exemplo prático

> No fim do ano, Eliane precisa do informe do proprietário Fábio e da DIMOB da
> imobiliária. Em **Fiscal**, ela gera o **Informe de Rendimentos** de Fábio e o
> envia pelo portal; depois clica em **Gerar DIMOB** e baixa o arquivo com as
> locações e vendas do ano — incluindo a venda do apartamento de R$ 800 mil,
> cuja NFS-e de intermediação de R$ 48 mil já foi emitida.

## Dicas

- Emita a NFS-e da comissão assim que o recebimento for baixado.
- Use o **Calendário Fiscal** para acompanhar as obrigações por período.
- O **Histórico de Relatórios** guarda as últimas gerações para rebaixar.
- A DIMOB é anual: gere depois do fechamento do ano.

## Perfis e permissões

| Perfil | O que pode |
|---|---|
| `admin`, `operacoes`, `financeiro` | Gerar e baixar documentos fiscais e exportar relatórios. |
| `gestor` | Ver o painel fiscal e exportar relatórios. |
| `auditor` | Ver tudo e exportar relatórios; não gera documentos. |

## Veja também

- [Financeiro](./11-financeiro.md) — recebimentos que alimentam o fiscal.
- [Locação](./08-locacao.md) — contratos que compõem a DIMOB.
