# Validação da spec `auth.feature` vs. código real

Data: 2026-05-16
Arquivos avaliados:
- Spec: [`auth.feature`](./auth.feature)
- Frontend: [`toka/src/app/pages/Login.tsx`](../../../toka/src/app/pages/Login.tsx)
- Backend: [`toca-auth/internal/api/v1/handlers/auth_handler.go`](../../../toca-auth/internal/api/v1/handlers/auth_handler.go), [`toca-auth/internal/service/registration_service.go`](../../../toca-auth/internal/service/registration_service.go)

---

## Resumo

A spec descreve o **Passo 1** do wizard de cadastro (4 passos no total). O comportamento real do Passo 1 cobre **apenas email e telefone** — campos de senha e confirmar senha estão no **Passo 3**.

Várias afirmações da spec divergem do código atual. Listamos abaixo cada divergência para decisão de produto/QA. Os testes E2E que entregamos (`toka/e2e/signup-step1.spec.ts`) refletem o **código real**; os cenários da spec que não são cobríveis hoje ficam marcados como `test.skip` apontando para esta tabela.

---

## Divergências (resolvidas)

| # | Spec | Resolução |
|---|------|-----------|
| 3 | `@email_ja_existente` — mensagem inline `"E-mail já está sendo utilizado"` | ✅ **Implementado**: novo endpoint público `GET /auth/check-email`. Frontend valida em tempo real (debounced 400ms) e mostra a mensagem no campo. **Trade-off**: introduz superfície para user enumeration (era mensagem genérica antes). Aceito para atender a spec. |
| 4 | `@telefone_ja_existente` — mensagem `"Telefone já está sendo utilizado"` | ✅ **Implementado**: novo endpoint `GET /auth/check-phone` consulta `account.GetByIndividualPhone` (já existente). Mesma estratégia de debounce. |
| 5 | `@habilitar-botao` / `@desabilitar-botao` | ✅ **Implementado**: botão "Continuar" do Passo 1 agora consulta `step1Schema.safeParse` + `emailStatus`/`phoneStatus` via `useMemo`. Fica `disabled` quando inválido, em checagem, ou taken. |

## Divergências críticas remanescentes

| # | Spec | Código atual | Origem |
|---|------|--------------|--------|
| 1 | Contexto do Passo 1 lista campos `email + telefone + (confirmar senha c/ placeholder "Telefone / Celular")` | Passo 1 tem apenas `email + telefone`. Senha e confirmar senha existem mas vivem no Passo 3 | `Login.tsx` Step 1 vs Step 3 |
| 2 | `@senha_invalida` espera `"Senha inválida (mínimo 6 dígitos)"` no Passo 1 | Senha vive no Passo 3; regra é mínimo 8 + 1 maiúscula + 1 minúscula + 1 número + 1 especial | `Login.tsx:46-57` |
| 6 | Spec sugere validação em tempo real ao digitar | Implementado parcialmente: availability roda em debounce (400ms); formato é validado no `onBlur` (não enquanto digita) | `Login.tsx` (handlers `onBlur` adicionados) |
| 7 | `@email_vazio` / `@telefone_vazio` esperam "Por favor, insira seu e-mail" / "Por favor, insira seu telefone" | Mensagens reais: `"E-mail inválido"` e `"Telefone inválido (mínimo 10 dígitos)"` (vindas do Zod schema) | `Login.tsx:36-37` |

## Divergências menores

- **Label do telefone:** spec diz `"Telefone"`; código diz `"Telefone / Celular"` (`Login.tsx:577`).
- **Placeholder do "confirmar senha"** na seção `Contexto`: spec diz `"Telefone / Celular"` — provavelmente copy/paste indevido na spec.
- **Tag `@confirmar_senha_valido`** está no cenário "Validar o campo de telefone" (mistura/erro de tag).
- **Typos na spec:** `"Cadatrar"`, `"formário"`, `"@hailitar-botao"`.
- **URL `https://app.suitee.com.br/login`**: é produção. Testes E2E devem usar `baseURL` configurável (localhost dev). Nunca rodar E2E contra produção.

## O que a spec NÃO cobre (mas o código tem)

- Passo 2 (Nome, Sobrenome, Cargo/Função).
- Passo 3 (Senha, Confirmar Senha) com política de senha complexa.
- Passo 4 (Resumo + aceitar Termos de Serviço).
- Submissão final via botão "Criar minha conta".
- Toggle de mostrar/esconder senha.
- Tab "Entrar" (login) e link "Esqueci minha senha".

---

## Cobertura de testes entregue

Arquivo: [`toka/e2e/signup-step1.spec.ts`](../../../toka/e2e/signup-step1.spec.ts)

| Tag da spec | Status no teste |
|-------------|-----------------|
| `@email_valido` | ✅ Coberto (avança para Passo 2) |
| `@email_invalido` | ✅ Coberto via `onBlur` (mensagem `"E-mail inválido"`) |
| `@email_vazio` | ✅ Coberto via `onBlur` (mensagem real `"E-mail inválido"` — diverge da spec, ver #7) |
| `@telefone_invalido` | ✅ Coberto via `onBlur` |
| `@telefone_vazio` | ✅ Coberto via `onBlur` (mensagem real — diverge da spec, ver #7) |
| `@telefone-masked` | ✅ Coberto (formato `(XX) XXXXX-XXXX`) |
| `@email-masked` | ⚠️ Parcial (campo email não tem máscara; assert apenas que o valor é preservado) |
| `@email_ja_existente` | ✅ Coberto (novo endpoint `/auth/check-email` + debounce) |
| `@telefone_ja_existente` | ✅ Coberto (novo endpoint `/auth/check-phone` + debounce) |
| `@habilitar-botao` | ✅ Coberto (botão fica habilitado com formato válido + email/telefone disponíveis) |
| `@desabilitar-botao` | ✅ Coberto (formato inválido, taken, ou checando → disabled) |
| `@senha_invalida` | ⏭️ Não aplicável ao Passo 1 (senha fica no Passo 3 — ver #1 e #2) |

---

## Decisões pendentes para o time

1. **Anti-enumeration vs UX**: o registro principal mantém mensagem genérica anti-enumeration. Os novos endpoints `/auth/check-email` e `/auth/check-phone`, porém, revelam diretamente se um identificador existe. Avaliar se devemos:
   - Adicionar rate limiting/CAPTCHA específicos para esses endpoints (mitigação parcial);
   - Limitar resposta a "ok"/"erro" agnóstico (mas isso quebra a spec);
   - Manter como está (atende a spec, abre superfície moderada — combina com o fato de o `register` já tentar criar no Supabase imediatamente).
2. **Reescrever a spec** para refletir o desenho atual em 4 passos (recomendado), ou mudar o código para colocar todos os campos no Passo 1.
3. **Senha**: definir política oficial (mínimo 6 vs 8+complexidade) — alinhar Zod, backend e spec.
4. **Mensagens vazias**: spec espera "Por favor, insira seu e-mail/telefone". Hoje mostra a mensagem de formato Zod. Decidir se vamos personalizar mensagens distintas para "vazio" vs "inválido".
