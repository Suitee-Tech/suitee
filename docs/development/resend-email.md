# E-mail transacional (Resend)

## Estado do domínio

O domínio `suitee.com.br` está cadastrado na Resend com região
`sa-east-1`, mas o status da verificação é **failed**.

O remetente de produção é:

```text
noreply@suitee.com.br
```

A API key de produção é válida: a listagem de domínios e de e-mails enviados
funciona. O bloqueio é exclusivamente de DNS.

## Registros DNS

SPF e MX do subdomínio `send` já existem e correspondem ao que a Resend espera:

```dns
send.suitee.com.br.       3600 IN TXT  "v=spf1 include:amazonses.com ~all"
send.suitee.com.br.       3600 IN MX   10 feedback-smtp.sa-east-1.amazonses.com.
```

Falta apenas o DKIM:

```dns
resend._domainkey.suitee.com.br.  3600 IN TXT  "p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC5yA3TZfZ/k2/FteHvFpqL1W82s7RVAj9VjX5inHAMikWSpUZ4RgyHdsw+4GlfhvC/06Kh1LxztS8i/sA/zRGLnAFpgQR6FpvfC5c3F8bl3B/3SAZGMHObqcHGmyNQqIThKUpQR8q6Z43+2kipMOaVSMtx1e0MFly04HxqmEzyDwIDAQAB"
```

Não remova os registros `send`: são o SPF/MX de retorno da Resend.

## Depois de adicionar

1. confirme a propagação:

```bash
dig +short TXT resend._domainkey.suitee.com.br
```

2. clique em **Verify DNS Records** na Resend ou execute a verificação pela API;
3. o status deve mudar de `failed` para `verified`;
4. os envios de `noreply@suitee.com.br` passam a ser aceitos.

## Fallback SMTP

O `toca-comm` também suporta SMTP quando `SMTP_HOST` está configurado. Nesse
caso, e-mails sem template usam SMTP; templates continuam dependendo da Resend.
Não é necessário mudar o código para o fluxo Resend: o bloqueio é o DKIM acima.
