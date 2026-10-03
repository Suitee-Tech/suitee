---
title: Suitee IA
summary: Suitee IA: o que ela faz e exemplos de pedidos.
tags: [ia, inteligência, assistente, chat, análise]
roles: [admin, gestor, corretor, operacoes, financeiro, marketing, auditor, parceiro]
---

# Suitee IA

## O que é

A Suitee IA é a assistente da plataforma. Ela consulta os dados atuais da sua
empresa, analisa, resume e sugere os próximos passos — tudo por conversa, em
português, direto dentro do app.

## Onde fica

- **Painel lateral**: botão da Suitee IA no topo do app, disponível em
  qualquer tela.
- **Página completa**: rota `/inteligencia`, com o chat em tela cheia.

## O que ela faz

- **Lista dados atuais** — busca leads, imóveis, negócios, cobranças e
  compromissos usando as ferramentas do sistema.
- **Analisa** — resume registros, compara números e aponta atrasos, gargalos
  e oportunidades.
- **Sugere próximos passos** — indica o que fazer na tela atual e por quê.
- **Navega por cards** — respostas com listas viram cards clicáveis que abrem
  a tela correspondente.
- **Executa ações** — com a sua confirmação, cria ou atualiza registros
  (ex.: nota em lead, novo compromisso).

## Exemplos de pedidos por área

- **Leads**: "Liste os 10 leads mais recentes com nome, telefone, status e
  corretor."
- **Imóveis**: "Quais imóveis estão disponíveis para venda na Vila Mariana?"
- **Esteira**: "Mostre o pipeline completo com quantidade e valor por etapa."
- **Financeiro**: "Mostre as cobranças em atraso com valor, cliente e dias de
  atraso."
- **Agenda**: "Mostre meus compromissos de hoje e amanhã."

## Passo a passo: pedir uma análise

1. Abra o painel pelo botão no topo do app ou pela página `/inteligencia`.
2. Escreva o pedido com a área e o que quer ver (ex.: "Resumo financeiro do
   mês").
3. Acompanhe as ferramentas usadas enquanto a resposta é gerada.
4. Leia a análise e clique nos cards para abrir os registros.
5. Confirme qualquer ação sugerida antes de executá-la.

![](../img/inteligencia.png)
*Print: painel da Suitee IA com resposta analítica.*

## Exemplo prático

> Eliane, do financeiro, abre a Suitee IA na tela do Financeiro e pede: "Quais
> cobranças estão em atraso há mais de 15 dias?" A assistente lista 8 parcelas
> com valor, inquilino e dias de atraso em cards clicáveis, e sugere como
> próximo passo abrir a tela de recuperação. Eliane clica nos cards, confere
> os contratos e aciona a régua de cobrança na mesma manhã.

## Dicas

- A Suitee IA considera a tela em que você está: peça no contexto (ex.: abra
  um lead e peça um resumo dele).
- Tem dúvida de como usar o produto? Ela também consulta a Central de Ajuda
  para responder perguntas de uso.
- Use o botão de histórico para retomar conversas anteriores.
- Peça números com recorte claro: período, status e responsável.

## Perfis e permissões

| Perfil | O que pode |
|---|---|
| `admin`, `gestor`, `corretor`, `operacoes`, `financeiro`, `marketing`, `auditor`, `parceiro` | Usar a Suitee IA. |
| `cliente` | Sem acesso à Suitee IA. |

## Veja também

- [CRM de Leads](./03-leads.md)
- [Esteira Digital](./06-esteira.md)
- [Financeiro](./11-financeiro.md)
