# Evidência: endurecimento Auth Supabase — beta (2026-10-03)

Projeto hospedado do beta: `ubmfdrpghhfepziroxow.supabase.co`
(ref `ubmfdrpghhfepziroxow`).

## T-02 — signup público DESLIGADO (confirmado)

Probe executado do host do beta (`root@177.7.63.203`), sem criar usuário
(senha fraca rejeitada antes de qualquer gravação):

```http
POST https://ubmfdrpghhfepziroxow.supabase.co/auth/v1/signup
apikey: <anon> | Content-Type: application/json
{"email":"probe-signup-state@example.com","password":"x"}

HTTP 422
{"code":422,"error_code":"signup_disabled","msg":"Signups not allowed for this instance"}
```

`error_code: signup_disabled` confirma que o signup público já estava
desligado no projeto hospedado. O repositório agora reflete a decisão:
`supabase/config.toml` com `enable_signup = false` em `[auth]` e `[auth.email]`.

## P1-15 — HIBP: pendente de confirmação visual

O GoTrue deste projeto não expõe `GET /auth/v1/config` (404), e o host do beta
não possui token da Management API (`api.supabase.com`). A flag
`password_hibp_enabled` precisa de confirmação por:

1. Dashboard → Authentication → Providers → Email → Password settings →
   "Detect leaked passwords"; **ou**
2. `PATCH https://api.supabase.com/v1/projects/ubmfdrpghhfepziroxow/config/auth`
   com `{"password_hibp_enabled": true}` e personal access token.

Procedimento completo: [runbook supabase-auth-hardening](../../runbooks/supabase-auth-hardening.md).
