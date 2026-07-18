# Especificação Técnica: Autenticação Passwordless no Portal do Cliente

> **Status:** especificação histórica parcialmente implementada; confirme o estado canônico em `docs/TODO.md` e no código atual.

## 1. Visão Geral da Arquitetura
A implementação da autenticação sem senha (passwordless) utilizará um fluxo de One-Time Password (OTP) baseado em e-mail (com suporte futuro a WhatsApp), suportado pelo Redis para cache e expiração.
A identidade principal do usuário cliente (`role: cliente`) será o seu endereço de E-mail ou Telefone, unificando o acesso em todo o sistema.

---

## 2. Implementação no Backend (Microserviços)

### 2.1. Serviço: `toca-auth`

#### 2.1.1. Novos Modelos (Domain)
- **OTPRequest**:
  ```go
  type OTPRequest struct {
      Contact string `json:"contact" validate:"required"`
      Method  string `json:"method" validate:"required,oneof=email whatsapp"`
  }
  ```
- **OTPVerify**:
  ```go
  type OTPVerify struct {
      Contact string `json:"contact" validate:"required"`
      Code    string `json:"code" validate:"required,len=6"`
  }
  ```

#### 2.1.2. Redis Keys
- **Chave**: `otp:client:<contact>` (ex: `otp:client:joao@email.com`)
- **Valor**: String numérica de 6 dígitos gerada randomicamente (ex: `"482910"`).
- **TTL**: 10 minutos (`600 * time.Second`).
- *Mecanismo Anti-Abuso*: Chave `otp:rate_limit:<contact>` com TTL de 1 minuto para evitar reenvios excessivos.

#### 2.1.3. Eventos (`pkg/events/contracts/auth_events.go` ou similar)
- Criar struct `OTPRequestedEvent`:
  ```go
  type OTPRequestedEvent struct {
      Contact string `json:"contact"`
      Method  string `json:"method"`
      Code    string `json:"code"`
  }
  ```
- Este evento será publicado no RabbitMQ no tópico `auth.events`.

#### 2.1.4. Endpoints da API (`internal/api/v1/routes/routes.go`)
- `POST /api/v1/auth/otp/request`
  - Handler valida o payload.
  - Verifica o rate-limit no Redis.
  - Gera o código de 6 dígitos.
  - Salva no Redis (`redisClient.Set`).
  - Emite `OTPRequestedEvent`.
  - Retorna `200 OK` (sem expor o código na resposta).

- `POST /api/v1/auth/otp/verify`
  - Handler valida o payload.
  - Busca a chave `otp:client:<contact>` no Redis.
  - Se código inválido ou expirado, retorna `401 Unauthorized`.
  - Se válido:
    1. Deleta a chave do Redis (`redisClient.Delete`).
    2. Busca no `AccountRepository` se existe conta para este contato (`Type == AccountTypeIndividual`).
    3. **Se não existir**: Cria um novo `Account` e `User` com `Role: cliente`. O ID gerado será a âncora unificada.
    4. Gera o Token JWT para este Account (usando as rotinas existentes do `AuthService`).
    5. Retorna o JWT e dados da sessão.

#### 2.1.5. Ajustes em Account e User
- Permitir a criação de `Account` de cliente sem necessidade de `Credential` (senha).
- No momento do login, se a conta for recém-criada, não há contexto de `TenantID` específico para clientes, a menos que seja passado no JWT. O Cliente é "Global" e acessa os negócios de várias imobiliárias onde está envolvido. (A validação de escopo será baseada no `account_id`).

### 2.2. Serviço: `toca-comm`

#### 2.2.1. Event Handler (`internal/service/event_handler.go`)
- Registrar o ouvinte para `auth.otp.requested`.
- Na recepção do evento:
  - Se `Method == "email"`:
    - Usar o `EmailService` para disparar um e-mail.
    - O template será `otp.html` (deverá ser criado em `toca-comm/` e mapeado).
    - Variáveis de template: `{{ .Code }}` e `{{ .Contact }}`.

### 2.3. Serviço: `toca-crm` e `toca-deal` (Fluxo de Convite do Operador)

O fluxo de convite garante que o cliente seja notificado e que seu registro (Lead ou Signatário) seja permanentemente vinculado à sua conta (`Account`) global no sistema, permitindo um Perfil Unificado.

