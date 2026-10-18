# Monitoramento externo — Suitee produção/beta

O Prometheus/Grafana rodam **dentro** da VPS. Quando a máquina inteira cai (como
em 17–18/10/2026), eles caem junto e não alertam. O monitoramento precisa vir de
fora.

## Opção A — healthcheck agendado no GitHub Actions (já preparado)

O workflow [`.github/workflows/uptime-check.yml`](../../.github/workflows/uptime-check.yml)
executa `scripts/operations/check-public-endpoints.sh` a cada 5 minutos:

- produção: `https://app.suitee.com.br` e `https://api.suitee.com.br/health`;
- beta: mesmos endpoints com sufixo `-beta` (job informativo, não derruba o run);
- cada URL tem 3 tentativas com 20s de intervalo para absorver deploys/restarts.

**Ativação:** o `schedule` do GitHub só roda no branch default (`main`). Leve o
workflow e o script para `main` e faça push. Você também pode rodar manualmente em
**Actions → uptime-check → Run workflow** em qualquer branch.

**Alerta:** o GitHub notifica falhas de workflow conforme suas preferências
(Settings → Notifications → Actions). Não é um serviço de paging: o cron pode
atrasar. Para alerta em minutos, use a opção B.

## Opção B — UptimeRobot (recomendado para alerta)

1. Crie uma conta em <https://uptimerobot.com>.
2. Adicione dois monitores HTTP(s):
   - `https://app.suitee.com.br` — intervalo 1–5 min;
   - `https://api.suitee.com.br/health` — intervalo 1–5 min, keyword
     `"status":"ok"` (confirma que o gateway respondeu, não só o HTTP).
3. Configure os contatos de alerta (e-mail, SMS, Slack, Telegram, WhatsApp).
4. (Opcional) Adicione os endpoints `-beta` com alerta separado ou silencioso.
5. (Opcional) Publique uma status page interna.

O plano gratuito cobre os dois monitores com intervalo de 5 minutos.

## Opção C — Better Stack / Pingdom

Mesma lógica: monitor HTTP de fora, intervalo de 1–5 min, keyword no
`/health`, alerta por e-mail/Slack/telefone. Escolha um e mantenha apenas um
canal como fonte oficial para evitar alerta duplicado.

## O que monitorar além do HTTP

- `api.suitee.com.br/health` já cobre o gateway; para profundidade, acompanhe
  `docker ps`/healthchecks no Grafana **quando a VPS estiver de pé**.
- O `docker-guard` cobre daemon/containers após a VPS ligar; ele não liga uma VPS
  desligada/suspensa no provedor.
- Reveja mensalmente se os alertas chegam em um canal que alguém lê.

## Verificação manual

```bash
bash scripts/operations/check-public-endpoints.sh
bash scripts/operations/check-public-endpoints.sh --beta
```
