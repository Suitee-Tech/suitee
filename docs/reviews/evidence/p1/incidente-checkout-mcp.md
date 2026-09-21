# Incidente e reconstrução — `toca-mcp/main.go` (rodada P1/9)

**Data:** 2026-09-19.
**Impacto:** um arquivo com trabalho não commitado (o achado P0/C7, já concluído e
documentado) foi revertido para o estado do último commit durante um script de
mutação desta rodada. Nada foi perdido em definitivo: o conteúdo foi reconstruído
a partir da evidência do C7 e do teste de regressão, e a suíte prova a
equivalência.

## O que aconteceu

Ao capturar a evidência de mutação da autorização por tool do agente, o script
usou `git checkout -- toca-mcp/main.go` como caminho de restauração depois de
inserir uma tool falsa. O arquivo **não estava commitado** (todo o trabalho de
P0/P1 desta sessão está no working tree), então o `checkout` descartou as
alterações do C7 — o mesmo tipo de perda que a rodada 3 já tinha provocado em
`toca-comm/.../notification_handler.go`, corrigida à mão na ocasião.

Estado após o `checkout`: `toca-mcp/main.go` voltou a ter o tenant vindo de
`X-Tenant-Id` e o papel vindo de `decodeJWTClaims` (JWT decodificado **sem**
verificação de assinatura), enquanto `toca-mcp/auth_test.go` (arquivo novo, não
rastreado, portanto intacto) referenciava `newRouter`, `rankFromVerifiedClaims`,
`userRankKey`, `verifiedSessionContext` e `sessionRank` — a suíte do módulo estava
quebrada.

## Como foi reconstruído

1. **Evidência do P0/C7** (`docs/reviews/evidence/p0/C7-mcp.md`) descrevia o
   desenho e os pontos exatos: `pkgAuth.InitJWKS(jwksURLFromEnv())`, grupo `/mcp`
   com `pkgAuth.Middleware` + `requireVerifiedTenant`, `verifiedSessionContext`
   lendo o tenant de `appCtx` (nunca do header), rank por
   `rankFromVerifiedClaims` (`IsRootProfile` → 4; `functional_role` → admin 4,
   gestor 3, corretor/operacoes 2, demais 1; fallback na claim `role`),
   `requireMinRole` comparando o rank verificado, hook `OnAfterListTools`
   filtrando por `sessionRank(ctx)`, remoção do `decodeJWTClaims` e probes
   públicos preservados.
2. **`toca-mcp/auth_test.go`** era o contrato executável e não foi tocado: nomes
   e comportamentos exatos (`newRouter(newMCPSSEServer(s))`, tabela de ranks,
   probe de escrita negado para `cliente`, tenant das claims e não do header,
   `Authorization` repassado ao gateway, 401 sem token forjado/adulterado/expirado).
3. Reescritos: `userRankKey`, `roleRank` (mantido), `rankFunctionalRole`,
   `rankFromVerifiedClaims`, `sessionRank`, `verifiedSessionContext`,
   `requireVerifiedTenant`, `filtrarToolsPorRank`, `mcpServerHooks`,
   `newMCPSSEServer`, `newRouter`, `jwksURLFromEnv` e o `main()` (InitJWKS no boot
   + servidor), removendo `decodeJWTClaims` e o `WithSSEContextFunc` que lia
   headers. `server.WithMessageEndpoint("/mcp/messages")` foi restaurado (sem ele
   o SDK anuncia `/message` e o cliente recebia 404 — foi o primeiro sintoma
   detectado).

## Prova de que o estado é equivalente

- `cd toca-mcp && go test ./... -count=1` → **ok**, com os 17 testes do C7
  verdes, incluindo `TestMCPSSERejeitaTokenNaoVerificado` (6 casos: sem token,
  não-JWT, payload forjado com papel admin, assinatura adulterada, chave
  desconhecida, expirado, token sem tenant),
  `TestTenantEPapelVemDasClaimsVerificadas` (tenant `tenant-a` e não o header
  `victim`; papel/rank de `functional_role`; `Authorization` verificado repassado
  ao gateway), `TestPapelSemEscritaNaoAlcancaToolsDeEscrita` (inclusive a
  listagem filtrada), `TestAppMetadataUserRoleNaoConcedeRank`,
  `TestRankDosPapeisFuncionais` (12 casos) e
  `TestVerifiedSessionContextIgnoraHeaderDeTenant`.
- `grep decodeJWTClaims toca-mcp/*.go` → vazio (nenhum resquício da decodificação
  sem verificação).
- As referências remanescentes a `X-Tenant-Id` são as documentadas no C7: a lista
  de headers do CORS e o log de diagnóstico pré-auth.

## O que muda daqui para frente

Os scripts de mutação desta sessão passam a **copiar o arquivo para `/tmp` antes**
e restaurar do backup (como já era feito na maioria dos casos) — `git checkout`
sobre um arquivo com trabalho não commitado não é um caminho de restauração
seguro neste repositório, porque nada do trabalho de P0/P1 está commitado.
