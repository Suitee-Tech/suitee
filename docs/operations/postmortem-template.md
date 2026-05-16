# Postmortem — [título do incidente]

> Status: rascunho | em revisão | publicado
> Data do incidente: YYYY-MM-DD HH:MM BRT
> Data deste documento: YYYY-MM-DD
> Severidade: P0 | P1 | P2
> Duração: HH:MM
> Autor: [nome]
> Revisores: [tech lead, CTO, SRE]

## TL;DR

Uma frase sobre o impacto + uma frase sobre a causa raiz + uma sobre o que mudou em prevenção.

## Linha do tempo

Hora local (BRT). Não pular eventos relevantes mesmo "óbvios" — postmortem cultura é sobre o que parece estranho em retrospecto.

| Hora | Evento |
|---|---|
| HH:MM | [event detecção] |
| HH:MM | [primeiro alerta] |
| HH:MM | [on-call notificado / engaged] |
| HH:MM | [mitigação aplicada] |
| HH:MM | [validação] |
| HH:MM | [incidente declarado resolvido] |

## Impacto

- **Clientes afetados**: [número | "todos" | "tenants X, Y"]
- **Usuários impactados**: [tentativa estimada com base em métricas]
- **Receita afetada**: R$ X (se mensurável)
- **SLO consumido**: X% do error budget do mês.
- **Dados perdidos**: [Sim/Não, descrição]
- **Notificações regulatórias**: [ANPD? Cliente enterprise com SLA?]

## Causa raiz

O que de fato disparou o problema. Não confundir com "trigger".

- **Trigger**: o evento concreto observável (deploy às 14h, pico de tráfego, falha de upstream...)
- **Causa raiz**: a vulnerabilidade sistêmica subjacente que tornou o trigger capaz de causar danos.

Exemplos:
- Trigger: deploy do toca-deal v2.4 às 14:23.
- Causa raiz: migration adicionou índice sem `CONCURRENTLY`, locking a tabela `deal.deals` durante 8min de tráfego de produção.

Causa raiz fica em 3-5 parágrafos. Inclui *por que* o sistema permitiu — não só o quê.

## Por que não detectamos antes?

- [ ] Alerta existia? Por que não disparou ou disparou tarde?
- [ ] Tests cobriam o cenário? Por que não?
- [ ] Code review pegaria?
- [ ] Load test simulou?
- [ ] Pre-prod tinha sinal?

Honesto sobre lacunas é o ponto da retrospectiva.

## Mitigação

O que efetivamente parou a sangria:
1. [Ação 1]
2. [Ação 2]

Quanto tempo cada uma levou. Quais foram tentadas e não funcionaram.

## O que faríamos diferente

Action items concretos. Cada um com owner + data. Não termina o postmortem sem isso.

- [ ] [Ação prevenção] — owner: [nome] — prazo: [data]
- [ ] [Ação detecção] — owner: [nome] — prazo: [data]
- [ ] [Ação mitigação faster] — owner: [nome] — prazo: [data]
- [ ] [Doc/runbook update] — owner: [nome] — prazo: [data]

## O que funcionou bem

Não pular essa seção. Reforçar o que tem que continuar acontecendo.

- [Aspecto positivo]
- [Outro]

## Apêndice — dados brutos

Links para:
- Gráficos Grafana do incidente (screenshot ou export).
- Logs relevantes (Kibana / docker logs com timestamps).
- Pull requests envolvidos (deploy que causou, fix-forward, prevenção).
- Tickets relacionados.

---

## Cultura blameless

Este documento foca em **sistemas e processos**, não em pessoas. "Engenheiro X cometeu erro Y" reescreve para "o sistema permitiu que Y acontecesse e nosso processo de Z não pegou". Pessoas erram — o objetivo é construir sistemas que toleram erros humanos.
