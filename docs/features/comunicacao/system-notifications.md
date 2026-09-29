# Notificações de sistema (Chrome) com som — comportamento e melhores práticas

Camada de **Web Notifications** que transforma os alertas in-app do Suitee em
notificações de sistema do navegador, com som, seguindo as práticas
recomendadas (web.dev / MDN).

## Onde vive

- `toka/src/shared/notifications/systemNotifications.ts` — módulo puro:
  permissão, som (WebAudio), exibição da notificação e navegação no clique.
- `toka/src/shared/notifications/useSystemNotifications.ts` — hook React com o
  estado por dispositivo (permissão + preferências).
- `toka/src/shared/components/SystemNotificationControls.tsx` — controles no
  dropdown do sino (admin e portal): ligar/desligar, som, teste e orientação
  quando bloqueado.
- `toka/src/shared/components/SystemNotificationPermissionPrompt.tsx` — soft
  ask: diálogo in-app que explica o benefício e dispara o prompt do navegador
  só no clique de "Ativar" (padrão duplo de permissão do web.dev). Montado no
  Layout admin e no dashboard do portal, com atraso (~15s) para não empilhar
  com os modais de login/termos, e mostrado **uma única vez por dispositivo**.
- Integrações: `NotificationBell.tsx` (app admin) e `NotificationCenter.tsx`
  (portal) — ambos reagem a cada notificação recebida via WebSocket.

## Comportamento contratado

1. **Permissão por gesto explícito, com soft ask antes.** O diálogo contextual
   (`SystemNotificationPermissionPrompt`) explica o benefício ~15s após a
   chegada do usuário; o prompt do navegador dispara apenas no clique de
   "Ativar notificações". Aceitou/recusou/"Agora não" → nunca mais incomoda
   naquele dispositivo (flag `suitee.system-notifications.asked.v1`); o toggle
   no sino continua como caminho manual. Com `denied`, a UI mostra orientação
   ("habilite nas configurações do site") em vez de re-prompt (o browser não
   permite).
2. **Canal certo por contexto.**
   - Aba em segundo plano (`document.hidden`): notificação de sistema
     (`silent:false` → o Chrome toca o som padrão do OS).
   - Aba visível: toast in-app + "ding" do app — sem notificação de sistema
     duplicada.
3. **Som em duas camadas.** A Web Notifications API **não aceita som
   customizado** — o navegador toca o som do sistema quando `silent` é false.
   O "ding" customizado (duas notas sintetizadas em WebAudio, sem asset)
   cobre a aba visível e substituiu o antigo `/notification.mp3` que não
   existia no bundle (404 silencioso). Preferência "Som" off = `silent:true`
   e sem ding.
4. **Dedupe e navegação SPA.** `tag = <origem>:<tipo>:<id>` agrupa
   notificações repetidas; o clique foca a janela e navega pelo React Router
   via evento custom (`suitee:system-notification-click`), com fallback
   `location.assign` fora da árvore React.
5. **Preferências por dispositivo.** `localStorage`
   (`suitee.system-notifications.v1`): `enabled` (default **off**) e `sound`
   (default **on**). A permissão é re-lida quando o usuário volta à aba.
6. **Falha nunca bloqueia o fluxo.** Sem permissão, sem suporte ou com
   WebAudio indisponível, o caminho de notificação simplesmente não dispara —
   os canais in-app continuam funcionando.

## Melhores práticas aplicadas

| Prática | Onde |
|---|---|
| Soft ask contextual antes do prompt nativo | `SystemNotificationPermissionPrompt` |
| Prompt só com user activation | toggle / botão "Ativar" → `requestPermission()` |
| Nunca pedir permissão no load | prompt com atraso + `enabled` default `false` |
| Perguntar uma única vez (sem nagging) | `asked.v1` por dispositivo |
| UI in-app quando a página está visível | gate `document.hidden` |
| Som do sistema via `silent:false` | `showSystemNotification` |
| Sem som customizado na notificação (limite da API) | doc + ding in-app |
| Áudio desbloqueado no gesto | `unlockAlertAudio()` no enable |
| Dedupe por `tag` | `inapp:<type>:<id>` / `portal:<type>:<id>` |
| Bloqueado = orientar, não re-pedir | `SystemNotificationControls` |
| Preview ("Testar notificação") antes de depender do fluxo real | controles |

## Limite conhecido — Push com aba fechada

A implementação atual cobre a aba aberta (em primeiro ou segundo plano). Para
notificar com a **aba fechada** é preciso o Push API, que exige backend:
VAPID keys, endpoint de subscription (`push_subscriptions` por usuário) e
envio de `web-push` quando um evento in-app é criado. O frontend já prefere
`ServiceWorkerRegistration.showNotification` quando existe um service worker
registrado — o upgrade é: publicar um `sw.js` mínimo (push + notificationclick
com foco/navegação) e persistir as subscriptions no toca-comm.

## Testes

`toka/src/shared/notifications/systemNotifications.test.ts` +
`useSystemNotifications.test.ts` (24 casos) + `SystemNotificationPermissionPrompt.test.tsx`
(6 casos: soft ask, uma-vez-por-dispositivo, granted/denied/"Agora não"):
permissão, preferências persistidas, flags `silent`, gate `document.hidden`,
clique → navegação SPA com fallback, e degradação sem WebAudio/Notification.
