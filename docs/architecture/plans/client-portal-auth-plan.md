# Plano de Implementação: Autenticação Passwordless no Portal do Cliente

> **Status:** referência histórica parcialmente implementada; confirme o estado canônico em `docs/TODO.md` e no código atual.

## 1. Visão Geral
Implementar um sistema de login simplificado e seguro (sem senha) usando OTP (One-Time Password) para clientes finais (compradores, vendedores, inquilinos, locadores, fiadores, etc.). O fluxo suportará autenticação via E-mail inicialmente, com estrutura preparada para envio via WhatsApp no futuro.

## 2. Casos de Uso
1. **Convite via Esteira de Leads**: O operador da imobiliária cadastra um Lead com e-mail/telefone e clica em "Convidar Cliente" diretamente da fase de negociação ou análise.
2. **Convite via Esteira Digital (Check-list)**: O operador convida os envolvidos no negócio para acessar o portal e enviar documentos.
3. **Login do Cliente**: O cliente acessa o portal, insere seu e-mail/telefone, recebe um código de 6 dígitos e faz o login. Não há criação ou gestão de senhas ("Para os clientes não é preciso senha").

## 3. Arquitetura de Microserviços

### 3.1. Serviço: `toca-auth`
Responsável pela gestão de contas e geração/validação do OTP.
- **Novo Endpoint `POST /api/v1/auth/otp/request`**: 
  - Recebe `{ "contact": "email@ou.telefone", "method": "email|whatsapp" }`.
  - Verifica se existe uma conta (Account) com este contato. Se não existir, *não* bloqueia (para permitir primeiro acesso via convite).
  - Gera um código numérico de 6 dígitos.
  - Salva o código no **Redis** com chave `otp:client:<contact>` e TTL de 10 minutos.
  - Publica o evento `auth.otp.requested` (RabbitMQ).
- **Novo Endpoint `POST /api/v1/auth/otp/verify`**:
  - Recebe `{ "contact": "email@ou.telefone", "code": "123456" }`.
  - Valida o código contra o Redis.
  - Se válido: 
    - Busca a conta pelo contato.
    - **Prevenção de Duplicatas e Perfil Unificado**: Se a conta não existir, cria um novo `Account` com `Role: cliente` usando o contato fornecido.
    - Emite o JWT Token com as permissões restritas de `cliente`.
- **Ajuste na Gestão de Contas**: Permitir criação de `Account` sem senha vinculada (visto que o acesso será apenas via OTP).

### 3.2. Serviço: `toca-comm`
Responsável pela comunicação com o cliente.
- **Novo Listener `OtpRequestedHandler`**:
  - Ouve o evento `auth.otp.requested`.
  - Verifica o método (`email` ou `whatsapp`).
  - Renderiza o template de e-mail de OTP (ex: `otp-email.html`) com o código de 6 dígitos.
  - Dispara o e-mail via serviço de envio (Resend/SES).

### 3.3. Serviços: `toca-crm` (Leads) e `toca-deal` (Esteira Digital)
- **Novos Endpoints de Convite**:
  - `POST /api/v1/leads/:id/invite` (no `toca-crm`)
  - `POST /api/v1/deals/:id/invite` (no `toca-deal`)
- **Fluxo do Convite**:
  1. O operador dispara a ação.
  2. O serviço valida se o Lead/Signatário tem e-mail ou telefone.
  3. Faz uma chamada RPC ou emite evento para o `toca-auth` criar a conta do cliente silenciosamente (se já não existir), garantindo o *account_id* vinculado ao Lead/Signatário.
  4. O `toca-auth` dispara automaticamente o fluxo de OTP Request (enviando um e-mail de "Bem-vindo ao Portal" junto com o código de primeiro acesso ou link mágico que injeta o e-mail na tela).

## 4. Frontend (`toka/src/app/pages/ClientPortal.tsx`)
- **Integração Real**:
  - Remover a simulação de código estático.
  - Na tela `LoginScreen` (estado `"identify"`):
    - Ao clicar em "Enviar Código", chamar `POST /api/v1/auth/otp/request`.
    - Tratar erros e estados de carregamento (spinner).
  - Na tela `LoginScreen` (estado `"verify"`):
    - Ao preencher os 6 dígitos, chamar `POST /api/v1/auth/otp/verify`.
    - Se sucesso, armazenar o token JWT no contexto de autenticação e avançar para o `"dashboard"`.
  - **Convites na Interface do Operador**:
    - Em `Esteira.tsx` e `EsteiraDealModal.tsx`: Adicionar um botão "Convidar para Portal".
    - O botão exibirá um modal para confirmar o e-mail/whatsapp do Lead antes de disparar o convite.

## 5. Prevenção de Cadastros Duplicados e Perfil Unificado
- A chave de unicidade (Primary Key conceitual para identidade) no `toca-auth` será o **E-mail** (e telefone futuramente).
- Se um Lead for criado no CRM com `joao@email.com` e depois cadastrado num Deal diferente também com `joao@email.com`, ambos terão o mesmo `account_id` no auth.
- O `toca-portal` usará o `account_id` contido no JWT do cliente para buscar todos os Deals, Pendências de Documentos (Check-list) e histórico do cliente (Leads associados), consolidando tudo em um único Dashboard (Perfil Unificado).

## 6. Próximos Passos (Cronograma de Execução)
1. **Backend - `toca-auth` & `toca-comm`**: Implementar endpoints de OTP e disparo de e-mails.
2. **Backend - `toca-crm` & `toca-deal`**: Implementar lógicas de vinculação de Account_ID e endpoints de convite.
3. **Frontend - Portal do Cliente**: Conectar as telas de login com as novas APIs de OTP.
4. **Frontend - Operador**: Adicionar os botões e fluxos de convite nas Esteiras.
