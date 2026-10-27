# Portal Cliente — BDD

Experiência consumida por **cliente final** e **parceiro/stakeholder** em
`/portal/*`. É uma área **isolada do admin** com `PortalAuthContext` próprio,
layout mobile-first e fluxos restritos ao que faz sentido para o usuário externo.

## Rotas cobertas

| Rota | Arquivo `.feature` |
|---|---|
| `/portal/login` | [portal-login.feature](./portal-login.feature) |
| `/portal` | [portal-dashboard.feature](./portal-dashboard.feature) |
| `/portal/imoveis`, `/portal/buscar` | [portal-imoveis.feature](./portal-imoveis.feature) |
| `/portal/deals/:id`, `/portal/leads`, `/portal/atendimentos/:id` | [portal-deals.feature](./portal-deals.feature) |
| `/portal/locacao`, `/portal/locacao/:id` | [portal-locacao.feature](./portal-locacao.feature) |
| `/portal/chamados`, `/portal/suporte` | [portal-chamados.feature](./portal-chamados.feature) |
| `/portal/mensagens`, `/portal/notificacoes` | [portal-mensagens.feature](./portal-mensagens.feature) |
| `/portal/perfil`, `/portal/menu`, `/portal/finance` | [portal-perfil.feature](./portal-perfil.feature) |

## Perfis

- **`cliente`** — locatário, comprador ou proprietário cadastrado como cliente final.
- **`parceiro`** — stakeholder externo (investidor, parceiro comercial).

> Clientes autenticados na área admin são redirecionados para `/portal/login`
> (ver [auth.service.ts](../../toka/src/app/services/auth.service.ts)).

## Permissões relevantes

- `module:portfolio`, `module:rentals` — acesso aos módulos correspondentes via portal.
- `contracts:read`, `contracts:sign` — visualizar e assinar contratos.
- `documents:read`, `documents:write` — anexos enviados pelo cliente.
- `rentals:read`, `tickets:read` — locação ativa e chamados.

## Integrações relevantes

- **PortalAuthContext** isolado do `AuthContext` admin.
- **Identidade cross-tenant** — o cliente pode ter leads/negócios em várias imobiliárias. A lista do portal é resolvida por `account_id` ou e-mail em `parties` **e** `signers`, no pool de serviço (BYPASSRLS), e cada leitura posterior usa o `tenant_id` do negócio. A identidade é sempre provada pelo token do portal; nunca vem do corpo da requisição.
- **WebSocket** dedicado a chamados e mensagens.
- **Conta de portal do cliente** — o login por código (OTP) só envia e-mail para contato que **já tem conta**: sem conta o `toca-auth` responde sucesso genérico (não confirma existência) e descarta o pedido. Por isso o `toca-deal` provisiona a conta (`POST /api/v1/auth/internal/accounts/ensure-client`) de **toda parte e signatário com e-mail** — comprador, locatário, vendedor/locador, fiador, testemunha, cônjuge, procurador — na criação do negócio e em cada mutação que introduz contato (nova parte, novo signatário, edição de nome/e-mail). Negócios anteriores a essa regra são reparados por `toca-deal/cmd/repair-portal-accounts` (`-apply`; roda em modo leitura por padrão). Convite manual pelo painel (`POST /deals/:id/signers/:signerId/invite`) continua disponível para completar o cadastro depois. Descartar pedido de contato desconhecido agora deixa trilha (`auth.otp_skipped_unknown_contact` no log e no `audit.events`).
- **Clicksign** — assinatura de contratos a partir do portal.
- **Notificações push / email** para eventos relevantes.
- **Financeiro (toca-financial)** — endpoints dedicados do portal em `/api/v1/client-portal/*`:
  - Cobranças do deal (locatário): `GET /client-portal/deals/:id/charges` e recibo `GET /client-portal/charges/:id/receipt`
  - Repasses do proprietário: `GET /client-portal/transfers` e recibo `GET /client-portal/transfers/:id/receipt`
  - Demonstrativo mensal consolidado: `GET /client-portal/owner-statements?year=YYYY&month=M&format=pdf`
  - Declaração para IR: `GET /client-portal/informes` e PDF `GET /client-portal/informes/:id/pdf`
- **Downloads (PDF)** — o portal usa autenticação própria (token em memória/sessionStorage + refresh via cookie HTTP-only). Downloads devem usar o token do portal (não o token admin) para evitar `401` ao baixar recibos/relatórios.

## Pendências para drill-down (próxima rodada)

- Detalhar passos por cenário (mensagens, validações, payloads).
- Cenários de onboarding do cliente (primeiro acesso, troca de senha temporária).
- Cenários offline e PWA / instalação no celular.
- Cenários de acessibilidade e idioma do portal.
- Cenários de exportação (relatórios pessoais do cliente, recibos, IRPF).