#### 2.3.1. Novo Endpoint Interno no `toca-auth`
- `POST /api/v1/auth/internal/accounts/ensure-client` (Acesso restrito entre microsserviços via Token de Serviço ou rede interna).
- **Payload**: `{ "email": "joao@email.com", "phone": "11999999999", "name": "João Silva" }`
- **Comportamento**: Busca uma conta existente por E-mail (ou Telefone). Se não existir, cria uma nova com `Role: cliente`. Retorna o `account_id` unificado.

#### 2.3.2. Fluxo no `toca-crm` (Esteira de Leads)
- **Endpoint**: `POST /api/v1/leads/:id/invite`
- **Comportamento**:
  1. Busca os dados do Lead (E-mail, Nome).
  2. Faz a chamada síncrona para `toca-auth` em `/ensure-client`.
  3. Salva o `account_id` retornado no documento do Lead (`lead.account_id`).
  4. Publica o evento `lead.client.invited` no RabbitMQ.
  5. `toca-comm` escuta o evento e dispara um e-mail: *"Você foi convidado para acompanhar seu atendimento. Acesse o Portal: https://portal.suitee.com/login?email=joao@email.com"*.

#### 2.3.3. Fluxo no `toca-deal` (Check-list e Esteira Digital)
- **Endpoint**: `POST /api/v1/deals/:id/invite-signer`
- **Comportamento**:
  1. Busca os dados do Signatário ou Cliente do Deal (E-mail, Nome).
  2. Faz a chamada síncrona para `toca-auth` em `/ensure-client`.
  3. Salva o `account_id` retornado no documento do Signatário ou Deal.
  4. Publica o evento `deal.signer.invited` no RabbitMQ.
  5. `toca-comm` escuta o evento e dispara um e-mail: *"Você foi convidado para enviar seus documentos. Acesse o Portal: https://portal.suitee.com/login?email=joao@email.com"*.

> **Vantagem deste Fluxo**: O processo de convite não gera uma senha e nem aciona o código OTP de 6 dígitos imediatamente. Ele cria a conta silenciosamente (preparando o terreno) e notifica o cliente. O cliente, ao clicar no link do e-mail, será direcionado ao Portal já com seu e-mail preenchido, onde poderá clicar em "Enviar Código" para autenticar sua sessão ativamente.

---

## 3. Implementação no Frontend (`toka`)

### 3.1. Atualização do Service (`toka/src/app/services/auth.service.ts`)
- Adicionar chamadas API:
  ```typescript
  export const authService = {
      // ... outras funções ...
      requestOtp: async (contact: string, method: 'email' | 'whatsapp' = 'email') => {
          return api.post('/api/v1/auth/otp/request', { contact, method });
      },
      verifyOtp: async (contact: string, code: string) => {
          return api.post('/api/v1/auth/otp/verify', { contact, code });
      }
  }
  ```

### 3.2. Atualização de Componentes
#### `ClientPortal.tsx` ou `Login.tsx` (Acesso do Cliente)
- Ler a query string (ex: `?email=joao@email.com`) e preencher automaticamente o input de contato, facilitando para quem veio via link do convite.
- Ao clicar em "Enviar Código", chamar `authService.requestOtp()`. Exibir toast em caso de erro (ex: limite de envios).
- Ao digitar os 6 dígitos, chamar `authService.verifyOtp()`.
- Após sucesso no `verifyOtp`, salvar o token no contexto (ex: `AuthContext.login()`) e redirecionar para a visualização correta do portal.

#### `EsteiraDealModal.tsx` e `Esteira.tsx` (Interface do Operador)
- Criar o fluxo de UI para "Convidar para o Portal".
- Botão "Convidar" ao lado dos signatários ou contatos do Lead.
- Chamar a respectiva API (`/api/v1/deals/.../invite-signer` ou `/api/v1/leads/.../invite`).
- Exibir status "Convite Enviado".

---

## 4. Segurança e Considerações
- **JWT**: O token gerado no `verifyOtp` conterá o `Role: cliente`. Os middlewares (`permission_adapter.go` em outros serviços) devem garantir que usuários com este role só acessem dados (Leads, Deals, Documentos) onde o e-mail deles conste nos signatários ou leads, garantindo isolamento multitenant.
- **TTL do Código**: Estrito a 10 minutos para evitar ataques de replay.
- **Rate-Limiting**: Evita que usuários mal intencionados enviem SMS/E-mail infinitos para um mesmo alvo, causando custos de infraestrutura.
- **Prevenção de Duplicidade**: Use UPSERT no Postgres (ex.: `INSERT ... ON CONFLICT`) para garantir unicidade por `email`/`phone` e evitar duplicação de Accounts.
