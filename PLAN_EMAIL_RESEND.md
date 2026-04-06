# Implementação de Emails com Resend (Ponta a Ponta)

A integração foi concluída e o sistema agora suporta envio de e-mails para todos os fluxos de autenticação e convite, utilizando uma arquitetura assíncrona baseada em mensageria.

## Arquitetura Implementada

1. **toca-auth (Regras de Negócio)**
   - O `toca-auth` continua sendo a única fonte de verdade para a gestão de tokens de recuperação de senha e convites.
   - Foram adicionadas novas rotas públicas para consulta e aceitação de convites, permitindo que usuários não logados se cadastrem diretamente pelo link do convite.
   - Sempre que um evento relevante ocorre (Cadastro, Convite, Recuperação de Senha), o `toca-auth` publica um evento correspondente no **RabbitMQ** através do `EventBus`.

2. **toca-comm (Mensageria e Disparo)**
   - Atuando como consumidor de notificações, o `toca-comm` escuta os eventos gerados pelo `toca-auth` (ex.: `auth.user.registered`, `auth.password_reset.requested`, `auth.invitation.created`).
   - O disparo de e-mails foi integrado utilizando o SDK oficial do [Resend](https://github.com/resend/resend-go).
   - O e-mail de envio (`EMAIL_FROM`) e as chaves de API estão isolados em suas configurações via variáveis de ambiente.

3. **Frontend (toka)**
   - Novas páginas criadas para suportar os fluxos de forma intuitiva:
     - `ForgotPassword.tsx` (/forgot-password): Permite o usuário inserir o e-mail e disparar o evento de recuperação.
     - `ResetPassword.tsx` (/reset-password?token=...): Valida o token recebido no e-mail e exibe os campos de nova senha.
     - `AcceptInvite.tsx` (/invite?token=...): Processa convites de empresas. Se o usuário for novo, ele informa nome e senha e a conta é criada já vinculada à empresa.
   - Serviço `auth.service.ts` devidamente mapeado para os novos endpoints da API V1.

## Configurações

O arquivo `docker-compose.yml` foi atualizado para propagar as seguintes variáveis de ambiente, que conectam tudo perfeitamente:

- `RESEND_API_KEY`: `${EMAIL_API_KEY}` (Puxa do seu `.env` raiz).
- `EMAIL_FROM`: `update@suitee.com.br` (Verificado).
- `FRONTEND_URL`: `https://suitee.com.br`.

## Como Testar

1. **Subir os serviços**:
   Reconstrua os containers para aplicar as mudanças em Go:
   ```bash
   docker-compose up --build -d
   ```

2. **Fluxo de Recuperação de Senha**:
   - Acesse `http://localhost:3000/forgot-password` e digite o e-mail de um usuário existente.
   - Verifique se o evento foi enviado ao RabbitMQ e processado pelo `toca-comm`.
   - Clique no link do e-mail (ou acompanhe os logs se testar local sem domínio apontado) e cadastre a nova senha.

3. **Fluxo de Convite**:
   - Dentro de uma empresa logada, convide um e-mail novo na aba de configurações.
   - Acesse a rota contida no e-mail `https://suitee.com.br/invite?token=...`
   - Preencha Nome e Senha e veja o sistema criar o usuário e vinculá-lo à empresa na mesma ação.
